/**
 * Blocks as somebody else's page sent them, checked before anything keeps, shows or passes them on.
 * A page may be an old one, a broken one or a program made to look like one, and what it sends
 * reaches everyone in the notebook: a table whose cells weren't words could once be saved, and then
 * nobody could read, save or commit there until its room slept, when the words written since were
 * gone (found in the security review before 0.14.0). Live words have been checked since 0.12.0
 * (live.ts); since 0.14.0 every save is checked the same way.
 *
 * Like a post room that opens every parcel before it goes upstairs: what is only untidy is tidied,
 * and what isn't a letter at all goes back.
 */
import { type Block, type BlockAttrs, type BlockType, TEXT_TYPES } from './blocks.js';
import { canvasElements } from './canvas.js';
import { isBlockId } from './ids.js';

const BLOCK_TYPES: ReadonlySet<string> = new Set([...TEXT_TYPES, 'code', 'hr', 'table', 'image', 'canvas']);
/** A language or an alert's kind is one short word: it shares a line of the section's file with other things. */
const MAX_WORD = 40;

/**
 * The blocks of a save, or undefined when any of them isn't one a section's file could hold: an ID
 * that wouldn't be read back as one, a type Quillipi doesn't have, an attribute of the wrong kind.
 * A block may come without an ID, as `''`, and is given one. Line breaks, which only code can hold,
 * become spaces, and nothing but a block's own fields is kept.
 */
export function readBlocks(value: unknown): Block[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const blocks = value.map((each) => readBlock(each, (id) => id === '' || isBlockId(id)));
  return blocks.every((block) => block !== undefined) ? blocks : undefined;
}

/** One block as readBlocks reads it, with `known` saying which IDs may stand; undefined for anything else. */
export function readBlock(value: unknown, known: (id: string) => boolean): Block | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { id, type, text, attrs } = value as Record<string, unknown>;
  if (typeof id !== 'string' || !known(id) || typeof type !== 'string' || !BLOCK_TYPES.has(type) || typeof text !== 'string') return undefined;
  const block: Block = { id, type: type as BlockType, text: type === 'code' ? text.replace(/\r\n?/g, '\n') : oneLine(text) };
  if (attrs === undefined || attrs === null) return block;
  if (typeof attrs !== 'object' || Array.isArray(attrs)) return undefined;
  const read = readAttrs(attrs as Record<string, unknown>);
  if (!read) return undefined;
  return Object.keys(read).length ? { ...block, attrs: read } : block;
}

/** How each attribute is read: what it may be, or `undefined` when it is of another kind, which spoils the block. */
const READ: { [name in keyof Required<BlockAttrs>]: (field: unknown) => BlockAttrs[name] } = {
  done: (field) => (typeof field === 'boolean' ? field : undefined),
  language: (field) => (typeof field === 'string' ? word(field) : undefined),
  // As a file's is read back: plain capitals, and an ordinary note has none.
  kind: (field) => (typeof field === 'string' ? word(field).replace(/\W/g, '').toUpperCase().replace(/^NOTE$/, '') : undefined),
  rows: (field) => (Array.isArray(field) && field.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === 'string')) ? (field as string[][]).map((row) => row.map(oneLine)) : undefined),
  src: (field) => (typeof field === 'string' ? field.replace(/[\u0000-\u001f\u007f]+/g, '') : undefined),
  wrap: (field) => (field === 'left' || field === 'right' || field === 'inline' ? field : undefined),
  width: number,
  aspect: number,
  // A drawing's elements are read as a file's are: any that isn't one is left out (canvas.ts).
  elements: (field) => (Array.isArray(field) ? canvasElements(field) : undefined),
};

function readAttrs(attrs: Record<string, unknown>): BlockAttrs | undefined {
  const read: Record<string, unknown> = {};
  for (const [name, reader] of Object.entries(READ)) {
    const field = Object.hasOwn(attrs, name) ? attrs[name] : undefined;
    // An attribute that isn't set may come as null, as an editor's own nodes have it.
    if (field === undefined || field === null) continue;
    const value = reader(field);
    if (value === undefined) return undefined;
    if (value !== '' || name === 'src') read[name] = value;
  }
  return read as BlockAttrs;
}

function number(field: unknown): number | undefined {
  return typeof field === 'number' && Number.isFinite(field) ? field : undefined;
}

/** The first word, without the backticks that would end the code block it opens. */
function word(text: string): string {
  return (text.trim().split(/\s+/)[0] ?? '').replace(/`/g, '').slice(0, MAX_WORD);
}

function oneLine(text: string): string {
  return /[\r\n]/.test(text) ? text.replace(/\r\n?|\n/g, ' ') : text;
}
