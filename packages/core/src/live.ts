/**
 * Live together like Word (since 0.12.0, step T5a of Design: Teams, TD11): who has a notebook open
 * and where, each person's text cursor, and their words as they type them. The room passes these
 * on between open pages and stores none of them; saves still bring every word into the notebook,
 * as before. Kept pure, so the room (apps/cloud/src/presence.ts) and the editor
 * (apps/web/src/editor/sync.ts) share one set of rules, tested without either.
 *
 * Live words are the gap between saves: a page saves a second after typing stops, so without them
 * others see someone's words arrive in bursts at each pause. While someone else is in the section,
 * a typing page also sends its unsaved blocks, at most every LIVE_EVERY_MS. Other pages show them
 * over their own text, but only over blocks they aren't changing themselves, and never save them:
 * `showLive` puts them in, and `ownOf` takes them out again, so a page's saves and the words it
 * keeps on the device are only ever its own person's.
 *
 * On a drawing (since 0.12.1) each person's pointer shows, and while someone has it open in the
 * drawing editor, its shapes as they are there, as live words that no save has until they press Done.
 */
import { type Block, TEXT_TYPES, byId, sameContent } from './blocks.js';
import { canvasElements } from './canvas.js';

/**
 * At most this often a typing page sends its words while someone else is in the section (Karan's
 * choice since 0.12.1; before, every 150 ms). Shorter than the pause before a save, so the words are
 * always there before the save that brings them.
 */
export const LIVE_EVERY_MS = 300;
/** And this often its cursor moving without any typing, and its pointer over a drawing, so both glide. */
export const CARET_EVERY_MS = 150;
/** A paragraph someone types in waits for everyone else until this long after their last key (TD11). */
export const WAIT_MS = 3000;
/**
 * Live words show this long after the last that came from that page, at most: its save brings
 * them in long before, so words still unsaved by then (the page went offline, or may no longer
 * save) don't stay on everyone else's page.
 */
export const LIVE_KEPT_MS = 5000;
/** The most blocks one message of live words carries, and its size at most: a page types in one or two. */
export const MAX_LIVE_BLOCKS = 20;
export const MAX_LIVE_BYTES = 64 * 1024;
/**
 * Home's tiles show who has a notebook open, kept by the library for this long after the room last
 * said so (since 0.12.0). Each open page says where it is every HERE_EVERY_MS, and the room renews
 * the library's note when less than HERE_RENEW_MS of it is left, so if a room stops without saying
 * goodbye, as when Quillipi is updated, nobody's face stays on Home longer than HERE_KEPT_MS.
 */
export const HERE_KEPT_MS = 15 * 60_000;
export const HERE_RENEW_MS = 5 * 60_000;
export const HERE_EVERY_MS = 5 * 60_000;

/**
 * A colour for each person (since 0.12.0), for their text cursor, their selection and the outline
 * of a paragraph they type in. None is Quillipi's violet, which means you, or the AIs' orange, and
 * each holds white text at WCAG AA contrast (5:1 or more). Neighbours in the list are far apart, since
 * a person whose colour is taken in a notebook gets the next one.
 */
export const PEOPLE_COLOURS = ['#0f766e', '#be185d', '#1d4ed8', '#4d7c0f', '#475569', '#a21caf', '#15803d', '#0369a1'] as const;

/** A place in a section's text: a block by its ID, and how far into it, as the editor counts. */
export interface Spot {
  block: string;
  /** From the block's start: 0 is just before it, and 1 is where a paragraph's text starts. */
  offset: number;
}

/**
 * A person's text cursor: where their selection starts (`anchor`) and where it ends, where the
 * cursor blinks (`head`). Both are the same spot when nothing is selected.
 */
export interface Caret {
  anchor: Spot;
  head: Spot;
}

/** Someone with a notebook open, as the others there see them: never their email. */
export interface HerePerson {
  /** Their GitHub number, where the host knows it. */
  id?: string;
  name: string;
  login?: string;
}

/** One page with a notebook open (since 0.12.0): whose it is, where it is, and how it shows. */
export interface HereEntry {
  /**
   * The room's name for this page, which its cursor and live words come with: its person and its
   * window, so it stays the same through a reconnection or a reload of the page.
   */
  id: string;
  person: HerePerson;
  /** Their colour here: an index into PEOPLE_COLOURS. */
  colour: number;
  /** The section the page has open; none on the overview or a page of settings. */
  section?: string;
  /** Whether the page is in front of them now. One in the background still keeps its place. */
  active: boolean;
  /** They may only view the notebook, so they never make a paragraph wait or send words. */
  viewer?: true;
}

/** The people on Home's tile of a notebook (since 0.12.0): who has it open, and until when the room's word for it holds. */
export interface NotebookHere {
  people: HerePerson[];
  until: number;
}

/**
 * Where a page is now: sent when it opens a section or leaves it, when it comes to the front or
 * goes behind, and every HERE_EVERY_MS while it stays. `window` is the browser window's own ID,
 * which it keeps when it reconnects or loads again, so the page stays the same page for the others,
 * and someone following it goes on following it.
 */
export interface HereMessage {
  type: 'here';
  window?: string;
  section?: string;
  active: boolean;
}

/** The person's text cursor moved in the section their page has open; null when it left the page. */
export interface CaretMessage {
  type: 'caret';
  section: string;
  caret: Caret | null;
}

/** A place on a drawing, in the drawing's own board units (canvas.ts), so it is the same shape at every size the drawing shows at. */
export interface BoardPoint {
  x: number;
  y: number;
}

/** Where a person's pointer is on a drawing (since 0.12.1). */
export interface Pointing {
  /** The drawing. */
  block: string;
  /** None once the pointer has left it. */
  at: BoardPoint | null;
}

/** The person's pointer moved over a drawing in the section their page has open, or left it (since 0.12.1). */
export interface PointerMessage extends Pointing {
  type: 'pointer';
  section: string;
}

/** What a page's own person is typing now and hasn't saved yet: the blocks that differ from Quillipi's text as the page last had it. */
export interface LiveWords {
  /** Their changed and new blocks, in page order. */
  blocks: Block[];
  /** Where each new block is: the block before it on their page, or null at the top. */
  after?: Record<string, string | null>;
  /** Blocks of Quillipi's text they removed. */
  removed?: string[];
}

/** A page's live words, with the version of the section they started from and the person's cursor, or their pointer while they draw (since 0.12.1). */
export interface LiveMessage extends LiveWords {
  type: 'live';
  section: string;
  base: string;
  caret?: Caret;
  pointer?: Pointing;
}

export type LiveClientMessage = HereMessage | CaretMessage | PointerMessage | LiveMessage;

/** What the room passes on about who is where (since 0.12.0). `from` is the page it came from: a HereEntry's `id`. */
export type LiveServerMessage =
  /** Everyone with the notebook open, sent to every page whenever someone comes, goes or moves. */
  | { type: 'presence'; here: HereEntry[] }
  | { type: 'caret'; from: string; section: string; caret: Caret | null }
  /** The cursors already in a section, for a page that just opened it. */
  | { type: 'carets'; section: string; carets: { from: string; caret: Caret }[] }
  | ({ type: 'pointer'; from: string; section: string } & Pointing)
  | ({ type: 'live'; from: string; section: string; base: string; caret?: Caret; pointer?: Pointing } & LiveWords)
  /** Someone is typing in these blocks (the typing signal, passed on): they wait for everyone else until WAIT_MS after. */
  | { type: 'typing'; from: string; section: string; blocks: string[] };

// ---------------------------------------------------------------------------
// Colours

/** A person's own colour, from their GitHub number (or another key that stays theirs), the same everywhere. */
export function personColour(key: string): number {
  // FNV-1a: small and even enough for a handful of colours.
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % PEOPLE_COLOURS.length;
}

/**
 * Each person's colour in one notebook, given in the order they came: their own unless someone who
 * came earlier has it, then the next free one. With more people than colours, colours repeat.
 */
export function personColours(keys: readonly string[]): Map<string, number> {
  const colours = new Map<string, number>();
  const taken = new Set<number>();
  for (const key of keys) {
    if (colours.has(key)) continue;
    let colour = personColour(key);
    for (let step = 0; step < PEOPLE_COLOURS.length && taken.has(colour); step++) colour = (colour + 1) % PEOPLE_COLOURS.length;
    colours.set(key, colour);
    taken.add(colour);
  }
  return colours;
}

/** A person's key for colours and for telling people apart: their GitHub number, or their name where there is none. */
export function personKey(person: HerePerson): string {
  return person.id ?? `name:${person.name}`;
}

// ---------------------------------------------------------------------------
// Live words

/**
 * A page's live words: its own person's blocks that differ from `synced`, Quillipi's text as the page
 * last had it, with where each new one goes, and what they removed. Blocks the person touched last
 * (`touched`) go first when there are more than MAX_LIVE_BLOCKS; the rest wait for the save. None
 * at all says the page has nothing unsaved, so the others drop what it sent before.
 */
export function liveWordsOf(own: readonly Block[], synced: readonly Block[], touched: ReadonlySet<string> = new Set()): LiveWords {
  const before = byId(synced);
  const ids = new Set(own.map((block) => block.id));
  const changed: { block: Block; at: number }[] = [];
  const after: Record<string, string | null> = {};
  own.forEach((block, at) => {
    const was = before.get(block.id);
    if (was && sameContent(was, block)) return;
    changed.push({ block, at });
    if (!was) after[block.id] = at > 0 ? own[at - 1]!.id : null;
  });
  // The ones being typed in first, then the others, each kept in page order.
  const sent = changed.length <= MAX_LIVE_BLOCKS ? changed : [...changed.filter((entry) => touched.has(entry.block.id)), ...changed.filter((entry) => !touched.has(entry.block.id))].slice(0, MAX_LIVE_BLOCKS).sort((a, b) => a.at - b.at);
  const blocks = sent.map((entry) => entry.block);
  const kept = new Set(blocks.map((block) => block.id));
  const where = Object.fromEntries(Object.entries(after).filter(([id]) => kept.has(id)));
  const removed = synced.filter((block) => !ids.has(block.id)).map((block) => block.id);
  return { blocks, ...(Object.keys(where).length ? { after: where } : {}), ...(removed.length ? { removed } : {}) };
}

/**
 * Whether live words hold anything `synced`, Quillipi's text, lacks (since 0.12.1). Words that come
 * after the save that brought them in hold nothing new, and shown all the same they would keep their
 * paragraph waiting for a save that has already come.
 */
export function hasNews(words: LiveWords, synced: readonly Block[]): boolean {
  const quillipi = byId(synced);
  return words.blocks.some((block) => !isSettled(block, quillipi)) || (words.removed ?? []).some((id) => quillipi.has(id));
}

/** Quillipi's text already has this block just as it is here. */
function isSettled(block: Block, quillipi: ReadonlyMap<string, Block>): boolean {
  const was = quillipi.get(block.id);
  return was !== undefined && sameContent(was, block);
}

/** What a page shows: its person's own blocks, with others' live words over those they aren't changing themselves. */
export interface ShownLive {
  blocks: Block[];
  /** The blocks shown from someone's live words, with whose: the key they have in `lives`. */
  from: Map<string, string>;
  /**
   * Blocks of the person's own that someone removed as they type, out of sight until that person's
   * save comes, each with the block before it on the person's page (null at the top), so it goes
   * back where it was. In page order.
   */
  hidden: Map<string, string | null>;
}

/**
 * Others' live words shown over `own`, the page's own person's text, which started from `synced`.
 * A block the person changed or added themselves stays theirs: there both are typing, and their
 * saves merge as always. A new block goes after the one before it on the typist's page, or waits for
 * their save when that block isn't here. Where two others type in one block, the first stays.
 */
export function showLive(own: readonly Block[], synced: readonly Block[], lives: ReadonlyMap<string, LiveWords>): ShownLive {
  const quillipi = byId(synced);
  const mine = byId(own);
  // Theirs: a block the person changed, or added, since Quillipi's text.
  const changing = (id: string) => {
    const block = mine.get(id);
    const was = quillipi.get(id);
    return block !== undefined && (was === undefined || !sameContent(block, was));
  };
  let blocks = [...own];
  const from = new Map<string, string>();
  const gone = new Set<string>();
  for (const [key, live] of lives) {
    for (const id of live.removed ?? []) {
      if (!quillipi.has(id) || changing(id) || from.has(id) || gone.has(id) || !mine.has(id)) continue;
      blocks = blocks.filter((block) => block.id !== id);
      gone.add(id);
    }
    for (const block of live.blocks) {
      if (changing(block.id) || from.has(block.id) || gone.has(block.id) || isSettled(block, quillipi)) continue;
      const at = blocks.findIndex((candidate) => candidate.id === block.id);
      if (at >= 0) {
        blocks[at] = block;
        from.set(block.id, key);
        continue;
      }
      // A block of Quillipi's text that isn't on this page: the person removed it, and that stands.
      if (quillipi.has(block.id) || mine.has(block.id)) continue;
      const after = live.after?.[block.id];
      if (after === undefined) continue;
      const before = after === null ? -1 : blocks.findIndex((candidate) => candidate.id === after);
      if (after !== null && before < 0) continue;
      blocks.splice(before + 1, 0, block);
      from.set(block.id, key);
    }
  }
  const hidden = new Map<string, string | null>();
  own.forEach((block, at) => {
    if (gone.has(block.id)) hidden.set(block.id, at > 0 ? own[at - 1]!.id : null);
  });
  return { blocks, from, hidden };
}

/**
 * The page's own person's text, from what the page shows now, `shown` (what `showLive` gave, then any
 * edits of their own, which never touch others' live words), with those live words taken out
 * again: a block shown from someone's live words is Quillipi's, as the person had it, and a new one
 * of theirs isn't the person's at all; a block someone hid comes back where it was in Quillipi's text.
 * `synced` must be the text `showLive` was given.
 */
export function ownOf(shown: readonly Block[], live: Pick<ShownLive, 'from' | 'hidden'>, synced: readonly Block[]): Block[] {
  if (!live.from.size && !live.hidden.size) return [...shown];
  const quillipi = byId(synced);
  const own: Block[] = [];
  for (const block of shown) {
    if (!live.from.has(block.id)) own.push(block);
    else {
      const was = quillipi.get(block.id);
      if (was) own.push(was);
    }
  }
  for (const [id, before] of live.hidden) {
    const block = quillipi.get(id);
    if (!block || own.some((candidate) => candidate.id === id)) continue;
    own.splice(placeAfter(own, before, id, synced), 0, block);
  }
  return own;
}

/**
 * Where a hidden block goes back: after the block it followed on the person's page, if it is still
 * there; else after the nearest block before it in Quillipi's text that is; else at the top.
 */
function placeAfter(own: readonly Block[], before: string | null, id: string, synced: readonly Block[]): number {
  if (before === null) return 0;
  const at = own.findIndex((candidate) => candidate.id === before);
  if (at >= 0) return at + 1;
  for (let i = synced.findIndex((candidate) => candidate.id === id) - 1; i >= 0; i--) {
    const found = own.findIndex((candidate) => candidate.id === synced[i]!.id);
    if (found >= 0) return found + 1;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Reading what a page sends

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const WINDOW = /^[A-Za-z0-9_-]{4,40}$/;
const MAX_SECTION = 200;
const MAX_OFFSET = 10_000_000;
/** Far taller than any drawing (a board is 420 wide, and 1,200 high at most). */
const MAX_BOARD = 10_000;

/**
 * A message about who is where, from a page, checked: its kind and every field, with what it may
 * carry capped. Undefined for anything else, which the room then ignores; a save or the typing
 * signal isn't one of these.
 */
export function readLiveMessage(value: unknown): LiveClientMessage | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const message = value as Record<string, unknown>;
  switch (message.type) {
    case 'here': {
      if (typeof message.active !== 'boolean') return undefined;
      if (message.window !== undefined && (typeof message.window !== 'string' || !WINDOW.test(message.window))) return undefined;
      const window = message.window === undefined ? {} : { window: message.window };
      if (message.section === undefined || message.section === null) return { type: 'here', ...window, active: message.active };
      return isSection(message.section) ? { type: 'here', ...window, section: message.section, active: message.active } : undefined;
    }
    case 'caret': {
      if (!isSection(message.section)) return undefined;
      if (message.caret === null) return { type: 'caret', section: message.section, caret: null };
      const caret = readCaret(message.caret);
      return caret ? { type: 'caret', section: message.section, caret } : undefined;
    }
    case 'pointer': {
      const pointing = isSection(message.section) ? readPointing(message) : undefined;
      return pointing ? { type: 'pointer', section: message.section as string, ...pointing } : undefined;
    }
    case 'live': {
      if (!isSection(message.section) || typeof message.base !== 'string' || message.base.length > MAX_SECTION) return undefined;
      const blocks = message.blocks;
      if (!Array.isArray(blocks) || blocks.length > MAX_LIVE_BLOCKS || !blocks.every(isBlock)) return undefined;
      if (JSON.stringify(blocks).length > MAX_LIVE_BYTES) return undefined;
      const words: LiveMessage = { type: 'live', section: message.section, base: message.base, blocks: blocks.map(plainBlock) };
      if (message.after !== undefined) {
        if (!message.after || typeof message.after !== 'object' || Array.isArray(message.after)) return undefined;
        const entries = Object.entries(message.after as Record<string, unknown>);
        if (entries.length > MAX_LIVE_BLOCKS || !entries.every(([id, before]) => ID.test(id) && (before === null || (typeof before === 'string' && ID.test(before))))) return undefined;
        if (entries.length) words.after = Object.fromEntries(entries) as Record<string, string | null>;
      }
      if (message.removed !== undefined) {
        if (!Array.isArray(message.removed) || message.removed.length > 500 || !message.removed.every((id) => typeof id === 'string' && ID.test(id))) return undefined;
        if (message.removed.length) words.removed = message.removed as string[];
      }
      if (message.caret !== undefined) {
        const caret = readCaret(message.caret);
        if (!caret) return undefined;
        words.caret = caret;
      }
      if (message.pointer !== undefined) {
        const pointer = readPointing(message.pointer);
        if (!pointer) return undefined;
        words.pointer = pointer;
      }
      return words;
    }
    default:
      return undefined;
  }
}

function isSection(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_SECTION;
}

function readCaret(value: unknown): Caret | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { anchor, head } = value as Record<string, unknown>;
  const a = readSpot(anchor);
  const h = readSpot(head);
  return a && h ? { anchor: a, head: h } : undefined;
}

function readPointing(value: unknown): Pointing | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { block, at } = value as Record<string, unknown>;
  if (typeof block !== 'string' || !ID.test(block)) return undefined;
  if (at === null) return { block, at };
  if (!at || typeof at !== 'object') return undefined;
  const { x, y } = at as Record<string, unknown>;
  const onBoard = (place: unknown): place is number => typeof place === 'number' && place >= 0 && place <= MAX_BOARD;
  return onBoard(x) && onBoard(y) ? { block, at: { x, y } } : undefined;
}

function readSpot(value: unknown): Spot | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { block, offset } = value as Record<string, unknown>;
  if (typeof block !== 'string' || !ID.test(block) || typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) return undefined;
  return { block, offset };
}

const BLOCK_TYPES: ReadonlySet<string> = new Set([...TEXT_TYPES, 'code', 'hr', 'table', 'image', 'canvas']);

/**
 * A block as an editor could have made it: a known type, and each of its attributes of the right
 * kind, so a page that shows it can't be broken by what another page sent.
 */
function isBlock(value: unknown): value is Block {
  if (!value || typeof value !== 'object') return false;
  const block = value as Record<string, unknown>;
  if (typeof block.id !== 'string' || !ID.test(block.id) || typeof block.type !== 'string' || !BLOCK_TYPES.has(block.type) || typeof block.text !== 'string') return false;
  if (block.attrs === undefined) return true;
  if (!block.attrs || typeof block.attrs !== 'object' || Array.isArray(block.attrs)) return false;
  const attrs = block.attrs as Record<string, unknown>;
  const is = (name: string, check: (field: unknown) => boolean) => attrs[name] === undefined || check(attrs[name]);
  return (
    is('done', (field) => typeof field === 'boolean') &&
    is('language', (field) => typeof field === 'string') &&
    is('kind', (field) => typeof field === 'string') &&
    is('rows', (field) => Array.isArray(field) && field.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === 'string'))) &&
    is('src', (field) => typeof field === 'string') &&
    is('wrap', (field) => field === 'left' || field === 'right' || field === 'inline') &&
    is('width', (field) => typeof field === 'number' && Number.isFinite(field)) &&
    is('aspect', (field) => typeof field === 'number' && Number.isFinite(field)) &&
    is('elements', (field) => Array.isArray(field) && field.every((element) => element !== null && typeof element === 'object'))
  );
}

/** Only a block's own fields, so nothing else a page sent is passed on, and a drawing's elements as a file's are read (canvas.ts). */
function plainBlock(block: Block): Block {
  if (!block.attrs) return { id: block.id, type: block.type, text: block.text };
  const attrs = block.attrs.elements === undefined ? block.attrs : { ...block.attrs, elements: canvasElements(block.attrs.elements) };
  return { id: block.id, type: block.type, text: block.text, attrs };
}
