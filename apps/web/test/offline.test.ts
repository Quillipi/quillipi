/**
 * Words written offline, and a page that goes before they are saved (0.7.2), run in Node with the
 * editor's own document and the real engine behind a stand-in live connection that can drop: the
 * catch-up save when the connection comes back, a room that napped meanwhile, and words kept on the
 * device and taken back by the next page, as a phone's freed app or a tab closed offline needs.
 */
import { type AgentActor, type Block, type SectionData, type ServerMessage, blockHash, takeBack } from '@inklog/core';
import { EditorApi, Engine, MemoryStore, initNotebook, runTool } from '@inklog/engine';
import { getSchema } from '@tiptap/core';
import { Node } from '@tiptap/pm/model';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The schema's image and drawing views import the editor's API module, which reads the page's address.
vi.stubGlobal('location', new URL('http://127.0.0.1/n/test'));
const { blocksToDoc, docToBlocks, touchedBlocks } = await import('../src/editor/convert');
const { editorExtensions } = await import('../src/editor/schema');
const { SectionSync } = await import('../src/editor/sync');
const { Drafts } = await import('../src/editor/drafts');

const schema = getSchema(editorExtensions());
const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };

afterEach(() => {
  vi.useRealTimers();
});

/** Local storage as a Map. */
function shelf() {
  const items = new Map<string, string>();
  return {
    items,
    get length() {
      return items.size;
    },
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

/** A notebook with a committed paragraph by Claude, the device's storage, and pages that open its section. */
async function notebook() {
  vi.useFakeTimers({ now: new Date('2026-12-08T10:00:00Z'), toFake: ['Date'] });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'plan', person: KARAN });
  let engine = await Engine.fromStore(store);
  await engine.createSection('Plan');
  const heading = engine.section('plan')!.blocks[0]!.id;
  await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: 'vcla1', ops: [{ op: 'insert', after: heading, text: 'Quillipi is fast and cheap for small teams.' }] });
  vi.setSystemTime(Date.now() + 5 * 60_000);
  await engine.commit('Plan');
  const intro = engine.section('plan')!.blocks[1]!.id;
  let api = new EditorApi<object>(engine);
  const device = shelf();
  /** The windows open on the device, which a window's drafts may not take back. */
  const open = new Set<string>();
  let saves = 0;

  /** The live connection: saves go to the engine while online; news comes only while online. */
  const live = {
    online: true,
    holding: false,
    held: [] as { reply: ServerMessage; resolve: (reply: ServerMessage) => void; reject: (error: Error) => void }[],
    save(section: string, base: string, blocks: Block[], from: Block[] = []) {
      if (!live.online) return Promise.reject(new Error('Not connected to Quillipi.'));
      saves++;
      const reply = api.receive(JSON.stringify({ type: 'save', request: saves, section, base, blocks, ...(from.length ? { from } : {}) }), live, engine.owner) as ServerMessage;
      if (!live.holding) return Promise.resolve(reply);
      return new Promise((resolve, reject) => live.held.push({ reply, resolve, reject }));
    },
    typing() {},
    /** The connection drops: whatever waited hears so. */
    drop() {
      live.online = false;
      for (const waiting of live.held.splice(0)) waiting.reject(new Error('The connection to Quillipi was lost.'));
    },
  };

  /** A page opening the section in a window, as SectionView does: Quillipi's text with the kept words taken back. */
  async function page(window: string) {
    open.add(window);
    const drafts = new Drafts(device, window, async () => new Set([...open].filter((other) => other !== window)));
    const initial = engine.section('plan')! as SectionData;
    const found = await drafts.toTakeBack('plan', 'plan');
    const { blocks, pins } = takeBack(initial.blocks, found);
    const state = { doc: EditorState.create({ schema, doc: Node.fromJSON(schema, blocksToDoc(blocks)) }) };
    const editor = {
      isDestroyed: false,
      schema,
      get state() {
        return state.doc;
      },
      view: { dispatch: (transaction: Transaction) => (state.doc = state.doc.apply(transaction)) },
    };
    const draft = drafts.of('plan', 'plan');
    const sync = new SectionSync('plan', editor as never, initial, live as never, () => {}, { draft, pins });
    drafts.forget(found.map((kept) => kept.key).filter((key) => key !== draft.key));
    const news: { version: string; blocks: Block[] }[] = [];
    const stop = api.listen((update, except) => {
      const message = update(engine.owner);
      if (live.online && except !== live && message.type === 'section') news.push({ version: message.version, blocks: message.blocks });
    });
    return {
      sync,
      tookBack: found.length > 0,
      type(from: string, to: string) {
        let start = -1;
        editor.state.doc.descendants((node, pos) => {
          if (start < 0 && node.isText && node.text!.includes(from)) start = pos + node.text!.indexOf(from);
        });
        const transaction = editor.state.tr.insertText(to, start, start + from.length);
        editor.view.dispatch(transaction);
        sync.typing(touchedBlocks(transaction));
      },
      deliver: () => news.splice(0).forEach(({ version, blocks }) => sync.receive(version, blocks)),
      text: () => docToBlocks(editor.state.doc)[1]!.text,
      /** The page goes without a word: a phone frees the app, the battery dies. */
      gone() {
        stop();
        open.delete(window);
        editor.isDestroyed = true;
      },
    };
  }

  const claude = async (text: string) => {
    const read = engine.section('plan')!.blocks[1]!;
    return runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: 'vcla1', ops: [{ op: 'replace', id: intro, base: blockHash(read), text }] });
  };

  return {
    get engine() {
      return engine;
    },
    /** The room naps and wakes: a new engine on the same files, knowing no versions from before. */
    async nap() {
      await engine.flush();
      engine = await Engine.fromStore(store);
      api = new EditorApi<object>(engine);
    },
    intro,
    live,
    device,
    page,
    claude,
    saves: () => saves,
    quillipi: () => engine.section('plan')!.blocks[1]!.text,
  };
}

describe('words written offline, when the connection comes back', () => {
  it('keeps them on the device while the save fails, saves them at once on catching up, then lets the copy go', async () => {
    const { live, device, page, quillipi } = await notebook();
    const tab = await page('w1');
    live.drop();
    tab.type('fast', 'quick');
    await tab.sync.save();
    expect(device.items.size).toBe(1);
    live.online = true;
    await tab.sync.catchUp();
    expect(quillipi()).toBe('Quillipi is quick and cheap for small teams.');
    expect(device.items.size).toBe(0);
  });

  it("catches up on news missed while offline from a save's answer, with nothing unsaved", async () => {
    const { live, device, page, claude, engine } = await notebook();
    const tab = await page('w1');
    live.drop();
    await claude('Quillipi is fast and cheap for solo founders.');
    live.online = true;
    await tab.sync.catchUp();
    expect(tab.text()).toBe('Quillipi is fast and cheap for solo founders.');
    expect(engine.conflicts()).toEqual([]);
    expect(device.items.size).toBe(0);
  });

  it("merges an AI's other words, and where it changed the same words keeps the person's, with the AI's version kept, as M5 does online", async () => {
    const { live, page, claude, engine, quillipi } = await notebook();
    const tab = await page('w1');
    live.drop();
    tab.type('fast', 'quick');
    await tab.sync.save();
    await claude('Quillipi is fast and cheap for solo founders.');
    live.online = true;
    await tab.sync.catchUp();
    expect(quillipi()).toBe('Quillipi is quick and cheap for solo founders.');
    expect(tab.text()).toBe('Quillipi is quick and cheap for solo founders.');
    expect(engine.conflicts()).toEqual([]);
    // Offline again; past the 4 seconds AIs wait after Karan's save, Claude changes the same word.
    live.drop();
    tab.type('quick', 'quicker');
    await tab.sync.save();
    vi.setSystemTime(Date.now() + 5000);
    expect(await claude('Quillipi is swift and cheap for solo founders.')).toMatch(/^✓ edited/);
    live.online = true;
    await tab.sync.catchUp();
    expect(quillipi()).toBe('Quillipi is quicker and cheap for solo founders.');
    expect(engine.conflict(engine.conflicts()[0]!.id)?.theirs?.text).toBe('Quillipi is swift and cheap for solo founders.');
  });

  it('lets the copy on the device go when news makes the page what Quillipi has', async () => {
    const { live, device, page, claude } = await notebook();
    const tab = await page('w1');
    live.drop();
    tab.type('fast', 'quick');
    await tab.sync.save();
    expect(device.items.size).toBe(1);
    // Back online, before catching up: Claude happens to write the very same words.
    live.online = true;
    await claude('Quillipi is quick and cheap for small teams.');
    tab.deliver();
    expect(tab.text()).toBe('Quillipi is quick and cheap for small teams.');
    expect(device.items.size).toBe(0);
  });

  it('after the room napped, takes its stale answer, merges the words into it and saves them again', async () => {
    const notes = await notebook();
    const tab = await notes.page('w1');
    notes.live.drop();
    tab.type('fast', 'quick');
    await notes.claude('Quillipi is fast and cheap for solo founders.');
    await notes.nap();
    notes.live.online = true;
    await tab.sync.catchUp();
    expect(await tab.sync.settle()).toBe(true);
    expect(notes.quillipi()).toBe('Quillipi is quick and cheap for solo founders.');
    expect(notes.device.items.size).toBe(0);
  });

  it('waits for a save already on its way instead of sending another', async () => {
    const { live, page, saves, quillipi, device } = await notebook();
    const tab = await page('w1');
    tab.type('fast', 'quick');
    live.holding = true;
    const saving = tab.sync.save();
    expect(tab.sync.catchUp()).toBe(saving);
    const waiting = live.held.shift()!;
    waiting.resolve(waiting.reply);
    await saving;
    expect(saves()).toBe(1);
    expect(quillipi()).toBe('Quillipi is quick and cheap for small teams.');
    expect(device.items.size).toBe(0);
  });

  it('keeps the newest words on the device while a save waits on a connection that stopped answering', async () => {
    const { live, device, page } = await notebook();
    vi.useFakeTimers({ now: new Date('2026-12-08T11:00:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const tab = await page('w1');
    live.holding = true;
    tab.type('fast', 'quick');
    tab.sync.edited();
    vi.advanceTimersByTime(250);
    tab.type('quick', 'quicker');
    tab.sync.edited();
    vi.advanceTimersByTime(250);
    const kept = JSON.parse([...device.items.values()][0]!);
    expect(kept.draft.blocks[1].text).toBe('Quillipi is quicker and cheap for small teams.');
    live.drop();
  });
});

describe('a page that goes before its words are saved', () => {
  it("leaves them on the device, and the next page takes them back, with Claude's same words kept for Karan", async () => {
    const { live, device, page, claude, engine, quillipi } = await notebook();
    const first = await page('w1');
    live.drop();
    first.type('fast', 'quick');
    await first.sync.save();
    first.gone();
    // While the page was gone, Claude changed the same word, and other words too.
    await claude('Quillipi is swift and cheap for solo founders.');
    live.online = true;
    const next = await page('w1');
    expect(next.tookBack).toBe(true);
    // As online (M5): the person's paragraph stays where both changed the same words; Claude's is kept whole, for Merge.
    expect(next.text()).toBe('Quillipi is quick and cheap for small teams.');
    await next.sync.save();
    expect(quillipi()).toBe('Quillipi is quick and cheap for small teams.');
    const [kept] = engine.conflicts();
    expect(kept).toMatchObject({ how: 'replaced', by: { kind: 'agent', name: 'Claude via claude.ai' } });
    expect(engine.conflict(kept!.id)?.theirs?.text).toBe('Quillipi is swift and cheap for solo founders.');
    expect(device.items.size).toBe(0);
    // Claude is told, as when Karan's save replaces its words online.
    expect(await runTool(engine, CLAUDE, 'read', { path: ['plan'], visit: 'vcla1' })).toMatch(/Karan's edit replaced yours in plan \^/);
  });

  it('takes back nothing when the words reached Quillipi before the page heard so', async () => {
    const { live, device, page, quillipi } = await notebook();
    const first = await page('w1');
    first.type('fast', 'quick');
    live.holding = true;
    void first.sync.save();
    first.gone();
    live.holding = false;
    expect(quillipi()).toBe('Quillipi is quick and cheap for small teams.');
    expect(device.items.size).toBe(1);
    const next = await page('w1');
    expect(next.text()).toBe('Quillipi is quick and cheap for small teams.');
    expect(device.items.size).toBe(0);
  });

  it("leaves another window's words alone while it is open, and takes them back once it is gone", async () => {
    const { live, page, quillipi, device } = await notebook();
    const other = await page('w1');
    live.drop();
    other.type('fast', 'quick');
    await other.sync.save();
    live.online = true;
    const mine = await page('w2');
    expect(mine.tookBack).toBe(false);
    expect(mine.text()).toBe('Quillipi is fast and cheap for small teams.');
    other.gone();
    mine.gone();
    const again = await page('w2');
    expect(again.text()).toBe('Quillipi is quick and cheap for small teams.');
    // Kept again at once, under this window, in place of the gone window's: safe if this page goes too.
    expect([...device.items.keys()]).toEqual(['inklog:draft:plan:plan:w2']);
    await again.sync.save();
    expect(quillipi()).toBe('Quillipi is quick and cheap for small teams.');
  });

  it('keeps the words of a section closed while offline, and brings them back when it opens again in that window', async () => {
    const { live, device, page, quillipi } = await notebook();
    const first = await page('w1');
    live.drop();
    first.type('fast', 'quick');
    first.sync.close();
    await Promise.resolve();
    first.gone();
    expect(device.items.size).toBe(1);
    live.online = true;
    const next = await page('w1');
    expect(next.text()).toBe('Quillipi is quick and cheap for small teams.');
    await next.sync.save();
    expect(quillipi()).toBe('Quillipi is quick and cheap for small teams.');
  });
});
