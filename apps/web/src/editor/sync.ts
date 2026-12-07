import { type Block, type SectionData, TYPING_SIGNAL_MS, afterSave, rebase, sameBlocks } from '@inklog/core';
import type { Editor } from '@tiptap/core';
import type { Live } from '../api';
import { docToBlocks, showBlocks } from './convert';

const SAVE_DELAY_MS = 250;

export type SaveState = 'saved' | 'saving' | 'offline';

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
 * the other change for them. core/after-save.ts holds the rules.
 */
export class SectionSync {
  /** The last version Quillipi confirmed, and its blocks. */
  private synced: { version: string; blocks: Block[] };
  /** Blocks whose words the editor kept over a change it couldn't merge: the version each edit started from. */
  private pins = new Map<string, Block>();
  /** When Quillipi was last told the person is typing in each block. */
  private signalled = new Map<string, number>();
  private timer?: ReturnType<typeof setTimeout>;
  /** The save on its way to Quillipi, if one is. */
  private saving?: Promise<void>;

  constructor(
    private readonly section: string,
    private readonly editor: Editor,
    initial: SectionData,
    private readonly live: Live,
    private readonly onState: (state: SaveState) => void,
  ) {
    this.synced = { version: initial.version, blocks: initial.blocks };
    openSections.add(this);
  }

  /** The section closed: saves what is left, and it is no longer open. */
  close(): void {
    openSections.delete(this);
    void this.save();
  }

  /** Call after every local edit. */
  edited(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), SAVE_DELAY_MS);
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

  private async send(): Promise<void> {
    if (this.editor.isDestroyed) return;
    const blocks = docToBlocks(this.editor.state.doc);
    if (sameBlocks(blocks, this.synced.blocks)) {
      // Nothing differs from Quillipi's text, so no block's words need keeping.
      this.pins.clear();
      return this.onState('saved');
    }

    this.onState('saving');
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
    } catch {
      // The connection dropped. When it comes back, `receive` merges and saves again.
      this.onState('offline');
      return;
    }
    // What is shown differs from what Quillipi has (typed during the save, or merged after a stale
    // reply), so save again, based on the version Quillipi just sent.
    if (!sameBlocks(this.currentBlocks(), this.synced.blocks)) this.edited();
  }

  /** The section as Quillipi has it now, because of a change elsewhere or after reconnecting. */
  receive(version: string, blocks: Block[]): void {
    const next = rebase(this.synced.blocks, blocks, this.currentBlocks(), this.pins);
    this.synced = { version, blocks };
    this.pins = next.pins;
    this.show(next.blocks);
    if (!sameBlocks(next.blocks, blocks)) this.edited();
  }

  private currentBlocks(): Block[] {
    return docToBlocks(this.editor.state.doc);
  }

  private show(blocks: Block[]): void {
    if (!this.editor.isDestroyed) showBlocks(this.editor, blocks, { fromElsewhere: true });
  }
}
