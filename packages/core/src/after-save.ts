import { type Block, sameBlocks, sameContent } from './blocks.js';
import { mergeEdits } from './merge.js';
import type { SaveReply } from './protocol.js';

/**
 * How the editor keeps a section in step with Quillipi, kept pure so every case is tested without a
 * browser (apps/web/src/editor/sync.ts runs it).
 *
 * The editor shows the person's text, and changes made elsewhere (by AIs, other windows) come into
 * it by `rebase`: merged word by word where both changed a block, and where that can't be done, the
 * person's words stay, since they are looking at them. Such a block is **pinned** (since 0.7.1): the
 * editor remembers the version the person's edit started from, and its next save sends that version
 * (`SaveMessage.from`), so Quillipi merges against it too and keeps the other change for the person
 * instead of losing it. A pin goes once a save has carried it, or when the block no longer differs
 * from Quillipi's.
 */
export type Pins = ReadonlyMap<string, Block>;

/** A change from elsewhere merged into the editor's text. */
export interface Rebased {
  /** What the editor shows now. */
  blocks: Block[];
  pins: Map<string, Block>;
}

/** Merges `incoming`, Quillipi's text after a change from elsewhere, into `current`, the editor's, both from `synced`. */
export function rebase(synced: readonly Block[], incoming: readonly Block[], current: readonly Block[], pins: Pins): Rebased {
  const { blocks, clashes } = mergeEdits(synced, incoming, current, pins);
  const next = new Map(pins);
  for (const clash of clashes) next.set(clash.id, clash.base);
  return { blocks, pins: unsettled(next, blocks, incoming) };
}

/** Only pins whose block the editor still shows differently from Quillipi, there or not. */
function unsettled(pins: ReadonlyMap<string, Block>, shown: readonly Block[], quillipi: readonly Block[]): Map<string, Block> {
  const mine = new Map(shown.map((block) => [block.id, block]));
  const theirs = new Map(quillipi.map((block) => [block.id, block]));
  return new Map(
    [...pins].filter(([id]) => {
      const a = mine.get(id);
      const b = theirs.get(id);
      return a && b ? !sameContent(a, b) : a !== b;
    }),
  );
}

/** A save on its way: what it sent, the text of the version it was based on, and the blocks it sent a pin for. */
export interface Sent {
  blocks: readonly Block[];
  base: readonly Block[];
  pinned: readonly string[];
}

export interface AfterSave {
  /** What the engine has now, and its version: the base for the editor's next save. */
  synced: { version: string; blocks: Block[] };
  /** The text the editor should show, when it should change. */
  show?: Block[];
  pins: Map<string, Block>;
}

/**
 * What the editor does when the engine answers a save. `synced` is the last text the engine
 * confirmed before the reply, and `current` what the editor holds now (the person may have typed
 * on while the save was out).
 *
 * - A normal reply holds the save, merged with every change made before it came in, so the pins it
 *   carried and the blocks it changed are settled: only the editor's other pins stand. What the
 *   person typed since is merged into the reply's text against what was sent. Every change from
 *   elsewhere that the editor heard of before the reply came before the save: Quillipi answers a
 *   save before it tells of anything after it (apps/cloud/src/notebook-host.ts).
 * - A stale reply holds none of it: the engine didn't know the save's base and changed nothing. It
 *   is merged as a change from elsewhere, against the last text the engine confirmed, and every
 *   pin still stands.
 *
 * Either way, when the result differs from what the engine has, the editor saves it again, now
 * based on the reply's version.
 */
export function afterSave(sent: Sent, synced: readonly Block[], reply: SaveReply, current: readonly Block[], pins: Pins): AfterSave {
  if (reply.stale) {
    const incoming = reply.blocks ?? [...synced];
    const next = rebase(synced, incoming, current, pins);
    return { synced: { version: reply.version, blocks: incoming }, ...shown(next.blocks, current), pins: next.pins };
  }
  const incoming = reply.blocks ?? [...sent.blocks];
  const changed = changedIds(sent.base, sent.blocks);
  const standing = new Map([...pins].filter(([id]) => !sent.pinned.includes(id) && !changed.has(id)));
  const next = rebase(sent.blocks, incoming, current, standing);
  return { synced: { version: reply.version, blocks: incoming }, ...shown(next.blocks, current), pins: next.pins };
}

function shown(blocks: Block[], current: readonly Block[]): { show?: Block[] } {
  return sameBlocks(blocks, current) ? {} : { show: blocks };
}

/** The blocks `after` added, changed or deleted, by ID. */
function changedIds(before: readonly Block[], after: readonly Block[]): Set<string> {
  const old = new Map(before.map((block) => [block.id, block]));
  const ids = new Set<string>();
  for (const block of after) {
    const was = old.get(block.id);
    if (!was || !sameContent(was, block)) ids.add(block.id);
    old.delete(block.id);
  }
  for (const id of old.keys()) ids.add(id);
  return ids;
}
