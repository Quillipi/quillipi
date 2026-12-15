import { type Block, type SectionData, TYPING_SIGNAL_MS, afterSave, rebase, sameBlocks } from '@inklog/core';
import type { Editor } from '@tiptap/core';
import { Denied, type Live, api, untilAnswered } from '../api';
import { docToBlocks, showBlocks } from './convert';
import type { SectionDraft } from './drafts';

const SAVE_DELAY_MS = 250;

/** `denied`: Quillipi refused the words, since the person may only view the notebook now (0.10.0); they stay on the device. */
export type SaveState = 'saved' | 'saving' | 'offline' | 'denied';

/** Every section open in an editor now, so the app can save them all before it reloads. */
const openSections = new Set<SectionSync>();

/** Saves every open section now. False if one couldn't be saved, such as while Quillipi can't be reached. */
export async function saveOpenSections(): Promise<boolean> {
  const saved = await Promise.all([...openSections].map((section) => section.settle()));
  return saved.every(Boolean);
}

/**
 * Keeps one open section in step with Quillipi. Local edits are saved shortly after typing stops,
 * and while the person types, Quillipi is told which blocks, so AIs leave them alone. Changes from
 * elsewhere (AIs, other windows, other programs) are merged in, word by word where both changed a
 * block; where they can't be, the person's words stay and the block is pinned, so Quillipi keeps
 * the other change for them. core/after-save.ts holds the rules. Until Quillipi has the words,
 * they are also kept on this device (drafts.ts), so they outlive the page (since 0.7.2).
 */
export class SectionSync {
  /** The last version Quillipi confirmed, and its blocks. */
  private synced: { version: string; blocks: Block[] };
  /** Blocks whose words the editor kept over a change it couldn't merge: the version each edit started from. */
  private pins: Map<string, Block>;
  /** When Quillipi was last told the person is typing in each block. */
  private signalled = new Map<string, number>();
  private timer?: ReturnType<typeof setTimeout>;
  /** The save on its way to Quillipi, if one is. */
  private saving?: Promise<void>;
  /** This window's copy of the page's unsaved words, on the device. */
  private readonly draft?: SectionDraft;
  /** Whether the person may write here now (since 0.10.0); someone who may only view catches up by reading. */
  private readonly writes: () => boolean;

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
    { draft, pins = new Map(), writes = () => true }: { draft?: SectionDraft; pins?: ReadonlyMap<string, Block>; writes?: () => boolean } = {},
  ) {
    this.synced = { version: initial.version, blocks: initial.blocks };
    this.pins = new Map(pins);
    this.draft = draft;
    this.writes = writes;
    openSections.add(this);
    this.keep();
  }

  /** The section closed: saves what is left, and it is no longer open. Words that can't be saved now stay on the device. */
  close(): void {
    openSections.delete(this);
    void this.save();
  }

  /** Call after every local edit. */
  edited(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      // On the device first: a save on its way may wait for a connection that stopped answering.
      this.keep();
      void this.save();
    }, SAVE_DELAY_MS);
  }

  /** The person is typing in these blocks: Quillipi hears it at most every TYPING_SIGNAL_MS for each. */
  typing(blocks: readonly string[]): void {
    const now = Date.now();
    const due = blocks.filter((id) => now - (this.signalled.get(id) ?? 0) >= TYPING_SIGNAL_MS);
    if (!due.length) return;
    for (const id of due) this.signalled.set(id, now);
    this.live.typing(this.section, due);
  }

  /** Saves now; while a save is on its way, waits for that one, which saves again if needed. */
  save(): Promise<void> {
    clearTimeout(this.timer);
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
      if (this.editor.isDestroyed || sameBlocks(this.currentBlocks(), this.synced.blocks)) {
        clearTimeout(this.timer);
        return true;
      }
    }
    return false;
  }

  private async send(catchUp = false): Promise<void> {
    if (this.editor.isDestroyed) return;
    const blocks = docToBlocks(this.editor.state.doc);
    const unsaved = !sameBlocks(blocks, this.synced.blocks);
    // Nothing differs from Quillipi's text, so no block's words need keeping, here or on the device.
    if (!unsaved) this.pins.clear();
    this.keep(blocks);
    if (!unsaved && !catchUp) return this.onState('saved');
    if (unsaved) this.onState('saving');

    const sent = { blocks, base: this.synced.blocks, pinned: [...this.pins.keys()] };
    try {
      const reply = await this.live.save(this.section, this.synced.version, blocks, [...this.pins.values()]);
      // Quillipi may have merged in changes this editor hadn't seen yet, or, after it restarted,
      // answered that it can't place this save. Either way the person's words are kept.
      const next = afterSave(sent, this.synced.blocks, reply, this.currentBlocks(), this.pins);
      this.synced = next.synced;
      this.pins = next.pins;
      if (next.show) this.show(next.show);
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
    if (!sameBlocks(this.currentBlocks(), this.synced.blocks)) this.edited();
  }

  /** The section as Quillipi has it now, because of a change elsewhere. */
  receive(version: string, blocks: Block[]): void {
    const next = rebase(this.synced.blocks, blocks, this.currentBlocks(), this.pins);
    this.synced = { version, blocks };
    this.pins = next.pins;
    this.show(next.blocks);
    this.keep(next.blocks);
    if (!sameBlocks(next.blocks, blocks)) this.edited();
  }

  /**
   * Keeps the page's unsaved words on this device until Quillipi has them, or lets them go once it
   * does. Called whenever the page or Quillipi's text changes; a draft that didn't change isn't written again.
   */
  private keep(blocks = this.currentBlocks()): void {
    if (sameBlocks(blocks, this.synced.blocks)) this.draft?.drop();
    else this.draft?.keep({ base: this.synced.blocks, blocks, pins: [...this.pins.values()] });
  }

  private currentBlocks(): Block[] {
    return docToBlocks(this.editor.state.doc);
  }

  private show(blocks: Block[]): void {
    if (!this.editor.isDestroyed) showBlocks(this.editor, blocks, { fromElsewhere: true });
  }
}
