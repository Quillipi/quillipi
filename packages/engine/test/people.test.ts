/**
 * People in the engine (T1 of Design: Teams, 0.8.0). Every change, commit, kept version and undo
 * belongs to a person by their GitHub number, or to an AI working for one: a person's commit takes by
 * default what only they and their AIs made, credits everyone else whose work it holds as
 * Co-authored-by, and is made as them; two people's same words keep the earlier writer's version for
 * them; and a notebook from before moves forward with its one person renamed to its owner's number.
 */
import { type AgentActor, type Block, type Person, WORKING_MS, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { LOG_DIR } from '../src/change-log.js';
import { Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';
import type { FileChanges } from '../src/store.js';

const KARAN: Person = { id: '583231', login: 'karan', name: 'Karan', email: '583231+karan@users.noreply.github.com' };
const PRIYA: Person = { id: '1234', login: 'priya', name: 'Priya', email: '1234+priya@users.noreply.github.com' };
/** Karan's Claude and Priya's ChatGPT: each AI works for its person. */
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa', person: KARAN };
const CHATGPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb', person: PRIYA };

afterEach(() => {
  vi.useRealTimers();
});

/** A store that also keeps each commit's Git author in full, which the log gives by name alone. */
class AuthorsStore extends MemoryStore {
  authors: Person[] = [];
  messages: string[] = [];

  override async commit(changes: FileChanges, message: string, author: Person): Promise<string> {
    this.authors.push(author);
    this.messages.push(message);
    return super.commit(changes, message, author);
  }
}

/** A cloud notebook of Karan's: "plan", a heading and three lines, committed long ago. */
async function teamNotebook() {
  vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00Z') });
  const store = new AuthorsStore(KARAN);
  await initNotebook(store, { name: 'gym', person: KARAN });
  const engine = await Engine.fromStore(store, 'gym', { owner: KARAN });
  await engine.createSection('Plan');
  const section = engine.section('plan')!;
  const lines = ['Open in Mumbai first.', 'Quillipi is fast and cheap for small teams.', 'Hire two trainers.'];
  engine.save('plan', section.version, [...section.blocks, ...lines.map((text, index): Block => ({ id: `plan000${index}`, type: 'p', text }))]);
  await engine.commit('Start');
  vi.advanceTimersByTime(10 * 60_000);
  return { store, engine, ids: { heading: section.blocks[0]!.id, first: 'plan0000', second: 'plan0001', third: 'plan0002' } };
}

/** A person's save of one block's new text, from the section as `base` had it (by default as it is now). */
function write(engine: Engine, id: string, text: string | null, by: Person, base = engine.section('plan')!) {
  const blocks = text === null ? base.blocks.filter((block) => block.id !== id) : base.blocks.map((block) => (block.id === id ? { ...block, text } : block));
  return engine.save('plan', base.version, blocks, [], by);
}

const textOf = (engine: Engine, id: string) => engine.section('plan')!.blocks.find((block) => block.id === id)?.text;
const change = (engine: Engine, id: string, viewer?: Person) => engine.pending(viewer).find((candidate) => candidate.key === id || candidate.key === `removed:${id}`)!;

/** An AI's edit of one block, by its chat. */
function edit(engine: Engine, ai: AgentActor, visit: string, id: string, text: string): Promise<string> {
  const block = engine.section('plan')!.blocks.find((candidate) => candidate.id === id)!;
  return runTool(engine, ai, 'patch', { path: 'plan', visit, ops: [{ op: 'replace', id, base: blockHash(block), text }] });
}

const nextReply = (engine: Engine, ai: AgentActor, visit: string) => runTool(engine, ai, 'search', { query: 'zzzz', visit });

describe('makers and commits per person', () => {
  it('names each person as a maker, with their number, and gives each person the notebook as they see it', async () => {
    const { engine, ids } = await teamNotebook();
    write(engine, ids.first, 'Open in Pune first.', KARAN);
    write(engine, ids.second, 'Quillipi is quick and cheap.', PRIYA);
    expect(change(engine, ids.first).makers).toEqual([{ kind: 'person', name: 'Karan', id: '583231' }]);
    expect(change(engine, ids.second).makers).toEqual([{ kind: 'person', name: 'Priya', id: '1234' }]);
    expect(engine.info(PRIYA).person).toEqual(PRIYA);
    expect(engine.info().person).toEqual(KARAN);
  });

  it("ticks for each person, by default, only what they and their own AIs made alone", async () => {
    const { engine, ids } = await teamNotebook();
    write(engine, ids.first, 'Open in Pune first.', KARAN);
    write(engine, ids.second, 'Quillipi is quick and cheap.', PRIYA);
    write(engine, ids.third, 'Hire one trainer.', PRIYA);
    write(engine, ids.third, 'Hire one great trainer.', KARAN);
    const included = (viewer: Person) => engine.pending(viewer).filter((candidate) => candidate.included).map((candidate) => candidate.key);
    expect(included(KARAN)).toEqual([ids.first]);
    expect(included(PRIYA)).toEqual([ids.second]);
    // Made by both: nobody's to take by default; either can tick it.
    expect(change(engine, ids.third, KARAN).makers.map((maker) => maker.name)).toEqual(['Priya', 'Karan']);
  });

  it("counts each AI's work as its person's, and makes an AI's commit as its person, naming the AI", async () => {
    const { store, engine, ids } = await teamNotebook();
    await edit(engine, CLAUDE, 'vcla1', ids.first, 'Open in Pune first.');
    await edit(engine, CHATGPT, 'vgpt1', ids.second, 'Quillipi is quick and cheap.');
    vi.advanceTimersByTime(WORKING_MS);
    expect(change(engine, ids.first, KARAN).included).toBe(true);
    expect(change(engine, ids.first, PRIYA).included).toBe(false);
    expect(change(engine, ids.second, PRIYA).included).toBe(true);

    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Quicker', visit: 'vgpt1' })).toMatch(/✓ committed #3: Quicker/);
    expect(store.authors.at(-1)).toEqual({ name: 'Priya', email: PRIYA.email });
    expect(store.messages.at(-1)).toBe('Quicker\n\nInkLog-Agent: ChatGPT');
    expect(await runTool(engine, CLAUDE, 'history', { limit: 1 })).toMatch(/^#3 · .* · Priya \(ChatGPT\): Quicker$/);
  });

  it("commits another person's change only when ticked, crediting them as a co-author, as GitHub shows", async () => {
    const { store, engine, ids } = await teamNotebook();
    write(engine, ids.first, 'Open in Pune first.', KARAN);
    write(engine, ids.second, 'Quillipi is quick and cheap.', PRIYA);
    await edit(engine, CHATGPT, 'vgpt1', ids.third, 'Hire three trainers.');
    vi.advanceTimersByTime(WORKING_MS);

    engine.setIncluded('plan', ids.second, true, KARAN);
    engine.setIncluded('plan', ids.third, true, KARAN);
    expect(change(engine, ids.second, KARAN).included).toBe(true);
    // Ticking is each person's own: Priya's view is as it was.
    expect(engine.pending(PRIYA).filter((candidate) => candidate.included).map((candidate) => candidate.key)).toEqual([ids.second, ids.third]);

    const commit = await engine.commit('Pune, and Priya’s lines', undefined, KARAN);
    // History names a commit's people itself, so their lines leave the message it shows (since 0.13.0); the commit keeps them.
    expect(commit).toMatchObject({ author: 'Karan', coAgents: ['ChatGPT'], coAuthors: ['Priya'], message: 'Pune, and Priya’s lines' });
    expect(store.authors.at(-1)).toEqual({ name: 'Karan', email: KARAN.email });
    expect(store.messages.at(-1)).toBe(`Pune, and Priya’s lines\n\nInkLog-Co-Agent: ChatGPT\nCo-authored-by: Priya <${PRIYA.email}>`);
    expect(await runTool(engine, CLAUDE, 'history', { limit: 1 })).toMatch(/· Karan with Priya \(with ChatGPT\): Pune, and Priya’s lines$/);
    expect(engine.pending()).toEqual([]);
  });

  it('forgets a tick once someone else changes the change again, as it was for the version seen', async () => {
    const { engine, ids } = await teamNotebook();
    write(engine, ids.second, 'Quillipi is quick and cheap.', PRIYA);
    engine.setIncluded('plan', ids.second, true, KARAN);
    write(engine, ids.second, 'Quillipi is quick, cheap and kind.', PRIYA);
    expect(change(engine, ids.second, KARAN).included).toBe(false);
    // A person's own change keeps their own ticks.
    engine.setIncluded('plan', ids.second, true, KARAN);
    write(engine, ids.second, 'Quillipi is quick, cheap and very kind.', KARAN);
    expect(change(engine, ids.second, KARAN).included).toBe(true);
  });

  it('keeps what each person left out apart, and when each last opened the notebook', async () => {
    const { engine, ids } = await teamNotebook();
    write(engine, ids.first, 'Open in Pune first.', KARAN);
    engine.setIncluded('plan', ids.first, false, KARAN);
    expect(change(engine, ids.first, KARAN).included).toBe(false);
    engine.setIncluded('plan', ids.first, true, PRIYA);
    expect(change(engine, ids.first, PRIYA).included).toBe(true);
    expect(change(engine, ids.first, KARAN).included).toBe(false);

    expect(engine.personVisit(KARAN)).toBeUndefined();
    vi.advanceTimersByTime(60_000);
    expect(engine.personVisit(PRIYA)).toBeUndefined();
    expect(engine.personVisit(KARAN)).toBe(Date.parse('2026-12-11T10:10:00Z'));
  });

  it("leaves an AI's change that a person also changed for that person, and says so by name", async () => {
    const { engine, ids } = await teamNotebook();
    await edit(engine, CLAUDE, 'vcla1', ids.first, 'Open in Pune first.');
    write(engine, ids.first, 'Open in Pune first, in March.', PRIYA);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Pune', visit: 'vcla1' })).toContain(`Nothing of yours to commit.\nLeft 1 change uncommitted for Priya, who also changed it: plan ^${ids.first}.`);
  });

  it('credits the AI instructions, a rename and a deleted section to the person who made them', async () => {
    const { store, engine } = await teamNotebook();
    await engine.setInstructions('Write simply.', PRIYA);
    expect(change(engine, 'instructions', PRIYA)).toMatchObject({ makers: [{ kind: 'person', name: 'Priya', id: '1234' }], included: true });
    expect(change(engine, 'instructions', KARAN).included).toBe(false);
    expect(await engine.commit('Instructions', undefined, PRIYA)).toMatchObject({ author: 'Priya' });

    await engine.setDetails({ name: 'Gym rollup' }, PRIYA);
    expect(store.authors.at(-1)).toEqual({ name: 'Priya', email: PRIYA.email });

    await engine.deleteSection('plan', PRIYA);
    expect(engine.pending(PRIYA).every((candidate) => candidate.makers.every((maker) => maker.name === 'Priya') && candidate.included)).toBe(true);
  });
});

describe('kept versions per person', () => {
  it("keeps the earlier writer's words for them when another person's later save changed the same words, and only for them", async () => {
    const { engine, ids } = await teamNotebook();
    const before = engine.section('plan')!;
    write(engine, ids.second, 'Quillipi is quick and cheap for small teams.', PRIYA, before);
    write(engine, ids.second, 'Quillipi is rapid and cheap for small teams.', KARAN, before);
    expect(textOf(engine, ids.second)).toBe('Quillipi is rapid and cheap for small teams.');

    expect(engine.conflicts(KARAN)).toEqual([]);
    const [kept] = engine.conflicts(PRIYA);
    expect(kept).toMatchObject({ block: ids.second, how: 'replaced', by: { kind: 'person', name: 'Priya', id: '1234' }, savedBy: { kind: 'person', name: 'Karan', id: '583231' } });
    expect(engine.info(PRIYA).conflicts).toHaveLength(1);
    expect(engine.info(KARAN).conflicts).toEqual([]);
    expect(engine.conflict(kept!.id, KARAN)).toBeUndefined();
    expect(engine.conflict(kept!.id, PRIYA)?.theirs?.text).toBe('Quillipi is quick and cheap for small teams.');
    expect(() => engine.dismissConflict(kept!.id, KARAN)).toThrow('That version is no longer kept.');
    engine.dismissConflict(kept!.id, PRIYA);
    expect(engine.conflicts(PRIYA)).toEqual([]);
  });

  it('tells the host whose words are kept and whose save it was, for their Inbox, but not of one person’s two windows', async () => {
    const { engine, ids } = await teamNotebook();
    const told: unknown[] = [];
    engine.on('kept', (event) => told.push(event));
    const before = engine.section('plan')!;
    write(engine, ids.second, 'Quillipi is quick and cheap for small teams.', KARAN, before);
    write(engine, ids.second, 'Quillipi is rapid and cheap for small teams.', KARAN, before);
    expect(engine.conflicts(KARAN)).toHaveLength(1);
    expect(told).toEqual([]);
    write(engine, ids.second, 'Quillipi is swift and cheap for small teams.', PRIYA, before);
    expect(told).toEqual([{ person: KARAN.id, by: PRIYA.id, section: { id: 'plan', title: 'Plan', block: ids.second } }]);
  });

  it("keeps an AI's version for the person whose save replaced it, and tells the AI that person's name", async () => {
    const { engine, ids } = await teamNotebook();
    await runTool(engine, CHATGPT, 'read', { path: ['plan'], visit: 'vgpt1' });
    const before = engine.section('plan')!;
    await edit(engine, CHATGPT, 'vgpt1', ids.second, 'Quillipi is quick and cheap for small teams.');
    write(engine, ids.second, 'Quillipi is rapid and cheap for small teams.', KARAN, before);
    // Karan reads Priya's ChatGPT with her name (since 0.11.0).
    expect(engine.conflicts(KARAN)).toMatchObject([{ by: { kind: 'agent', name: 'ChatGPT (Priya)', of: { id: PRIYA.id, name: 'Priya' } }, savedBy: { name: 'Karan' } }]);
    expect(engine.conflicts(PRIYA)).toEqual([]);
    expect(await nextReply(engine, CHATGPT, 'vgpt1')).toContain(`Karan's edit replaced yours in plan ^${ids.second}; your version is kept for Karan.`);
  });
});

describe('typing and who is here, per person', () => {
  it('tells an AI who is typing in a block, and lists each person typing, the latest first', async () => {
    const { engine, ids } = await teamNotebook();
    engine.typingIn('plan', [ids.second], PRIYA);
    expect(await edit(engine, CLAUDE, 'vcla1', ids.second, 'Quillipi is quick.')).toBe(`✗ ^${ids.second}: Priya is typing in it now, so nothing changed. Try again in a few seconds, or edit other blocks.`);
    vi.advanceTimersByTime(1000);
    engine.typingIn('plan', [ids.first], KARAN);
    expect(engine.hereNow({ ...CLAUDE, visit: 'vcla1' })).toBe('here now: Karan typing in plan (just now) · Priya typing in plan (just now)');
  });
});

describe('undo by a person, and of a person', () => {
  it('tells the AI the name of the person who undid, sent back or reverted its work', async () => {
    const { engine, ids } = await teamNotebook();
    await runTool(engine, CLAUDE, 'read', { path: ['plan'], visit: 'vcla1' });
    await edit(engine, CLAUDE, 'vcla1', ids.first, 'Open in Pune first.');
    // Priya reads Karan's Claude with his name (since 0.11.0).
    await engine.undoAi('Claude via claude.ai (Karan)', PRIYA);
    expect(await nextReply(engine, CLAUDE, 'vcla1')).toContain(`Priya undid your uncommitted changes to plan ^${ids.first}.`);

    // Each edit differs: the very same call within 5 minutes is taken for an app's retry and applied once.
    await edit(engine, CLAUDE, 'vcla1', ids.first, 'Open in Pune first, in March.');
    await engine.agentCommit('Pune', { ...CLAUDE, visit: 'vcla1' }, { review: true });
    await engine.sendBack(engine.info().waiting![0]!.id, 1, { note: 'Not before the lease.', takeOut: true }, PRIYA);
    expect(await nextReply(engine, CLAUDE, 'vcla1')).toContain('Priya sent back your commit "Pune": "Not before the lease." Its changes are out of the text again.');

    await edit(engine, CLAUDE, 'vcla1', ids.first, 'Open in Pune first, in April.');
    const committed = await runTool(engine, CLAUDE, 'commit', { message: 'Pune', visit: 'vcla1' });
    const number = /committed (#\d+)/.exec(committed)![1]!;
    await engine.undoCommit(number, PRIYA);
    expect(await nextReply(engine, CLAUDE, 'vcla1')).toContain(`Priya undid your commit ${number}; the undo isn't committed yet.`);
    expect(change(engine, ids.first).makers).toEqual([{ kind: 'person', name: 'Priya', id: '1234' }]);
  });

  it("approves a waiting commit as the commit of the person the AI works for", async () => {
    const { store, engine, ids } = await teamNotebook();
    await edit(engine, CHATGPT, 'vgpt1', ids.second, 'Quillipi is quick.');
    await engine.agentCommit('Quick', { ...CHATGPT, visit: 'vgpt1' }, { review: true });
    await engine.approve(engine.info().waiting![0]!.id, 1, KARAN);
    expect(store.authors.at(-1)).toEqual({ name: 'Priya', email: PRIYA.email });
    expect(store.messages.at(-1)).toBe(`Quick\n\nInkLog-Agent: ChatGPT\nReviewed-by: Karan <${KARAN.email}>`);
  });

  it("takes one person's own words out, leaving everyone else's, as undoing an AI does", async () => {
    const { engine, ids } = await teamNotebook();
    write(engine, ids.first, 'Open in Pune first.', PRIYA);
    write(engine, ids.second, 'Quillipi is quick and cheap for small teams.', PRIYA);
    write(engine, ids.second, 'Quillipi is quick and cheap for solo founders.', KARAN);
    expect(engine.undoPersonPlan('1234')).toEqual({
      name: 'Priya',
      lines: [
        { section: 'plan', block: ids.first, how: 'back', change: 'edited', words: 'Open in Pune first.' },
        { section: 'plan', block: ids.second, how: 'own', words: 'Quillipi is quick and cheap for solo founders.', others: ['Karan'], after: true },
      ],
    });
    await engine.undoPerson('1234', KARAN);
    expect(textOf(engine, ids.first)).toBe('Open in Mumbai first.');
    expect(textOf(engine, ids.second)).toBe('Quillipi is fast and cheap for solo founders.');
    expect(change(engine, ids.second).makers.map((maker) => maker.name)).toEqual(['Karan']);
  });
});

describe('moving a notebook from before 0.8.0 forward', () => {
  /**
   * A notebook as 0.7.4 left it: its one person's makers as plain `person`, and what they left out,
   * ticked and last visited under the names 0.7.4 used. Made with a laptop's engine (which still keys
   * its one person as plain `person`), then local state put back in 0.7.4's shape.
   */
  async function fromBefore() {
    vi.useFakeTimers({ now: new Date('2026-12-10T10:00:00Z') });
    const store = new AuthorsStore({ name: KARAN.name, email: KARAN.email });
    await initNotebook(store, { name: 'gym', person: KARAN });
    const laptop = await Engine.fromStore(store);
    await laptop.createSection('Plan');
    const section = laptop.section('plan')!;
    laptop.save('plan', section.version, [...section.blocks, { id: 'plan0000', type: 'p', text: 'Open in Mumbai first.' }, { id: 'plan0001', type: 'p', text: 'Hire two trainers.' }]);
    await laptop.commit('Start');
    vi.advanceTimersByTime(10 * 60_000);
    const LAPTOP_CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };
    await runTool(laptop, LAPTOP_CLAUDE, 'read', { path: ['plan'], visit: 'vcla1' });
    write(laptop, 'plan0000', 'Open in Pune first.', { name: KARAN.name, email: KARAN.email });
    await edit(laptop, LAPTOP_CLAUDE, 'vcla1', 'plan0001', 'Hire three trainers.');
    laptop.setIncluded('plan', 'plan0000', false);
    laptop.setIncluded('plan', 'plan0001', true);
    laptop.personVisit();
    await laptop.organize([{ op: 'folder', name: 'Ops' }], { kind: 'person' });
    await laptop.flush();
    const state = JSON.parse((await store.read('.inklog/state.json'))!);
    const { leftOut, tickedBy, visitedBy, people, aiPeople, ...rest } = state;
    const old = { ...rest, excluded: leftOut.person, ticked: tickedBy.person, visited: visitedBy.person };
    expect(people).toEqual({ person: { name: KARAN.name, email: KARAN.email } });
    expect(aiPeople).toBeUndefined();
    await store.write('.inklog/state.json', JSON.stringify(old));
    return { store, old };
  }

  it("renames a cloud room's plain person to its owner's number everywhere, keeping what they left out, ticked and last visited", async () => {
    const { store, old } = await fromBefore();
    expect(old.makers.plan).toEqual({ plan0000: ['person'], plan0001: ['ai:c1aaaaaa#vcla1'] });
    const engine = await Engine.fromStore(store, 'gym', { owner: KARAN });
    await engine.flush();
    const state = JSON.parse((await store.read('.inklog/state.json'))!);
    expect(state.makers.plan).toEqual({ plan0000: ['person:583231'], plan0001: ['ai:c1aaaaaa#vcla1'] });
    expect(state.layout).toEqual(['person:583231']);
    expect(state.leftOut).toEqual({ 'person:583231': ['plan plan0000'] });
    expect(state.tickedBy).toEqual({ 'person:583231': ['plan plan0001'] });
    expect(state.visitedBy).toEqual({ 'person:583231': Date.parse('2026-12-10T10:10:00Z') });
    expect(state.people).toEqual({ 'person:583231': KARAN });
    for (const gone of ['excluded', 'ticked', 'visited']) expect(state).not.toHaveProperty(gone);
    const log = await store.read(`${LOG_DIR}/plan.json`);
    expect(log).toContain('"by":"person:583231"');
    expect(log).not.toContain('"by":"person"');

    expect(change(engine, 'plan0000')).toMatchObject({ makers: [{ kind: 'person', name: 'Karan', id: '583231' }], included: false });
    expect(change(engine, 'plan0001')).toMatchObject({ makers: [{ kind: 'agent', name: 'Claude via claude.ai' }], included: true });
    expect(engine.personVisit(KARAN)).toBe(Date.parse('2026-12-10T10:10:00Z'));

    // Opening it again changes nothing more.
    await engine.flush();
    const again = await Engine.fromStore(store, 'gym', { owner: KARAN });
    await again.flush();
    expect(JSON.parse((await store.read('.inklog/state.json'))!).makers).toEqual(state.makers);
  });

  it("keeps a laptop's one person as plain person, with what they left out, ticked and visited under the new names", async () => {
    const { store } = await fromBefore();
    const engine = await Engine.fromStore(store);
    await engine.flush();
    const state = JSON.parse((await store.read('.inklog/state.json'))!);
    expect(state.makers.plan.plan0000).toEqual(['person']);
    expect(state.leftOut).toEqual({ person: ['plan plan0000'] });
    expect(state.tickedBy).toEqual({ person: ['plan plan0001'] });
    expect(change(engine, 'plan0000')).toMatchObject({ makers: [{ kind: 'person', name: 'Karan' }], included: false });
    expect(change(engine, 'plan0000').makers[0]).not.toHaveProperty('id');
  });
});
