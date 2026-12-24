import {
  type Block,
  CARET_EVERY_MS,
  type CanvasElement,
  LIVE_EVERY_MS,
  LIVE_KEPT_MS,
  type LiveWords,
  type Pointing,
  type SectionData,
  type ShownLive,
  TYPING_SIGNAL_MS,
  WAIT_MS,
  afterSave,
  hasNews,
  liveWordsOf,
  ownOf,
  rebase,
  sameBlocks,
  sameContent,
  showLive,
} from '@inklog/core';
import type { Editor } from '@tiptap/core';
import { Denied, type Live, api, untilAnswered } from '../api';
import { docToBlocks, showBlocks } from './convert';
import type { SectionDraft } from './drafts';
import { caretOf } from './presence';

/** How long after the last key the page's unsaved words are kept on this device (drafts.ts). */
const KEEP_DELAY_MS = 250;
/**
 * A save goes out this long after the last key, and at least this often while the person types on
 * without such a pause (since 0.12.1; before, 250 ms after the last key, which at an ordinary pace
 * was one save for every two or three keys, each a request and several rows of Cloudflare's daily
 * limits). Meanwhile the words are on the device, and on the page of anyone watching (core/live.ts).
 */
const SAVE_DELAY_MS = 1000;
const SAVE_EVERY_MS = 5000;

/** `denied`: Quillipi refused the words, since the person may only view the notebook now (0.10.0); they stay on the device. */
export type SaveState = 'saved' | 'saving' | 'offline' | 'denied';

/** How a drawing looks in the drawing editor. */
export interface DrawingLook {
  elements: CanvasElement[];
  aspect: number;
}

/** Every section open in an editor now, so the app can save them all before it reloads. */
const openSections = new Set<SectionSync>();
/** The sync of the section an editor shows, for its drawings (FigureView). */
const byEditor = new WeakMap<Editor, SectionSync>();

export function syncOf(editor: Editor): SectionSync | undefined {
  return byEditor.get(editor);
}

/** Saves every open section now. False if one couldn't be saved, such as while Quillipi can't be reached. */
export async function saveOpenSections(): Promise<boolean> {
  const saved = await Promise.all([...openSections].map((section) => section.settle()));
  return saved.every(Boolean);
}

export interface SectionSyncOptions {
  draft?: SectionDraft;
  pins?: ReadonlyMap<string, Block>;
  /** Whether the person may write here now (since 0.10.0); someone who may only view catches up by reading. */
  writes?: () => boolean;
  /** Whether someone else has this section in front of them (since 0.12.0): only then do words go out as they are typed. */
  watched?: () => boolean;
  /** Which blocks show someone else's live words now, by whose page: they wait for the person (presence.ts). */
  onLive?: (from: ReadonlyMap<string, string>) => void;
}

/**
 * Keeps one open section in step with Quillipi. Local edits are kept on this device at each pause and
 * saved shortly after typing stops, and while the person types, Quillipi is told which blocks, so AIs
 * leave them alone. Changes from elsewhere (AIs, other windows, other programs) are merged in, word by
 * word where both changed a block; where they can't be, the person's words stay and the block is
 * pinned, so Quillipi keeps the other change for them. core/after-save.ts holds the rules. Until
 * Quillipi has the words, they are also kept on this device (drafts.ts), so they outlive the page
 * (since 0.7.2).
 *
 * Since 0.12.0 (step T5a) the page also shows other people's words as they type them, over blocks
 * the person isn't changing (core/live.ts), and while someone else is in the section it sends the
 * person's own the same way, at most every LIVE_EVERY_MS. Others' live words are never the
 * person's: everything here that saves, keeps on the device or merges works on `own()`, the page
 * with them taken out again.
 *
 * A drawing changes in the drawing editor until Done puts it in the page. Meanwhile (since 0.12.1) the
 * others see its shapes as they are there, as live words that no save has, with the person's pointer,
 * at most every CARET_EVERY_MS so both glide.
 */
export class SectionSync {
  /** The last version Quillipi confirmed, and its blocks. */
  private synced: { version: string; blocks: Block[] };
  /** Blocks whose words the editor kept over a change it couldn't merge: the version each edit started from. */
  private pins: Map<string, Block>;
  /** When Quillipi was last told the person is typing in each block. */
  private signalled = new Map<string, number>();
  /** When the person last typed in each block (since 0.12.0): both typing in one block, neither waits. */
  private typedAt = new Map<string, number>();
  /** The blocks typed in since the last save, which go first in live words. */
  private touched = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  private keepTimer?: ReturnType<typeof setTimeout>;
  /** When the first edit that no save has taken yet was made. */
  private unsavedSince?: number;
  /** The save on its way to Quillipi, if one is. */
  private saving?: Promise<void>;
  /** This window's copy of the page's unsaved words, on the device. */
  private readonly draft?: SectionDraft;
  private readonly writes: () => boolean;
  private readonly watched: () => boolean;
  private readonly onLive?: (from: ReadonlyMap<string, string>) => void;
  /** Others' live words, by their page, with when each came. */
  private lives = new Map<string, { words: LiveWords; at: number }>();
  /** Which blocks the page shows from others' live words, and which it hides for them, and the text that was worked out from. */
  private shown: Pick<ShownLive, 'from' | 'hidden'> = { from: new Map(), hidden: new Map() };
  private shownSynced: Block[];
  /** Drawings the person has open in the drawing editor (one at a time), as they look there, with the block each started from. */
  private readonly drawing = new Map<string, { look: DrawingLook; from?: Block }>();
  private lastLive = 0;
  private liveTimer?: ReturnType<typeof setTimeout>;
  private liveDue = 0;
  /** What the others here haven't had yet: words, and where the person's pointer went. */
  private newWords = false;
  private newPointer?: Pointing;
  /** Live words went out since the page last had nothing unsaved, so the others need telling when that is so again. */
  private liveSent = false;
  private expiry?: ReturnType<typeof setInterval>;

  /**
   * `initial` is the section as Quillipi has it. The editor may show more: words taken back from
   * this device (core's `takeBack`), with their `pins`. Those are kept on the device again at once,
   * under this window, until Quillipi has them.
   */
  constructor(
    private readonly section: string,
    private readonly editor: Editor,
    initial: SectionData,
    private readonly live: Live,
    private readonly onState: (state: SaveState) => void,
    { draft, pins = new Map(), writes = () => true, watched = () => false, onLive }: SectionSyncOptions = {},
  ) {
    this.synced = { version: initial.version, blocks: initial.blocks };
    this.shownSynced = initial.blocks;
    this.pins = new Map(pins);
    this.draft = draft;
    this.writes = writes;
    this.watched = watched;
    this.onLive = onLive;
    openSections.add(this);
    byEditor.set(editor, this);
    this.keep();
  }

  /** The section closed: saves what is left, and it is no longer open. Words that can't be saved now stay on the device. */
  close(): void {
    openSections.delete(this);
    byEditor.delete(this.editor);
    clearTimeout(this.liveTimer);
    clearInterval(this.expiry);
    void this.save();
  }

  /** Call after every local edit. */
  edited(): void {
    const now = Date.now();
    this.unsavedSince ??= now;
    // Not saved until Quillipi has it, which is a second or more from now.
    if (openSections.has(this) && this.writes()) this.onState('saving');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), Math.min(SAVE_DELAY_MS, Math.max(0, this.unsavedSince + SAVE_EVERY_MS - now)));
    // On the device sooner, and whatever the save does: it may wait for a connection that stopped answering.
    clearTimeout(this.keepTimer);
    this.keepTimer = setTimeout(() => this.keep(), KEEP_DELAY_MS);
    this.newWords = true;
    this.liveSoon();
  }

  /** The person is typing in these blocks: Quillipi hears it at most every TYPING_SIGNAL_MS for each. */
  typing(blocks: readonly string[]): void {
    const now = Date.now();
    for (const id of blocks) {
      this.typedAt.set(id, now);
      this.touched.add(id);
    }
    const due = blocks.filter((id) => now - (this.signalled.get(id) ?? 0) >= TYPING_SIGNAL_MS);
    if (!due.length) return;
    for (const id of due) this.signalled.set(id, now);
    this.live.typing(this.section, due);
  }

  /**
   * The person has a drawing open in the drawing editor, where it looks like this now (since 0.12.1).
   * While it is open it is theirs: nobody else's shapes show in it, and it waits for no one.
   */
  draw(block: string, look: DrawingLook): void {
    const open = this.drawing.get(block);
    if (open) {
      open.look = look;
      this.newWords = true;
      return this.liveSoon(CARET_EVERY_MS);
    }
    // Just opened, it looks as on the page, so there is nothing to tell yet.
    const own = this.own();
    this.drawing.set(block, { look, from: this.synced.blocks.find((candidate) => candidate.id === block) });
    this.show(own);
  }

  /**
   * They closed it, with what they drew on the page by now if they pressed Done, and that is saved at
   * once. If someone else's version came in while they drew, their save names the drawing they started
   * from, so Quillipi keeps the other version for that person instead of writing over it.
   */
  drawn(block: string): void {
    const open = this.drawing.get(block);
    if (!open) return;
    this.drawing.delete(block);
    const own = this.own();
    if (!sameBlocks(own, this.synced.blocks)) {
      const mine = own.find((candidate) => candidate.id === block);
      const quillipi = this.synced.blocks.find((candidate) => candidate.id === block);
      if (mine && quillipi && open.from && !sameContent(mine, quillipi) && !sameContent(open.from, quillipi)) this.pins.set(block, open.from);
      return void this.save();
    }
    // Cancelled: it is as it was, for those who saw its shapes move too.
    this.show(own);
    this.newWords = this.liveSent;
    this.liveSoon(CARET_EVERY_MS);
  }

  /** The person's pointer moved over a drawing here, or left it (since 0.12.1). It goes out with the shapes it moves, or by itself. */
  point(pointing: Pointing): void {
    this.newPointer = pointing;
    this.liveSoon(CARET_EVERY_MS);
  }

  /** Saves now; while a save is on its way, waits for that one, which saves again if needed, with the words typed since on the device meanwhile. */
  save(): Promise<void> {
    clearTimeout(this.timer);
    if (this.saving) this.keep();
    this.saving ??= this.send().finally(() => (this.saving = undefined));
    return this.saving;
  }

  /**
   * After reconnecting, or coming back to the screen: saves at once, even with nothing unsaved. A
   * save names the version it is based on, so Quillipi answers with everything that changed since,
   * merged, on the same connection as all other news, so nothing older can arrive after it. A save
   * already on its way does the same.
   */
  catchUp(): Promise<void> {
    clearTimeout(this.timer);
    // Someone who may only view has nothing to save: they read the section again instead.
    if (!this.writes()) return this.refresh();
    this.saving ??= this.send(true).finally(() => (this.saving = undefined));
    return this.saving;
  }

  /** The section as Quillipi has it now, read again, for a page that can't save (since 0.10.0). */
  private async refresh(): Promise<void> {
    try {
      const latest = await untilAnswered((signal) => api.section(this.section, signal));
      if (!this.editor.isDestroyed) this.receive(latest.version, latest.blocks);
    } catch {
      // The page closed, or the section went; nothing to show.
    }
  }

  /** Saves until Quillipi has everything shown, and says whether it does. */
  async settle(): Promise<boolean> {
    // A few rounds, for words typed while a save was on its way.
    for (let round = 0; round < 3; round++) {
      await this.save();
      if (this.editor.isDestroyed || sameBlocks(this.own(), this.synced.blocks)) {
        clearTimeout(this.timer);
        return true;
      }
    }
    return false;
  }

  private async send(catchUp = false): Promise<void> {
    if (this.editor.isDestroyed) return;
    this.unsavedSince = undefined;
    // This save carries the words that waited to go out live: going after it, they would come as
    // news of a paragraph already saved, which would then wait for the others for seconds more.
    this.newWords = false;
    const blocks = this.own();
    const unsaved = !sameBlocks(blocks, this.synced.blocks);
    // Nothing differs from Quillipi's text, so no block's words need keeping, here or on the device.
    if (!unsaved) this.pins.clear();
    this.keep(blocks);
    if (!unsaved && !catchUp) {
      // Typed and then taken back: those who saw the words as they were typed hear there are none now.
      if (this.liveSent) this.sendLive();
      return this.onState('saved');
    }
    if (unsaved) this.onState('saving');

    const sent = { blocks, base: this.synced.blocks, pinned: [...this.pins.keys()] };
    this.touched.clear();
    try {
      const reply = await this.live.save(this.section, this.synced.version, blocks, [...this.pins.values()]);
      // Quillipi may have merged in changes this editor hadn't seen yet, or, after it restarted,
      // answered that it can't place this save. Either way the person's words are kept.
      const next = afterSave(sent, this.synced.blocks, reply, this.own(), this.pins);
      this.synced = next.synced;
      this.pins = next.pins;
      if (next.show || this.lives.size) this.show(next.show ?? this.own());
      this.onState('saved');
    } catch (error) {
      // The person may only view the notebook now: their words stay on the device, to copy, and
      // nothing tries again (since 0.10.0).
      if (error instanceof Denied) return this.onState('denied');
      // The connection dropped. When it comes back, the section catches up and saves again; until
      // then the words are on the device.
      this.onState('offline');
      return;
    }
    // What is shown differs from what Quillipi has (typed during the save, or merged after a stale
    // reply), so save again, based on the version Quillipi just sent.
    this.keep();
    if (!sameBlocks(this.own(), this.synced.blocks)) this.edited();
    else this.liveSent = false;
    // The save let the others' pages go back to Quillipi's text, which lacks an open drawing's shapes.
    if (this.drawing.size) {
      this.newWords = true;
      this.liveSoon(CARET_EVERY_MS);
    }
  }

  /**
   * The section as Quillipi has it now, because of a change elsewhere. `by` names the pages whose
   * live words that change brought in (since 0.12.0): a save by the person who typed them.
   */
  receive(version: string, blocks: Block[], by: Iterable<string> = []): void {
    const current = this.own();
    const next = rebase(this.synced.blocks, blocks, current, this.pins);
    this.synced = { version, blocks };
    this.pins = next.pins;
    for (const from of by) this.lives.delete(from);
    this.show(next.blocks);
    this.keep(next.blocks);
    if (!sameBlocks(next.blocks, blocks)) this.edited();
  }

  /**
   * Someone's words as they type them (since 0.12.0): shown over the blocks the person isn't
   * changing; none at all takes theirs away, and so does none that Quillipi's text lacks, which a
   * save that got here first brought in already (since 0.12.1).
   */
  receiveLive(from: string, words: LiveWords): void {
    const current = this.own();
    if (!hasNews(words, this.synced.blocks)) this.lives.delete(from);
    else this.lives.set(from, { words, at: Date.now() });
    this.show(current);
    this.expireLater();
  }

  /** Takes away the live words of pages no longer in this section. */
  keepOnly(pages: ReadonlySet<string>): void {
    if (![...this.lives.keys()].some((from) => !pages.has(from))) return;
    const current = this.own();
    for (const from of this.lives.keys()) if (!pages.has(from)) this.lives.delete(from);
    this.show(current);
  }

  /** A page is still at work on what it last sent, as one with a drawing open is, so that goes on showing (since 0.12.1). */
  stillLive(from: string): void {
    const live = this.lives.get(from);
    if (live) live.at = Date.now();
  }

  /** Someone came into the section: they get the person's unsaved words now, rather than at the next key. */
  liveNow(): void {
    if (!sameBlocks(this.unsaved(), this.synced.blocks)) this.sendLive();
  }

  /** The blocks that show someone's live words now, by whose page. */
  liveShown(): ReadonlyMap<string, string> {
    return this.shown.from;
  }

  /**
   * Whether the person is at work in a block themselves: changed it and not saved yet, or typed in
   * it in the last WAIT_MS. Then nobody else's typing makes it wait, since both are typing.
   */
  isTheirs(block: string): boolean {
    if (this.drawing.has(block) || Date.now() - (this.typedAt.get(block) ?? 0) < WAIT_MS) return true;
    const mine = this.own().find((candidate) => candidate.id === block);
    const was = this.synced.blocks.find((candidate) => candidate.id === block);
    return mine !== undefined && (was === undefined || !sameContent(mine, was));
  }

  /**
   * Keeps the page's unsaved words on this device until Quillipi has them, or lets them go once it
   * does. Called whenever the page or Quillipi's text changes; a draft that didn't change isn't written again.
   */
  private keep(blocks = this.own()): void {
    clearTimeout(this.keepTimer);
    if (sameBlocks(blocks, this.synced.blocks)) this.draft?.drop();
    else this.draft?.keep({ base: this.synced.blocks, blocks, pins: [...this.pins.values()] });
  }

  /** The person's own text: the page, without anyone else's live words in it. */
  private own(): Block[] {
    return ownOf(docToBlocks(this.editor.state.doc), this.shown, this.shownSynced);
  }

  /** The person's own text as the others here see it: with a drawing as it looks in the drawing editor. */
  private unsaved(): Block[] {
    return this.own().map((block) => {
      const open = this.drawing.get(block.id);
      return open ? { ...block, attrs: { ...block.attrs, ...open.look } } : block;
    });
  }

  /** Shows the person's own text, with others' live words over the blocks they aren't changing. */
  private show(own: Block[]): void {
    if (this.editor.isDestroyed) return;
    // A drawing the person has open is theirs, though nothing in the page says so until Done.
    const theirs = ({ words }: { words: LiveWords }): LiveWords => (this.drawing.size ? { ...words, blocks: words.blocks.filter((block) => !this.drawing.has(block.id)) } : words);
    const shown = this.lives.size ? showLive(own, this.synced.blocks, new Map([...this.lives].map(([from, live]) => [from, theirs(live)]))) : { blocks: own, from: new Map<string, string>(), hidden: new Map<string, string | null>() };
    const changed = shown.from.size !== this.shown.from.size || [...shown.from].some(([block, from]) => this.shown.from.get(block) !== from);
    this.shown = { from: shown.from, hidden: shown.hidden };
    this.shownSynced = this.synced.blocks;
    showBlocks(this.editor, shown.blocks, { fromElsewhere: true });
    if (changed) this.onLive?.(shown.from);
  }

  /** What is new goes out at most this often while someone else is in the section; the save at a pause carries the last words. */
  private liveSoon(every = LIVE_EVERY_MS): void {
    if (!this.watched()) return;
    const due = this.lastLive + every;
    if (this.liveTimer !== undefined && due >= this.liveDue) return;
    clearTimeout(this.liveTimer);
    this.liveDue = due;
    const go = () => {
      this.liveTimer = undefined;
      if (this.newWords && this.writes()) this.sendLive();
      else if (this.newPointer) this.sendPointer(this.newPointer);
    };
    if (due <= Date.now()) go();
    else this.liveTimer = setTimeout(go, due - Date.now());
  }

  /** The person's unsaved words, with where their cursor is, and their pointer when it moved too. */
  private sendLive(): void {
    if (this.editor.isDestroyed || !this.writes() || !this.watched()) return;
    this.lastLive = Date.now();
    const words = liveWordsOf(this.unsaved(), this.synced.blocks, this.touched);
    this.liveSent = words.blocks.length > 0 || (words.removed?.length ?? 0) > 0;
    this.live.liveWords(this.section, this.synced.version, words, caretOf(this.editor.state), this.newPointer);
    this.newWords = false;
    this.newPointer = undefined;
  }

  private sendPointer(pointing: Pointing): void {
    this.newPointer = undefined;
    if (!this.watched()) return;
    this.lastLive = Date.now();
    this.live.pointer(this.section, pointing);
  }

  /** Live words stop showing LIVE_KEPT_MS after the last from their page, if no save brought them first. */
  private expireLater(): void {
    if (this.expiry || !this.lives.size) return;
    this.expiry = setInterval(() => {
      const now = Date.now();
      const old = [...this.lives].filter(([, live]) => now - live.at > LIVE_KEPT_MS).map(([from]) => from);
      if (old.length) {
        const current = this.own();
        for (const from of old) this.lives.delete(from);
        this.show(current);
      }
      if (!this.lives.size) {
        clearInterval(this.expiry);
        this.expiry = undefined;
      }
    }, 1000);
  }
}
