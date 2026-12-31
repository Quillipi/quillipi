/**
 * Unsaved words kept on this device (since 0.7.2): the carbon copy a salesperson keeps in the
 * drawer while the line to head office is down. Before a save goes out, the open section's unsaved
 * state is written to the browser's local storage: the text Quillipi last confirmed, the page, and
 * the pins (core/after-save.ts). It goes once Quillipi has everything the page shows. If the page
 * goes first (a phone frees an app left in the background, a tab is closed offline, the battery
 * dies), the words are still on the device, and the section takes them back when it opens again:
 * merged into Quillipi's text like a change from elsewhere (`takeBack` in core), then saved.
 *
 * Each window keeps its own drafts, so two windows of one section never write over each other's.
 * A window takes back its own and those of windows that are gone. Each window holds a Web Lock
 * named by its ID for as long as it lives, so the locks held say which windows are still open; a
 * browser without Web Locks counts every other window as gone.
 *
 * And each person's are their own (since 0.14.0): on a computer several people use, words come back
 * only for whoever wrote them, by their GitHub number, never under the next person's name. A laptop's
 * one person has no number, nor has a draft from before 0.14.0, which comes back as it did then.
 */
import { type Block, type KeptDraft, plainText, sameContent } from '@inklog/core';

/** Drafts older than this go, read or not. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const PREFIX = 'inklog:draft:';
/** The stored form; a draft in another form, from a newer Quillipi, is left alone. */
const FORMAT = 1;
const WINDOW_KEY = 'inklog:window';
const LOCK_PREFIX = 'inklog:window:';

/** Where drafts are kept: the browser's local storage, or a stand-in in tests. */
export type Shelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/**
 * A draft as stored. The confirmed text is kept only where it differs from the page, since that is
 * usually a few blocks: `order` lists all its blocks, and those not in `base` read as the page's.
 */
interface Stored {
  format: number;
  at: number;
  draft: { order: string[]; base: Block[]; blocks: Block[]; pins: Block[] };
}

/** A draft to take back: where it is kept, and when it was written. */
export interface Found extends KeptDraft {
  key: string;
  at: number;
}

/** One window's drafts. */
export class Drafts {
  constructor(
    private readonly shelf: Shelf,
    /** This window's ID. */
    readonly window: string,
    /** The IDs of the other windows still open. */
    private readonly openWindows: () => Promise<ReadonlySet<string>>,
    private readonly now: () => number = Date.now,
  ) {}

  /** This window's draft of one section, by the person signed in. */
  of(notebook: string, section: string, person?: string): SectionDraft {
    return new SectionDraft(this.shelf, `${prefixOf(notebook, section)}${this.window}${person ? `:${person}` : ''}`, this.now);
  }

  /** The person's drafts of a section that this window takes back, oldest first: its own, and those of windows that are gone. */
  async toTakeBack(notebook: string, section: string, person?: string): Promise<Found[]> {
    const kept = draftsHere(this.shelf, prefixOf(notebook, section), person);
    const open = kept.some(({ window }) => window !== this.window) ? await this.openWindows() : new Set<string>();
    const found: Found[] = [];
    for (const { key, window } of kept) {
      if (window !== this.window && open.has(window)) continue;
      const draft = this.read(key);
      if (draft) found.push(draft);
    }
    return found.sort((a, b) => a.at - b.at);
  }

  /** Lets drafts go, such as other windows' once this window keeps their words. */
  forget(keys: readonly string[]): void {
    for (const key of keys) remove(this.shelf, key);
  }

  /** Drafts older than 30 days go, as the window starts. */
  tidy(): void {
    tidy(this.shelf, this.now());
  }

  private read(key: string): Found | undefined {
    const stored = parse(this.shelf, key);
    if (!stored || this.now() - stored.at > KEPT_MS) return undefined;
    const { order, base, blocks, pins } = stored.draft;
    const page = new Map([...blocks, ...base].map((block) => [block.id, block]));
    return { key, at: stored.at, base: order.flatMap((id) => page.get(id) ?? []), blocks, pins };
  }
}

/** One open section's draft in this window. */
export class SectionDraft {
  /** The draft last written, without its time: written again only when it changed. Null once it is gone. */
  private written?: string | null;

  constructor(
    private readonly shelf: Shelf,
    readonly key: string,
    private readonly now: () => number,
  ) {}

  /** Keeps the page's unsaved words; when the device has no room or no storage for them, they stay only in the page, as before 0.7.2. */
  keep({ base, blocks, pins }: KeptDraft): void {
    const shown = new Map(blocks.map((block) => [block.id, block]));
    const differing = base.filter((block) => {
      const now = shown.get(block.id);
      return !now || !sameContent(now, block);
    });
    const draft = JSON.stringify({ order: base.map((block) => block.id), base: differing, blocks, pins });
    if (draft === this.written) return;
    // The draft is already JSON, so the stored form is put around it rather than made again.
    const text = `{"format":${FORMAT},"at":${this.now()},"draft":${draft}}`;
    if (!put(this.shelf, this.key, text)) {
      // Full: drafts too old to keep make room, then one more try.
      tidy(this.shelf, this.now());
      if (!put(this.shelf, this.key, text)) return;
    }
    this.written = draft;
  }

  /** Quillipi has everything the page shows: the draft goes. */
  drop(): void {
    if (this.written === null) return;
    remove(this.shelf, this.key);
    this.written = null;
  }
}

/**
 * The words on this device that a notebook never got from the person, section by section, as plain
 * text: for someone whose access ended while they wrote (since 0.9.1), to copy before they go. Every
 * window's.
 */
export function unsavedWords(shelf: Shelf, notebook: string, person?: string): { section: string; text: string }[] {
  const found = new Map<string, string[]>();
  for (const { key, section } of draftsHere(shelf, prefixOf(notebook), person)) {
    const stored = parse(shelf, key);
    if (!stored) continue;
    const { order, base, blocks } = stored.draft;
    const confirmed = new Map(base.map((block) => [block.id, block]));
    const kept = new Set(order);
    // Blocks the page has that Quillipi doesn't: new ones, and those whose confirmed text differs.
    const words = blocks.filter((block) => !kept.has(block.id) || (confirmed.has(block.id) && !sameContent(confirmed.get(block.id)!, block))).map(plainText).filter((text) => text.trim());
    if (words.length) found.set(section, [...(found.get(section) ?? []), ...words]);
  }
  return [...found].map(([section, texts]) => ({ section, text: texts.join('\n\n') }));
}

/**
 * A moved notebook's drafts, kept under the address it was opened at, go under its new address
 * (since 0.9.1), as the app follows it there, so they come back where it opens. Where a window
 * kept one of the same section under both, the newer stays.
 */
export function moveDrafts(shelf: Shelf, from: string, to: string): void {
  if (from === to) return;
  const prefix = prefixOf(from);
  for (const key of draftKeys(shelf)) {
    if (!key.startsWith(prefix)) continue;
    const target = prefixOf(to) + key.slice(prefix.length);
    // A newer Quillipi's draft, on either side, is left as it is.
    const moving = parse(shelf, key);
    if (!moving) continue;
    const there = parse(shelf, target);
    if (!there && read(shelf, target) !== null) continue;
    if (!there || moving.at > there.at) {
      try {
        shelf.setItem(target, read(shelf, key) ?? '');
      } catch {
        // full, or turned off: it stays where it was
        continue;
      }
    }
    remove(shelf, key);
  }
}

function read(shelf: Shelf, key: string): string | null {
  try {
    return shelf.getItem(key);
  } catch {
    return null;
  }
}

/** Drafts older than KEPT_MS go. */
function tidy(shelf: Shelf, now: number): void {
  for (const key of draftKeys(shelf)) {
    const stored = parse(shelf, key);
    if (stored && now - stored.at > KEPT_MS) remove(shelf, key);
  }
}

/** Every draft's key, all read before any is removed. */
function draftKeys(shelf: Shelf): string[] {
  const keys: string[] = [];
  try {
    for (let index = 0; index < shelf.length; index++) {
      const key = shelf.key(index);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
  } catch {
    // Storage turned off: no drafts.
  }
  return keys;
}

/** How a notebook's, or a section's, drafts' keys begin; its window comes next, then whose it is. IDs are encoded, so `:` only ever separates. */
function prefixOf(notebook: string, section?: string): string {
  return `${PREFIX}${encodeURIComponent(notebook)}:${section === undefined ? '' : `${encodeURIComponent(section)}:`}`;
}

/** The drafts whose keys begin so, by the person or of nobody's name, each with its section and window. */
function draftsHere(shelf: Shelf, prefix: string, person?: string): { key: string; section: string; window: string }[] {
  return draftKeys(shelf).flatMap((key) => {
    if (!key.startsWith(prefix)) return [];
    const [, section = '', window = '', whose] = key.slice(PREFIX.length).split(':');
    return whose === undefined || whose === person ? [{ key, section: decodeURIComponent(section), window }] : [];
  });
}

/** A stored draft, or nothing for one this version can't read; one that can't be read at all goes. */
function parse(shelf: Shelf, key: string): Stored | undefined {
  let stored: Stored;
  try {
    const text = shelf.getItem(key);
    if (text === null) return undefined;
    stored = JSON.parse(text) as Stored;
  } catch {
    remove(shelf, key);
    return undefined;
  }
  if (stored?.format !== FORMAT) return undefined;
  const { draft } = stored;
  const valid = typeof stored.at === 'number' && Array.isArray(draft?.order) && draft.order.every((id) => typeof id === 'string') && [draft.base, draft.blocks, draft.pins].every(isBlockList);
  if (!valid) remove(shelf, key);
  return valid ? stored : undefined;
}

function isBlockList(value: unknown): value is Block[] {
  return Array.isArray(value) && value.every((block) => block && typeof block === 'object' && typeof block.id === 'string' && typeof block.type === 'string' && typeof block.text === 'string');
}

function put(shelf: Shelf, key: string, text: string): boolean {
  try {
    shelf.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

function remove(shelf: Shelf, key: string): void {
  try {
    shelf.removeItem(key);
  } catch {
    // Storage turned off: nothing was kept.
  }
}

// ---------------------------------------------------------------------------
// This window

/** This window's drafts, once it holds its ID; none where the browser keeps no storage (or in tests). */
export const drafts: Promise<Drafts | undefined> = typeof window === 'undefined' ? Promise.resolve(undefined) : startDrafts();

async function startDrafts(): Promise<Drafts | undefined> {
  try {
    const found = new Drafts(window.localStorage, await claimWindow(), openWindows);
    found.tidy();
    return found;
  } catch {
    return undefined;
  }
}

/**
 * This window's ID, kept in session storage so a page that loads again in the same window keeps it,
 * and its lock, held as long as the page lives. A duplicated tab copies session storage, so when
 * that ID's lock is already held, this window takes a new one.
 */
async function claimWindow(): Promise<string> {
  let id = sessionValue() ?? newWindowId();
  const locks = navigator.locks as LockManager | undefined;
  try {
    if (locks) while (!(await hold(locks, LOCK_PREFIX + id))) id = newWindowId();
  } catch {
    // Locks refused: other windows count as gone, as in a browser without them.
  }
  try {
    sessionStorage.setItem(WINDOW_KEY, id);
  } catch {
    // Without session storage the window gets a new ID when the page loads again; its old drafts are then another window's, gone, and taken back all the same.
  }
  return id;
}

/** Takes a lock for as long as the page lives; false when another page holds it. */
function hold(locks: LockManager, name: string): Promise<boolean> {
  return new Promise((resolve) => {
    void locks.request(name, { ifAvailable: true }, (lock) => {
      resolve(lock !== null);
      return lock ? new Promise<void>(() => {}) : undefined;
    });
  });
}

async function openWindows(): Promise<ReadonlySet<string>> {
  const locks = navigator.locks as LockManager | undefined;
  const held = (await locks?.query().catch(() => undefined))?.held ?? [];
  return new Set(held.flatMap((lock) => (lock.name?.startsWith(LOCK_PREFIX) ? [lock.name.slice(LOCK_PREFIX.length)] : [])));
}

function sessionValue(): string | undefined {
  try {
    return sessionStorage.getItem(WINDOW_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function newWindowId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
