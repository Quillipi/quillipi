/**
 * The editor's side of a person and an AI on one block (0.7.1), run in Node with the editor's own
 * document and the real engine behind a stand-in live connection: the typing signal, changes from
 * elsewhere shown without moving the cursor, pins carried in saves, and the words a kept version's
 * card shows.
 */
import { type AgentActor, type Block, type Conflict, type SectionData, type ServerMessage, blockHash } from '@inklog/core';
import { EditorApi, Engine, MemoryStore, initNotebook, runTool } from '@inklog/engine';
import { getSchema } from '@tiptap/core';
import { Node } from '@tiptap/pm/model';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The schema's image and drawing views import the editor's API module, which reads the page's address.
vi.stubGlobal('location', new URL('http://127.0.0.1/n/test'));
const { blocksToDoc, docToBlocks, showBlocks, touchedBlocks } = await import('../src/editor/convert');
const { editorExtensions } = await import('../src/editor/schema');
const { SectionSync } = await import('../src/editor/sync');
const { clipLabel, keptWords, withBlock } = await import('../src/kept');

const schema = getSchema(editorExtensions());
const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };
const p = (id: string, text: string): Block => ({ id, type: 'p', text });

afterEach(() => {
  vi.useRealTimers();
});

/** A stand-in for TipTap's editor: its document and transactions, without a page. */
function standIn(blocks: readonly Block[]) {
  const editor = {
    isDestroyed: false,
    schema,
    state: EditorState.create({ schema, doc: Node.fromJSON(schema, blocksToDoc(blocks)) }),
    view: { dispatch: (transaction: Transaction) => (editor.state = editor.state.apply(transaction)) },
  };
  return editor;
}

/** Where the text `word` starts in the document. */
function at(doc: Node, word: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(word)) found = pos + node.text!.indexOf(word);
  });
  return found;
}

describe('the blocks a transaction touched', () => {
  it('names the block typed in, a block deleted with a selection, and both halves of a split', () => {
    const editor = standIn([p('aaaaaaaa', 'One two.'), p('bbbbbbbb', 'Three four.'), p('cccccccc', 'Five.')]);
    const typed = editor.state.tr.insertText('!', at(editor.state.doc, 'two') + 3);
    expect(touchedBlocks(typed)).toEqual(['aaaaaaaa']);
    // Selecting from inside a into c and deleting takes b with it.
    const deleted = editor.state.tr.delete(at(editor.state.doc, 'two'), at(editor.state.doc, 'Five'));
    expect(touchedBlocks(deleted).sort()).toEqual(['aaaaaaaa', 'bbbbbbbb', 'cccccccc']);
    const split = editor.state.tr.split(at(editor.state.doc, 'four'));
    expect(touchedBlocks(split)).toContain('bbbbbbbb');
    expect(touchedBlocks(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2)))).toEqual([]);
  });
});

describe('showing a change from elsewhere', () => {
  it('changes only the words that differ, so the cursor stays where the person is typing', () => {
    const editor = standIn([p('aaaaaaaa', 'Quillipi is fast and cheap for small teams.'), p('bbbbbbbb', 'Two.')]);
    const cursor = at(editor.state.doc, 'fast') + 4; // after "fast"
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, cursor)));
    showBlocks(editor as never, [p('aaaaaaaa', 'Quillipi is fast and cheap for solo founders.'), p('bbbbbbbb', 'Two.')], { fromElsewhere: true });
    expect(docToBlocks(editor.state.doc)[0]!.text).toBe('Quillipi is fast and cheap for solo founders.');
    expect(editor.state.selection.from).toBe(cursor);
    // A change before the cursor moves it with the words.
    showBlocks(editor as never, [p('aaaaaaaa', 'Now Quillipi is fast and cheap for solo founders.'), p('bbbbbbbb', 'Two.')], { fromElsewhere: true });
    expect(editor.state.doc.textBetween(editor.state.selection.from - 4, editor.state.selection.from)).toBe('fast');
  });

  it('adds, removes and reorders whole blocks too', () => {
    const editor = standIn([p('aaaaaaaa', 'One.'), p('bbbbbbbb', 'Two.'), p('cccccccc', 'Three.')]);
    const target = [p('cccccccc', 'Three.'), p('aaaaaaaa', 'One.'), p('dddddddd', 'Four.')];
    showBlocks(editor as never, target, { fromElsewhere: false });
    expect(docToBlocks(editor.state.doc)).toEqual(target);
  });

  it('reads and makes only the paragraph that changed, however long the section (0.14.0)', () => {
    const editor = standIn(Array.from({ length: 200 }, (_, n) => p(`para${String(n).padStart(4, '0')}`, `Paragraph **${n}**.`)));
    const before = docToBlocks(editor.state.doc);
    const made = vi.spyOn(schema, 'nodeFromJSON');
    showBlocks(editor as never, before.with(7, { ...before[7]!, text: 'Someone types here.' }), { fromElsewhere: true });
    expect(made).toHaveBeenCalledTimes(2); // the paragraph, and the text in it
    made.mockRestore();
    const after = docToBlocks(editor.state.doc);
    expect(after.flatMap((block, n) => (block === before[n] ? [] : [n]))).toEqual([7]);
    expect(after[7]!.text).toBe('Someone types here.');
  });
});

/** The engine behind a live connection that can hold its replies, and the open section's sync. */
async function opened() {
  vi.useFakeTimers({ now: new Date('2026-12-07T10:00:00Z'), toFake: ['Date'] });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'plan', person: KARAN });
  const engine = await Engine.fromStore(store);
  await engine.createSection('Plan');
  const heading = engine.section('plan')!.blocks[0]!.id;
  await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: 'vcla1', ops: [{ op: 'insert', after: heading, text: 'Quillipi is fast and cheap for small teams.' }] });
  vi.setSystemTime(Date.now() + 5 * 60_000);
  await engine.commit('Plan');
  const intro = engine.section('plan')!.blocks[1]!.id;
  const api = new EditorApi<object>(engine);

  const typing: string[][] = [];
  const held: (() => void)[] = [];
  const live = {
    holding: false,
    save(section: string, base: string, blocks: Block[], from: Block[] = []) {
      const reply = api.receive(JSON.stringify({ type: 'save', request: 1, section, base, blocks, ...(from.length ? { from } : {}) }), live, engine.owner) as Extract<ServerMessage, { type: 'saved' }>;
      if (!live.holding) return Promise.resolve(reply);
      return new Promise((resolve) => held.push(() => resolve(reply)));
    },
    typing(_section: string, blocks: string[]) {
      typing.push(blocks);
      api.receive(JSON.stringify({ type: 'typing', section: 'plan', blocks }), live, engine.owner);
    },
  };
  const data = engine.section('plan')! as SectionData;
  const editor = standIn(data.blocks);
  const sync = new SectionSync('plan', editor as never, data, live as never, () => {});
  const news: { version: string; blocks: Block[] }[] = [];
  api.listen((update, except) => {
    const message = update(engine.owner);
    if (except !== live && message.type === 'section') news.push({ version: message.version, blocks: message.blocks });
  });
  /** The person types: the editor's change, then what SectionView does with it. */
  const type = (from: string, to: string) => {
    const start = at(editor.state.doc, from);
    const transaction = editor.state.tr.insertText(to, start, start + from.length);
    editor.view.dispatch(transaction);
    sync.typing(touchedBlocks(transaction));
  };
  const deliver = () => {
    for (const { version, blocks } of news.splice(0)) sync.receive(version, blocks);
  };
  const shown = () => docToBlocks(editor.state.doc)[1]!.text;
  return { engine, sync, live, typing, held, type, deliver, shown, intro, close: () => sync.close() };
}

describe('the open section, with an AI at work', () => {
  it('tells Quillipi the person is typing at most every 2 seconds for each block, so AIs wait', async () => {
    const { engine, typing, type, intro, close } = await opened();
    type('fast', 'quick');
    type('quick', 'quicker');
    expect(typing).toEqual([[intro]]);
    vi.setSystemTime(Date.now() + 2000);
    type('quicker', 'quickest');
    expect(typing).toEqual([[intro], [intro]]);
    const read = engine.section('plan')!.blocks[1]!;
    expect(await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: 'vcla1', ops: [{ op: 'replace', id: intro, base: blockHash(read), text: 'x' }] })).toMatch(/Karan is typing in it now/);
    close();
  });

  it("keeps the person's words over an AI's same words, and the save has Quillipi keep the AI's", async () => {
    const { engine, sync, type, deliver, shown, intro, close } = await opened();
    const read = engine.section('plan')!.blocks[1]!;
    // Claude's edit lands before the person's first keystroke reaches Quillipi.
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: 'vcla1', ops: [{ op: 'replace', id: intro, base: blockHash(read), text: 'Quillipi is rapid and cheap for small teams.' }] });
    type('fast', 'quick');
    deliver();
    expect(shown()).toBe('Quillipi is quick and cheap for small teams.');
    await sync.save();
    expect(engine.section('plan')!.blocks[1]!.text).toBe('Quillipi is quick and cheap for small teams.');
    expect(engine.conflicts()).toEqual([expect.objectContaining({ block: intro, how: 'replaced', by: { kind: 'agent', name: 'Claude via claude.ai' } })]);
    expect(engine.conflict(engine.conflicts()[0]!.id)?.theirs?.text).toBe('Quillipi is rapid and cheap for small teams.');
    close();
  });

  it("merges an AI's other words at once, and settles when news came before the save's reply", async () => {
    const { engine, sync, live, held, type, deliver, shown, intro, close } = await opened();
    const read = engine.section('plan')!.blocks[1]!;
    // Claude's edit came in just before the person's keystroke; its news hasn't reached the editor
    // when the save goes, so Quillipi merges the save with it.
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: 'vcla1', ops: [{ op: 'replace', id: intro, base: blockHash(read), text: 'Quillipi is fast and cheap for solo founders.' }] });
    type('fast', 'quick');
    live.holding = true;
    const saving = sync.save();
    deliver();
    expect(shown()).toBe('Quillipi is quick and cheap for solo founders.');
    held.shift()!();
    await saving;
    expect(engine.section('plan')!.blocks[1]!.text).toBe('Quillipi is quick and cheap for solo founders.');
    expect(await sync.settle()).toBe(true);
    expect(engine.conflicts()).toEqual([]);
    close();
  });
});

describe("a kept version's card", () => {
  const NOW = Date.UTC(2026, 11, 7, 12);
  const kept = (how: Conflict['how'], kind: 'agent' | 'person'): Conflict => ({ id: 'k1', section: 'plan', block: 'aaaaaaaa', after: null, how, by: { kind, name: kind === 'agent' ? 'ChatGPT' : 'Karan' }, at: NOW - 2 * 60_000 });

  it('says what happened, whose it is, and what can be done', () => {
    expect(keptWords(kept('replaced', 'agent'), 'p', NOW)).toEqual({ title: 'ChatGPT’s version, kept for you', line: 'Your edit replaced it 2m ago.', legend: 'Red: yours now · green: ChatGPT’s', use: 'Use ChatGPT’s', merge: true });
    expect(keptWords(kept('deleted', 'agent'), 'table', NOW)).toEqual({ title: 'ChatGPT’s version, kept for you', line: 'You deleted this table 2m ago, after ChatGPT had changed it.', restore: 'Put it back' });
    expect(keptWords(kept('kept', 'agent'), 'p', NOW)).toEqual({ title: 'ChatGPT deleted this paragraph', line: 'You were editing it, so it stays (2m ago).', remove: 'Delete it' });
    expect(keptWords(kept('replaced', 'person'), 'p', NOW)).toMatchObject({ title: 'Your other version, kept for you', use: 'Use it', merge: true });
    expect(keptWords(kept('deleted', 'person'), 'canvas', NOW).line).toBe('You deleted this drawing 2m ago, after changing it in another window.');
    expect(keptWords(kept('kept', 'person'), 'task', NOW).title).toBe('Your other window deleted this task');
    expect(clipLabel(kept('replaced', 'agent'))).toBe('ChatGPT’s version is kept for you: show it');
    const long = { ...kept('replaced', 'agent'), by: { kind: 'agent' as const, name: 'Claude via claude.ai' } };
    expect(keptWords(long, 'p', NOW)).toMatchObject({ title: 'Claude via claude.ai’s version, kept for you', use: 'Use this version' });
  });

  it('puts a version in its place, after the block it followed, or at the top, and takes one out', () => {
    const page = [p('aaaaaaaa', 'One.'), p('bbbbbbbb', 'Two.')];
    expect(withBlock(page, 'bbbbbbbb', p('x', 'Two, kept.'), 'aaaaaaaa')).toEqual([p('aaaaaaaa', 'One.'), p('bbbbbbbb', 'Two, kept.')]);
    expect(withBlock(page, 'cccccccc', p('x', 'Back.'), 'aaaaaaaa')).toEqual([p('aaaaaaaa', 'One.'), p('cccccccc', 'Back.'), p('bbbbbbbb', 'Two.')]);
    expect(withBlock(page, 'cccccccc', p('x', 'Back.'), null)[0]).toEqual(p('cccccccc', 'Back.'));
    expect(withBlock(page, 'cccccccc', p('x', 'Back.'), 'gone0000')[0]).toEqual(p('cccccccc', 'Back.'));
    expect(withBlock(page, 'aaaaaaaa', null, null)).toEqual([p('bbbbbbbb', 'Two.')]);
  });
});
