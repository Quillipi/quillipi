/**
 * Safe commits (M3, 0.6.2): a commit holds its changes as they were when it was asked for, so
 * whatever anyone changes while it waits its turn stays theirs; it credits every AI whose changes
 * it holds; `sections` commits one task at a time; the same commit asked for again is answered
 * with the first; risky changes are held per maker; and an AI's work of the last 2 minutes starts
 * unticked for the person's commit.
 */
import { type AgentActor, type Block, type Person, WORKING_MS, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import type { FileChanges } from '../src/store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };
const CHATGPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb' };
const CODEX: AgentActor = { kind: 'agent', agent: 'Codex', connection: 'c3cccccc' };
const LONG = 'Members pay monthly, with a discount for a year paid at once, and every gym in the network honours one pass.';

/** A store whose commits wait while the test holds them, so changes can land while a commit waits its turn. */
class SlowStore extends MemoryStore {
  private gate?: Promise<void>;

  /** Holds every commit from now on; the function returned lets them through. */
  hold(): () => void {
    let release!: () => void;
    this.gate = new Promise((resolve) => (release = resolve));
    return () => {
      this.gate = undefined;
      release();
    };
  }

  override async commit(changes: FileChanges, message: string, author: Person): Promise<string> {
    await this.gate;
    return super.commit(changes, message, author);
  }
}

/** A notebook with the price, the city and a long line about members committed in its overview, and a pricing section. */
async function planned(): Promise<{ store: SlowStore; engine: Engine }> {
  const store = new SlowStore(KARAN);
  await initNotebook(store, { name: 'gym-rollup', person: KARAN });
  const engine = await Engine.fromStore(store);
  await engine.createSection('Pricing');
  const heading = engine.section('overview')!.blocks[0]!;
  await engine.flush();
  await runTool(engine, CODEX, 'patch', {
    path: 'overview',
    ops: [
      { op: 'insert', after: heading.id, text: 'Price: 999 a month.' },
      { op: 'insert', after: heading.id, text: 'Open in Mumbai first.' },
      { op: 'insert', after: heading.id, text: LONG },
    ],
  });
  // Committed by the person, as if long ago, so nothing starts as anyone's work in progress.
  vi.setSystemTime(Date.now() + WORKING_MS);
  await engine.commit('Plan');
  // Codex hears that its lines went in, so the tests' replies start clean.
  expect(await runTool(engine, CODEX, 'search', { query: 'Price' })).toContain('your changes went in #2 by Karan');
  return { store, engine };
}

const line = (engine: Engine, start: string, section = 'overview'): Block => engine.section(section)!.blocks.find((block) => block.text.startsWith(start))!;

/** An AI's edit of one line, by the words it starts with. */
function edit(engine: Engine, agent: AgentActor, start: string, text: string, extra: Record<string, unknown> = {}): Promise<string> {
  const block = line(engine, start);
  return runTool(engine, agent, 'patch', { path: 'overview', ops: [{ op: 'replace', id: block.id, base: blockHash(block), text }], ...extra });
}

/** The person's save of one line, as the editor sends it. */
function save(engine: Engine, start: string, text: string): void {
  const section = engine.section('overview')!;
  engine.save('overview', section.version, section.blocks.map((block) => (block.text.startsWith(start) ? { ...block, text } : block)));
}

const headText = async (store: MemoryStore, section = 'overview') => [...((await new MemoryStoreReader(store).at(section)) ?? [])];
const makersOf = (engine: Engine, start: string) => engine.pending().find((change) => change.key === line(engine, start).id)?.makers.map((maker) => maker.name);
const lastMessage = async (store: MemoryStore) => (await store.log(1))[0]!.message;

/** Reads a section's lines from the last commit, as plain text. */
class MemoryStoreReader {
  constructor(private readonly store: MemoryStore) {}

  async at(section: string): Promise<string[] | undefined> {
    const engine = await Engine.fromStore(this.store);
    const head = (await this.store.head())!;
    return (await engine.snapshot(head)).get(section)?.map((block) => block.text);
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('a commit holds its changes as they were when it was asked for', () => {
  it('writes two commits asked for at once one after the other, each with only its own changes and names', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    await edit(engine, CHATGPT, 'Open', 'Open in Pune first.');
    const [claude, chatgpt] = await Promise.all([runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' }), runTool(engine, CHATGPT, 'commit', { message: 'Start in Pune' })]);
    expect(claude).toBe('✓ committed #3: Raise the price');
    expect(chatgpt).toBe('✓ committed #4: Start in Pune');
    expect(engine.commitList().slice(0, 2).map(({ number, agent, coAgents }) => ({ number, agent, coAgents }))).toEqual([
      { number: 4, agent: 'ChatGPT', coAgents: undefined },
      { number: 3, agent: 'Claude via claude.ai', coAgents: undefined },
    ]);
    const third = await Engine.fromStore(store);
    const at3 = (await third.snapshot(third.resolveCommit('#3')!)).get('overview')!.map((block) => block.text);
    expect(at3).toContain('Price: 1,499 a month.');
    expect(at3).toContain('Open in Mumbai first.');
    expect(engine.pending()).toEqual([]);
  });

  it('leaves a change made while it waits behind another commit to its maker, never taking it under the wrong name', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    await edit(engine, CHATGPT, 'Open', 'Open in Pune first.');
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    const release = store.hold();
    const first = runTool(engine, CHATGPT, 'commit', { message: 'Start in Pune' });
    // Asked for while ChatGPT's commit waits: Claude's commit takes the price as it is now.
    const second = runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' });
    await edit(engine, CODEX, 'Price', 'Price: 1,399 a month.');
    save(engine, 'Open', 'Open in Pune first, then Nagpur.');
    release();
    expect(await first).toBe('✓ committed #3: Start in Pune');
    expect(await second).toBe('✓ committed #4: Raise the price');
    expect(await headText(store)).toEqual(['Gym Rollup', 'Price: 1,499 a month.', 'Open in Pune first.', LONG]);
    // Codex's price and Karan's words wait for them, credited to them alone.
    expect(makersOf(engine, 'Price')).toEqual(['Codex']);
    expect(makersOf(engine, 'Open')).toEqual(['Karan']);
    expect(await runTool(engine, CODEX, 'commit', { message: 'Settle the price' })).toBe('✓ committed #5: Settle the price');
    expect(await lastMessage(store)).toBe('Settle the price\n\nInkLog-Agent: Codex');
  });

  it('keeps a change made while its own commit is being written as its maker’s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    const release = store.hold();
    const commit = runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' });
    await edit(engine, CHATGPT, 'Price', 'Price: 1,299 a month.');
    release();
    expect(await commit).toBe('✓ committed #3: Raise the price');
    expect(await headText(store)).toContain('Price: 1,499 a month.');
    // Claude's change is committed, so only ChatGPT's is left, and its commit credits nobody else.
    expect(makersOf(engine, 'Price')).toEqual(['ChatGPT']);
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Settle the price' })).toBe('✓ committed #4: Settle the price');
    expect(await lastMessage(store)).toBe('Settle the price\n\nInkLog-Agent: ChatGPT');
  });

  it('takes the arrangement and the AI instructions as they were when it was asked for', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    await runTool(engine, CLAUDE, 'organize', { ops: [{ op: 'folder', name: 'Research' }, { op: 'move', id: 'pricing', in: 'research' }] });
    const release = store.hold();
    const commit = runTool(engine, CLAUDE, 'commit', { message: 'File pricing under research' });
    await runTool(engine, CHATGPT, 'organize', { ops: [{ op: 'move', id: 'pricing', in: '' }] });
    release();
    // ChatGPT moved pricing back while the commit waited, which Claude is told (since 0.7.3).
    expect(await commit).toBe('✓ committed #3: File pricing under research\n\nChatGPT moved pricing after you moved it; it is at the top now.');
    expect([...(await store.filesAt((await store.head())!)).keys()]).toContain('sections/research/pricing.md');
    expect(engine.pending()).toEqual([expect.objectContaining({ key: 'layout', makers: [{ kind: 'agent', name: 'ChatGPT' }] })]);

    vi.setSystemTime(Date.now() + WORKING_MS);
    await engine.commit('Pricing back at the top');
    await engine.setInstructions('Write in plain words.');
    const hold = store.hold();
    const person = engine.commit('Instructions');
    await engine.setInstructions('Write in plain words, and short.');
    hold();
    await person;
    expect(await store.readAt((await store.head())!, 'AGENTS.md')).toContain('Write in plain words.');
    expect(engine.pending()).toEqual([expect.objectContaining({ key: 'instructions', change: 'modified' })]);
  });

  it('takes the person’s commit as it was when they pressed Commit', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    save(engine, 'Open', 'Open in Pune first.');
    const release = store.hold();
    const commit = engine.commit('Start in Pune');
    vi.setSystemTime(Date.now() + 5000);
    await edit(engine, CLAUDE, 'Open', 'Open in Pune and Nagpur first.');
    release();
    expect(await commit).toMatchObject({ number: 3, message: 'Start in Pune' });
    expect(await headText(store)).toContain('Open in Pune first.');
    expect(makersOf(engine, 'Open')).toEqual(['Claude via claude.ai']);
  });
});

describe('credit', () => {
  it('credits every AI whose changes a commit holds, and tells each once where its changes went', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    await edit(engine, CHATGPT, 'Price', 'Price: 1,299 a month.');
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Settle the price' })).toBe(
      '✓ committed #3: Settle the price\nAlso credited: Claude via claude.ai, whose changes it holds.',
    );
    expect(await lastMessage(store)).toBe('Settle the price\n\nInkLog-Agent: ChatGPT\nInkLog-Co-Agent: Claude via claude.ai');
    expect(engine.commitList()[0]).toMatchObject({ message: 'Settle the price', agent: 'ChatGPT', coAgents: ['Claude via claude.ai'] });
    expect(await runTool(engine, CODEX, 'history', { limit: 1 })).toBe('#3 · just now · Karan (ChatGPT, with Claude via claude.ai): Settle the price');

    const price = line(engine, 'Price').id;
    const told = await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' });
    expect(told).toBe(`Nothing of yours to commit.\n\nyour changes went in #3 by ChatGPT (overview ^${price}), crediting you`);
    // Told once.
    expect(await runTool(engine, CLAUDE, 'search', { query: 'Price' })).not.toContain('your changes went in');
  });

  it('credits the AIs in the person’s commit, and tells them', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    await edit(engine, CODEX, 'Open', 'Open in Pune first.');
    save(engine, 'Open', 'Open in Pune first, then Nagpur.');
    vi.setSystemTime(Date.now() + WORKING_MS);
    expect(await engine.commit('Price and city')).toMatchObject({ number: 3, coAgents: ['Claude via claude.ai', 'Codex'] });
    expect(engine.commitList()[0]!.agent).toBeUndefined();
    expect(await lastMessage(store)).toBe('Price and city\n\nInkLog-Co-Agent: Claude via claude.ai\nInkLog-Co-Agent: Codex');
    expect(await runTool(engine, CLAUDE, 'map', {})).toContain(`your changes went in #3 by Karan (overview ^${line(engine, 'Price').id}), crediting you`);
  });

  it('names two chats of one app once, and credits no AI from before 0.6.0 by a made-up name', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.', { visit: 'vaaaa' });
    await edit(engine, CLAUDE, 'Price', 'Price: 1,299 a month.', { visit: 'vbbbb' });
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Settle the price', visit: 'vbbbb' })).toBe('✓ committed #3: Settle the price');
    expect(await lastMessage(store)).toBe('Settle the price\n\nInkLog-Agent: Claude via claude.ai');
    // The first chat hears that its other chat committed its change.
    expect(await runTool(engine, CLAUDE, 'search', { query: 'Price', visit: 'vaaaa' })).toContain('your changes went in #3 by your other chat vbbbb');
  });
});

describe('what an AI commits, and what it is told', () => {
  it('commits only the sections it names, and says what of its own is left outside them', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    const heading = engine.section('pricing')!.blocks[0]!;
    await runTool(engine, CLAUDE, 'patch', { path: 'pricing', ops: [{ op: 'insert', after: heading.id, text: 'Yearly: 14,999.' }] });
    await runTool(engine, CLAUDE, 'organize', { ops: [{ op: 'folder', name: 'Research' }] });
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Add yearly pricing', sections: ['pricing', 'nowhere'] })).toBe(
      `✓ committed #3: Add yearly pricing\nNo section "nowhere".\n2 changes of yours are outside the sections you named: overview ^${line(engine, 'Price').id}, the folders and order.`,
    );
    expect(await headText(store, 'pricing')).toEqual(['Pricing', 'Yearly: 14,999.']);
    expect(await headText(store)).toContain('Price: 999 a month.');
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'More', sections: ['pricing'] })).toBe(
      `Nothing of yours to commit in pricing.\n2 changes of yours are outside the sections you named: overview ^${line(engine, 'Price').id}, the folders and order.`,
    );
    // Without sections, the rest goes in, the folders included.
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' })).toBe('✓ committed #4: Raise the price');
    expect(engine.pending()).toEqual([]);
  });

  it('answers the same commit asked for again with the first, for 5 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' })).toBe('✓ committed #3: Raise the price');
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price ' })).toBe('Already committed as #3.');
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Something else' })).toBe('Nothing of yours to commit.');
    vi.setSystemTime(Date.now() + 5 * 60_000);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price' })).toBe('Nothing of yours to commit.');
    // Another chat of the same app has its own last commit.
    vi.setSystemTime(Date.now() - 5 * 60_000);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price', visit: 'vcccc' })).toBe('Nothing of yours to commit.');
  });

  it('names the blocks it left, and for whom', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    await edit(engine, CLAUDE, 'Open', 'Open in Pune first.');
    await edit(engine, CHATGPT, 'Price', 'Price: 1,299 a month.');
    save(engine, 'Open', 'Open in Pune first, then Nagpur.');
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Both lines' })).toBe(
      [
        'Nothing of yours to commit.',
        `Left 1 change uncommitted for Karan, who also changed it: overview ^${line(engine, 'Open').id}.`,
        `Left 1 change uncommitted for ChatGPT, who changed it after you and will credit you: overview ^${line(engine, 'Price').id}.`,
      ].join('\n'),
    );
  });
});

describe('risky changes wait, each AI’s apart', () => {
  it('holds only the committing AI’s own changes, with everyone who made them, and approves them as that AI’s commit', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    const long = line(engine, 'Members');
    await runTool(engine, CHATGPT, 'patch', { path: 'overview', ops: [{ op: 'replace', id: long.id, base: blockHash(long), text: `${LONG} Students pay less.` }] });
    const edited = line(engine, 'Members');
    await runTool(engine, CLAUDE, 'patch', { path: 'overview', ops: [{ op: 'replace', id: edited.id, base: blockHash(edited), text: 'Members pay monthly.' }] });
    await edit(engine, CHATGPT, 'Open', 'Open in Pune first.');
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Shorten the members line' })).toBe(
      `⏸ held the changes to overview for Karan to review: cuts ^${long.id} from 21 to 3 words`,
    );
    expect(engine.info().waiting).toEqual([
      expect.objectContaining({
        sections: [{ id: 'overview', title: expect.any(String), count: 1 }],
        by: { kind: 'agent', name: 'Claude via claude.ai' },
        with: [{ kind: 'agent', name: 'ChatGPT' }],
        reasons: [`cuts ^${long.id} from 21 to 3 words`],
      }),
    ]);
    // ChatGPT's own line isn't held: it commits it, and hears that its earlier words in the members line wait.
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Start in Pune' })).toBe(
      `✓ committed #3: Start in Pune\n1 change you worked on waits for review: overview ^${long.id}. You're told here how it is answered.`,
    );
    // Asked again, Claude hears the same.
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Shorten the members line' })).toBe(
      `Nothing of yours to commit.\n1 change you worked on waits for review: overview ^${long.id}. You're told here how it is answered.`,
    );

    expect(await engine.approve(engine.info().waiting![0]!.id)).toMatchObject({ number: 4, agent: 'Claude via claude.ai', coAgents: ['ChatGPT'], reviewedBy: 'Karan' });
    expect(await lastMessage(store)).toBe('Shorten the members line\n\nInkLog-Agent: Claude via claude.ai\nInkLog-Co-Agent: ChatGPT\nReviewed-by: Karan <karan@example.com>');
    expect(engine.pending()).toEqual([]);
    // The one that asked hears the answer; the other, where its words went.
    expect(await runTool(engine, CLAUDE, 'map', {})).toContain('Karan approved your commit "Shorten the members line": it went in as #4.');
    expect(await runTool(engine, CHATGPT, 'map', {})).toContain(`your changes went in #4 by Karan (overview ^${long.id}), crediting you`);
  });
});

describe('an AI’s work in progress, in the person’s commit', () => {
  it('starts unticked for 2 minutes after the AI last changed it, and only what the app showed ticked goes in', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { store, engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    save(engine, 'Open', 'Open in Pune first.');
    const [price, open] = [line(engine, 'Price').id, line(engine, 'Open').id];
    expect(engine.pending().map(({ key, included, working }) => ({ key, included, working }))).toEqual([
      { key: price, included: false, working: WORKING_MS },
      { key: open, included: true, working: undefined },
    ]);
    vi.setSystemTime(Date.now() + 30_000);
    expect(engine.pending()[0]!.working).toBe(WORKING_MS - 30_000);
    expect(await engine.commit('Start in Pune')).toMatchObject({ number: 3 });
    expect(await headText(store)).toContain('Price: 999 a month.');

    vi.setSystemTime(Date.now() + WORKING_MS);
    expect(engine.pending()).toEqual([expect.objectContaining({ key: price, included: true })]);
    expect(engine.pending()[0]!.working).toBeUndefined();
    // The app showed it unticked when the person pressed Commit: it stays out.
    expect(await engine.commit('Nothing', [])).toBeUndefined();
    expect(await engine.commit('Raise the price', [`overview ${price}`])).toMatchObject({ number: 4, coAgents: ['Claude via claude.ai'] });
  });

  it('keeps the person’s tick on an AI’s work in progress until that AI changes it again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { engine } = await planned();
    await edit(engine, CLAUDE, 'Price', 'Price: 1,499 a month.');
    const price = line(engine, 'Price').id;
    engine.setIncluded('overview', price, true);
    expect(engine.pending()[0]).toMatchObject({ included: true, working: WORKING_MS });
    await edit(engine, CLAUDE, 'Price', 'Price: 1,599 a month.');
    expect(engine.pending()[0]).toMatchObject({ included: false });
    engine.setIncluded('overview', price, true);
    engine.setIncluded('overview', price, false);
    vi.setSystemTime(Date.now() + WORKING_MS);
    // Left out by the person, it stays out once the AI's time is up.
    expect(engine.pending()[0]).toMatchObject({ included: false });
    expect(engine.pending()[0]!.working).toBeUndefined();
  });

  it('counts the arrangement an AI changed just now as its work in progress too', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { engine } = await planned();
    await runTool(engine, CLAUDE, 'organize', { ops: [{ op: 'move', id: 'pricing', after: null }] });
    expect(engine.pending()).toEqual([expect.objectContaining({ key: 'layout', included: false, working: WORKING_MS })]);
    // The person changes it after the AI: it is theirs, and ticked.
    await engine.organize([{ op: 'folder', name: 'Research' }], { kind: 'person' });
    expect(engine.pending()).toEqual([expect.objectContaining({ key: 'layout', included: true })]);
  });
});
