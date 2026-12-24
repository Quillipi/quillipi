import { describe, expect, it } from 'vitest';
import type { Block } from '../src/blocks.js';
import { type LiveWords, MAX_LIVE_BLOCKS, PEOPLE_COLOURS, hasNews, personColour, personColours, liveWordsOf, ownOf, readLiveMessage, showLive } from '../src/live.js';
import { seeded } from './random.js';

const p = (id: string, text = id): Block => ({ id, type: 'p', text });
const ids = (blocks: readonly Block[]) => blocks.map((block) => block.id);
const texts = (blocks: readonly Block[]) => blocks.map((block) => block.text);
const lives = (...entries: [string, LiveWords][]) => new Map(entries);

describe('colours', () => {
  it('gives each person the same colour everywhere, one of the palette', () => {
    expect(personColour('583231')).toBe(personColour('583231'));
    for (const key of ['1', '9001', '9002', '583231', 'name:Karan']) expect(personColour(key)).toBeLessThan(PEOPLE_COLOURS.length);
  });

  it('gives someone whose colour is taken in a notebook the next free one, in the order people came', () => {
    // Two keys that share a colour: the later one moves to the next.
    const keys = Array.from({ length: 200 }, (_, n) => String(n));
    const [first, second] = keys.filter((key) => personColour(key) === personColour(keys[0]!)).slice(0, 2) as [string, string];
    const colours = personColours([first, second]);
    expect(colours.get(first)).toBe(personColour(first));
    expect(colours.get(second)).toBe((personColour(first) + 1) % PEOPLE_COLOURS.length);
    // A person with several pages keeps one colour.
    expect(personColours([first, first, second]).get(second)).toBe((personColour(first) + 1) % PEOPLE_COLOURS.length);
  });

  it('repeats colours only once every colour is taken', () => {
    const colours = personColours(Array.from({ length: PEOPLE_COLOURS.length + 2 }, (_, n) => `person-${n}`));
    expect(new Set([...colours.values()].slice(0, PEOPLE_COLOURS.length)).size).toBe(PEOPLE_COLOURS.length);
  });
});

describe('liveWordsOf', () => {
  it('sends the blocks that differ from Quillipi’s text, where new ones go, and what was removed', () => {
    const synced = [p('a'), p('b'), p('c')];
    const own = [p('a', 'a, typed'), p('n', 'new'), p('c')];
    expect(liveWordsOf(own, synced)).toEqual({ blocks: [p('a', 'a, typed'), p('n', 'new')], after: { n: 'a' }, removed: ['b'] });
  });

  it('says nothing is unsaved with no blocks at all, so others drop what it sent before', () => {
    expect(liveWordsOf([p('a')], [p('a')])).toEqual({ blocks: [] });
  });

  it('puts a new block at the top after null', () => {
    expect(liveWordsOf([p('n'), p('a')], [p('a')])).toEqual({ blocks: [p('n')], after: { n: null } });
  });

  it('keeps the blocks being typed in when there are too many, in page order', () => {
    const synced = Array.from({ length: 30 }, (_, n) => p(`b${n}`));
    const own = synced.map((block) => ({ ...block, text: `${block.text}!` }));
    const words = liveWordsOf(own, synced, new Set(['b29', 'b0']));
    expect(words.blocks).toHaveLength(MAX_LIVE_BLOCKS);
    expect(ids(words.blocks).slice(0, 2)).toEqual(['b0', 'b1']);
    expect(ids(words.blocks)).toContain('b29');
  });
});

describe('showLive and ownOf', () => {
  it('shows another’s words over a block the person isn’t changing, and takes them out again', () => {
    const synced = [p('a', 'Plan.'), p('b', 'Price.')];
    const own = [p('a', 'Plan.'), p('b', 'Price.')];
    const shown = showLive(own, synced, lives(['k1', { blocks: [p('b', 'Price: $29 a mon')] }]));
    expect(texts(shown.blocks)).toEqual(['Plan.', 'Price: $29 a mon']);
    expect([...shown.from]).toEqual([['b', 'k1']]);
    expect(ownOf(shown.blocks, shown, synced)).toEqual(own);
  });

  it('leaves a block the person is changing themselves as theirs: both type, and their saves merge', () => {
    const synced = [p('a', 'Plan.')];
    const own = [p('a', 'Plan, mine.')];
    const shown = showLive(own, synced, lives(['k1', { blocks: [p('a', 'Plan, theirs.')] }]));
    expect(texts(shown.blocks)).toEqual(['Plan, mine.']);
    expect(shown.from.size).toBe(0);
  });

  it('keeps the person’s own edits of other blocks, and only those, when taking live words out', () => {
    const synced = [p('a', 'Plan.'), p('b', 'Price.')];
    const shown = showLive(synced, synced, lives(['k1', { blocks: [p('b', 'Price, live.')] }]));
    // The person typed in a while Karan's words showed in b.
    const now = [p('a', 'Plan, edited.'), p('b', 'Price, live.')];
    expect(ownOf(now, shown, synced)).toEqual([p('a', 'Plan, edited.'), p('b', 'Price.')]);
  });

  it('puts a new block after the one before it on the typist’s page, and takes it out again', () => {
    const synced = [p('a'), p('b')];
    const shown = showLive(synced, synced, lives(['k1', { blocks: [p('a', 'a, sp'), p('n', 'lit')], after: { n: 'a' } }]));
    expect(ids(shown.blocks)).toEqual(['a', 'n', 'b']);
    expect(ownOf(shown.blocks, shown, synced)).toEqual(synced);
  });

  it('waits for the save of a new block whose block before isn’t on this page', () => {
    const synced = [p('a')];
    const shown = showLive(synced, synced, lives(['k1', { blocks: [p('n')], after: { n: 'gone' } }]));
    expect(ids(shown.blocks)).toEqual(['a']);
  });

  it('hides a block the typist removed, and puts it back where it was', () => {
    const synced = [p('a'), p('b'), p('c')];
    const shown = showLive(synced, synced, lives(['k1', { blocks: [p('a', 'ab')], removed: ['b'] }]));
    expect(ids(shown.blocks)).toEqual(['a', 'c']);
    expect([...shown.hidden]).toEqual([['b', 'a']]);
    expect(ownOf(shown.blocks, shown, synced)).toEqual(synced);
  });

  it('never hides a block the person is changing, and never brings back one they removed', () => {
    const synced = [p('a'), p('b')];
    const own = [p('a'), p('b', 'b, mine')];
    expect(ids(showLive(own, synced, lives(['k1', { blocks: [], removed: ['b'] }])).blocks)).toEqual(['a', 'b']);
    const removed = [p('a')];
    const shown = showLive(removed, synced, lives(['k1', { blocks: [p('b', 'b, theirs')] }]));
    expect(ids(shown.blocks)).toEqual(['a']);
  });

  it('shows nothing of words that a save brought in already, so nothing waits for them (0.12.1)', () => {
    const synced = [p('a', 'Saved words.'), p('b')];
    const late: LiveWords = { blocks: [p('a', 'Saved words.')] };
    expect(hasNews(late, synced)).toBe(false);
    expect(showLive(synced, synced, lives(['priya', late])).from.size).toBe(0);
    expect(hasNews({ blocks: [p('a', 'Saved words.'), p('b', 'More.')] }, synced)).toBe(true);
    expect(hasNews({ blocks: [], removed: ['gone'] }, synced)).toBe(false);
    expect(hasNews({ blocks: [], removed: ['b'] }, synced)).toBe(true);
  });

  it('keeps the first of two people typing in one block', () => {
    const synced = [p('a')];
    const shown = showLive(synced, synced, lives(['k1', { blocks: [p('a', 'first')] }], ['k2', { blocks: [p('a', 'second')] }]));
    expect(texts(shown.blocks)).toEqual(['first']);
    expect(shown.from.get('a')).toBe('k1');
  });

  it('gives back exactly the person’s own text whatever others type, with their own edits kept (randomized)', () => {
    const random = seeded(51);
    for (let round = 0; round < 400; round++) {
      const synced = Array.from({ length: 1 + random.int(8) }, (_, n) => p(`s${n}`, `text ${n}`));
      // The person's own text: some blocks changed, some removed, some new.
      let own = synced.filter(() => random.next() > 0.15).map((block) => (random.next() < 0.3 ? { ...block, text: `${block.text}, mine` } : block));
      if (random.next() < 0.3) own = [...own.slice(0, 1), p(`m${round}`, 'my new'), ...own.slice(1)];
      const others = new Map<string, LiveWords>();
      for (let k = 0; k < 1 + random.int(3); k++) {
        const theirs = synced.filter(() => random.next() > 0.1).map((block) => (random.next() < 0.5 ? { ...block, text: `${block.text}, by k${k}` } : block));
        const at = random.int(theirs.length + 1);
        if (random.next() < 0.4) theirs.splice(at, 0, p(`n${k}r${round}`, `new by k${k}`));
        others.set(`k${k}`, liveWordsOf(theirs, synced));
      }
      const shown = showLive(own, synced, others);
      expect(ownOf(shown.blocks, shown, synced)).toEqual(own);
      // Now the person edits blocks that aren't someone else's live words, as the editor lets them.
      const edited = shown.blocks.map((block) => (!shown.from.has(block.id) && random.next() < 0.3 ? { ...block, text: `${block.text}, again` } : block));
      const expected = own.map((block) => edited.find((candidate) => candidate.id === block.id && !shown.from.has(block.id)) ?? block);
      expect(ownOf(edited, shown, synced)).toEqual(expected);
    }
  });
});

describe('readLiveMessage', () => {
  const caret = { anchor: { block: 'a1b2c3d4', offset: 1 }, head: { block: 'a1b2c3d4', offset: 5 } };

  it('reads where a page is, its cursor and its live words', () => {
    expect(readLiveMessage({ type: 'here', section: 'pricing', active: true })).toEqual({ type: 'here', section: 'pricing', active: true });
    expect(readLiveMessage({ type: 'here', active: false })).toEqual({ type: 'here', active: false });
    expect(readLiveMessage({ type: 'caret', section: 'pricing', caret })).toEqual({ type: 'caret', section: 'pricing', caret });
    expect(readLiveMessage({ type: 'caret', section: 'pricing', caret: null })).toEqual({ type: 'caret', section: 'pricing', caret: null });
    const live = { type: 'live', section: 'pricing', base: 'run.3', blocks: [p('a1b2c3d4', 'Typed'), p('n1', 'New')], after: { n1: 'a1b2c3d4' }, removed: ['old1'], caret };
    expect(readLiveMessage(live)).toEqual(live);
  });

  it('reads where a pointer is on a drawing, or that it left, by itself or with the shapes it moves (0.12.1)', () => {
    const pointer = { type: 'pointer', section: 'pricing', block: 'c1', at: { x: 210, y: 131.3 } };
    expect(readLiveMessage({ ...pointer, extra: 1 })).toEqual(pointer);
    expect(readLiveMessage({ ...pointer, at: null })).toEqual({ ...pointer, at: null });
    const live = { type: 'live', section: 'pricing', base: 'run.3', blocks: [], pointer: { block: 'c1', at: { x: 0, y: 0 } } };
    expect(readLiveMessage(live)).toEqual(live);
  });

  it('passes on only a block’s own fields, and a drawing’s elements as a file’s are read', () => {
    const block = { id: 'c1', type: 'canvas', text: 'Map', attrs: { elements: [{ id: 'k1', kind: 'box', label: 'A', x: 0, y: 0, w: 10, h: 10 }, { id: 'bad', kind: 'nope' }] }, extra: 'x' };
    const read = readLiveMessage({ type: 'live', section: 's', base: 'v', blocks: [block], sneaky: true });
    expect(read).toEqual({ type: 'live', section: 's', base: 'v', blocks: [{ id: 'c1', type: 'canvas', text: 'Map', attrs: { elements: [{ id: 'k1', kind: 'box', label: 'A', x: 0, y: 0, w: 10, h: 10 }] } }] });
  });

  it('refuses anything else, and anything too large', () => {
    for (const bad of [
      null,
      'here',
      { type: 'save' },
      { type: 'here' },
      { type: 'here', active: 'yes' },
      { type: 'here', section: '', active: true },
      { type: 'caret', section: 's' },
      { type: 'caret', section: 's', caret: { anchor: { block: 'a', offset: -1 }, head: { block: 'a', offset: 0 } } },
      { type: 'caret', section: 's', caret: { anchor: { block: '<b>', offset: 1 }, head: { block: 'a', offset: 0 } } },
      { type: 'caret', section: 's', caret: { anchor: { block: 'a', offset: 1.5 }, head: { block: 'a', offset: 0 } } },
      { type: 'live', section: 's', base: 'v', blocks: [{ id: 'a', type: 'script', text: '' }] },
      { type: 'live', section: 's', base: 'v', blocks: [{ id: 'a', type: 'table', text: '', attrs: { rows: 'x' } }] },
      { type: 'live', section: 's', base: 'v', blocks: [{ id: 'a', type: 'image', text: '', attrs: { wrap: 'everywhere' } }] },
      { type: 'live', section: 's', base: 'v', blocks: Array.from({ length: MAX_LIVE_BLOCKS + 1 }, (_, n) => p(`b${n}`)) },
      { type: 'live', section: 's', base: 'v', blocks: [p('a', 'x'.repeat(70_000))] },
      { type: 'live', section: 's', base: 'v', blocks: [], after: { 'not an id': null } },
      { type: 'live', section: 's', base: 'v', blocks: [], removed: 'b' },
      { type: 'live', section: 's', base: 'v', blocks: [], caret: { anchor: 1 } },
      { type: 'live', section: 's', base: 'v', blocks: [], pointer: { block: 'c1' } },
      { type: 'pointer', section: 's', block: 'c1' },
      { type: 'pointer', section: 's', block: '<svg>', at: null },
      { type: 'pointer', section: 's', block: 'c1', at: { x: -1, y: 0 } },
      { type: 'pointer', section: 's', block: 'c1', at: { x: 1, y: Number.NaN } },
      { type: 'pointer', section: 's', block: 'c1', at: { x: 1, y: 1e9 } },
    ]) {
      expect(readLiveMessage(bad)).toBeUndefined();
    }
  });
});
