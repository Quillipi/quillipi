/**
 * Two people's pages of one section, for the tests of living together (0.12.0 and 0.12.1), run in Node
 * with the editor's own document and the real engine: Karan's and Priya's, each with its sync behind a
 * stand-in connection. Saves and typing go to the engine as that page's person, and the engine's news
 * to the other page with whose it was. What the room would pass on waits until a test passes it.
 */
import { type Block, type HereEntry, type LiveServerMessage, type LiveWords, type Person, type Pointing, type SectionData, type ServerMessage } from '@inklog/core';
import { EditorApi, Engine, MemoryStore, initNotebook } from '@inklog/engine';
import { getSchema } from '@tiptap/core';
import { Node } from '@tiptap/pm/model';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import { vi } from 'vitest';

vi.stubGlobal('location', new URL('http://127.0.0.1/n/test'));
const { blocksToDoc, docToBlocks, touchedBlocks } = await import('../src/editor/convert');
const { editorExtensions } = await import('../src/editor/schema');
const { SectionSync } = await import('../src/editor/sync');
const { TogetherInSection } = await import('../src/editor/together');
const { togetherPlugin } = await import('../src/editor/presence');
const { useHere, watched } = await import('../src/here');

export const schema = getSchema(editorExtensions());
export const KARAN: Person = { id: '583231', login: 'Ki-karan', name: 'Karan Bhutak', email: '583231+Ki-karan@users.noreply.github.com' };
export const PRIYA: Person = { id: '9001', login: 'priya', name: 'Priya Shah', email: '9001+priya@users.noreply.github.com' };
export const p = (id: string, text: string): Block => ({ id, type: 'p', text });

/** Forgets who is here, and gives the clock back. */
export function nobodyHere(): void {
  vi.useRealTimers();
  useHere.setState({ entries: [], ais: [], aisAt: 0, following: undefined, last: undefined, note: undefined });
}

/** A stand-in for TipTap's editor: its document, with the together plugin, and transactions, without a page. */
export function standIn(blocks: readonly Block[]) {
  const editor = {
    isDestroyed: false,
    isFocused: true,
    schema,
    state: EditorState.create({ schema, doc: Node.fromJSON(schema, blocksToDoc(blocks)), plugins: [togetherPlugin()] }),
    view: { dispatch: (transaction: Transaction) => (editor.state = editor.state.apply(transaction)) },
  };
  return editor;
}

/** Where a word is in a page. */
export function at(doc: Node, word: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(word)) found = pos + node.text!.indexOf(word);
  });
  return found;
}

export const here = (id: string, person: Person, section = 'plan', active = true): HereEntry => ({ id, person: { id: person.id, name: person.name, login: person.login }, colour: person === KARAN ? 0 : 1, section, active });

/** The section both have open unless a test gives another: a heading and three paragraphs. */
const LINES = [p('aaaaaaaa', 'Launch for solo founders.'), p('bbbbbbbb', 'Price is $29.'), p('cccccccc', 'Then teams.')];

export async function twoPages(lines: Block[] = LINES) {
  vi.useFakeTimers({ now: new Date('2026-12-19T10:00:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'plan', person: KARAN });
  const engine = await Engine.fromStore(store, 'plan', { owner: KARAN });
  await engine.createSection('Plan');
  const heading = engine.section('plan')!.blocks[0]!;
  engine.save('plan', engine.section('plan')!.version, [heading, ...lines], [], KARAN);
  await engine.flush();
  const api = new EditorApi<object>(engine);
  useHere.setState({ entries: [here('pkaran', KARAN), here('ppriya', PRIYA)] });

  const page = (person: Person, id: string, viewer = false) => {
    /** What went to the room: live words by themselves, and everything the others would hear, in order. */
    const sent: { section: string; base: string; words: LiveWords; pointer?: Pointing }[] = [];
    const out: LiveServerMessage[] = [];
    const kept: Block[][] = [];
    const say = (message: LiveServerMessage) => void (wired ? wired(message) : out.push(message));
    let wired: ((message: LiveServerMessage) => void) | undefined;
    const saves: { at: number; blocks: Block[] }[] = [];
    const states: string[] = [];
    const sought: string[] = [];
    const data = engine.section('plan')! as SectionData;
    const editor = standIn(data.blocks);
    const live = {
      offline: false,
      save(section: string, base: string, blocks: Block[], from: Block[] = []) {
        if (live.offline) return Promise.reject(new Error('The connection to Quillipi was lost.'));
        saves.push({ at: Date.now(), blocks });
        return Promise.resolve(api.receive(JSON.stringify({ type: 'save', request: 1, section, base, blocks, ...(from.length ? { from } : {}) }), live, person) as Extract<ServerMessage, { type: 'saved' }>);
      },
      typing(section: string, blocks: string[]) {
        api.receive(JSON.stringify({ type: 'typing', section, blocks }), live, person);
        say({ type: 'typing', from: id, section, blocks });
      },
      liveWords(section: string, base: string, words: LiveWords, _caret?: unknown, pointer?: Pointing) {
        sent.push({ section, base, words, ...(pointer ? { pointer } : {}) });
        say({ type: 'live', from: id, section, base, ...words, ...(pointer ? { pointer } : {}) });
      },
      pointer(section: string, pointing: Pointing) {
        say({ type: 'pointer', from: id, section, ...pointing });
      },
      caret() {},
    };
    const draft = { key: id, keep: (value: { blocks: Block[] }) => kept.push(value.blocks), drop: () => {} };
    const me = () => person;
    const sync: InstanceType<typeof SectionSync> = new SectionSync('plan', editor as never, data, live as never, (state) => states.push(state), {
      draft: draft as never,
      writes: () => !viewer,
      watched: () => watched(useHere.getState().entries, 'plan', person),
      onLive: () => together.refresh(),
    });
    const together = new TogetherInSection('plan', editor as never, sync, live as never, me, (place) => sought.push(`${place.block} ${place.offset}`));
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
    const blocks = () => docToBlocks(editor.state.doc);
    /** From now on what this page says reaches the other at once, in its order with the saves, as in a room. */
    const wire = (to: { together: InstanceType<typeof TogetherInSection> }) => (wired = (message) => to.together.receive(message));
    return { id, person, editor, sync, together, sent, out, wire, kept, saves, states, sought, type, live, blocks, text: (block: string) => blocks().find((candidate) => candidate.id === block)?.text };
  };
  type Page = ReturnType<typeof page>;
  const karan = page(KARAN, 'pkaran');
  const priya = page(PRIYA, 'ppriya');
  /** Passes a page's newest live words to the other, as the room would. */
  const relay = (from: Page, to: Page) => {
    const last = from.sent.at(-1);
    if (last) to.together.receive({ type: 'live', from: from.id, section: 'plan', base: last.base, ...last.words });
  };
  /** Passes everything a page sent since the last time to the other, and says what. */
  const passOn = (from: Page, to: Page) => {
    const messages = from.out.splice(0);
    for (const message of messages) to.together.receive(message);
    return messages;
  };
  api.listen((update, except) => {
    for (const each of [karan, priya]) {
      if (each.live === except) continue;
      const message = update(each.person);
      if (message.type !== 'section') continue;
      const before = each.editor.state.doc;
      const by = message.actor.kind === 'person' && message.actor.person ? [message.actor.person.id === KARAN.id ? 'pkaran' : 'ppriya'] : [];
      each.sync.receive(message.version, message.blocks, by);
      if (message.actor.kind === 'agent') each.together.aiWrote(message.actor, before);
    }
  });
  /** What the app does with the notebook's info: who of the AIs is at work, as the person given reads it. */
  const hearInfo = (person = KARAN) => {
    useHere.getState().setAis(engine.info(person).ais ?? [], Date.now());
    karan.together.refresh();
    priya.together.refresh();
  };
  return { engine, karan, priya, page, relay, passOn, hearInfo };
}
