import { describe, expect, it } from 'vitest';
import { type KeptDraft, type Sent, afterSave, rebase, takeBack } from '../src/after-save.js';
import type { Block } from '../src/blocks.js';
import { mergeBlock, mergeBlocks } from '../src/merge.js';
import { seeded } from './random.js';

const p = (id: string, text = id): Block => ({ id, type: 'p', text });
const texts = (blocks: readonly Block[] | undefined) => blocks?.map((block) => block.text);
const none = new Map<string, Block>();
const sent = (blocks: Block[], base: Block[], pinned: string[] = []): Sent => ({ blocks, base, pinned });

describe('afterSave', () => {
  it('takes what was sent as the new base when the engine changed nothing else', () => {
    const blocks = [p('a', 'One.')];
    expect(afterSave(sent(blocks, [p('a')]), [p('a')], { version: 'run.2' }, blocks, none)).toEqual({ synced: { version: 'run.2', blocks }, pins: new Map() });
  });

  it('shows changes merged in by the engine, keeping what was typed while the save was out', () => {
    const out = [p('a'), p('b', 'Typed.')];
    const reply = { version: 'run.3', blocks: [p('a', 'By Claude.'), p('b', 'Typed.')] };
    const current = [p('a'), p('b', 'Typed, and more.')];
    const next = afterSave(sent(out, [p('a'), p('b')]), [p('a'), p('b')], reply, current, none);
    expect(next.synced).toEqual({ version: 'run.3', blocks: reply.blocks });
    expect(texts(next.show)).toEqual(['By Claude.', 'Typed, and more.']);
    expect(next.pins.size).toBe(0);
  });

  it('merges word by word what was typed during the save into a paragraph the engine merged too', () => {
    const base = [p('a', 'Quillipi is fast and cheap for small teams.')];
    const out = [p('a', 'Quillipi is quick and cheap for small teams.')];
    // The engine merged ChatGPT's edit of other words into the save; meanwhile Karan typed on.
    const reply = { version: 'run.4', blocks: [p('a', 'Quillipi is quick and cheap for solo founders.')] };
    const current = [p('a', 'Quillipi is really quick and cheap for small teams.')];
    const next = afterSave(sent(out, base), base, reply, current, none);
    expect(texts(next.show)).toEqual(['Quillipi is really quick and cheap for solo founders.']);
    expect(next.pins.size).toBe(0);
  });

  it('keeps the words typed during the save over the same words merged in, and pins the block', () => {
    const base = [p('a', 'Quillipi is fast.')];
    const out = [p('a', 'Quillipi is fast, really.')];
    const reply = { version: 'run.4', blocks: [p('a', 'Quillipi is rapid, really.')] };
    const current = [p('a', 'Quillipi is speedy, really.')];
    const next = afterSave(sent(out, base), base, reply, current, none);
    expect(next.show).toBeUndefined();
    // The next save says Karan's words started from what was sent, so Quillipi keeps ChatGPT's for him.
    expect(next.pins).toEqual(new Map([['a', out[0]]]));
  });

  it('settles the pins a save carried and the blocks it changed, and keeps the others', () => {
    const base = [p('a', 'One.'), p('b', 'Two.')];
    const pins = new Map([
      ['a', p('a', 'One, before.')], // carried by the save
      ['b', p('b', 'Two, before.')], // pinned while the save was out, in a block it didn't change
    ]);
    const out = [p('a', 'One, mine.'), p('b', 'Two.')];
    // Karan typed on in both while the save was out.
    const current = [p('a', 'One, mine, and more.'), p('b', 'Two, mine.')];
    const next = afterSave(sent(out, base, ['a']), base, { version: 'run.5', blocks: [p('a', 'One, mine.'), p('b', 'Two, theirs.')] }, current, pins);
    // a's words since are his own, from what he sent: an old pin there would have Quillipi keep his own earlier words from him.
    expect([...next.pins.keys()]).toEqual(['b']);
    expect(next.pins.get('b')).toEqual(p('b', 'Two, before.'));
    // A block the save changed is settled the same way, pinned or not.
    const changed = afterSave(sent(out, base), base, { version: 'run.5' }, [p('a', 'One, mine, and more.'), p('b', 'Two.')], new Map([['a', p('a', 'One, before.')]]));
    expect(changed.pins.size).toBe(0);
  });

  it("keeps the person's words after a stale reply, with an agent's edits to other blocks", () => {
    const synced = [p('a'), p('b'), p('c')];
    // The room restarted without the person's edits since `synced`, and an agent changed c.
    const reply = { version: 'new.1', blocks: [p('a'), p('b'), p('c', 'By Claude.')], stale: true as const };
    const current = [p('a'), p('b', 'Typed after the restart.'), p('c'), p('d', 'A new line.')];
    const next = afterSave(sent(current, synced), synced, reply, current, none);
    expect(next.synced).toEqual({ version: 'new.1', blocks: reply.blocks });
    expect(texts(next.show)).toEqual(['a', 'Typed after the restart.', 'By Claude.', 'A new line.']);
    // Merging a stale reply against what was sent, as the editor did before 0.4, drops those words.
    expect(texts(mergeBlocks(current, reply.blocks, current).blocks)).toEqual(['a', 'b', 'By Claude.']);
  });

  it("keeps the person's words where both changed the same words, pins them, and keeps deletions on both sides", () => {
    const synced = [p('a'), p('b'), p('c'), p('d')];
    const reply = { version: 'new.1', blocks: [p('a', 'By Claude.'), p('b'), p('c')], stale: true as const }; // Claude edited a, deleted d
    const current = [p('a', 'By Karan.'), p('c'), p('d')]; // Karan edited a, deleted b
    const next = afterSave(sent(current, synced), synced, reply, current, none);
    expect(texts(next.show)).toEqual(['By Karan.', 'c']);
    expect(next.pins).toEqual(new Map([['a', p('a')]]));
  });

  it('keeps every pin after a stale reply: the engine changed nothing', () => {
    const synced = [p('a', 'One.')];
    const pins = new Map([['a', p('a', 'One, before.')]]);
    const current = [p('a', 'One, mine.')];
    const next = afterSave(sent(current, synced, ['a']), synced, { version: 'new.1', blocks: synced, stale: true }, current, pins);
    expect(next.pins).toEqual(pins);
  });

  it('shows nothing new when the stale reply already matches the editor', () => {
    const blocks = [p('a', 'Same.')];
    expect(afterSave(sent(blocks, blocks), blocks, { version: 'new.1', blocks, stale: true }, blocks, none)).toEqual({ synced: { version: 'new.1', blocks }, pins: new Map() });
  });

  it("never drops the person's words after a stale reply (randomized)", () => {
    const random = seeded(32);
    for (let round = 0; round < 500; round++) {
      let next = 0;
      const id = () => `b${round}x${next++}`;
      const synced = Array.from({ length: 1 + random.int(8) }, () => p(id(), `base ${random.int(1000)}`));
      const edit = (who: string) => {
        const blocks: Block[] = [];
        for (const block of synced) {
          const roll = random.next();
          if (roll < 0.15) continue; // deleted
          blocks.push(roll < 0.4 ? p(block.id, `${who} ${random.int(1000)}`) : block);
          if (random.next() < 0.15) blocks.push(p(id(), `${who} new ${random.int(1000)}`));
        }
        return blocks;
      };
      const current = edit('person');
      const room = edit('agent');
      const after = afterSave(sent(current, synced), synced, { version: 'new.1', blocks: room, stale: true }, current, none);
      const shown = after.show ?? current;
      const byId = new Map(shown.map((block) => [block.id, block.text]));
      const before = new Map(synced.map((block) => [block.id, block.text]));
      for (const block of current) {
        // Every block the person wrote or changed is there, as the person has it.
        if (before.get(block.id) !== block.text) expect(byId.get(block.id)).toBe(block.text);
      }
      for (const block of room) {
        // An agent's change survives wherever the person left that block alone, and is pinned where the person didn't.
        const personKept = current.find((other) => other.id === block.id)?.text === before.get(block.id);
        if (before.get(block.id) !== block.text && (personKept || !before.has(block.id))) expect(byId.get(block.id)).toBe(block.text);
        else if (before.get(block.id) !== block.text) expect(after.pins.has(block.id)).toBe(true);
      }
    }
  });
});

describe('rebase: a change from elsewhere into the editor', () => {
  it('merges different words into the paragraph being typed in', () => {
    const synced = [p('a', 'Quillipi is fast and cheap for small teams.')];
    const incoming = [p('a', 'Quillipi is fast and cheap for solo founders.')];
    const current = [p('a', 'Quillipi is quick and cheap for small teams.')];
    expect(rebase(synced, incoming, current, none)).toEqual({ blocks: [p('a', 'Quillipi is quick and cheap for solo founders.')], pins: new Map() });
  });

  it("keeps the person's words where both changed the same ones, pinned with the version they started from", () => {
    const synced = [p('a', 'Quillipi is fast.')];
    const next = rebase(synced, [p('a', 'Quillipi is rapid.')], [p('a', 'Quillipi is quick.')], none);
    expect(texts(next.blocks)).toEqual(['Quillipi is quick.']);
    expect(next.pins).toEqual(new Map([['a', synced[0]]]));
  });

  it('keeps a block the person deleted deleted, and one the person changed, whatever the other did, pinning both', () => {
    const synced = [p('a', 'One.'), p('b', 'Two.'), p('c', 'Three.')];
    const incoming = [p('a', 'One, by Claude.'), p('c', 'Three.')]; // Claude changed a, deleted b
    const current = [p('b', 'Two, by Karan.'), p('c', 'Three.')]; // Karan deleted a, changed b
    const next = rebase(synced, incoming, current, none);
    expect(texts(next.blocks)).toEqual(['Two, by Karan.', 'Three.']);
    expect(next.pins).toEqual(new Map([['a', synced[0]], ['b', synced[1]]]));
  });

  it('keeps the first pin through a second change from elsewhere, and lets it go once the texts agree', () => {
    const synced = [p('a', 'Quillipi is fast.')];
    const first = rebase(synced, [p('a', 'Quillipi is rapid.')], [p('a', 'Quillipi is quick.')], none);
    const second = rebase([p('a', 'Quillipi is rapid.')], [p('a', 'Quillipi is swift.')], first.blocks, first.pins);
    expect(second.pins.get('a')).toEqual(synced[0]);
    // Claude ends up writing what Karan has: nothing of Claude's is lost any more.
    expect(rebase([p('a', 'Quillipi is swift.')], [p('a', 'Quillipi is quick.')], second.blocks, second.pins).pins.size).toBe(0);
  });

  it("never replaces anyone's words without a pin (randomized)", () => {
    const random = seeded(77);
    const words = ['fast', 'quick', 'cheap', 'teams', 'founders', 'notes', 'AI', 'docs', 'plan', 'today'];
    const sentence = () => Array.from({ length: 3 + random.int(6) }, () => words[random.int(words.length)]).join(' ');
    const reword = (text: string) => text.split(' ').map((word) => (random.next() < 0.25 ? words[random.int(words.length)] : word)).join(' ');
    let merged = 0;
    let pinned = 0;
    for (let round = 0; round < 500; round++) {
      const synced = Array.from({ length: 1 + random.int(4) }, (_, index) => p(`r${round}x${index}`, sentence()));
      const edit = () => synced.map((block) => (random.next() < 0.5 ? p(block.id, reword(block.text)) : block));
      const incoming = edit();
      const current = edit();
      const { blocks, pins } = rebase(synced, incoming, current, none);
      blocks.forEach((block, index) => {
        const [was, theirs, mine] = [synced[index]!, incoming[index]!, current[index]!];
        if (mine.text === was.text) expect(block).toEqual(theirs); // left alone by the person: the other's
        else if (theirs.text === was.text || theirs.text === mine.text) expect(block).toEqual(mine);
        else {
          // Both changed it: both changes merged, or the person's words, pinned with where they started.
          const both = mergeBlock(was, theirs, mine);
          if ('block' in both) {
            expect(block).toEqual(both.block);
            expect(pins.has(block.id)).toBe(false);
            merged++;
          } else {
            expect(block).toEqual(mine);
            expect(pins.get(block.id)).toEqual(was);
            pinned++;
          }
        }
      });
    }
    // Both kinds happened, many times over.
    expect(merged).toBeGreaterThan(50);
    expect(pinned).toBeGreaterThan(50);
  });
});

describe('takeBack: words kept on the device, merged into Quillipi\'s text when the section opens again', () => {
  const draft = (base: Block[], blocks: Block[], pins: Block[] = []): KeptDraft => ({ base, blocks, pins });

  it('brings back words typed offline when Quillipi has nothing new', () => {
    const base = [p('a', 'Quillipi is rapid.'), p('b', 'Two.')];
    const kept = draft(base, [p('a', 'Quillipi is quick.'), p('b', 'Two.'), p('n', 'New, offline.')]);
    expect(takeBack(base, [kept])).toEqual({ blocks: kept.blocks, pins: new Map() });
  });

  it("merges the words with Quillipi's changes since, word by word and block by block", () => {
    const base = [p('a', 'Quillipi is fast and cheap for small teams.'), p('b', 'Two.')];
    const quillipi = [p('a', 'Quillipi is fast and cheap for solo founders.'), p('b', 'Two, by ChatGPT.')];
    const { blocks, pins } = takeBack(quillipi, [draft(base, [p('a', 'Quillipi is quick and cheap for small teams.'), p('b', 'Two.')])]);
    expect(texts(blocks)).toEqual(['Quillipi is quick and cheap for solo founders.', 'Two, by ChatGPT.']);
    expect(pins.size).toBe(0);
  });

  it('keeps the kept words over the same words changed since, pinned with the version they started from', () => {
    const base = [p('a', 'Quillipi is rapid.')];
    const { blocks, pins } = takeBack([p('a', 'Quillipi is swift.')], [draft(base, [p('a', 'Quillipi is quick.')])]);
    expect(texts(blocks)).toEqual(['Quillipi is quick.']);
    expect(pins).toEqual(new Map([['a', base[0]]]));
  });

  it('brings back nothing when the words reached Quillipi before the page went', () => {
    const base = [p('a', 'Quillipi is rapid.')];
    const quillipi = [p('a', 'Quillipi is quick.'), p('n', 'New.')];
    expect(takeBack(quillipi, [draft(base, [p('a', 'Quillipi is quick.'), p('n', 'New.')])])).toEqual({ blocks: quillipi, pins: new Map() });
  });

  it("carries the page's own pins, so Quillipi still keeps the version the page had kept the words over", () => {
    // In the page, Karan's quick had already stayed over Claude's swift: the block was pinned with rapid.
    const rapid = p('a', 'Quillipi is rapid.');
    const kept = draft([p('a', 'Quillipi is swift.')], [p('a', 'Quillipi is quick.')], [rapid]);
    expect(takeBack([p('a', 'Quillipi is swift.')], [kept]).pins).toEqual(new Map([['a', rapid]]));
  });

  it('keeps a deleted block deleted and a changed one Quillipi deleted, pinning both', () => {
    const base = [p('a', 'One.'), p('b', 'Two.'), p('c', 'Three.')];
    const quillipi = [p('a', 'One, by Claude.'), p('c', 'Three.')]; // Claude changed a and deleted b meanwhile
    const { blocks, pins } = takeBack(quillipi, [draft(base, [p('b', 'Two, by Karan.'), p('c', 'Three.')])]);
    expect(texts(blocks)).toEqual(['Two, by Karan.', 'Three.']);
    expect(pins).toEqual(new Map([['a', base[0]], ['b', base[1]]]));
  });

  it("merges two windows' drafts oldest first: both kept, the newer over the same words, with the older pin", () => {
    const base = [p('a', 'Quillipi is fast.'), p('b', 'Two.'), p('c', 'Three.')];
    const older = draft(base, [p('a', 'Quillipi is quick.'), p('b', 'Two, in the first window.'), p('c', 'Three.')]);
    const newer = draft(base, [p('a', 'Quillipi is nimble.'), p('b', 'Two.'), p('c', 'Three, in the second window.')]);
    const { blocks, pins } = takeBack(base, [older, newer]);
    expect(texts(blocks)).toEqual(['Quillipi is nimble.', 'Two, in the first window.', 'Three, in the second window.']);
    // The newer window's words won ^a, pinned with where both started; Quillipi's own text there is unchanged.
    expect(pins).toEqual(new Map([['a', base[0]]]));
  });

  it('keeps the older pin when two drafts pinned one block, and lets a pin go once Quillipi has the words', () => {
    const v0 = p('a', 'Quillipi is fast.');
    const older = draft([p('a', 'Quillipi is rapid.')], [p('a', 'Quillipi is quick.')], [v0]);
    const newer = draft([p('a', 'Quillipi is swift.')], [p('a', 'Quillipi is nimble.')], [p('a', 'Quillipi is rapid.')]);
    expect(takeBack([p('a', 'Quillipi is swift.')], [older, newer]).pins).toEqual(new Map([['a', v0]]));
    // The words reached Quillipi before the page went: nothing of anyone's is replaced, so no pin.
    expect(takeBack([p('a', 'Quillipi is quick.')], [older]).pins.size).toBe(0);
    // An older window pinned ^a, and a newer one wrote what Quillipi has there now: nothing is replaced.
    const first = draft([p('a', 'Quillipi is rapid.')], [p('a', 'Quillipi is quick.')]);
    const second = draft([p('a', 'Quillipi is rapid.')], [p('a', 'Quillipi is swift.')]);
    expect(takeBack([p('a', 'Quillipi is swift.')], [first, second])).toEqual({ blocks: [p('a', 'Quillipi is swift.')], pins: new Map() });
  });

  it("never loses Quillipi's words or the kept words without a pin (randomized)", () => {
    const random = seeded(78);
    const words = ['fast', 'quick', 'cheap', 'teams', 'founders', 'notes', 'AI', 'docs', 'plan', 'today'];
    const sentence = () => Array.from({ length: 3 + random.int(6) }, () => words[random.int(words.length)]).join(' ');
    const reword = (text: string) => text.split(' ').map((word) => (random.next() < 0.25 ? words[random.int(words.length)] : word)).join(' ');
    let pinned = 0;
    for (let round = 0; round < 500; round++) {
      const base = Array.from({ length: 1 + random.int(4) }, (_, index) => p(`k${round}x${index}`, sentence()));
      const edit = () => base.map((block) => (random.next() < 0.5 ? p(block.id, reword(block.text)) : block));
      const quillipi = edit();
      const kept = edit();
      const { blocks, pins } = takeBack(quillipi, [draft(base, kept)]);
      blocks.forEach((block, index) => {
        const [was, theirs, mine] = [base[index]!, quillipi[index]!, kept[index]!];
        if (mine.text === was.text) expect(block).toEqual(theirs);
        else if (theirs.text === was.text || theirs.text === mine.text) expect(block).toEqual(mine);
        else {
          const both = mergeBlock(was, theirs, mine);
          expect(block).toEqual('block' in both ? both.block : mine);
          if (!('block' in both)) {
            expect(pins.get(block.id)).toEqual(was);
            pinned++;
          }
        }
      });
    }
    expect(pinned).toBeGreaterThan(50);
  });
});
