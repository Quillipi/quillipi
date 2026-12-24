/**
 * Live together (0.12.0), run in Node with the editor's own document and the real engine behind
 * stand-in live connections, for two people in one section: words shown as they are typed and never
 * saved by anyone else, new and removed paragraphs, both typing in one paragraph, words that stop
 * coming, what goes out and when, and when it is saved (0.12.1); a paragraph that waits, with typing
 * in it refused; cursors as Spots; a click made just as news comes in (0.12.1); and a kept version's
 * card when another person's save met your words.
 */
import { type Conflict, LIVE_EVERY_MS, LIVE_KEPT_MS } from '@inklog/core';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KARAN, PRIYA, at, here, nobodyHere, p, schema, twoPages } from './two-pages';

const { docToBlocks } = await import('../src/editor/convert');
const { blockIndex, caretOf, posOf, spotOf, togetherIn } = await import('../src/editor/presence');
const { useHere } = await import('../src/here');
const { clipLabel, keptWords } = await import('../src/kept');

afterEach(nobodyHere);

describe('words as they are typed', () => {
  it('shows Karan’s words on Priya’s page before his save, never saves them as hers, and lets them go when his save comes', async () => {
    const { engine, karan, priya, relay } = await twoPages();
    karan.type('$29', '$29 a month per team');
    expect(karan.sent).toHaveLength(1);
    relay(karan, priya);
    expect(priya.text('bbbbbbbb')).toBe('Price is $29 a month per team.');
    // Priya types elsewhere and saves: her save holds only her words.
    priya.type('solo', 'solo, small');
    await priya.sync.save();
    expect(engine.section('plan')!.blocks.find((block) => block.id === 'bbbbbbbb')!.text).toBe('Price is $29.');
    expect(engine.section('plan')!.blocks.find((block) => block.id === 'aaaaaaaa')!.text).toBe('Launch for solo, small founders.');
    expect(priya.kept.flat().some((block) => block.text.includes('a month'))).toBe(false);
    // Karan's save brings his words in for real, and his live words go.
    await karan.sync.save();
    expect(priya.text('bbbbbbbb')).toBe('Price is $29 a month per team.');
    expect(priya.sync.liveShown().size).toBe(0);
    expect(karan.text('aaaaaaaa')).toBe('Launch for solo, small founders.');
  });

  it('puts a paragraph Karan makes in its place, and hides one he removes, until his save', async () => {
    const { karan, priya, relay } = await twoPages();
    // A new paragraph after the last, as Enter and typing make it (the editor gives it a new ID), and one removed.
    const doc = karan.editor.state.doc;
    karan.editor.view.dispatch(karan.editor.state.tr.insert(doc.content.size, schema.nodes.paragraph!.create({ id: 'dddddddd' }, schema.text('Guests are free.'))));
    const price = blockIndex(karan.editor.state.doc).get('bbbbbbbb')!;
    karan.editor.view.dispatch(karan.editor.state.tr.delete(price.pos, price.pos + price.node.nodeSize));
    karan.sync.edited();
    relay(karan, priya);
    const texts = docToBlocks(priya.editor.state.doc).map((block) => block.text);
    expect(texts.slice(1)).toEqual(['Launch for solo founders.', 'Then teams.', 'Guests are free.']);
    // None of it is Priya's: her own text is Quillipi's.
    priya.type('Launch', 'Start');
    await priya.sync.save();
    expect(docToBlocks(priya.editor.state.doc).map((block) => block.text).slice(1)).toEqual(['Start for solo founders.', 'Then teams.', 'Guests are free.']);
  });

  it('leaves a paragraph both are typing in to each, and their saves merge as before', async () => {
    const { engine, karan, priya, relay } = await twoPages();
    priya.type('solo', 'solo and indie');
    karan.type('Launch', 'Ship');
    relay(karan, priya);
    expect(priya.text('aaaaaaaa')).toBe('Launch for solo and indie founders.');
    await priya.sync.save();
    await karan.sync.save();
    expect(engine.section('plan')!.blocks.find((block) => block.id === 'aaaaaaaa')!.text).toBe('Ship for solo and indie founders.');
  });

  it('stops showing words that no save brings, after a while', async () => {
    const { karan, priya, relay } = await twoPages();
    // Karan's connection dropped after his words went out: his save doesn't arrive.
    karan.live.offline = true;
    karan.type('Then', 'And then');
    relay(karan, priya);
    expect(priya.text('cccccccc')).toBe('And then teams.');
    vi.advanceTimersByTime(LIVE_KEPT_MS + 1500);
    expect(priya.text('cccccccc')).toBe('Then teams.');
  });

  it('sends words at most every LIVE_EVERY_MS, only while someone else is here, and says when nothing is left unsaved', async () => {
    const { karan } = await twoPages();
    karan.type('Then', 'And');
    karan.type('And', 'And then');
    expect(karan.sent).toHaveLength(1);
    vi.advanceTimersByTime(LIVE_EVERY_MS);
    expect(karan.sent).toHaveLength(2);
    expect(karan.sent.at(-1)!.words.blocks.map((block) => block.text)).toEqual(['And then teams.']);
    karan.type('And then', 'Then');
    vi.advanceTimersByTime(1000);
    expect(karan.sent.at(-1)!.words).toEqual({ blocks: [] });
    // Alone in the section, nothing goes.
    useHere.setState({ entries: [here('pkaran', KARAN)] });
    const before = karan.sent.length;
    karan.type('Then', 'After that');
    vi.advanceTimersByTime(1000);
    expect(karan.sent).toHaveLength(before);
  });
});

describe('when words are saved (0.12.1)', () => {
  it('is a second after the last key, and every five seconds while the person types on; they are on the device sooner', async () => {
    const { karan } = await twoPages();
    const start = Date.now();
    karan.type('Then', 'And');
    expect(karan.states).toEqual(['saving']);
    await vi.advanceTimersByTimeAsync(250);
    expect(karan.kept.at(-1)!.at(-1)!.text).toBe('And teams.');
    expect(karan.saves).toEqual([]);
    await vi.advanceTimersByTimeAsync(750);
    expect(karan.saves.map((save) => save.at - start)).toEqual([1000]);
    expect(karan.states.at(-1)).toBe('saved');
    // On and on, never a second without a key: the words don't wait for a pause that never comes.
    const again = Date.now();
    for (let n = 0; n < 24; n++) {
      karan.type(n ? 'teams' : 'And teams', n % 2 ? 'And teams' : 'Now teams');
      await vi.advanceTimersByTimeAsync(500);
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(karan.saves.slice(1).map((save) => save.at - again)).toEqual([5000, 10_000, 12_500]);
  });

  it('carries the words that waited to go out live, which don’t follow it as news', async () => {
    const { karan, priya, passOn } = await twoPages();
    karan.type('Then', 'And');
    karan.type('And', 'And then');
    passOn(karan, priya);
    expect(priya.text('cccccccc')).toBe('And teams.');
    await karan.sync.save();
    await vi.advanceTimersByTimeAsync(2000);
    expect(passOn(karan, priya)).toEqual([]);
    // Live words that say what the save said already make nothing wait for them either.
    priya.together.receive({ type: 'live', from: 'pkaran', section: 'plan', base: 'run.1', blocks: [p('cccccccc', 'And then teams.')] });
    expect(priya.sync.liveShown().size).toBe(0);
    await vi.advanceTimersByTimeAsync(3100);
    expect(togetherIn(priya.editor.state).waiting).toEqual([]);
    expect(priya.text('cccccccc')).toBe('And then teams.');
  });

  it('says so until Quillipi has them, and stays quiet for someone who may only view', async () => {
    const { karan } = await twoPages();
    karan.live.offline = true;
    karan.type('Then', 'And');
    await vi.advanceTimersByTimeAsync(1000);
    expect(karan.states).toEqual(['saving', 'saving', 'offline']);
    karan.live.offline = false;
    await karan.sync.catchUp();
    expect(karan.states.at(-1)).toBe('saved');
  });
});

describe('a paragraph that waits', () => {
  it('waits for Priya while Karan types in it, refuses what she types there, and lets go 3 s after', async () => {
    const { karan, priya, relay } = await twoPages();
    karan.type('$29', '$29 a month');
    relay(karan, priya);
    expect(togetherIn(priya.editor.state).waiting).toEqual([{ block: 'bbbbbbbb', name: 'Karan Bhutak', colour: expect.any(String) }]);
    expect(priya.type('Price', 'Cost')).toBe(false);
    // Elsewhere she types as ever.
    expect(priya.type('Then', 'After')).toBe(true);
    await karan.sync.save();
    vi.advanceTimersByTime(3100);
    expect(togetherIn(priya.editor.state).waiting).toEqual([]);
    expect(priya.type('Price', 'Cost')).toBe(true);
  });

  it('makes nothing wait for someone who is typing in it too, and nothing for someone who only views', async () => {
    const { priya } = await twoPages();
    priya.type('solo', 'indie');
    priya.together.receive({ type: 'typing', from: 'pkaran', section: 'plan', blocks: ['aaaaaaaa', 'cccccccc'] });
    expect(togetherIn(priya.editor.state).waiting.map((entry) => entry.block)).toEqual(['cccccccc']);
    useHere.setState({ entries: [{ ...here('pkaran', KARAN), viewer: true }, here('ppriya', PRIYA)] });
    priya.together.receive({ type: 'typing', from: 'pkaran', section: 'plan', blocks: ['cccccccc'] });
    expect(togetherIn(priya.editor.state).waiting).toEqual([]);
  });
});

describe('cursors', () => {
  it('go between pages as a block and how far into it, and land inside the text', async () => {
    const { karan, priya } = await twoPages();
    const pos = at(karan.editor.state.doc, '$29') + 1;
    karan.editor.view.dispatch(karan.editor.state.tr.setSelection(TextSelection.create(karan.editor.state.doc, pos)));
    const caret = caretOf(karan.editor.state)!;
    expect(caret.head.block).toBe('bbbbbbbb');
    expect(posOf(priya.editor.state.doc, caret.head)).toBe(at(priya.editor.state.doc, '$29') + 1);
    expect(spotOf(priya.editor.state.doc, posOf(priya.editor.state.doc, caret.head)!)).toEqual(caret.head);
    // A spot past the end of shorter words stays in the paragraph; one in a block not here is nowhere.
    expect(posOf(priya.editor.state.doc, { block: 'bbbbbbbb', offset: 999 })).toBeLessThan(at(priya.editor.state.doc, 'Then'));
    expect(posOf(priya.editor.state.doc, { block: 'zzzzzzzz', offset: 1 })).toBeUndefined();
    priya.together.receive({ type: 'caret', from: 'pkaran', section: 'plan', caret });
    expect(togetherIn(priya.editor.state).carets).toEqual([{ from: 'pkaran', name: 'Karan Bhutak', colour: expect.any(String), active: true, caret }]);
    // Karan leaves the section: his cursor goes.
    useHere.setState({ entries: [here('pkaran', KARAN, 'other'), here('ppriya', PRIYA)] });
    priya.together.presence(useHere.getState().entries);
    expect(togetherIn(priya.editor.state).carets).toEqual([]);
  });
});

describe('a click just as news comes in (0.12.1)', () => {
  it('stays where it was made, whether their words come or only their cursor moves', async () => {
    const { karan, priya, relay } = await twoPages();
    const { editor, together } = karan;
    // As in a browser: a click moves the page's own cursor at once, and the editor hears of it later,
    // by an event; and with each change the editor puts the page's cursor where it thinks it is.
    let cursor = 1;
    const apply = editor.view.dispatch;
    editor.view.dispatch = (transaction) => {
      const state = apply(transaction);
      cursor = state.selection.head;
      return state;
    };
    const browser = new EventTarget();
    browser.addEventListener('selectionchange', () => {
      if (cursor !== editor.state.selection.head) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, cursor)));
    });
    vi.stubGlobal('document', browser);
    try {
      const click = (word: string) => (cursor = at(editor.state.doc, word));
      const before = () => editor.state.doc.textBetween(editor.state.selection.head, editor.state.doc.content.size, ' ');

      priya.type('$29', '$29 a month');
      click('teams');
      relay(priya, karan);
      expect(karan.text('bbbbbbbb')).toBe('Price is $29 a month.');
      expect(before()).toBe('teams.');

      click('solo');
      together.receive({ type: 'caret', from: 'ppriya', section: 'plan', caret: { anchor: { block: 'cccccccc', offset: 1 }, head: { block: 'cccccccc', offset: 5 } } });
      expect(togetherIn(editor.state).carets).toHaveLength(1);
      expect(before()).toMatch(/^solo founders/);
    } finally {
      vi.stubGlobal('document', undefined);
    }
  });
});

describe("a kept version's card, between two people", () => {
  const NOW = Date.UTC(2026, 11, 19, 12);
  const kept = (how: Conflict['how']): Conflict => ({ id: 'k1', section: 'plan', block: 'aaaaaaaa', after: null, how, by: { kind: 'person', name: 'Priya Shah', id: '9001' }, savedBy: { kind: 'person', name: 'Karan Bhutak', id: '583231' }, at: NOW - 2 * 60_000 });

  it('names whose save met your words', () => {
    expect(keptWords(kept('replaced'), 'p', NOW)).toEqual({ title: 'Your version, kept for you', line: 'Karan Bhutak’s edit replaced it 2m ago.', legend: 'Red: Karan Bhutak’s, in the page · green: yours', use: 'Use yours', merge: true });
    expect(keptWords(kept('deleted'), 'p', NOW)).toEqual({ title: 'Your version, kept for you', line: 'Karan Bhutak deleted this paragraph 2m ago, after you had changed it.', restore: 'Put it back' });
    expect(keptWords(kept('kept'), 'task', NOW)).toEqual({ title: 'Karan Bhutak was editing this task', line: 'You deleted it, but Karan Bhutak’s edit kept it (2m ago).', remove: 'Delete it' });
    expect(clipLabel(kept('replaced'))).toBe('Your version is kept for you, after Karan Bhutak’s edit: show it');
    expect(clipLabel(kept('kept'))).toBe('Karan Bhutak was editing this, so it stays: show');
    // Your own two windows, as before.
    const mine = { ...kept('replaced'), savedBy: { kind: 'person' as const, name: 'Priya Shah', id: '9001' } };
    expect(keptWords(mine, 'p', NOW).title).toBe('Your other version, kept for you');
  });

  it('is what the engine keeps when one person’s save replaced another’s words', async () => {
    const { engine, karan, priya } = await twoPages();
    // Both change the same words; neither page has seen the other's yet.
    priya.type('solo', 'indie');
    karan.type('solo', 'small');
    await priya.sync.save();
    await karan.sync.save();
    const [conflict] = engine.conflicts(PRIYA);
    expect(conflict).toMatchObject({ how: 'replaced', by: { kind: 'person', id: '9001' }, savedBy: { kind: 'person', id: '583231' } });
    expect(keptWords(conflict!, 'p', Date.now()).line).toMatch(/^Karan Bhutak’s edit replaced it/);
  });
});
