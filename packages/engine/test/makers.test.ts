/**
 * Who is who (M1): every AI works through a connection, each uncommitted block keeps its makers,
 * the last of them last, and an AI's commit takes only the blocks it changed last, so no commit
 * carries another app's work. Changes from before 0.6.0, whose AI isn't known, go with any AI's
 * commit, as they did then.
 */
import { type AgentActor, type Block, LAYOUT_CHANGE, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { readCalls } from '../src/calls.js';
import { Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };
const CHATGPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb' };
const PERSON = { kind: 'person' } as const;

/** A notebook with two committed lines in its overview, the price and the city. */
async function planned(): Promise<{ store: MemoryStore; engine: Engine }> {
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'gym-rollup', person: KARAN });
  const engine = await Engine.fromStore(store);
  const heading = engine.section('overview')!.blocks[0]!;
  await runTool(engine, CLAUDE, 'patch', {
    path: 'overview',
    ops: [
      { op: 'insert', after: heading.id, text: 'Price: 999 a month.' },
      { op: 'insert', after: heading.id, text: 'Open in Mumbai first.' },
    ],
    commit: 'Plan',
  });
  return { store, engine };
}

const line = (engine: Engine, start: string): Block => engine.section('overview')!.blocks.find((block) => block.text.startsWith(start))!;

/** An AI's edit of one line, by the words it starts with. */
function edit(engine: Engine, agent: AgentActor, start: string, text: string, commit?: string): Promise<string> {
  const block = line(engine, start);
  return runTool(engine, agent, 'patch', { path: 'overview', ops: [{ op: 'replace', id: block.id, base: blockHash(block), text }], ...(commit ? { commit } : {}) });
}

/** The person's save of one line, as the editor sends it. */
function save(engine: Engine, start: string, text: string): void {
  const section = engine.section('overview')!;
  engine.save(
    'overview',
    section.version,
    section.blocks.map((block) => (block.text.startsWith(start) ? { ...block, text } : block)),
  );
}

const makersOf = (engine: Engine, start: string) => engine.pending().find((change) => change.key === line(engine, start).id)?.makers;

afterEach(() => {
  vi.useRealTimers();
});

describe('makers and commits, with several AIs', () => {
  it('lets each AI commit only its own blocks, credited by its name', async () => {
    const { store, engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    await edit(engine, CHATGPT, 'Open', 'Open in Pune first.');
    expect(makersOf(engine, 'Price')).toEqual([{ kind: 'agent', name: 'Claude via claude.ai' }]);
    expect(makersOf(engine, 'Open')).toEqual([{ kind: 'agent', name: 'ChatGPT' }]);

    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' })).toBe('✓ committed #3: Raise the price');
    expect(engine.commitList()[0]).toMatchObject({ number: 3, agent: 'Claude via claude.ai' });
    const head = (await engine.snapshot((await store.head())!)).get('overview')!.map((block) => block.text);
    expect(head).toEqual(['Gym Rollup', 'Price: 1,499 a month.', 'Open in Mumbai first.']);
    // ChatGPT's line is still its own, uncommitted.
    expect(engine.pending().map((change) => change.makers)).toEqual([[{ kind: 'agent', name: 'ChatGPT' }]]);

    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Start in Pune' })).toBe('✓ committed #4: Start in Pune');
    expect(engine.commitList()[0]).toMatchObject({ number: 4, agent: 'ChatGPT' });
    expect(engine.pending()).toEqual([]);
  });

  it('leaves a block another AI changed after it for that AI, which commits it', async () => {
    const { engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    await edit(engine, CHATGPT, 'Price', 'Price: 1,299 a month.');
    expect(makersOf(engine, 'Price')).toEqual([
      { kind: 'agent', name: 'Claude via claude.ai' },
      { kind: 'agent', name: 'ChatGPT' },
    ]);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' })).toBe(
      `Nothing of yours to commit.\nLeft 1 change uncommitted for ChatGPT, who changed it after you and will credit you: overview ^${line(engine, 'Price').id}.`,
    );
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Settle the price' })).toBe(
      '✓ committed #3: Settle the price\nAlso credited: Claude via claude.ai, whose changes it holds.',
    );
    expect(engine.commitList()[0]).toMatchObject({ agent: 'ChatGPT', coAgents: ['Claude via claude.ai'] });
    expect(engine.pending()).toEqual([]);
  });

  it('lets whichever AI changed a block last commit it, however many turns they took', async () => {
    const { engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    await edit(engine, CHATGPT, 'Price', 'Price: 1,299 a month.');
    await edit(engine, CLAUDE, 'Price', 'Price: 1,399 a month.');
    expect(makersOf(engine, 'Price')!.map((maker) => maker.name)).toEqual(['ChatGPT', 'Claude via claude.ai']);
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Settle the price' })).toBe(
      `Nothing of yours to commit.\nLeft 1 change uncommitted for Claude via claude.ai, who changed it after you and will credit you: overview ^${line(engine, 'Price').id}.`,
    );
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Settle the price' })).toBe('✓ committed #3: Settle the price\nAlso credited: ChatGPT, whose changes it holds.');
  });

  it('leaves a block the person also changed for the person', async () => {
    const { engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    save(engine, 'Price', 'Price: 1,499 a month, or 14,999 a year.');
    expect(makersOf(engine, 'Price')).toEqual([
      { kind: 'agent', name: 'Claude via claude.ai' },
      { kind: 'person', name: 'Karan' },
    ]);
    expect(engine.pending()[0]!.by).toEqual(['agent', 'person']);
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Nothing here' })).toBe('Nothing of yours to commit.');
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' })).toBe(
      `Nothing of yours to commit.\nLeft 1 change uncommitted for Karan, who also changed it: overview ^${line(engine, 'Price').id}.`,
    );
  });

  it('forgets who changed a block once it is back as committed, so the next change is only its maker’s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    save(engine, 'Price', 'Price: 999 a month.');
    expect(engine.pending()).toEqual([]);
    // Past the guard that keeps AIs out of a block the person just typed in.
    vi.setSystemTime(Date.now() + 5000);
    await edit(engine, CHATGPT, 'Price', 'Price: 1,299 a month.');
    expect(makersOf(engine, 'Price')).toEqual([{ kind: 'agent', name: 'ChatGPT' }]);
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Settle the price' })).toBe('✓ committed #3: Settle the price');
  });

  it('names a renamed connection’s changes and commits by its new name', async () => {
    const { engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    const renamed = { ...CLAUDE, agent: 'Claude on the web' };
    await runTool(engine, renamed, 'map', {});
    expect(makersOf(engine, 'Price')).toEqual([{ kind: 'agent', name: 'Claude on the web' }]);
    expect(engine.info().agents).toEqual(['Claude on the web']);
    await runTool(engine, renamed, 'commit', { message: 'Raise the price' });
    expect(engine.commitList()[0]).toMatchObject({ agent: 'Claude on the web' });
  });

  it('tells who is here by connection', async () => {
    const { engine } = await planned();
    await runTool(engine, CHATGPT, 'map', {});
    expect(engine.info().agents.sort()).toEqual(['ChatGPT', 'Claude via claude.ai']);
    // The laptop names an app by the name it gives, which is its connection there.
    await runTool(engine, 'Claude via Claude Code', 'map', {});
    expect(engine.info().agents).toHaveLength(3);
  });

  it('commits the arrangement with the AI that changed it last', async () => {
    const { engine } = await planned();
    await runTool(engine, CLAUDE, 'organize', { ops: [{ op: 'folder', name: 'Research' }] });
    await runTool(engine, CLAUDE, 'organize', { ops: [{ op: 'section', name: 'Pricing', in: 'research' }] });
    await runTool(engine, CLAUDE, 'commit', { message: 'Add Pricing' });
    await runTool(engine, CLAUDE, 'organize', { ops: [{ op: 'move', id: 'overview', in: 'research' }] });
    await runTool(engine, CHATGPT, 'organize', { ops: [{ op: 'move', id: 'pricing', in: '' }] });
    expect(engine.pending()).toEqual([
      expect.objectContaining({ ...LAYOUT_CHANGE, makers: [{ kind: 'agent', name: 'Claude via claude.ai' }, { kind: 'agent', name: 'ChatGPT' }] }),
    ]);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Move the overview' })).toBe(
      'Nothing of yours to commit.\nLeft 1 change uncommitted for ChatGPT, who changed it after you and will credit you: the folders and order.',
    );
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Rearrange' })).toBe('✓ committed #4: Rearrange\nAlso credited: Claude via claude.ai, whose changes it holds.');
  });

  it('keeps an AI out of a block the person is typing in, whichever AI it is', async () => {
    const { engine } = await planned();
    save(engine, 'Price', 'Price: 1,499 a month.');
    expect(await edit(engine, CHATGPT, 'Price', 'Price: 1,299 a month.')).toMatch(/^✗ \^\w+: Karan is typing in it now, so nothing changed\./);
  });
});

describe('notebooks from before 0.6.0', () => {
  /** A notebook whose uncommitted change was recorded as the old engine did: only 'agent'. */
  async function earlier(): Promise<{ store: MemoryStore; engine: Engine }> {
    const { store, engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    await engine.flush();
    const price = line(engine, 'Price');
    const seen = { 'Claude via claude.ai': (await store.head())! };
    await store.write('.inklog/state.json', JSON.stringify({ touches: { overview: { [price.id]: ['agent'] } }, excluded: [], held: [], seen }));
    return { store, engine: await Engine.fromStore(store) };
  }

  it('reads the old record of who changed a block, and lets any AI commit those changes, as then', async () => {
    const { store, engine } = await earlier();
    expect(makersOf(engine, 'Price')).toEqual([{ kind: 'agent', name: 'AI (before the update)' }]);
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Raise the price' })).toBe('✓ committed #3: Raise the price');
    await engine.flush();
    const state = JSON.parse((await store.read('.inklog/state.json'))!);
    expect(state.touches).toBeUndefined();
    expect(state.makers).toEqual({});
  });

  it('moves an AI’s last visit from its name to its connection', async () => {
    const { store, engine } = await earlier();
    // ChatGPT's commit takes the change from before the update too, as any AI's would.
    await edit(engine, CHATGPT, 'Open', 'Open in Pune first.', 'Start in Pune');
    // Claude's visit was kept by its name: map still says what changed since.
    expect(await runTool(engine, CLAUDE, 'map', {})).toContain('since your last visit: overview: 2 edited');
    await engine.flush();
    // Kept under its connection now, and no longer under its name; the visit that map handed out starts from it.
    const { seen } = JSON.parse((await store.read('.inklog/state.json'))!);
    expect(Object.keys(seen)).toEqual(['ai:c1aaaaaa', expect.stringMatching(/^ai:c1aaaaaa#v[0-9a-z]{4}$/)]);
  });
});

describe('the call log', () => {
  it('keeps the connection beside the name, where it isn’t the name', async () => {
    const { store, engine } = await planned();
    await runTool(engine, 'Claude via Claude Code', 'map', {});
    const calls = await readCalls(store, 0);
    expect(calls.map(({ agent, connection, tool }) => ({ agent, connection, tool }))).toEqual([
      { agent: 'Claude via claude.ai', connection: 'c1aaaaaa', tool: 'patch' },
      { agent: 'Claude via Claude Code', connection: undefined, tool: 'map' },
    ]);
  });
});

describe('the person', () => {
  it('is the only maker of a deleted section', async () => {
    const { engine } = await planned();
    await engine.createSection('Notes', '', PERSON);
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    await engine.commit('Add notes');
    await engine.deleteSection('notes');
    // Claude's price, still its work in progress, wasn't in the person's commit; the deletion is the person's.
    expect(engine.pending().filter((change) => change.section === 'notes').every((change) => change.makers.every((maker) => maker.kind === 'person'))).toBe(true);
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Delete notes' })).toBe('Nothing of yours to commit.');
  });
});
