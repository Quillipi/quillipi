import { type Block, byId, sameContent } from './blocks.js';
import { diffCanvas } from './canvas.js';
import { type Run, parseInline } from './inline.js';
import { stableStringify } from './stable.js';

export type Change = 'added' | 'modified' | 'moved';

/** Removed blocks, grouped by the surviving block they used to follow (`null`: the top). */
export interface Removal {
  after: string | null;
  blocks: Block[];
}

export interface SectionDiff {
  /** Changed blocks of the newer version, by ID. A block that moved and changed is `modified`. */
  changes: Map<string, Change>;
  removed: Removal[];
}

export function diffBlocks(base: readonly Block[], current: readonly Block[]): SectionDiff {
  const baseById = byId(base);
  const unmoved = unmovedIds(base, current);
  const changes = new Map<string, Change>();
  for (const block of current) {
    const old = baseById.get(block.id);
    if (!old) changes.set(block.id, 'added');
    else if (!sameContent(old, block)) changes.set(block.id, 'modified');
    else if (!unmoved.has(block.id)) changes.set(block.id, 'moved');
  }

  const currentIds = new Set(current.map((block) => block.id));
  const removed: Removal[] = [];
  let after: string | null = null;
  for (const block of base) {
    if (currentIds.has(block.id)) {
      after = block.id;
      continue;
    }
    const last = removed.at(-1);
    if (last && last.after === after) last.blocks.push(block);
    else removed.push({ after, blocks: [block] });
  }
  return { changes, removed };
}

/**
 * IDs present in both versions whose order relative to each other is unchanged: the longest
 * increasing run of their old positions. Every other shared block counts as moved, which
 * gives the fewest possible moves.
 */
export function unmovedIds(base: readonly Block[], current: readonly Block[]): Set<string> {
  const oldIndex = new Map(base.map((block, index) => [block.id, index]));
  const positions = current.filter((block) => oldIndex.has(block.id)).map((block) => ({ id: block.id, at: oldIndex.get(block.id)! }));

  // Patience sorting: tails[k] is the end of the best increasing run of length k + 1.
  const tails: number[] = [];
  const previous: number[] = [];
  positions.forEach(({ at }, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (positions[tails[mid]].at < at) lo = mid + 1;
      else hi = mid;
    }
    previous[i] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = i;
  });

  const unmoved = new Set<string>();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]) unmoved.add(positions[i].id);
  return unmoved;
}

export interface ChangeCounts {
  added: number;
  modified: number;
  moved: number;
  removed: number;
}

export function countChanges({ changes, removed }: SectionDiff): ChangeCounts {
  const counts: ChangeCounts = { added: 0, modified: 0, moved: 0, removed: 0 };
  for (const change of changes.values()) counts[change]++;
  for (const removal of removed) counts.removed += removal.blocks.length;
  return counts;
}

export interface DiffPart {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/** Word-level diff of two texts, for showing what changed inside a paragraph. */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = wordTokens(before);
  const b = wordTokens(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const parts: DiffPart[] = [];
  push(parts, 'same', a.slice(0, start).join(''));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  // A full word-level comparison of two huge texts is slow and unreadable anyway.
  if (midA.length * midB.length > 250_000) {
    push(parts, 'removed', midA.join(''));
    push(parts, 'added', midB.join(''));
  } else {
    walkCommon(midA, midB, (x, y) => x === y, (kind, i, j) => push(parts, kind, kind === 'added' ? midB[j] : midA[i]));
  }
  push(parts, 'same', a.slice(endA).join(''));
  return parts;
}

/** A piece of two inline Markdown texts compared: whether both have it, and its words as they look, a link with its address. */
export interface InlinePart extends Run {
  kind: DiffPart['kind'];
}

/**
 * Word-level diff of two inline Markdown texts with their formatting (since 0.13.0), for a reviewer: a
 * word made bold, or a link whose words are the same but whose address isn't, shows as changed too,
 * which a diff of the words alone would hide. Words replaced side by side read as one replacement.
 */
export function inlineDiff(before: string, after: string): InlinePart[] {
  const tokens = (source: string): Run[] => parseInline(source).flatMap((run) => wordTokens(run.text).map((text) => ({ ...run, text })));
  const same = (x: Run, y: Run) => x.text === y.text && looksLike(x, y);
  const [a, b] = [tokens(before), tokens(after)];
  const groups: { same: Run[]; removed: Run[]; added: Run[] }[] = [];
  let at = 0;
  // Each group is what both have, and then what only one of them has.
  for (const { aStart, aEnd, bStart, bEnd } of hunks(a, b, same)) {
    groups.push({ same: a.slice(at, aStart), removed: a.slice(aStart, aEnd), added: b.slice(bStart, bEnd) });
    at = aEnd;
  }
  const joined: typeof groups = [];
  for (const group of groups) {
    const last = joined.at(-1);
    const replaces = (each: typeof group) => each.removed.length > 0 && each.added.length > 0;
    if (last && replaces(last) && replaces(group) && group.same.every((run) => !run.text.trim())) {
      last.removed.push(...group.same, ...group.removed);
      last.added.push(...group.same, ...group.added);
    } else joined.push(group);
  }
  const parts: InlinePart[] = [];
  const add = (kind: InlinePart['kind'], runs: readonly Run[]) => {
    for (const run of runs) {
      const last = parts.at(-1);
      if (last && last.kind === kind && looksLike(last, run)) last.text += run.text;
      else parts.push({ kind, ...run });
    }
  };
  for (const group of joined) {
    add('same', group.same);
    add('removed', group.removed);
    add('added', group.added);
  }
  add('same', a.slice(at));
  return parts;
}

function looksLike(x: Run, y: Run): boolean {
  return x.href === y.href && x.marks.join() === y.marks.join();
}

/** Line-level diff of two texts, such as code, one part to a line, without its line break (since 0.13.0). */
export function lineDiff(before: string, after: string): DiffPart[] {
  const [a, b] = [before.split('\n'), after.split('\n')];
  const parts: DiffPart[] = [];
  let at = 0;
  for (const { aStart, aEnd, bStart, bEnd } of hunks(a, b, (x, y) => x === y)) {
    for (const text of a.slice(at, aStart)) parts.push({ kind: 'same', text });
    for (const text of a.slice(aStart, aEnd)) parts.push({ kind: 'removed', text });
    for (const text of b.slice(bStart, bEnd)) parts.push({ kind: 'added', text });
    at = aEnd;
  }
  for (const text of a.slice(at)) parts.push({ kind: 'same', text });
  return parts;
}

/** A text as words, runs of spaces and single punctuation marks: what word diffs and word merges compare. */
export function wordTokens(text: string): string[] {
  return text.match(/\s+|[\p{L}\p{N}_'’]+|[^\s\p{L}\p{N}_'’]/gu) ?? [];
}

/** A stretch where two lists differ: `a[aStart, aEnd)` became `b[bStart, bEnd)`. */
export interface Hunk {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

/** Past this many item pairs, comparing two lists item by item takes too long; their differing middle is then one hunk. */
const MAX_COMPARED = 1_000_000;

/**
 * Where `b` differs from `a`, in order, along their longest common subsequence: the stretches a
 * three-way merge lines up. The common start and end are skipped first, since most edits are small.
 */
export function hunks<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): Hunk[] {
  let start = 0;
  while (start < a.length && start < b.length && same(a[start], b[start])) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && same(a[endA - 1], b[endB - 1])) {
    endA--;
    endB--;
  }
  if (start === endA && start === endB) return [];
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > MAX_COMPARED) return [{ aStart: start, aEnd: endA, bStart: start, bEnd: endB }];

  const found: Hunk[] = [];
  let open: Hunk | undefined;
  walkCommon(midA, midB, same, (kind, i, j) => {
    if (kind === 'same') {
      if (open) found.push(open);
      open = undefined;
      return;
    }
    open ??= { aStart: start + i, aEnd: start + i, bStart: start + j, bEnd: start + j };
    if (kind === 'removed') open.aEnd = start + i + 1;
    else open.bEnd = start + j + 1;
  });
  if (open) found.push(open);
  return found;
}

/**
 * Walks two lists along their longest common subsequence, in order: `same` for an item in both (at
 * `a[i]` and `b[j]`), `removed` for `a[i]`, which only `a` has, and `added` for `b[j]`.
 */
function walkCommon<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean, step: (kind: DiffPart['kind'], i: number, j: number) => void): void {
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] = same(a[i], b[j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(a[i], b[j])) {
      step('same', i, j);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      step('removed', i, j);
      i++;
    } else {
      step('added', i, j);
      j++;
    }
  }
  for (; i < a.length; i++) step('removed', i, j);
  for (; j < b.length; j++) step('added', i, j);
}

function push(parts: DiffPart[], kind: DiffPart['kind'], text: string): void {
  if (!text) return;
  const last = parts.at(-1);
  if (last?.kind === kind) last.text += text;
  else parts.push({ kind, text });
}

/**
 * What changed in a block between two versions, in a few words for an AI's reply, such as
 * `"fast" → "quick"`, `ticked it` or `changed cells B2, C3`: at most three changes, then how many
 * more. Text is quoted as stored, so its Markdown shows.
 */
export function describeChange(before: Block, after: Block): string {
  const was = before.attrs ?? {};
  const now = after.attrs ?? {};
  const parts: string[] = [];
  if (before.type !== after.type) parts.push(`changed its type to ${after.type}`);
  if (before.text !== after.text) parts.push(...(after.type === 'code' ? lineChanges(before.text, after.text) : wordChanges(before.text, after.text)));
  if (after.type === 'task' && Boolean(was.done) !== Boolean(now.done)) parts.push(now.done ? 'ticked it' : 'unticked it');
  if (stableStringify(was.rows ?? []) !== stableStringify(now.rows ?? [])) parts.push(cellChanges(was.rows ?? [], now.rows ?? []));
  if (stableStringify(was.elements ?? []) !== stableStringify(now.elements ?? [])) parts.push(...diffCanvas(was.elements ?? [], now.elements ?? []));
  if (was.language !== now.language) parts.push(now.language ? `set its language to ${now.language}` : 'took its language out');
  if (!parts.length && !sameContent(before, after)) parts.push('changed its look or place on the page');
  const shown = parts.slice(0, 3).join('; ');
  return parts.length > 3 ? `${shown}; and ${parts.length - 3} more` : shown;
}

/** A paragraph's changes word by word: `"fast" → "quick"`, `took out "very"`, `added "today"`. */
function wordChanges(before: string, after: string): string[] {
  const a = wordTokens(before);
  const b = wordTokens(after);
  // Changes with only a space between them read as one: "small teams" → "solo founders".
  const spaced = (tokens: readonly string[]) => tokens.every((token) => !token.trim());
  const joined: Hunk[] = [];
  for (const hunk of hunks(a, b, (x, y) => x === y)) {
    const last = joined.at(-1);
    if (last && spaced(a.slice(last.aEnd, hunk.aStart)) && spaced(b.slice(last.bEnd, hunk.bStart))) joined[joined.length - 1] = { ...last, aEnd: hunk.aEnd, bEnd: hunk.bEnd };
    else joined.push(hunk);
  }
  return joined.flatMap(({ aStart, aEnd, bStart, bEnd }) => {
    const out = quoted(a.slice(aStart, aEnd).join(''));
    const put = quoted(b.slice(bStart, bEnd).join(''));
    if (out && put) return [`${out} → ${put}`];
    if (out) return [`took out ${out}`];
    return put ? [`added ${put}`] : [];
  });
}

/** A code block's changes line by line, numbered as the code is now: `changed lines 3–4`. */
function lineChanges(before: string, after: string): string[] {
  return hunks(before.split('\n'), after.split('\n'), (x, y) => x === y).map(({ aStart, aEnd, bStart, bEnd }) => {
    if (aStart === aEnd) return `added ${lineRange(bStart, bEnd)}`;
    if (bStart === bEnd) return `took out ${aEnd - aStart === 1 ? 'a line' : `${aEnd - aStart} lines`} ${bStart ? `after line ${bStart}` : 'at the start'}`;
    return `changed ${lineRange(bStart, bEnd)}`;
  });
}

function lineRange(start: number, end: number): string {
  return end - start === 1 ? `line ${start + 1}` : `lines ${start + 1}–${end}`;
}

/** A table's changes: the cells, when its rows and columns stayed, such as `changed cells B2, C3`. */
function cellChanges(before: readonly string[][], after: readonly string[][]): string {
  if (before.length !== after.length) {
    const count = Math.abs(after.length - before.length);
    return `${after.length > before.length ? 'added' : 'took out'} ${count === 1 ? 'a row' : `${count} rows`}`;
  }
  if (before.some((row, r) => row.length !== after[r].length)) return 'changed its columns';
  const cells = after.flatMap((row, r) => row.flatMap((cell, c) => (cell === before[r][c] ? [] : [`${columnName(c)}${r + 1}`])));
  const shown = cells.slice(0, 4).join(', ');
  return `changed ${cells.length === 1 ? 'cell' : 'cells'} ${cells.length > 4 ? `${shown} and ${cells.length - 4} more` : shown}`;
}

/** A table column as a spreadsheet names it: A, B, … Z, then AA. */
function columnName(index: number): string {
  return (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));
}

/** Words for a reply, quoted and cut to 40 characters; '' for spaces alone. */
function quoted(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return `"${trimmed.length > 40 ? `${trimmed.slice(0, 39)}…` : trimmed}"`;
}
