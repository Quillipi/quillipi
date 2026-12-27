/**
 * The AIs at work in a notebook, as its info names them for the app (T5b, 0.12.1): each chat with
 * where its last call was, whether it read or wrote there, and the block its cursor is in; named for
 * the person looking; and gone once it has been quiet. Also what a call costs: state that is as it was
 * isn't written again.
 */
import { type AgentActor, type AiHere, type Block, type Person, aiChatId, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN: Person = { id: '583231', name: 'Karan Bhutak', email: '583231+Ki-karan@users.noreply.github.com' };
const PRIYA: Person = { id: '9001', name: 'Priya Shah', email: '9001+priya@users.noreply.github.com' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa', person: KARAN };
const CODEX: AgentActor = { kind: 'agent', agent: 'Codex', connection: 'c3cccccc', person: PRIYA };

afterEach(() => {
  vi.useRealTimers();
});

/** A notebook with "plan" and "pricing", each a heading and two lines. */
async function planned() {
  vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'roadmap', person: KARAN });
  const engine = await Engine.fromStore(store, 'roadmap', { owner: KARAN });
  for (const title of ['Plan', 'Pricing']) {
    const id = await engine.createSection(title);
    const section = engine.section(id)!;
    engine.save(id, section.version, [...section.blocks, { id: `${id.slice(0, 4)}0001`, type: 'p', text: 'First line.' }, { id: `${id.slice(0, 4)}0002`, type: 'p', text: 'Second line.' }], [], KARAN);
  }
  // Karan has stopped typing.
  vi.advanceTimersByTime(60_000);
  return { store, engine };
}

const line = (engine: Engine, id: string, section: string): Block => engine.section(section)!.blocks.find((block) => block.id === id)!;
/** A new chat's first map, which hands it a visit. */
async function chat(engine: Engine, ai: AgentActor, read: string[] = []): Promise<string> {
  return /visit (v[0-9a-z]{4}) \(pass visit/.exec(await runTool(engine, ai, 'map', read.length ? { read } : {}))![1]!;
}
const ais = (engine: Engine, viewer: Person = KARAN): AiHere[] => engine.info(viewer).ais!;

describe('the AIs at work in a notebook (0.12.1)', () => {
  it('names each chat for the person looking, with the sections its last call read', async () => {
    const { engine } = await planned();
    const visit = await chat(engine, CODEX, ['plan', 'pricing']);
    vi.advanceTimersByTime(4000);
    const here = { id: aiChatId({ ...CODEX, visit }), of: { id: '9001', name: 'Priya Shah' }, quiet: 4000, at: { sections: ['plan', 'pricing'], writing: false, ago: 4000 } };
    expect(ais(engine)).toEqual([{ ...here, name: 'Codex (Priya Shah)' }]);
    expect(ais(engine, PRIYA)).toEqual([{ ...here, name: 'Codex' }]);
  });

  it('says where a chat writes as its change goes out, with the last block it changed', async () => {
    const { engine } = await planned();
    const visit = await chat(engine, CLAUDE, ['plan', 'pricing']);
    const seen: (AiHere | undefined)[] = [];
    engine.on('section', () => seen.push(ais(engine)[0]));
    const [first, second] = [line(engine, 'pric0001', 'pricing'), line(engine, 'pric0002', 'pricing')];
    await runTool(engine, CLAUDE, 'patch', {
      path: 'pricing',
      visit,
      ops: [
        { op: 'replace', id: second.id, base: blockHash(second), text: 'The second line.' },
        { op: 'replace', id: first.id, base: blockHash(first), text: 'The first line.' },
      ],
    });
    const at = { sections: ['pricing'], writing: true, ago: 0 };
    // The last in page order, not the last op's.
    const wrote = { section: 'pricing', block: 'pric0002', at: 'The second'.length };
    expect(seen).toEqual([expect.objectContaining({ at, wrote })]);
    expect(ais(engine)).toEqual([expect.objectContaining({ at, wrote })]);
    // Reading elsewhere after moves it there; its cursor's block is still named.
    await runTool(engine, CLAUDE, 'read', { path: ['plan'], visit });
    expect(ais(engine)).toEqual([expect.objectContaining({ at: { sections: ['plan'], writing: false, ago: 0 }, wrote })]);
    // A call that names no section leaves it where it was.
    await runTool(engine, CLAUDE, 'search', { query: 'line', visit });
    expect(ais(engine)[0]!.at!.sections).toEqual(['plan']);
  });

  it('keeps a chat’s cursor where it stopped while someone else writes in its paragraph (0.13.1)', async () => {
    const { engine } = await planned();
    const visit = await chat(engine, CLAUDE, ['plan']);
    const first = line(engine, 'plan0001', 'plan');
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit, ops: [{ op: 'replace', id: first.id, base: blockHash(first), text: 'First line, by Claude.' }] });
    const save = (text: string, by: Person) => {
      const { version, blocks } = engine.section('plan')!;
      engine.save('plan', version, blocks.map((block) => (block.id === first.id ? { ...block, text } : block)), [], by);
    };
    const place = () => ais(engine)[0]!.wrote!.at;
    expect(place()).toBe('First line, by Claude'.length);
    save('First line, by Claude. And more, by Priya.', PRIYA);
    expect(place()).toBe('First line, by Claude'.length);
    save('The first line, by Claude. And more, by Priya.', PRIYA);
    expect(place()).toBe('The first line, by Claude'.length);
    // Its own next words there are where it stops now.
    const now = line(engine, 'plan0001', 'plan');
    vi.advanceTimersByTime(60_000);
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit, ops: [{ op: 'replace', id: now.id, base: blockHash(now), text: `${now.text} Done.` }] });
    expect(place()).toBe(`${now.text} Done.`.length);
  });

  it('counts a chat once, from its first map, and a map nobody passed back for a minute', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    expect(ais(engine).map((ai) => ai.id)).toEqual([aiChatId({ ...CLAUDE, visit: claude })]);
    vi.advanceTimersByTime(1000);
    await runTool(engine, CLAUDE, 'read', { path: ['plan'], visit: claude });
    // Codex's app never passes its visit back: its calls are the shared visit's.
    await chat(engine, CODEX);
    await runTool(engine, CODEX, 'read', { path: ['pricing'] });
    expect(ais(engine).map((ai) => ai.name)).toEqual(['Claude via claude.ai', 'Codex (Priya Shah)', 'Codex (Priya Shah)']);
    vi.advanceTimersByTime(60_000);
    expect(ais(engine).map((ai) => ai.name)).toEqual(['Claude via claude.ai', 'Codex (Priya Shah)']);
    vi.advanceTimersByTime(4 * 60_000);
    expect(ais(engine)).toEqual([]);
  });

  it('names no section or block that is gone', async () => {
    const { engine } = await planned();
    const visit = await chat(engine, CLAUDE);
    const block = line(engine, 'pric0002', 'pricing');
    await runTool(engine, CLAUDE, 'patch', { path: 'pricing', visit, ops: [{ op: 'replace', id: block.id, base: blockHash(block), text: 'Changed.' }] });
    const now = engine.section('pricing')!;
    engine.save('pricing', now.version, now.blocks.filter((candidate) => candidate.id !== block.id), [], KARAN);
    expect(ais(engine)[0]).not.toHaveProperty('wrote');
    await engine.deleteSection('pricing');
    expect(ais(engine)[0]).not.toHaveProperty('at');
  });
});

describe('writing the notebook’s own state (0.12.1)', () => {
  it('writes state that changed, and not again when it is as it was', async () => {
    vi.useRealTimers();
    const store = new MemoryStore(KARAN);
    await initNotebook(store, { name: 'roadmap', person: KARAN });
    const engine = await Engine.fromStore(store, 'roadmap', { owner: KARAN });
    await engine.flush();
    const written: string[] = [];
    const write = store.write.bind(store);
    store.write = async (path, content) => {
      written.push(path);
      await write(path, content);
    };
    const { version, blocks } = engine.section('overview')!;
    engine.save('overview', version, [...blocks, { id: 'k1k1k1k1', type: 'p', text: 'One.' }], [], KARAN);
    await engine.flush();
    const state = written.filter((path) => path.endsWith('state.json'));
    expect(state).toHaveLength(1);
    await engine.flush();
    await engine.flush();
    expect(written.filter((path) => path.endsWith('state.json'))).toEqual(state);
  });
});
