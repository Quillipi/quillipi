/**
 * Edits from AI agents. An agent names every block it changes by ID and by the version hash it
 * read (`base`), so it can never overwrite text it hasn't seen. When the block changed since
 * (since 0.7.0), the edit is merged with that change against the version the agent read, which
 * the engine's change log keeps (PatchPast); only when both changed the same words is it refused,
 * with who changed what.
 */
import { type Block, type BlockType, TEXT_TYPES, type TextBlockType, blockHash, byId, isTextBlock, plainText, sameContent, wordCount } from './blocks.js';
import { readBlockLines } from './ai.js';
import { type CanvasOps, DEFAULT_ASPECT, applyCanvasOps, rebaseCanvasOps } from './canvas.js';
import { describeChange } from './diff.js';
import { newId } from './ids.js';
import { agentMarkdown, editorInline } from './inline.js';
import { type ClashPart, mergeBlock } from './merge.js';

interface ContentFields {
  text?: string;
  done?: boolean;
  rows?: string[][];
  language?: string;
}

export type PatchOp =
  | ({ op: 'replace'; id: string; base: string; find?: string; with?: string; type?: TextBlockType } & ContentFields)
  | ({ op: 'insert'; after: string | null; type?: BlockType; canvas?: CanvasOps } & ContentFields)
  | { op: 'delete'; id: string; base: string }
  | { op: 'move'; id: string; after: string | null }
  | ({ op: 'canvas'; id: string; base: string } & CanvasOps);

/** Who did something to a block, and when, as an AI reads it: names such as "ChatGPT", "you" or "Karan", and "just now" or "3m ago". */
export interface Doers {
  names: string[];
  when: string;
}

/**
 * What a patch may ask about a section's recent past (since 0.7.0), which the engine's change log
 * keeps: earlier versions of its blocks, who changed them since, and what became of deleted ones.
 */
export interface PatchPast {
  /** A block as it was at an earlier version, by its @hash, while that version is kept. */
  version(id: string, hash: string): Block | undefined;
  /** Who changed a block after a version of it, and when: undefined when nobody did, or when the log has no such version. */
  changedSince(id: string, hash: string): Doers | undefined;
  /** Who deleted a block of this section and when, and the block before it then (null: the top). */
  deleted(id: string): (Doers & { after: string | null }) | undefined;
  /** Who added a block that isn't committed yet, and when, when it wasn't the one patching. */
  addedByOther(id: string): Doers | undefined;
  /** The blocks right after a block that the changes to it since a version added with it, such as its other half when someone split it. */
  addedWith(id: string, hash: string): string[];
}

/** What one op did, or why it couldn't. */
export interface OpResult {
  ok: boolean;
  /** Its reply lines: ✓ or ✗ first, then any details, indented. */
  lines: string[];
  /** It was merged with someone else's change to the block since the AI read it. */
  merged?: boolean;
  /** It was refused because someone else changed the same words, lines, cells or shapes. */
  clashed?: boolean;
}

export interface PatchResult {
  ok: boolean;
  /** The section after the patch, or the section unchanged if any op failed. */
  blocks: Block[];
  /** What each op did, or why it couldn't, in the order given. */
  ops: OpResult[];
  /** Every op's lines, one after another. */
  lines: string[];
  /** Blocks that were added, edited, moved or deleted. */
  touched: string[];
}

const INSERTABLE: readonly BlockType[] = [...TEXT_TYPES, 'code', 'hr', 'table', 'canvas'];

/** How a clash names the part both changed, after "changed". */
const CLASHED: Record<ClashPart, string> = {
  words: 'the same words',
  lines: 'the same lines',
  cells: 'the same cells',
  type: 'its type too',
  tick: 'its tick too',
  drawing: 'the drawing too',
  other: 'it too',
};

/**
 * Applies an agent's edits to a section. Either every op applies or none does: if one can't, the
 * section stays as it was and that op's lines say why, with the block's current version, so the
 * agent can send the call again with that op redone. `past` lets an op based on an older version
 * of a block be merged with what changed since; without it, such an op is refused as before 0.7.0.
 */
export function applyPatch(blocks: readonly Block[], ops: readonly PatchOp[], taken: Set<string>, past?: PatchPast): PatchResult {
  const patch = new SectionPatch(blocks, taken, past);
  const results = ops.map((op) => patch.apply(op));
  const ok = results.every((result) => result.ok);
  const lines = results.flatMap((result) => result.lines);
  return ok ? { ok, blocks: patch.next, ops: results, lines, touched: [...patch.touched] } : { ok, blocks: [...blocks], ops: results, lines, touched: [] };
}

/** One patch of one section, op by op, on a copy of its blocks. */
class SectionPatch {
  readonly next: Block[];
  readonly touched = new Set<string>();
  /** Each block as the call found it, so an op based on that version merges with this call's earlier ops on it. */
  private readonly start: Map<string, Block>;
  /** Blocks this call deleted, with the block before each then, so a later op can still find its place. */
  private readonly deletedHere = new Map<string, string | null>();
  /**
   * Several inserts after the same block land in the order given, as an agent writing a list
   * expects. This remembers, for each place an agent named, the block it last inserted there.
   */
  private readonly lastInserted = new Map<string | null, string>();
  /** New blocks of others, named once each as what follows an insert. */
  private readonly neighbours = new Set<string>();

  constructor(
    blocks: readonly Block[],
    private readonly taken: Set<string>,
    private readonly past?: PatchPast,
  ) {
    this.next = [...blocks];
    this.start = byId(blocks);
  }

  apply(op: PatchOp): OpResult {
    switch (op.op) {
      case 'replace':
        return this.replace(op);
      case 'insert':
        return this.insert(op);
      case 'delete':
        return this.delete(op);
      case 'move':
        return this.move(op);
      case 'canvas':
        return this.canvas(op);
    }
  }

  private replace(op: Extract<PatchOp, { op: 'replace' }>): OpResult {
    const index = this.indexOf(op.id);
    if (index < 0) return this.missing(op.id, 'To keep your text, insert it as a new block');
    const current = this.next[index];
    if (blockHash(current) === op.base) {
      const edited = editBlock(current, op);
      if (typeof edited === 'string') return fail(`^${op.id}: ${edited}`);
      return this.set(index, edited, [`✓ edited ^${op.id}`]);
    }

    // The block changed since the agent read it: merge against the version it read.
    const base = this.versionRead(op.id, op.base);
    const direct = editBlock(current, op);
    // A find/with applies to the text now when its words are there exactly once.
    const found = op.find !== undefined && typeof direct !== 'string' ? direct : undefined;
    if (base) {
      const ours = editBlock(base, op);
      if (typeof ours === 'string') return found ? this.merge(index, found, 'found your words in the text now') : fail(`^${op.id}: ${ours}`);
      const merged = mergeBlock(base, ours, current);
      if ('block' in merged) {
        const block = inEditorForm(merged.block);
        return sameContent(block, current) ? this.already(op.id, op.base) : this.merge(index, block, `merged with ${this.whose(op.id, op.base)}`);
      }
      return found ? this.merge(index, found, 'found your words in the text now') : this.clash(op.id, base, current, merged.clash);
    }
    // The version it read isn't kept any more: only a find/with, or a change the block already has, still applies.
    if (found) return this.merge(index, found, 'found your words in the text now');
    if (typeof direct !== 'string' && sameContent(direct, current)) return this.already(op.id, op.base);
    return this.stale(op.id, op.base, current);
  }

  private insert(op: Extract<PatchOp, { op: 'insert' }>): OpResult {
    const previous = this.lastInserted.get(op.after);
    const place = previous !== undefined && this.indexOf(previous) >= 0 ? { at: this.indexOf(previous) + 1, lines: [] } : this.placeAfter(op.after);
    if ('fail' in place) return place.fail;
    const created = createBlock(op, this.taken);
    if (typeof created === 'string') return fail(`insert: ${created}`);
    this.next.splice(place.at, 0, created.block);
    this.lastInserted.set(op.after, created.block.id);
    this.touched.add(created.block.id);
    const lines = [`✓ inserted ^${created.block.id} (${created.block.type})`, ...created.notes.map((note) => `  ${note}`), ...place.lines];
    // Another AI's new block right after it may not be what the agent expects there.
    const following = this.next[place.at + 1];
    const other = following && !this.neighbours.has(following.id) ? this.past?.addedByOther(following.id) : undefined;
    if (other) {
      this.neighbours.add(following.id);
      lines.push(`  ^${following.id} comes right after it, added by ${names(other.names)} ${other.when}`);
    }
    return { ok: true, lines };
  }

  private delete(op: Extract<PatchOp, { op: 'delete' }>): OpResult {
    const index = this.indexOf(op.id);
    if (index < 0) {
      const gone = this.deletion(op.id);
      if (gone) return { ok: true, lines: [`✓ ^${op.id} was already deleted, by ${gone}`] };
      return fail(`^${op.id}: no such block in this section`);
    }
    const current = this.next[index];
    // A block this call itself edited is the agent's to delete.
    if (blockHash(current) !== op.base && blockHash(this.start.get(op.id) ?? current) !== op.base) {
      const base = this.versionRead(op.id, op.base);
      const since = this.past?.changedSince(op.id, op.base);
      const what = base ? describeChange(base, current) : '';
      const how = `If it should still go, delete it with base @${blockHash(current)}.`;
      if (!since) return fail(`^${op.id} isn't at @${op.base} in any version Quillipi keeps. ${how}`, current);
      return fail(`^${op.id} changed since you read it: ${names(since.names)} changed it${what ? ` (${what})` : ''} ${since.when}. ${how}`, current);
    }
    this.deletedHere.set(op.id, index > 0 ? this.next[index - 1].id : null);
    this.next.splice(index, 1);
    this.touched.add(op.id);
    return { ok: true, lines: [`✓ deleted ^${op.id}`] };
  }

  private move(op: Extract<PatchOp, { op: 'move' }>): OpResult {
    const index = this.indexOf(op.id);
    if (index < 0 || op.after === op.id) return this.missing(op.id);
    // A block that moves takes its place with it, so later inserts after it follow it again.
    this.lastInserted.delete(op.id);
    const [moved] = this.next.splice(index, 1);
    const place = this.placeAfter(op.after);
    if ('fail' in place) return place.fail;
    this.next.splice(place.at, 0, moved);
    this.touched.add(op.id);
    return { ok: true, lines: [`✓ moved ^${op.id}`, ...place.lines] };
  }

  private canvas(op: Extract<PatchOp, { op: 'canvas' }>): OpResult {
    const index = this.indexOf(op.id);
    if (index < 0) return this.missing(op.id);
    const block = this.next[index];
    if (block.type !== 'canvas') return fail(`^${op.id} is a ${block.type}, not a canvas`);
    let ops: CanvasOps = op;
    let merged = false;
    if (blockHash(block) !== op.base) {
      // Changed since the agent read it: its ops still apply to the drawing now unless they name a shape someone else changed.
      const base = this.versionRead(op.id, op.base);
      if (!base) return this.stale(op.id, op.base, block);
      const rebased = rebaseCanvasOps(base.attrs?.elements ?? [], block.attrs?.elements ?? [], op);
      if ('clash' in rebased) return this.clash(op.id, base, block, 'drawing', rebased.clash);
      ops = rebased.ops;
      merged = true;
    }
    const result = applyCanvasOps(block.attrs?.elements ?? [], block.attrs?.aspect ?? DEFAULT_ASPECT, ops);
    if (!result.ok) return { ok: false, lines: [`✗ canvas ^${op.id}:`, ...result.lines.map((line) => `  ${line}`)] };
    const changed: Block = { ...block, attrs: { ...block.attrs, elements: result.elements, aspect: result.aspect } };
    if (merged && sameContent(changed, block)) return this.already(op.id, op.base);
    const head = merged ? `✓ canvas ^${op.id}, merged with ${this.whose(op.id, op.base)}` : `✓ canvas ^${op.id}`;
    return { ...this.set(index, changed, [head, ...result.lines.map((line) => `  ${line}`)]), ...(merged ? { merged } : {}) };
  }

  // ---------------------------------------------------------------------------

  private indexOf(id: string): number {
    return this.next.findIndex((block) => block.id === id);
  }

  private set(index: number, block: Block, lines: string[]): OpResult {
    this.next[index] = block;
    this.touched.add(block.id);
    return { ok: true, lines };
  }

  /** An edit that joined someone else's change to the block: how, and the block as it is now. */
  private merge(index: number, block: Block, how: string): OpResult {
    return { ...this.set(index, block, [`✓ edited ^${block.id}, ${how}`, ...nowLines(block)]), merged: true };
  }

  /** The version of a block the agent read: as this call found it, or an earlier one the change log keeps. */
  private versionRead(id: string, hash: string): Block | undefined {
    const found = this.start.get(id);
    return found && blockHash(found) === hash ? found : this.past?.version(id, hash);
  }

  /** Whose change an op was merged with, for its line: another AI's, the person's, its own earlier one, or this call's. */
  private whose(id: string, hash: string): string {
    const found = this.start.get(id);
    if (found && blockHash(found) === hash) return 'your other op on it in this call';
    const since = this.past?.changedSince(id, hash);
    if (!since) return 'a change made since you read it';
    return `${since.names.length > 1 ? 'the changes' : 'the change'} by ${names(since.names)} (${since.when})`;
  }

  /** Who deleted a block, and when, as words for a reply; undefined when it was never here. */
  private deletion(id: string): string | undefined {
    if (this.deletedHere.has(id)) return 'an earlier op in this call';
    const gone = this.past?.deleted(id);
    return gone && `${names(gone.names)} ${gone.when}`;
  }

  /** An op on a block that isn't in the section: deleted, by whom and when, or never here. */
  private missing(id: string, keep?: string): OpResult {
    const gone = this.deletion(id);
    if (!gone) return fail(`^${id}: no such block in this section`);
    const place = keep && this.placeAfter(id);
    const where = place && 'at' in place ? (place.at > 0 ? ` after ^${this.next[place.at - 1].id}` : ' at the top') : '';
    return fail(`^${id} was deleted by ${gone}${keep ? `. ${keep}${where}` : ''}.`);
  }

  /**
   * Where a block goes after `after`: right after it, or, when it was deleted, after the nearest
   * block before it that is still here, with a line that says so when someone else deleted it.
   */
  private placeAfter(after: string | null): { at: number; lines: string[] } | { fail: OpResult } {
    if (after === null) return { at: 0, lines: [] };
    let id: string | null = after;
    let by: string | undefined;
    for (const seen = new Set<string>(); id !== null && !seen.has(id); ) {
      seen.add(id);
      const index = this.indexOf(id);
      if (index >= 0) return { at: index + 1, lines: by ? [`  ^${after} was deleted by ${by}, so it went after ^${id}`] : [] };
      if (this.deletedHere.has(id)) {
        id = this.deletedHere.get(id)!;
        continue;
      }
      const gone: ReturnType<PatchPast['deleted']> = this.past?.deleted(id);
      if (!gone) break;
      by ??= `${names(gone.names)} ${gone.when}`;
      id = gone.after;
    }
    if (id === null) return { at: 0, lines: by ? [`  ^${after} was deleted by ${by}, so it went to the top`] : [] };
    return { fail: fail(`no block ^${after} to insert after`) };
  }

  /** The op's result is already in the block: someone made the same change. */
  private already(id: string, hash: string): OpResult {
    const since = this.past?.changedSince(id, hash);
    const who = since ? `: ${names(since.names)} made the same change ${since.when}` : '';
    return { ok: true, lines: [`✓ ^${id} already says that${who}`] };
  }

  /** Both changed the same part of a block: who changed it, when, what they changed, and the block now. */
  private clash(id: string, base: Block, current: Block, part: ClashPart, element?: string): OpResult {
    const found = this.start.get(id);
    if (found && blockHash(found) === blockHash(base)) {
      return { ok: false, clashed: true, lines: [`✗ ^${id}: two ops in this call change ${CLASHED[part].replace(/ too$/, '')}; put them in one op`] };
    }
    const since = this.past?.changedSince(id, blockHash(base));
    const who = since ? names(since.names) : 'someone';
    const what = describeChange(base, current);
    const changed = element ? `${element} in the drawing` : CLASHED[part];
    // When the change split the block, its other part shows too.
    const parts = (this.past?.addedWith(id, blockHash(base)) ?? []).flatMap((other) => this.next.filter((block) => block.id === other));
    const split = parts.length ? ['  and right after it, new in that change:', ...parts.flatMap(nowLines)] : [];
    return { ok: false, clashed: true, lines: [`✗ ^${id}: ${who} changed ${changed}${since ? ` ${since.when}` : ''}${what ? `: ${what}` : ''}`, ...nowLines(current), ...split] };
  }

  /** The version the agent read isn't kept any more, or never was, so its op can't be merged. */
  private stale(id: string, base: string, current: Block): OpResult {
    const since = this.past?.changedSince(id, base);
    if (!since) return fail(`^${id} isn't at @${base} in any version Quillipi keeps: redo your edit on the text now`, current);
    return fail(`^${id} changed since you read it, by ${names(since.names)} ${since.when}, and the version you read isn't kept any more: redo your edit on the text now`, current);
  }
}

function fail(line: string, block?: Block): OpResult {
  return { ok: false, lines: [`✗ ${line}`, ...(block ? nowLines(block) : [])] };
}

/** A block as an AI reads it, under "now:", so it can edit it again without reading the section. */
function nowLines(block: Block): string[] {
  return readBlockLines(block).map((line) => `  now: ${line}`);
}

/** Names as a list in a sentence: "ChatGPT", "ChatGPT and Karan", "Claude, ChatGPT and Karan". */
function names(list: readonly string[]): string {
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : (list[0] ?? 'someone');
}

/** Applies a replace op's fields to a block, or explains why they don't fit it. */
function editBlock(block: Block, op: Extract<PatchOp, { op: 'replace' }>): Block | string {
  let text = block.text;
  if (op.find !== undefined) {
    // Text is stored as the editor writes it, so `create_section` is kept as `create\_section`; an
    // agent that writes the plain form still finds it.
    const occurrences = (find: string) => (find ? block.text.split(find).length - 1 : 0);
    const find = occurrences(op.find) === 0 && occurrences(agentMarkdown(op.find)) > 0 ? agentMarkdown(op.find) : op.find;
    const count = occurrences(find);
    if (count !== 1) return `"${op.find}" appears ${count} times; it must appear exactly once`;
    text = block.text.replace(find, () => agentMarkdown(op.with ?? ''));
  } else if (op.text !== undefined) {
    text = agentMarkdown(op.text);
  }

  const type = op.type ?? block.type;
  if (op.type && !(isTextBlock(block) && TEXT_TYPES.includes(op.type))) return `can't turn a ${block.type} into a ${op.type}`;
  if (op.done !== undefined && type !== 'task') return 'only tasks can be ticked';
  if (op.rows && block.type !== 'table') return 'only tables have rows';
  if (op.language !== undefined && block.type !== 'code') return 'only code blocks have a language';
  const problem = checkText(type, text) ?? checkLines(op);
  if (problem) return problem;

  const attrs = { ...block.attrs };
  if (type === 'task') attrs.done = op.done ?? attrs.done ?? false;
  else delete attrs.done;
  if (op.rows) attrs.rows = agentRows(op.rows);
  if (op.language !== undefined) attrs.language = op.language || undefined;
  return inEditorForm(withAttrs({ id: block.id, type, text }, attrs));
}

function createBlock(op: Extract<PatchOp, { op: 'insert' }>, taken: Set<string>): { block: Block; notes: string[] } | string {
  const type = op.type ?? 'p';
  if (!INSERTABLE.includes(type)) return `can't insert a ${type}; images are added by people`;
  const text = agentMarkdown(op.text ?? '');
  const problem = checkText(type, text) ?? checkLines(op);
  if (problem) return problem;

  const id = newId(taken);
  taken.add(id);
  const block = createdBlock(op, type, id, text);
  return typeof block === 'string' ? block : { block: inEditorForm(block.block), notes: block.notes };
}

function createdBlock(op: Extract<PatchOp, { op: 'insert' }>, type: BlockType, id: string, text: string): { block: Block; notes: string[] } | string {
  if (type === 'task') return { block: { id, type, text, attrs: { done: op.done ?? false } }, notes: [] };
  if (type === 'table') return { block: { id, type, text: '', attrs: { rows: op.rows ? agentRows(op.rows) : [['', '']] } }, notes: [] };
  if (type === 'code') return { block: withAttrs({ id, type, text }, { language: op.language || undefined }), notes: [] };
  if (type === 'canvas') {
    const result = applyCanvasOps([], DEFAULT_ASPECT, op.canvas ?? {});
    if (!result.ok) return result.lines.join('; ');
    return { block: { id, type, text, attrs: { wrap: 'inline', width: 100, aspect: result.aspect, elements: result.elements } }, notes: result.lines };
  }
  return { block: { id, type, text: type === 'hr' ? '' : text }, notes: [] };
}

/**
 * A block in the form the editor writes it: inline Markdown through the editor's own rule, and
 * table cells trimmed, as the editor keeps them. Agents' edits are stored this way, so the first
 * time a person opens a section an agent wrote, the editor finds nothing to rewrite and no change
 * is credited to the person. Code, drawings and image captions are kept as they are, as the editor keeps them.
 */
export function inEditorForm(block: Block): Block {
  if (isTextBlock(block)) {
    const text = editorInline(block.text);
    return text === block.text ? block : { ...block, text };
  }
  const rows = block.type === 'table' ? block.attrs?.rows : undefined;
  if (!rows) return block;
  const tidy = rows.map((row) => row.map((cell) => editorInline(cell).trim()));
  return tidy.every((row, r) => row.every((cell, c) => cell === rows[r]![c])) ? block : { ...block, attrs: { ...block.attrs, rows: tidy } };
}

function agentRows(rows: string[][]): string[][] {
  return rows.map((row) => row.map(agentMarkdown));
}

/**
 * A line break as a section's file reads one: a section is read with every \r\n and every \r
 * taken as \n (markdown.ts), so a lone \r ends a line there too.
 */
const LINE_BREAK = /[\r\n]/;

function checkText(type: BlockType, text: string): string | undefined {
  // Since 0.8.1 a lone \r counts too: before, one could start a new block, such as a heading, inside a paragraph.
  if (type !== 'code' && LINE_BREAK.test(text)) return 'text blocks are one line; insert one block per paragraph';
  return undefined;
}

/**
 * Table cells and a code block's language are written on one line of the section's file, so a
 * line break in one would end the table, or the fence's first line, and turn what follows into
 * other blocks (since 0.8.1).
 */
function checkLines({ rows, language }: { rows?: string[][]; language?: string }): string | undefined {
  if (rows?.some((row) => row.some((cell) => LINE_BREAK.test(cell)))) return 'table cells are one line';
  if (language !== undefined && LINE_BREAK.test(language)) return "a code block's language is one line";
  return undefined;
}

function withAttrs(block: Block, attrs: Block['attrs'] & object): Block {
  const kept = Object.fromEntries(Object.entries(attrs).filter(([, value]) => value !== undefined));
  return Object.keys(kept).length ? { ...block, attrs: kept } : block;
}

/**
 * Why an agent's changes should wait for a person before being committed: deleting a long
 * block, or cutting one to under 60% of its length. Small edits never wait.
 */
export function reviewReasons(base: readonly Block[], work: readonly Block[], agentTouched: ReadonlySet<string>): string[] {
  const workById = byId(work);
  const reasons: string[] = [];
  for (const block of base) {
    if (!agentTouched.has(block.id)) continue;
    const before = plainText(block);
    if (before.length < 60) continue;
    const after = workById.get(block.id);
    if (!after) reasons.push(`deletes ^${block.id} (${wordCount(before)} words)`);
    else if (plainText(after).length < before.length * 0.6) {
      reasons.push(`cuts ^${block.id} from ${wordCount(before)} to ${wordCount(plainText(after))} words`);
    }
  }
  return reasons;
}
