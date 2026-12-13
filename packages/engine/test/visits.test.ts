/**
 * Chats told apart (M2, 0.6.1): map hands each chat a visit, which the AI passes back with every
 * call, so two chats of one app each keep their own 'since your last visit', owner's instructions,
 * notes on what others changed since they read, and commits. An app that never passes one works
 * as before, as its connection's shared visit, v0.
 */
import { type AgentActor, type Block, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { readCalls, sessionsOf } from '../src/calls.js';
import { Engine, IDLE_VISIT_MS } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };
const CHATGPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb' };
const RULES = 'Write in plain words.';

/** A notebook with two committed lines in its overview, the price and the city. */
async function planned(): Promise<{ store: MemoryStore; engine: Engine }> {
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'gym-rollup', person: KARAN });
  const engine = await Engine.fromStore(store);
  const heading = engine.section('overview')!.blocks[0]!;
  await runTool(engine, CHATGPT, 'patch', {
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

/** A new chat's first call: map without a visit. Returns the visit it hands out, and its reply. */
async function startChat(engine: Engine, agent: AgentActor, args: Record<string, unknown> = {}): Promise<{ visit: string; map: string }> {
  const map = await runTool(engine, agent, 'map', args);
  const visit = /^you: .* · visit (v[0-9a-z]{4}) \(pass visit: "\1" with every call/m.exec(map)?.[1];
  expect(visit, map).toBeDefined();
  return { visit: visit!, map };
}

/** An AI's edit of one line, by the words it starts with, as one chat. */
function edit(engine: Engine, agent: AgentActor, visit: string | undefined, start: string, text: string, commit?: string): Promise<string> {
  const block = line(engine, start);
  return runTool(engine, agent, 'patch', {
    path: 'overview',
    ops: [{ op: 'replace', id: block.id, base: blockHash(block), text }],
    ...(visit ? { visit } : {}),
    ...(commit ? { commit } : {}),
  });
}

const instructionsIn = (reply: string) => reply.startsWith('Instructions from Karan');

afterEach(() => {
  vi.useRealTimers();
});

describe('visits: one chat, one ID', () => {
  it('hands a chat without a visit one in map’s you: line, and knows it when it comes back', async () => {
    const { engine } = await planned();
    const { visit, map } = await startChat(engine, CLAUDE);
    expect(map.split('\n')[2]).toBe(`you: Claude via claude.ai · visit ${visit} (pass visit: "${visit}" with every call, so this chat's changes, commits and notes stay its own)`);
    const again = await runTool(engine, CLAUDE, 'map', { visit });
    expect(again.split('\n')[2]).toBe(`you: Claude via claude.ai · visit ${visit}`);
    // Two chats get two visits.
    expect((await startChat(engine, CLAUDE)).visit).not.toBe(visit);
  });

  it('starts the handed-out visit where map left off: no second copy of the instructions, the same last visit', async () => {
    const { engine } = await planned();
    await engine.setInstructions(RULES);
    const { visit, map } = await startChat(engine, CLAUDE);
    expect(instructionsIn(map)).toBe(true);
    // Passing it back costs nothing twice.
    expect(instructionsIn(await runTool(engine, CLAUDE, 'read', { path: ['overview'], visit }))).toBe(false);
    expect(await runTool(engine, CLAUDE, 'map', { visit })).not.toContain('since your last visit');
  });

  it('gives a visit this notebook hasn’t seen, such as one from another notebook, the instructions and what happened recently', async () => {
    const { engine } = await planned();
    await engine.setInstructions(RULES);
    await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,299 a month.');
    // Its first call here is a read: the instructions come with it, whichever tool it is.
    expect(instructionsIn(await runTool(engine, CLAUDE, 'read', { path: ['overview'], visit: 'v9abc' }))).toBe(true);
    const fresh = await runTool(engine, CLAUDE, 'map', { visit: 'vq7rs' });
    expect(fresh).toMatch(/\nrecently: #2 ChatGPT just now: Plan · #1 Karan just now: [^\n]+\nuncommitted by others: overview 1 \(ChatGPT\)/);
    expect(fresh).not.toContain('since your last visit');
  });

  it('keeps a last visit for each chat, so one chat’s map hides nothing from another', async () => {
    const { engine } = await planned();
    const one = await startChat(engine, CLAUDE);
    const two = await startChat(engine, CLAUDE);
    await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,299 a month.', 'Price up');
    expect(await runTool(engine, CLAUDE, 'map', { visit: one.visit })).toContain('since your last visit: overview: 1 edited');
    // Before visits, the first chat's map would have taken this from the second.
    expect(await runTool(engine, CLAUDE, 'map', { visit: two.visit })).toContain('since your last visit: overview: 1 edited');
    expect(await runTool(engine, CLAUDE, 'map', { visit: one.visit })).not.toContain('since your last visit');
  });

  it('gives each chat the owner’s instructions on its own clock', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') });
    const { engine } = await planned();
    await engine.setInstructions(RULES);
    const one = await startChat(engine, CLAUDE);
    vi.advanceTimersByTime(20 * 60_000);
    const two = await startChat(engine, CLAUDE);
    vi.advanceTimersByTime(15 * 60_000);
    // 35 minutes for the first chat, 15 for the second.
    expect(instructionsIn(await runTool(engine, CLAUDE, 'search', { query: 'Price', visit: one.visit }))).toBe(true);
    expect(instructionsIn(await runTool(engine, CLAUDE, 'search', { query: 'Price', visit: two.visit }))).toBe(false);
  });

  it('lets each chat commit only its own changes, and leaves a line another chat changed after it for that chat', async () => {
    const { store, engine } = await planned();
    const one = await startChat(engine, CLAUDE);
    const two = await startChat(engine, CLAUDE);
    await edit(engine, CLAUDE, one.visit, 'Price', 'Price: 1,499 a month.');
    await edit(engine, CLAUDE, two.visit, 'Open', 'Open in Pune first.');
    expect(engine.pending().map((change) => change.makers)).toEqual([[{ kind: 'agent', name: 'Claude via claude.ai' }], [{ kind: 'agent', name: 'Claude via claude.ai' }]]);

    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Raise the price', visit: one.visit })).toBe('✓ committed #3: Raise the price');
    const head = (await engine.snapshot((await store.head())!)).get('overview')!.map((block) => block.text);
    expect(head).toEqual(['Gym Rollup', 'Price: 1,499 a month.', 'Open in Mumbai first.']);

    // The second chat changes the price after the first: the first leaves it for the second.
    await edit(engine, CLAUDE, one.visit, 'Price', 'Price: 1,599 a month.');
    await edit(engine, CLAUDE, two.visit, 'Price', 'Price: 1,549 a month.');
    // Two chats of one app are one name to people.
    expect(engine.pending().find((change) => change.key === line(engine, 'Price').id)?.makers).toEqual([{ kind: 'agent', name: 'Claude via claude.ai' }]);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Price again', visit: one.visit })).toBe(
      `Nothing of yours to commit.\nLeft 1 change uncommitted for your other chat ${two.visit}, who changed it after you and will credit you: overview ^${line(engine, 'Price').id}.`,
    );
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Pune, and the price', visit: two.visit })).toMatch(/^✓ committed #4: Pune, and the price/);
    expect(engine.pending()).toEqual([]);
    expect(engine.commitList()[0]).toMatchObject({ number: 4, agent: 'Claude via claude.ai' });
  });

  it('works as before for an app that never passes a visit: one shared visit, its own commits, and no reminders', async () => {
    const { engine } = await planned();
    await runTool(engine, CHATGPT, 'map', {});
    await runTool(engine, CHATGPT, 'map', {});
    const reply = await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,299 a month.', 'Price up');
    expect(reply).not.toContain('note:');
    expect(reply).toMatch(/✓ committed #3: Price up$/);
    // Its last visit is its connection's, as in 0.6.0: another map shows what changed since the last, its own edit included.
    await edit(engine, CLAUDE, undefined, 'Open', 'Open in Pune first.', 'Pune');
    expect(await runTool(engine, CHATGPT, 'map', {})).toContain('since your last visit: overview: 2 edited');
  });

  it('reminds an app that passes visits when a call that writes forgets it, and its commit says where that work went', async () => {
    const { engine } = await planned();
    const { visit } = await startChat(engine, CLAUDE);
    await runTool(engine, CLAUDE, 'read', { path: ['overview'], visit });
    const forgot = await edit(engine, CLAUDE, undefined, 'Price', 'Price: 1,299 a month.');
    expect(forgot).toMatch(/\n\nnote: no visit was passed, so this counts as your app's shared visit v0\. Pass visit from map's you: line with every call\.$/);
    // Reading without it isn't worth a reminder.
    expect(await runTool(engine, CLAUDE, 'search', { query: 'Price' })).not.toContain('note:');

    // Quillipi can't tell that chat's own forgotten call from another chat's: both are v0 to it.
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Price up', visit })).toMatch(
      /^Nothing of yours to commit\.\n1 change\(s\) are under your app's shared visit v0, made without passing a visit; pass adopt: \["v0"\] to commit them if they are yours\.\n\nsince you read: overview \^[a-z2-9]{8} changed by your app's shared visit v0$/,
    );
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Price up', visit, adopt: ['v0'] })).toBe('✓ committed #3: Price up');
  });

  it('treats a visit from another app as that app’s own: it can’t commit the other’s work', async () => {
    const { engine } = await planned();
    const { visit } = await startChat(engine, CLAUDE);
    await edit(engine, CLAUDE, visit, 'Price', 'Price: 1,299 a month.');
    // ChatGPT passes Claude's visit: a visit of ChatGPT's own, with nothing of its own to commit.
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Take it', visit })).toBe('Nothing of yours to commit.');
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Take it', visit, adopt: [visit] })).toBe('Nothing of yours to commit.');
    expect(engine.pending()).toHaveLength(1);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Price up', visit })).toBe('✓ committed #3: Price up');
  });

  it('counts a visit that isn’t Quillipi’s shape as the shared visit, and says so', async () => {
    const { engine } = await planned();
    const reply = await runTool(engine, CLAUDE, 'search', { query: 'Price', visit: 'chat-1' });
    expect(reply).toMatch(/\n\nnote: visit "chat-1" isn't one Quillipi gave \(v and 4 letters or digits\), so this call counts as your app's shared visit v0\.$/);
    // Quotes and capitals are forgiven.
    const { visit } = await startChat(engine, CLAUDE);
    expect(await runTool(engine, CLAUDE, 'search', { query: 'Price', visit: ` "${visit.toUpperCase()}" ` })).not.toContain('note:');
  });
});

describe('since you read', () => {
  it('tells a chat, once, which blocks others changed after it read them, in its next reply from any tool', async () => {
    const { engine } = await planned();
    const { visit } = await startChat(engine, CLAUDE, { read: ['overview'] });
    const price = line(engine, 'Price').id;
    await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,299 a month.');
    const search = await runTool(engine, CLAUDE, 'search', { query: 'Mumbai', visit });
    expect(search).toMatch(new RegExp(`\\n\\nsince you read: overview \\^${price} changed by ChatGPT$`));
    // Told once.
    expect(await runTool(engine, CLAUDE, 'search', { query: 'Mumbai', visit })).not.toContain('since you read');
    // A change of its own isn't news to it.
    await edit(engine, CLAUDE, visit, 'Open', 'Open in Pune first.');
    expect(await runTool(engine, CLAUDE, 'history', { visit })).not.toContain('since you read');
  });

  it('names new and deleted blocks, the person and another chat of the same app, and puts it in map’s header', async () => {
    const { engine } = await planned();
    const one = await startChat(engine, CLAUDE, { read: ['overview'] });
    const two = await startChat(engine, CLAUDE);
    const price = line(engine, 'Price');
    await runTool(engine, CLAUDE, 'patch', { path: 'overview', visit: two.visit, ops: [{ op: 'delete', id: price.id, base: blockHash(price) }] });
    const section = engine.section('overview')!;
    engine.save('overview', section.version, [...section.blocks, { id: 'karanadd', type: 'p', text: 'Ask the landlord.' }]);
    const map = await runTool(engine, CLAUDE, 'map', { visit: one.visit });
    const [you, here, since] = map.split('\n').slice(2, 5);
    expect([you, since]).toEqual([`you: Claude via claude.ai · visit ${one.visit}`, `since you read: overview ^${price.id} deleted by your other chat ${two.visit} · overview ^karanadd new by Karan`]);
    // Who else is here comes between them (since 0.7.3).
    expect(here).toMatch(/^here now: /);
    for (const who of ['Karan typing in overview (just now)', `your other chat ${two.visit} in overview (just now)`, 'ChatGPT in overview (just now)']) expect(here).toContain(who);
  });

  it('says nothing of sections the chat didn’t read, or read again since', async () => {
    const { engine } = await planned();
    const { visit } = await startChat(engine, CLAUDE);
    await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,299 a month.');
    expect(await runTool(engine, CLAUDE, 'history', { visit })).not.toContain('since you read');
    await runTool(engine, CLAUDE, 'read', { path: ['overview'], visit });
    await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,399 a month.');
    // Reading it again is the chat seeing the change for itself.
    await runTool(engine, CLAUDE, 'read', { path: ['overview'], visit });
    expect(await runTool(engine, CLAUDE, 'history', { visit })).not.toContain('since you read');
  });

  it('tells a chat when a section it read was deleted', async () => {
    const { engine } = await planned();
    const id = await engine.createSection('Pricing');
    const { visit } = await startChat(engine, CLAUDE, { read: [id] });
    await engine.deleteSection(id);
    expect(await runTool(engine, CLAUDE, 'history', { visit })).toMatch(/\n\nsince you read: pricing deleted$/);
    expect(await runTool(engine, CLAUDE, 'history', { visit })).not.toContain('since you read');
  });

  it('works for an app without visits too, as its shared visit', async () => {
    const { engine } = await planned();
    await runTool(engine, CHATGPT, 'read', { path: ['overview'] });
    await edit(engine, CLAUDE, undefined, 'Open', 'Open in Pune first.');
    expect(await runTool(engine, CHATGPT, 'history', {})).toMatch(/\n\nsince you read: overview \^[a-z2-9]{8} changed by Claude via claude\.ai$/);
  });
});

describe('adopting an earlier chat’s work', () => {
  it('lets a chat commit the work of an earlier chat of the same app once it has been idle for 30 minutes', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') });
    const { engine } = await planned();
    const old = await startChat(engine, CLAUDE);
    await edit(engine, CLAUDE, old.visit, 'Price', 'Price: 1,299 a month.');
    const now = await startChat(engine, CLAUDE);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Price up', visit: now.visit, adopt: [old.visit] })).toBe(
      `Nothing of yours to commit.\nCan't adopt ${old.visit} yet: it called just now, so it may still be at work. A chat can be adopted after 30 idle minutes.`,
    );
    vi.advanceTimersByTime(IDLE_VISIT_MS);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Price up', visit: now.visit })).toBe(
      `Nothing of yours to commit.\n1 change(s) are from your earlier chat ${old.visit}, idle 30m; pass adopt: ["${old.visit}"] to commit them.`,
    );
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Price up', visit: now.visit, adopt: [old.visit] })).toBe('✓ committed #3: Price up');
  });

  it('refuses visits it doesn’t know, and never takes a person’s words', async () => {
    const { engine } = await planned();
    const { visit } = await startChat(engine, CLAUDE);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'x', visit, adopt: ['vzzzz', 'nope'] })).toBe(
      `Nothing of yours to commit.\nCan't adopt vzzzz: your app has no chat vzzzz in this notebook.\nCan't adopt "nope": a visit is v0 or v and 4 letters or digits, such as v7k2.`,
    );
    await edit(engine, CLAUDE, undefined, 'Price', 'Price: 1,299 a month.');
    const section = engine.section('overview')!;
    engine.save('overview', section.version, section.blocks.map((block) => (block.text.startsWith('Price') ? { ...block, text: 'Price: 1,199 a month.' } : block)));
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'x', visit, adopt: ['v0'] })).toBe(
      `Nothing of yours to commit.\nLeft 1 change uncommitted for Karan, who also changed it: overview ^${line(engine, 'Price').id}.`,
    );
  });
});

describe('what is kept for visits', () => {
  it('keeps visits, read marks and who changed what when the notebook opens again', async () => {
    const { store, engine } = await planned();
    const { visit } = await startChat(engine, CLAUDE, { read: ['overview'] });
    await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,299 a month.');
    await engine.flush();
    const reopened = await Engine.fromStore(store);
    expect(await runTool(reopened, CLAUDE, 'history', { visit })).toMatch(/since you read: overview \^[a-z2-9]{8} changed by ChatGPT$/);
    expect((await runTool(reopened, CLAUDE, 'map', { visit })).split('\n')[2]).toBe(`you: Claude via claude.ai · visit ${visit}`);
  });

  it('forgets a visit 30 days after its last call, one handed out but never passed back after 2 hours, and keeps one with uncommitted work', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') });
    const { store, engine } = await planned();
    const unclaimed = await startChat(engine, CLAUDE);
    const used = await startChat(engine, CLAUDE);
    await runTool(engine, CLAUDE, 'search', { query: 'x', visit: used.visit });
    const busy = await startChat(engine, CLAUDE);
    await edit(engine, CLAUDE, busy.visit, 'Price', 'Price: 1,299 a month.');
    const keys = async () => {
      await engine.flush();
      return Object.keys(JSON.parse((await store.read('.inklog/state.json'))!).visits ?? {});
    };
    vi.advanceTimersByTime(3 * 60 * 60_000);
    await runTool(engine, CHATGPT, 'search', { query: 'x', visit: 'vnew1' });
    expect(await keys()).not.toContain(`ai:c1aaaaaa#${unclaimed.visit}`);
    expect(await keys()).toContain(`ai:c1aaaaaa#${used.visit}`);
    vi.advanceTimersByTime(31 * 24 * 60 * 60_000);
    await runTool(engine, CHATGPT, 'search', { query: 'x', visit: 'vnew2' });
    const left = await keys();
    expect(left).not.toContain(`ai:c1aaaaaa#${used.visit}`);
    expect(left).toContain(`ai:c1aaaaaa#${busy.visit}`);
    // Its seen mark and instructions went with it.
    const state = JSON.parse((await store.read('.inklog/state.json'))!);
    expect(Object.keys(state.seen)).not.toContain(`ai:c1aaaaaa#${used.visit}`);
  });

  it('keeps at most 500 visits, the longest unused going first', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') });
    const { store, engine } = await planned();
    const first = 'v0aaa';
    await runTool(engine, CHATGPT, 'search', { query: 'x', visit: first });
    for (let index = 1; index <= 500; index++) {
      vi.advanceTimersByTime(1000);
      await runTool(engine, CHATGPT, 'search', { query: 'x', visit: `v${index.toString(36).padStart(4, '0')}` });
    }
    await engine.flush();
    const visits = Object.keys(JSON.parse((await store.read('.inklog/state.json'))!).visits);
    expect(visits).toHaveLength(500);
    expect(visits).not.toContain(`ai:c2bbbbbb#${first}`);
  });

  it('keeps who changed which block for a week, in the change log', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') });
    const { store, engine } = await planned();
    vi.advanceTimersByTime(8 * 24 * 60 * 60_000);
    await edit(engine, CLAUDE, undefined, 'Price', 'Price: 1,299 a month.');
    await engine.flush();
    const { blocks } = JSON.parse((await store.read('.inklog/log/overview.json'))!);
    // ChatGPT's two lines from a week ago are gone; Claude's edit is kept.
    expect(Object.values(blocks).flatMap((entries) => (entries as { by: string }[]).map((entry) => entry.by))).toEqual(['ai:c1aaaaaa']);
  });
});

describe('the call log', () => {
  it('keeps each chat’s calls together, the map that handed out its visit included', async () => {
    const { engine } = await planned();
    const one = await startChat(engine, CLAUDE);
    const two = await startChat(engine, CLAUDE);
    await runTool(engine, CLAUDE, 'read', { path: ['overview'], visit: one.visit });
    await runTool(engine, CLAUDE, 'read', { path: ['overview'], visit: two.visit });
    const calls = (await readCalls(engine.repo, 0)).filter((call) => call.connection === 'c1aaaaaa');
    expect(calls.map((call) => call.visit)).toEqual([one.visit, two.visit, one.visit, two.visit]);
    expect(sessionsOf(calls).map((session) => session.calls.length)).toEqual([2, 2]);
  });
});

describe('visits: since your last visit, told once (0.9.1)', () => {
  it('tells a change once, even while it waits uncommitted, and again only when it changes again', async () => {
    const { engine } = await planned();
    const { visit } = await startChat(engine, CLAUDE);
    await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,299 a month.');
    expect(await runTool(engine, CLAUDE, 'map', { visit })).toContain('since your last visit: overview: 1 edited\n');
    // Still uncommitted, it was told already. Before 0.9.1 every map told it again until a commit.
    expect(await runTool(engine, CLAUDE, 'map', { visit })).not.toContain('since your last visit');
    // Another line changes: only that one is new.
    await edit(engine, CHATGPT, undefined, 'Open', 'Open in Pune first.');
    await runTool(engine, CHATGPT, 'patch', { path: 'overview', ops: [{ op: 'insert', after: line(engine, 'Open').id, text: 'Hire two trainers.' }] });
    expect(await runTool(engine, CLAUDE, 'map', { visit })).toContain('since your last visit: overview: 1 edited, 1 added\n');
    // Committed: nothing it wasn't told.
    await runTool(engine, CHATGPT, 'commit', { message: 'Pune' });
    expect(await runTool(engine, CLAUDE, 'map', { visit })).not.toContain('since your last visit');
    // The price changes again, and is told again.
    await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,499 a month.');
    expect(await runTool(engine, CLAUDE, 'map', { visit })).toContain('since your last visit: overview: 1 edited\n');
    // Another chat, which wasn't told, hears everything since the commit it saw.
    expect(await runTool(engine, CLAUDE, 'map', {})).toContain('since your last visit: overview: 2 edited, 1 added\n');
  });

  it('keeps telling what changed since the commit it saw when its last visit came before 0.9.1', async () => {
    const { engine } = await planned();
    const { visit } = await startChat(engine, CLAUDE);
    // As 0.9.0 kept a visit: no change count.
    const record = (engine as unknown as { state: { visits: Record<string, { seenN?: number }> } }).state.visits;
    for (const each of Object.values(record)) delete each.seenN;
    await edit(engine, CHATGPT, undefined, 'Price', 'Price: 1,299 a month.');
    expect(await runTool(engine, CLAUDE, 'map', { visit })).toContain('since your last visit: overview: 1 edited\n');
    expect(await runTool(engine, CLAUDE, 'map', { visit })).not.toContain('since your last visit');
  });
});
