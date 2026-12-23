/**
 * Live together (0.12.0), run in Node with the editor's own document and the real engine behind
 * stand-in live connections, for two people in one section: words shown as they are typed and never
 * saved by anyone else, new and removed paragraphs, both typing in one paragraph, words that stop
 * coming, what goes out and when; a paragraph that waits, with typing in it refused; cursors as
 * Spots; and a kept version's card when another person's save met your words.
 */
import { type Block, type Conflict, type HereEntry, LIVE_EVERY_MS, LIVE_KEPT_MS, type LiveWords, type Person, type SectionData, type ServerMessage } from '@inklog/core';
import { EditorApi, Engine, MemoryStore, initNotebook } from '@inklog/engine';
import { getSchema } from '@tiptap/core';
import { Node } from '@tiptap/pm/model';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('location', new URL('http://127.0.0.1/n/test'));
const { blocksToDoc, docToBlocks, touchedBlocks } = await import('../src/editor/convert');
const { editorExtensions } = await import('../src/editor/schema');
const { SectionSync } = await import('../src/editor/sync');
const { TogetherInSection } = await import('../src/editor/together');
const { blockIndex, caretOf, posOf, spotOf, togetherIn, togetherPlugin } = await import('../src/editor/presence');
const { useHere, watched } = await import('../src/here');
const { clipLabel, keptWords } = await import('../src/kept');

const schema = getSchema(editorExtensions());
const KARAN: Person = { id: '583231', login: 'Ki-karan', name: 'Karan Bhutak', email: '583231+Ki-karan@users.noreply.github.com' };
const PRIYA: Person = { id: '9001', login: 'priya', name: 'Priya Shah', email: '9001+priya@users.noreply.github.com' };
const p = (id: string, text: string): Block => ({ id, type: 'p', text });

afterEach(() => {
  vi.useRealTimers();
  useHere.setState({ entries: [], following: undefined, note: undefined });
});

/** A stand-in for TipTap's editor: its document, with the together plugin, and transactions, without a page. */
function standIn(blocks: readonly Block[]) {
  const editor = {
    isDestroyed: false,
    isFocused: true,
    schema,
    state: EditorState.create({ schema, doc: Node.fromJSON(schema, blocksToDoc(blocks)), plugins: [togetherPlugin()] }),
    view: { dispatch: (transaction: Transaction) => (editor.state = editor.state.apply(transaction)) },
  };
  return editor;
}

function at(doc: Node, word: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(word)) found = pos + node.text!.indexOf(word);
  });
  return found;
}

const here = (id: string, person: Person, section = 'plan', active = true): HereEntry => ({ id, person: { id: person.id, name: person.name, login: person.login }, colour: person === KARAN ? 0 : 1, section, active });

/**
 * The engine, and Karan's and Priya's pages of one section, each with its sync behind a stand-in
 * connection: saves and typing go to the engine as that page's person, live words to the other page
 * as the room would pass them, and the engine's news to the other page with whose it was.
 */
async function twoPages() {
  vi.useFakeTimers({ now: new Date('2026-12-19T10:00:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'plan', person: KARAN });
  const engine = await Engine.fromStore(store, 'plan', { owner: KARAN });
  await engine.createSection('Plan');
  const heading = engine.section('plan')!.blocks[0]!;
  engine.save('plan', engine.section('plan')!.version, [heading, p('aaaaaaaa', 'Launch for solo founders.'), p('bbbbbbbb', 'Price is $29.'), p('cccccccc', 'Then teams.')], [], KARAN);
  await engine.flush();
  const api = new EditorApi<object>(engine);
  useHere.setState({ entries: [here('pkaran', KARAN), here('ppriya', PRIYA)] });

  const page = (person: Person, id: string) => {
    const sent: { section: string; base: string; words: LiveWords }[] = [];
    const kept: Block[][] = [];
    const data = engine.section('plan')! as SectionData;
    const editor = standIn(data.blocks);
    const live = {
      offline: false,
      save(section: string, base: string, blocks: Block[], from: Block[] = []) {
        if (live.offline) return Promise.reject(new Error('The connection to Quillipi was lost.'));
        return Promise.resolve(api.receive(JSON.stringify({ type: 'save', request: 1, section, base, blocks, ...(from.length ? { from } : {}) }), live, person) as Extract<ServerMessage, { type: 'saved' }>);
      },
      typing(section: string, blocks: string[]) {
        api.receive(JSON.stringify({ type: 'typing', section, blocks }), live, person);
      },
      liveWords(section: string, base: string, words: LiveWords) {
        sent.push({ section, base, words });
      },
      caret() {},
    };
    const draft = { key: id, keep: (value: { blocks: Block[] }) => kept.push(value.blocks), drop: () => {} };
    const me = () => person;
    const sync: InstanceType<typeof SectionSync> = new SectionSync('plan', editor as never, data, live as never, () => {}, {
      draft: draft as never,
      watched: () => watched(useHere.getState().entries, 'plan', person),
      onLive: () => together.liveChanged(),
    });
    const together = new TogetherInSection('plan', editor as never, sync, live as never, me);
    const type = (from: string, to: string) => {
      const start = at(editor.state.doc, from);
      const transaction = editor.state.tr.insertText(to, start, start + from.length);
      const before = editor.state;
      editor.view.dispatch(transaction);
      if (editor.state === before) return false;
      sync.typing(touchedBlocks(transaction));
      sync.edited();
      return true;
    };
    return { id, person, editor, sync, together, sent, kept, type, live, text: (block: string) => docToBlocks(editor.state.doc).find((candidate) => candidate.id === block)?.text };
  };
  const karan = page(KARAN, 'pkaran');
  const priya = page(PRIYA, 'ppriya');
  /** Passes Karan's newest live words to Priya's page, as the room would. */
  const relay = (from: typeof karan, to: typeof priya) => {
    const last = from.sent.at(-1);
    if (last) to.together.receive({ type: 'live', from: from.id, section: 'plan', base: last.base, ...last.words });
  };
  api.listen((update, except) => {
    const message = update(KARAN);
    if (message.type !== 'section') return;
    for (const page of [karan, priya]) {
      if (page.live === except) continue;
      const by = message.actor.kind === 'person' && message.actor.person ? [message.actor.person.id === KARAN.id ? 'pkaran' : 'ppriya'] : [];
      page.sync.receive(message.version, message.blocks, by);
    }
  });
  return { engine, karan, priya, relay };
}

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
