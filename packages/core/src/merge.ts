import { type Block, type BlockAttrs, byId, sameContent } from './blocks.js';
import { type Hunk, hunks, unmovedIds, wordTokens } from './diff.js';
import { stableStringify } from './stable.js';

export interface MergeResult {
  blocks: Block[];
  /** Blocks both sides changed differently. The version from `theirs` was kept. */
  conflicts: string[];
}

/**
 * Three-way merge of a section, block by block. `ours` and `theirs` are two edits of `base`.
 *
 * - Changes to different blocks combine.
 * - When both sides changed the same block differently, `theirs` wins and the ID is reported.
 * - An edit beats a delete, so a merge never loses words someone just wrote.
 * - Order follows `theirs`, except for blocks that only `ours` added or moved: those keep
 *   their place after the block they follow in `ours`.
 */
export function mergeBlocks(base: readonly Block[], ours: readonly Block[], theirs: readonly Block[]): MergeResult {
  const baseById = byId(base);
  const oursById = byId(ours);
  const theirsById = byId(theirs);
  const changed = (block: Block) => {
    const old = baseById.get(block.id);
    return !old || !sameContent(old, block);
  };

  const merged = new Map<string, Block>();
  const conflicts: string[] = [];
  for (const id of new Set([...base, ...ours, ...theirs].map((block) => block.id))) {
    const mine = oursById.get(id);
    const other = theirsById.get(id);
    if (mine && other) {
      if (changed(mine) && changed(other) && !sameContent(mine, other)) conflicts.push(id);
      merged.set(id, changed(mine) && !changed(other) ? mine : other);
    } else if (other && changed(other)) {
      merged.set(id, other);
    } else if (mine && changed(mine)) {
      merged.set(id, mine);
    }
  }

  const order = theirs.map((block) => block.id).filter((id) => merged.has(id));
  const oursUnmoved = unmovedIds(base, ours);
  const theirsUnmoved = unmovedIds(base, theirs);
  ours.forEach((block, index) => {
    if (!merged.has(block.id)) return;
    const theirsHasIt = theirsById.has(block.id);
    const oursMovedIt = !oursUnmoved.has(block.id); // also true for blocks only `ours` added
    const theirsMovedIt = theirsHasIt && !theirsUnmoved.has(block.id);
    if (theirsHasIt && (!oursMovedIt || theirsMovedIt)) return;

    if (theirsHasIt) order.splice(order.indexOf(block.id), 1);
    order.splice(positionAfterPredecessor(order, ours, index), 0, block.id);
  });

  return { blocks: order.map((id) => merged.get(id)!), conflicts };
}

/** Where to insert `list[index]` so it follows the nearest earlier block of `list` already in `order`. */
function positionAfterPredecessor(order: readonly string[], list: readonly Block[], index: number): number {
  for (let k = index - 1; k >= 0; k--) {
    const at = order.indexOf(list[k].id);
    if (at >= 0) return at + 1;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// One block, three ways (since 0.7.0)

/** What both changes to one block changed differently, so the second can't be kept with the first. */
export type ClashPart = 'words' | 'lines' | 'cells' | 'type' | 'tick' | 'drawing' | 'other';

/** A block merged three ways, or the part both changes changed differently. */
export type BlockMerge = { block: Block } | { clash: ClashPart };

/**
 * Three-way merge of one block: `ours` and `theirs` are two edits of `base`. Whatever only one side
 * changed takes that side's version: the text word by word (line by line in code), a table cell by
 * cell, a task's tick apart from its text, and each other attribute whole, such as a drawing's
 * shapes. What both changed the same way is kept once. When both changed the same words, lines,
 * cells or attribute differently, nothing is merged and the clash names that part.
 */
export function mergeBlock(base: Block, ours: Block, theirs: Block): BlockMerge {
  const type = mergeValue(base.type, ours.type, theirs.type);
  if (type === CLASH) return { clash: 'type' };
  const byLine = type === 'code';
  const text = mergeText(base.text, ours.text, theirs.text, byLine);
  if (text === undefined) return { clash: byLine ? 'lines' : 'words' };

  const was: BlockAttrs = base.attrs ?? {};
  const mine: BlockAttrs = ours.attrs ?? {};
  const other: BlockAttrs = theirs.attrs ?? {};
  const attrs: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(was), ...Object.keys(mine), ...Object.keys(other)]) as Set<keyof BlockAttrs>) {
    // Only tasks have a tick, so a block no longer a task has none to clash over.
    if (key === 'done' && type !== 'task') continue;
    const value = key === 'rows' ? mergeRows(was.rows, mine.rows, other.rows) : mergeValue(was[key], mine[key], other[key]);
    if (value === CLASH) return { clash: key === 'rows' ? 'cells' : key === 'done' ? 'tick' : key === 'elements' ? 'drawing' : 'other' };
    if (value !== undefined) attrs[key] = value;
  }
  // A task always has a tick, whichever side made it one.
  if (type === 'task') attrs.done ??= false;
  return { block: { id: theirs.id, type, text, ...(Object.keys(attrs).length ? { attrs } : {}) } };
}

/** Both sides changed a value differently. */
const CLASH = Symbol('clash');

/** A value only one side changed takes that side's; the same change is kept once. */
function mergeValue<T>(base: T, ours: T, theirs: T): T | typeof CLASH {
  const key = (value: unknown) => stableStringify(value ?? null);
  if (key(ours) === key(base)) return theirs;
  if (key(theirs) === key(base) || key(ours) === key(theirs)) return ours;
  return CLASH;
}

function mergeText(base: string, ours: string, theirs: string, byLine: boolean): string | undefined {
  if (ours === base) return theirs;
  if (theirs === base || ours === theirs) return ours;
  const split = byLine ? (text: string) => text.split('\n') : wordTokens;
  return mergeLists(split(base), split(ours), split(theirs), (a, b) => a === b)?.join(byLine ? '\n' : '');
}

/** A table's rows: rows only one side changed take that side's, and a row both changed is merged cell by cell. */
function mergeRows(base: string[][] = [], ours: string[][] = [], theirs: string[][] = []): string[][] | typeof CLASH {
  const sameRow = (a: string[], b: string[]) => a.length === b.length && a.every((cell, index) => cell === b[index]);
  return mergeLists(base, ours, theirs, sameRow, mergeCells) ?? CLASH;
}

/** Rows both sides changed, merged cell by cell while they line up row for row and column for column. */
function mergeCells({ base, ours, theirs, aligned }: Stretch<string[]>): string[][] | undefined {
  if (!aligned) return undefined;
  const rows: string[][] = [];
  for (const [r, row] of base.entries()) {
    if (ours[r].length !== row.length || theirs[r].length !== row.length) return undefined;
    const cells = row.map((cell, c) => mergeValue(cell, ours[r][c], theirs[r][c]));
    if (cells.includes(CLASH)) return undefined;
    rows.push(cells as string[]);
  }
  return rows;
}

/**
 * A stretch of a list that both sides changed: each side's version of it. `aligned` says every
 * change in it replaced as many items as it took out, so the three versions line up item for item.
 */
interface Stretch<T> {
  base: T[];
  ours: T[];
  theirs: T[];
  aligned: boolean;
}

/**
 * Three-way merge of two edits of a list, item by item, as Git merges the lines of a file: a stretch
 * only one side changed takes that side's version, and a stretch both changed the same way is kept
 * once. A stretch both changed differently goes to `resolve`; without it, or when it can't, the lists
 * clash and the answer is undefined. Changes that touch, such as two insertions at one place, count
 * as one stretch, since there is no telling which should come first.
 */
function mergeLists<T>(base: readonly T[], ours: readonly T[], theirs: readonly T[], same: (a: T, b: T) => boolean, resolve?: (stretch: Stretch<T>) => T[] | undefined): T[] | undefined {
  const changes = [...hunks(base, ours, same).map((hunk) => ({ ...hunk, ours: true })), ...hunks(base, theirs, same).map((hunk) => ({ ...hunk, ours: false }))].sort(
    (a, b) => a.aStart - b.aStart || a.aEnd - b.aEnd,
  );
  const merged: T[] = [];
  let done = 0;
  for (let next = 0; next < changes.length; ) {
    const start = changes[next].aStart;
    let end = changes[next].aEnd;
    const group = [changes[next++]];
    while (next < changes.length && changes[next].aStart <= end) {
      end = Math.max(end, changes[next].aEnd);
      group.push(changes[next++]);
    }
    merged.push(...base.slice(done, start));
    const mine = group.filter((change) => change.ours);
    const others = group.filter((change) => !change.ours);
    const oursPart = versionOf(base, ours, mine, start, end);
    const theirsPart = versionOf(base, theirs, others, start, end);
    if (!others.length) merged.push(...oursPart);
    else if (!mine.length || sameList(oursPart, theirsPart, same)) merged.push(...theirsPart);
    else {
      const aligned = group.every((change) => change.aEnd - change.aStart === change.bEnd - change.bStart);
      const resolved = resolve?.({ base: base.slice(start, end), ours: oursPart, theirs: theirsPart, aligned });
      if (!resolved) return undefined;
      merged.push(...resolved);
    }
    done = end;
  }
  merged.push(...base.slice(done));
  return merged;
}

/** One side's version of `base[start, end)`, from its hunks there. */
function versionOf<T>(base: readonly T[], side: readonly T[], changes: readonly Hunk[], start: number, end: number): T[] {
  const part: T[] = [];
  let at = start;
  for (const change of changes) {
    part.push(...base.slice(at, change.aStart), ...side.slice(change.bStart, change.bEnd));
    at = change.aEnd;
  }
  part.push(...base.slice(at, end));
  return part;
}

function sameList<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): boolean {
  return a.length === b.length && a.every((item, index) => same(item, b[index]));
}
