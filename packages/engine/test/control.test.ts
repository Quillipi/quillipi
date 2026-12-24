/**
 * Control (M6a, 0.7.3): undoing one AI's uncommitted changes, the edit-war guard that holds a block
 * for AIs when two of them keep undoing each other, and the limits on what one AI app may write.
 */
import { type AgentActor, type Block, WORKING_MS, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { readCalls, renderCalls } from '../src/calls.js';
import { EditorApi } from '../src/editor-api.js';
import { Engine, MAX_BLOCKS_AN_HOUR, MAX_CALLS_A_MINUTE } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };
const CHATGPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb' };
const CODEX: AgentActor = { kind: 'agent', agent: 'Codex', connection: 'c3cccccc' };

afterEach(() => {
  vi.useRealTimers();
});

/** A notebook with "plan" (a heading and three lines) and "pricing" (a heading and one line), committed long ago by Karan. */
async function planned() {
  vi.useFakeTimers({ now: new Date('2026-12-08T10:00:00Z') });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'gym', person: KARAN });
  const engine = await Engine.fromStore(store);
  for (const [title, lines] of [
    ['Plan', ['Open in Mumbai first.', 'Quillipi is fast and cheap for small teams.', 'Hire two trainers.']],
    ['Pricing', ['Price: 999 a month.']],
  ] as const) {
    const id = await engine.createSection(title);
    const section = engine.section(id)!;
    engine.save(id, section.version, [...section.blocks, ...lines.map((text, index) => ({ id: `${id.slice(0, 4)}000${index}`.padEnd(8, 'x'), type: 'p' as const, text }))]);
  }
  vi.advanceTimersByTime(60_000);
  await engine.commit('Start');
  vi.advanceTimersByTime(10 * 60_000);
  return { store, engine, api: new EditorApi(engine) };
}

const blocks = (engine: Engine, section = 'plan'): Block[] => engine.section(section)?.blocks ?? [];
const texts = (engine: Engine, section = 'plan'): string[] => blocks(engine, section).map((block) => block.text);
const line = (engine: Engine, start: string, section = 'plan'): Block => blocks(engine, section).find((block) => block.text.startsWith(start))!;

async function chat(engine: Engine, ai: AgentActor): Promise<string> {
  return /visit (v[0-9a-z]{4}) \(pass visit/.exec(await runTool(engine, ai, 'map', {}))![1]!;
}

function edit(engine: Engine, ai: AgentActor, visit: string, start: string, text: string, section = 'plan'): Promise<string> {
  const block = line(engine, start, section);
  return runTool(engine, ai, 'patch', { path: section, visit, ops: [{ op: 'replace', id: block.id, base: blockHash(block), text }] });
}

/** Who made a block's uncommitted change, by name, oldest first. */
const makersOf = (engine: Engine, id: string, section = 'plan'): string[] =>
  engine.pending().find((change) => change.section === section && (change.key === id || change.key === `removed:${id}`))?.makers.map((maker) => maker.name) ?? [];

const nextReply = (engine: Engine, ai: AgentActor, visit: string) => runTool(engine, ai, 'search', { query: 'zzzz', visit });

// ---------------------------------------------------------------------------

describe('undo one AI', () => {
  it('puts every block only it changed back as committed, leaves the others’ work alone, and tells its chat', async () => {
    const { engine } = await planned();
    const gpt = await chat(engine, CHATGPT);
    const claude = await chat(engine, CLAUDE);
    const hire = line(engine, 'Hire');
    await edit(engine, CHATGPT, gpt, 'Open', 'Open in Pune first.');
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'delete', id: hire.id, base: blockHash(hire) }, { op: 'insert', after: line(engine, 'Open').id, text: 'Rent a place near the station.' }] });
    await edit(engine, CLAUDE, claude, 'Price', 'Price: 1,099 a month.', 'pricing');
    const plan = engine.undoAiPlan('ChatGPT');
    expect(plan.lines).toEqual([
      { section: 'plan', block: line(engine, 'Open').id, how: 'back', change: 'edited', words: 'Open in Pune first.' },
      { section: 'plan', block: line(engine, 'Rent').id, how: 'back', change: 'added', words: 'Rent a place near the station.' },
      { section: 'plan', block: hire.id, how: 'back', change: 'deleted', words: 'Hire two trainers.' },
    ]);
    // The plan changed nothing.
    expect(texts(engine)).toEqual(['Plan', 'Open in Pune first.', 'Rent a place near the station.', 'Quillipi is fast and cheap for small teams.']);
    expect(await engine.undoAi('ChatGPT')).toEqual(plan);
    expect(texts(engine)).toEqual(['Plan', 'Open in Mumbai first.', 'Quillipi is fast and cheap for small teams.', 'Hire two trainers.']);
    expect(texts(engine, 'pricing')).toEqual(['Pricing', 'Price: 1,099 a month.']);
    expect(engine.pending().map((change) => change.section)).toEqual(['pricing']);
    expect(await nextReply(engine, CHATGPT, gpt)).toMatch(/\n\nKaran undid your uncommitted changes to plan \^\w+, \^\w+, \^\w+\.$/);
    expect(await nextReply(engine, CLAUDE, claude)).toBe('No blocks match "zzzz".');
  });

  it('takes only its own words out of a block another AI wrote in after it, and credits that AI when Karan commits', async () => {
    const { engine, store } = await planned();
    const gpt = await chat(engine, CHATGPT);
    const claude = await chat(engine, CLAUDE);
    const quick = line(engine, 'Quillipi').id;
    await edit(engine, CHATGPT, gpt, 'Quillipi', 'Quillipi is quick and cheap for small teams.');
    await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is quick and cheap for solo founders.');
    expect(engine.undoAiPlan('ChatGPT').lines).toEqual([
      { section: 'plan', block: quick, how: 'own', words: 'Quillipi is quick and cheap for solo founders.', others: ['Claude via claude.ai'], after: true },
    ]);
    await engine.undoAi('ChatGPT');
    expect(line(engine, 'Quillipi').text).toBe('Quillipi is fast and cheap for solo founders.');
    // ChatGPT's change is gone, so it isn't among the makers; the block now waits for Karan, who changed it.
    expect(makersOf(engine, quick)).toEqual(['Claude via claude.ai', 'Karan']);
    expect(await nextReply(engine, CHATGPT, gpt)).toContain(`Karan undid your uncommitted changes to plan ^${quick}.`);
    vi.advanceTimersByTime(WORKING_MS);
    await engine.commit('Solo founders');
    const log = await store.log();
    expect(log[0]!.message).toBe('Solo founders\n\nInkLog-Co-Agent: Claude via claude.ai');
  });

  it('leaves a block where someone changed the same words after it, or that it made and others wrote in, and says why', async () => {
    const { engine } = await planned();
    const gpt = await chat(engine, CHATGPT);
    const claude = await chat(engine, CLAUDE);
    await edit(engine, CHATGPT, gpt, 'Quillipi', 'Quillipi is quick and cheap for small teams.');
    await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is swift and cheap for small teams.');
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'insert', after: line(engine, 'Hire').id, text: 'Buy mats.' }] });
    await edit(engine, CLAUDE, claude, 'Buy', 'Buy twenty mats.');
    const quick = line(engine, 'Quillipi').id;
    const mats = line(engine, 'Buy').id;
    expect(engine.undoAiPlan('ChatGPT').lines).toEqual([
      { section: 'plan', block: quick, how: 'left', words: 'Quillipi is swift and cheap for small teams.', why: 'same-words', others: ['Claude via claude.ai'], after: true },
      { section: 'plan', block: mats, how: 'left', words: 'Buy twenty mats.', why: 'made-by-it', others: ['Claude via claude.ai'], after: true },
    ]);
    await engine.undoAi('ChatGPT');
    expect(texts(engine).slice(2)).toEqual(['Quillipi is swift and cheap for small teams.', 'Hire two trainers.', 'Buy twenty mats.']);
    expect(makersOf(engine, quick)).toEqual(['ChatGPT', 'Claude via claude.ai']);
  });

  it('brings back a block another AI added that it deleted, with that AI’s words and credit, where it was', async () => {
    const { engine } = await planned();
    const gpt = await chat(engine, CHATGPT);
    const claude = await chat(engine, CLAUDE);
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: claude, ops: [{ op: 'insert', after: line(engine, 'Open').id, text: 'Rent near the station.' }] });
    const rent = line(engine, 'Rent');
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'delete', id: rent.id, base: blockHash(rent) }] });
    // Nothing of it is pending: it was never committed.
    expect(engine.pending()).toEqual([]);
    expect(engine.undoAiPlan('ChatGPT').lines).toEqual([{ section: 'plan', block: rent.id, how: 'restored', words: 'Rent near the station.', others: ['Claude via claude.ai'] }]);
    await engine.undoAi('ChatGPT');
    expect(texts(engine)).toEqual(['Plan', 'Open in Mumbai first.', 'Rent near the station.', 'Quillipi is fast and cheap for small teams.', 'Hire two trainers.']);
    expect(makersOf(engine, rent.id)).toEqual(['Claude via claude.ai', 'Karan']);
    expect(await nextReply(engine, CHATGPT, gpt)).toContain(`Karan undid your uncommitted changes to plan ^${rent.id}.`);
  });

  it('doesn’t bring back a block it deleted before the last commit', async () => {
    const { engine } = await planned();
    const gpt = await chat(engine, CHATGPT);
    const claude = await chat(engine, CLAUDE);
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: claude, ops: [{ op: 'insert', after: line(engine, 'Open').id, text: 'Rent near the station.' }] });
    const rent = line(engine, 'Rent');
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'delete', id: rent.id, base: blockHash(rent) }] });
    await edit(engine, CHATGPT, gpt, 'Hire', 'Hire three trainers.');
    await runTool(engine, CHATGPT, 'commit', { message: 'Three trainers', visit: gpt });
    expect(engine.undoAiPlan('ChatGPT').lines).toEqual([]);
  });

  it('brings back a committed block it deleted with another AI’s changes in it, and leaves one someone else deleted after it changed it', async () => {
    const { engine } = await planned();
    const gpt = await chat(engine, CHATGPT);
    const claude = await chat(engine, CLAUDE);
    await edit(engine, CLAUDE, claude, 'Hire', 'Hire three trainers.');
    const hire = line(engine, 'Hire');
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'delete', id: hire.id, base: blockHash(hire) }] });
    await edit(engine, CHATGPT, gpt, 'Open', 'Open in Pune first.');
    const open = line(engine, 'Open');
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: claude, ops: [{ op: 'delete', id: open.id, base: blockHash(open) }] });
    expect(engine.undoAiPlan('ChatGPT').lines).toEqual([
      { section: 'plan', block: open.id, how: 'left', words: 'Open in Mumbai first.', why: 'deleted-by-other', others: ['Claude via claude.ai'], after: true },
      { section: 'plan', block: hire.id, how: 'restored', words: 'Hire two trainers.', others: ['Claude via claude.ai'] },
    ]);
    await engine.undoAi('ChatGPT');
    expect(texts(engine)).toEqual(['Plan', 'Quillipi is fast and cheap for small teams.', 'Hire three trainers.']);
  });

  it('removes a section it made with nothing else in it, and puts the folders and order back when it alone changed them', async () => {
    const { engine } = await planned();
    const gpt = await chat(engine, CHATGPT);
    await runTool(engine, CHATGPT, 'organize', { visit: gpt, ops: [{ op: 'section', name: 'Marketing' }, { op: 'folder', name: 'Money' }, { op: 'move', id: 'pricing', in: 'money' }] });
    expect(engine.undoAiPlan('ChatGPT').lines).toEqual([
      { section: 'marketing', block: '', how: 'back', change: 'section', words: 'Marketing' },
      { section: '', block: '', how: 'back', change: 'moved', words: '' },
    ]);
    await engine.undoAi('ChatGPT');
    expect(engine.sectionIds()).toEqual(['overview', 'plan', 'pricing']);
    expect(engine.info().tree).toEqual(['overview', 'plan', 'pricing']);
    expect(engine.pending()).toEqual([]);
    expect(await nextReply(engine, CHATGPT, gpt)).toBe('No blocks match "zzzz".\n\nKaran undid your uncommitted changes to marketing. Karan undid your uncommitted changes to the folders and order.');
  });

  it('leaves the folders and order when others changed them too, and leaves a commit that waits for review', async () => {
    const { engine } = await planned();
    const gpt = await chat(engine, CHATGPT);
    await runTool(engine, CHATGPT, 'organize', { visit: gpt, ops: [{ op: 'folder', name: 'Money' }] });
    await engine.organize([{ op: 'move', id: 'pricing', to: 'money' }], { kind: 'person' });
    // A long line Karan wrote and committed, which ChatGPT deletes: it waits for his review.
    const data = engine.section('plan')!;
    const quick = line(engine, 'Quillipi').id;
    engine.save('plan', data.version, data.blocks.map((block) => (block.id === quick ? { ...block, text: 'Quillipi is fast and cheap for small teams, and it keeps every change.' } : block)));
    vi.advanceTimersByTime(WORKING_MS);
    await engine.commit('Longer line', engine.pending().filter((change) => change.section === 'plan').map((change) => `plan ${change.key}`));
    const long = line(engine, 'Quillipi');
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'delete', id: long.id, base: blockHash(long) }], commit: 'Shorter plan' });
    expect(engine.info().waiting).toHaveLength(1);
    expect(engine.undoAiPlan('ChatGPT').lines).toEqual([{ section: '', block: '', how: 'left', words: '', why: 'others', others: ['Karan'] }]);
  });

  it('says why when the version from before its change is no longer kept, as for work from before 0.7.0', async () => {
    const store = new MemoryStore(KARAN);
    await initNotebook(store, { name: 'gym', person: KARAN });
    const first = await Engine.fromStore(store);
    const id = first.section('overview')!.blocks[0]!.id;
    await first.flush();
    // Makers from before the change log: ChatGPT, then Claude changed the heading.
    const meta = first.section('overview')!;
    first.save('overview', meta.version, [{ ...meta.blocks[0]!, text: 'Gym, by two AIs' }]);
    await first.flush();
    const state = JSON.parse((await store.read('.inklog/state.json'))!);
    state.makers = { overview: { [id]: ['ai:c2bbbbbb', 'ai:c1aaaaaa'] } };
    state.names = { 'ai:c2bbbbbb': 'ChatGPT', 'ai:c1aaaaaa': 'Claude via claude.ai' };
    await store.write('.inklog/state.json', JSON.stringify(state));
    for (const file of await store.list('.inklog/log', '.json')) await store.remove(file);
    const engine = await Engine.fromStore(store);
    expect(engine.undoAiPlan('ChatGPT').lines).toEqual([{ section: 'overview', block: id, how: 'left', words: 'Gym, by two AIs', why: 'not-kept', others: ['Claude via claude.ai'], after: true }]);
  });

  it('is offered through the editor’s calls: GET shows, POST does', async () => {
    const { engine, api } = await planned();
    const gpt = await chat(engine, CHATGPT);
    await edit(engine, CHATGPT, gpt, 'Open', 'Open in Pune first.');
    const call = (method: string, path: string, body?: unknown, query = '') => api.call({ method, path, query: new URLSearchParams(query), body: async () => new TextEncoder().encode(JSON.stringify(body ?? {})) });
    const shown = await call('GET', 'undo-ai', undefined, 'name=ChatGPT');
    expect(shown).toEqual({ status: 200, json: { name: 'ChatGPT', lines: [expect.objectContaining({ how: 'back', change: 'edited' })] } });
    expect(line(engine, 'Open').text).toBe('Open in Pune first.');
    expect((await call('POST', 'undo-ai', { name: 'ChatGPT' })).status).toBe(200);
    expect(line(engine, 'Open').text).toBe('Open in Mumbai first.');
    expect(await call('POST', 'undo-ai', {})).toEqual({ status: 400, json: { error: 'Say which AI’s changes to undo.' } });
    // Nothing of an AI's to undo is an empty answer.
    expect((await call('GET', 'undo-ai', undefined, 'name=Codex')).json).toEqual({ name: 'Codex', lines: [] });
  });
});

describe('the edit-war guard', () => {
  /** Claude changes a line, ChatGPT puts it back, and Claude puts its change back again: the second revert. */
  async function war() {
    const setup = await planned();
    const { engine } = setup;
    const claude = await chat(engine, CLAUDE);
    const gpt = await chat(engine, CHATGPT);
    await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is quick and cheap for small teams.');
    await edit(engine, CHATGPT, gpt, 'Quillipi', 'Quillipi is fast and cheap for small teams.');
    // Past the 5 minutes in which the very same call counts as an app's retry.
    vi.advanceTimersByTime(6 * 60_000);
    const second = await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is quick and cheap for small teams.');
    return { ...setup, claude, gpt, second, quick: line(engine, 'Quillipi').id };
  }

  it('holds the block for every AI for 10 minutes after the second revert between two AIs, and tells both', async () => {
    const { engine, claude, gpt, second, quick } = await war();
    expect(second).toContain(`plan ^${quick} is held for AIs for 10 more minutes: you and ChatGPT kept undoing each other there. Karan can still edit it, and is told.`);
    expect(await nextReply(engine, CHATGPT, gpt)).toContain(`plan ^${quick} is held for AIs for 10 more minutes: you and Claude via claude.ai kept undoing each other there.`);
    expect(engine.info().holds).toEqual([{ section: 'plan', block: quick, until: Date.now() + 10 * 60_000, ais: ['ChatGPT', 'Claude via claude.ai'] }]);
    // Any AI's op on it is refused; an insert after it is fine.
    const codex = await chat(engine, CODEX);
    vi.advanceTimersByTime(60_000);
    expect(await edit(engine, CODEX, codex, 'Quillipi', 'Quillipi is fast.')).toBe(
      `✗ ^${quick}: held for AIs for 9 more minutes, since ChatGPT and Claude via claude.ai kept undoing each other in it, so nothing changed. Karan can still edit it: edit other blocks, or ask Karan.`,
    );
    expect(await edit(engine, CHATGPT, gpt, 'Quillipi', 'Quillipi is fast.')).toMatch(/^✗ \^\w+: held for AIs for 9 more minutes, since you and Claude via claude\.ai kept undoing each other in it/);
    expect(await runTool(engine, CODEX, 'patch', { path: 'plan', visit: codex, ops: [{ op: 'insert', after: quick, text: 'Ask Karan.' }] })).toMatch(/^✓ inserted/);
    // Karan still can.
    const data = engine.section('plan')!;
    engine.save('plan', data.version, data.blocks.map((block) => (block.id === quick ? { ...block, text: 'Quillipi is rapid.' } : block)));
    expect(line(engine, 'Quillipi').text).toBe('Quillipi is rapid.');
    // After 10 minutes, AIs may again.
    vi.advanceTimersByTime(9 * 60_000);
    expect(engine.info().holds).toBeUndefined();
    expect(await edit(engine, CODEX, codex, 'Quillipi', 'Quillipi is fast.')).toMatch(/^✓ edited/);
    void claude;
  });

  it('names held ops by number in a call of several, and says to send it again without them', async () => {
    const { engine, gpt, quick } = await war();
    const open = line(engine, 'Open');
    const reply = await runTool(engine, CHATGPT, 'patch', {
      path: 'plan',
      visit: gpt,
      ops: [
        { op: 'replace', id: open.id, base: blockHash(open), text: 'Open in Pune first.' },
        { op: 'replace', id: quick, base: blockHash(line(engine, 'Quillipi')), text: 'Quillipi.' },
      ],
    });
    // ChatGPT hadn't been told of the hold yet, so this reply tells it too.
    expect(reply.split('\n\n')).toEqual([
      `✗ op 2 · ^${quick}: held for AIs for 10 more minutes, since you and Claude via claude.ai kept undoing each other in it.\nNothing was applied. Send the call again without op 2.`,
      `plan ^${quick} is held for AIs for 10 more minutes: you and Claude via claude.ai kept undoing each other there. Karan can still edit it, and is told.`,
    ]);
  });

  it('tells the other AI of the hold only while it lasts', async () => {
    const { engine, gpt } = await war();
    vi.advanceTimersByTime(10 * 60_000);
    expect(await nextReply(engine, CHATGPT, gpt)).toBe('No blocks match "zzzz".');
  });

  it('counts the hold in the call log', async () => {
    const { store } = await war();
    const calls = await readCalls(store, 0);
    expect(calls.filter((call) => call.frozen).map((call) => [call.agent, call.frozen])).toEqual([['Claude via claude.ai', 1]]);
    expect(renderCalls(calls, { days: 1, time: () => 'T', clock: () => 'C' })).toContain('1 block held for an edit war');
  });

  it('doesn’t hold when the second revert comes more than 10 minutes after the first, or the same chat changes its mind', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const gpt = await chat(engine, CHATGPT);
    await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is quick and cheap for small teams.');
    await edit(engine, CHATGPT, gpt, 'Quillipi', 'Quillipi is fast and cheap for small teams.');
    vi.advanceTimersByTime(10 * 60_000);
    expect(await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is quick and cheap for small teams.')).toMatch(/^✓ edited \^\w+$/);
    // One chat putting back its own change is no war.
    await edit(engine, CLAUDE, claude, 'Open', 'Open in Pune first.');
    await edit(engine, CLAUDE, claude, 'Open', 'Open in Mumbai first.');
    expect(await edit(engine, CLAUDE, claude, 'Open', 'Open in Pune, at first.')).toMatch(/^✓ edited \^\w+$/);
    expect(engine.info().holds).toBeUndefined();
  });

  it('counts two chats of one app as two, and names them so', async () => {
    const { engine } = await planned();
    const one = await chat(engine, CLAUDE);
    const two = await chat(engine, CLAUDE);
    await edit(engine, CLAUDE, one, 'Quillipi', 'Quillipi is quick and cheap for small teams.');
    await edit(engine, CLAUDE, two, 'Quillipi', 'Quillipi is fast and cheap for small teams.');
    vi.advanceTimersByTime(6 * 60_000);
    await edit(engine, CLAUDE, one, 'Quillipi', 'Quillipi is quick and cheap for small teams.');
    expect(engine.info().holds?.[0]?.ais).toEqual(['Claude via claude.ai', 'Claude via claude.ai']);
    expect(await edit(engine, CODEX, await chat(engine, CODEX), 'Quillipi', 'x')).toContain('since two chats of Claude via claude.ai kept undoing each other in it');
  });

  it('keeps the hold across a reopen, as a cloud room’s nap does', async () => {
    const { engine, store, quick } = await war();
    await engine.flush();
    const again = await Engine.fromStore(store);
    expect(again.info().holds?.map((hold) => hold.block)).toEqual([quick]);
  });
});

describe('limits per AI app', () => {
  it(`refuses a writing call past ${MAX_CALLS_A_MINUTE} in a minute, all the app’s chats together, saying when to try again`, async () => {
    const { engine } = await planned();
    const one = await chat(engine, CLAUDE);
    const two = await chat(engine, CLAUDE);
    for (let call = 0; call < MAX_CALLS_A_MINUTE; call++) {
      await runTool(engine, CLAUDE, 'commit', { message: 'Nothing yet', visit: call % 2 ? one : two });
      vi.advanceTimersByTime(500);
    }
    await expect(runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: one, ops: [{ op: 'insert', after: null, text: 'x' }] })).rejects.toThrow(
      'Claude via claude.ai has made 60 writing calls in this notebook in the last minute, all its chats together, the most one AI app may make. Nothing changed. Try again in 30 seconds.',
    );
    expect(texts(engine)[0]).toBe('Plan');
    // Reading is never limited, and another app has its own count.
    expect(await runTool(engine, CLAUDE, 'read', { path: ['plan'], visit: one })).toMatch(/^plan "Plan"/);
    expect(await edit(engine, CHATGPT, await chat(engine, CHATGPT), 'Open', 'Open in Pune first.')).toMatch(/^✓ edited/);
    vi.advanceTimersByTime(30_000);
    expect(await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: one, ops: [{ op: 'insert', after: null, text: 'x' }] })).toMatch(/^✓ inserted/);
  });

  it(`refuses a writing call once the app changed ${MAX_BLOCKS_AN_HOUR.toLocaleString('en-US')} blocks in an hour, until its oldest minutes leave the hour`, async () => {
    const { engine, store } = await planned();
    const claude = await chat(engine, CLAUDE);
    const insert = (count: number) => runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: claude, ops: Array.from({ length: count }, (_, index) => ({ op: 'insert', after: null, text: `Line ${index}.` })) });
    await insert(1500);
    vi.advanceTimersByTime(20 * 60_000);
    await insert(500);
    await expect(insert(1)).rejects.toThrow('Claude via claude.ai has changed 2,000 blocks in this notebook in the last hour, all its chats together, the most one AI app may change. Nothing changed. Try again in 40 minutes.');
    // Kept across a reopen, as a cloud room's nap does.
    await engine.flush();
    const again = await Engine.fromStore(store);
    await expect(runTool(again, CLAUDE, 'commit', { message: 'x', visit: claude })).rejects.toThrow(/changed 2,000 blocks/);
    vi.advanceTimersByTime(40 * 60_000);
    expect(await runTool(again, CLAUDE, 'commit', { message: 'Lines', visit: claude })).toMatch(/^✓ committed/);
  });
});
