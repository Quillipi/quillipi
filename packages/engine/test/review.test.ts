/**
 * Commits that wait for review (0.13.0, T6a of Design: Teams): one commit waits as one, whatever
 * sections it changes, and sealed, so approving it puts in exactly what was asked, whatever anyone
 * wrote since; an answer goes to the commit and the version that was read; sending it back leaves the
 * words with a note, or takes them out, and since 0.13.1 they start unticked for whoever refused
 * them; whoever asked takes it back or asks again; and a notebook's rule says whose commits wait and
 * who answers them.
 */
import { type AgentActor, type Block, type Level, type Person, type ReviewRule, type WaitingCommit, blockHash, stagedBlocks } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seeded } from '../../core/test/random.js';
import { runTool } from '../src/agent.js';
import { readCalls } from '../src/calls.js';
import { EditorApi } from '../src/editor-api.js';
import { type AnsweredEvent, Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';
import type { FileChanges } from '../src/store.js';
import { MAX_WAITING, WAITING_DIR } from '../src/waiting.js';

const KARAN: Person = { id: '583231', login: 'karan', name: 'Karan', email: '583231+karan@users.noreply.github.com' };
const PRIYA: Person = { id: '1234', login: 'priya', name: 'Priya', email: '1234+priya@users.noreply.github.com' };
const RAVI: Person = { id: '5678', login: 'ravi', name: 'Ravi', email: '5678+ravi@users.noreply.github.com' };
const PRIYAS_CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude', connection: 'c1aaaaaa', person: PRIYA };
const RAVIS_CODEX: AgentActor = { kind: 'agent', agent: 'Codex', connection: 'c3cccccc', person: RAVI };
const LONG = 'Members pay monthly, and may bring one friend to any class on the last Friday of every month, for free, if they book ahead.';

afterEach(() => {
  vi.useRealTimers();
});

/** A store that keeps each commit's author and message whole, and can fail one. */
class WatchedStore extends MemoryStore {
  authors: Person[] = [];
  messages: string[] = [];
  fails = false;

  override async commit(changes: FileChanges, message: string, author: Person): Promise<string> {
    if (this.fails) throw new Error('The disk is full.');
    this.authors.push(author);
    this.messages.push(message);
    return super.commit(changes, message, author);
  }
}

/** A notebook with "plan" (a heading, three lines and a long one) and "pricing" (a heading and two), committed long ago by Karan. */
async function roadmap() {
  vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00Z') });
  const store = new WatchedStore(KARAN);
  await initNotebook(store, { name: 'roadmap', person: KARAN });
  const engine = await Engine.fromStore(store, 'roadmap', { owner: KARAN });
  for (const [title, lines] of [
    ['Plan', ['Open in Mumbai first.', 'Quillipi is fast.', 'Hire two trainers.', LONG]],
    ['Pricing', ['Price: 999 a month.', 'Yearly: two months free.']],
  ] as const) {
    const id = await engine.createSection(title);
    const section = engine.section(id)!;
    engine.save(id, section.version, [...section.blocks, ...lines.map((text, index): Block => ({ id: `${id.slice(0, 4)}000${index}`, type: 'p', text }))]);
  }
  await engine.commit('Start');
  vi.advanceTimersByTime(10 * 60_000);
  return { store, engine };
}

/** The same notebook opened again, as after a restart or a room's nap. */
async function reopened({ store, engine }: { store: WatchedStore; engine: Engine }) {
  await engine.flush();
  return Engine.fromStore(store, 'roadmap', { owner: KARAN });
}

const sectionOf = (id: string) => (id.startsWith('pric') ? 'pricing' : 'plan');

/** A person's save of one line, or its deletion, or a new line after it. */
function write(engine: Engine, id: string, text: string | null, by: Person, { after }: { after?: string } = {}) {
  const name = sectionOf(after ?? id);
  const section = engine.section(name)!;
  const blocks = after
    ? section.blocks.flatMap((block) => (block.id === after ? [block, { id, type: 'p' as const, text: text! }] : [block]))
    : text === null
      ? section.blocks.filter((block) => block.id !== id)
      : section.blocks.map((block) => (block.id === id ? { ...block, text } : block));
  engine.save(name, section.version, blocks, [], by);
  // Long enough after for an AI to write there again.
  vi.advanceTimersByTime(10_000);
}

const VISIT = 'vtest';
const REVIEW = { mode: 'review' as const };

/** An AI's edits of some lines in one call. */
function edit(engine: Engine, ai: AgentActor, texts: Record<string, string | null>) {
  const ops = Object.entries(texts).map(([id, text]) => {
    const name = sectionOf(id);
    const base = blockHash(engine.section(name)!.blocks.find((block) => block.id === id)!);
    return text === null ? { op: 'delete', path: name, id, base } : { op: 'replace', path: name, id, base, text };
  });
  return runTool(engine, ai, 'patch', { visit: VISIT, ops }, REVIEW);
}

const commit = (engine: Engine, ai: AgentActor, message: string, context: Parameters<typeof runTool>[4] = REVIEW) => runTool(engine, ai, 'commit', { visit: VISIT, message }, context);
const waiting = (engine: Engine, viewer: Person = KARAN): WaitingCommit[] => engine.info(viewer).waiting!;
const textOf = (engine: Engine, id: string) => engine.section(sectionOf(id))?.blocks.find((block) => block.id === id)?.text;
const hear = (engine: Engine, ai: AgentActor) => runTool(engine, ai, 'search', { query: 'zzzz', visit: VISIT });

/** Every section as the last commit has it. */
const headOf = (engine: Engine) => engine.snapshot(engine.commitList()[0]!.oid);

/** A line as the last commit has it. */
async function committed(engine: Engine, id: string): Promise<string | undefined> {
  return (await headOf(engine)).get(sectionOf(id))?.find((block) => block.id === id)?.text;
}

/** One call from the app, as the room makes it for `by` at `level`, under the notebook's `rule`. */
function call(engine: Engine, by: Person, level: Level | undefined, method: string, address: string, body: unknown = {}, rule?: ReviewRule) {
  const [path, query = ''] = address.split('?');
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  return new EditorApi<string>(engine).call({ method, path: path!, query: new URLSearchParams(query), contentType: 'application/json', body: async () => bytes }, by, level, rule);
}

describe('a commit that waits', () => {
  it('waits as one across sections, and goes in as one commit of its writer’s, with its reviewer', async () => {
    const { store, engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.', pric0000: 'Price: 2,400 a month.', pric0001: 'Yearly: three months free.' });
    expect(await commit(engine, PRIYAS_CLAUDE, 'Pune, at the new price')).toBe("⏸ held the changes to plan and pricing for Priya to review: every commit of yours here waits for Priya's review");
    expect(waiting(engine)).toEqual([
      {
        id: expect.stringMatching(/^r[0-9a-z]{5}$/),
        version: 1,
        message: 'Pune, at the new price',
        by: { kind: 'agent', name: 'Claude (Priya)', of: { id: PRIYA.id, name: 'Priya' } },
        ai: true,
        at: Date.now(),
        reasons: ['is set to Commits wait for you'],
        count: 3,
        sections: [
          { id: 'plan', title: 'Plan', count: 1 },
          { id: 'pricing', title: 'Pricing', count: 2 },
        ],
      },
    ]);
    const [one] = waiting(engine);
    expect(await engine.approve(one!.id, one!.version, KARAN)).toMatchObject({ number: 3, message: 'Pune, at the new price', author: 'Priya', agent: 'Claude', reviewedBy: 'Karan' });
    expect(store.authors.at(-1)).toEqual({ name: 'Priya', email: PRIYA.email });
    expect(store.messages.at(-1)).toBe(`Pune, at the new price\n\nInkLog-Agent: Claude\nReviewed-by: Karan <${KARAN.email}>`);
    expect(engine.pending()).toEqual([]);
    expect(waiting(engine)).toEqual([]);
    expect(await hear(engine, PRIYAS_CLAUDE)).toContain('Karan approved your commit "Pune, at the new price": it went in as #3.');
    // Told once.
    expect(await hear(engine, PRIYAS_CLAUDE)).not.toContain('approved');
    expect(await runTool(engine, PRIYAS_CLAUDE, 'history', { limit: 1, visit: VISIT })).toMatch(/· Priya \(Claude\), reviewed by Karan: Pune, at the new price/);
  });

  it('goes in just as it was asked: words written in its paragraphs since stay out, and stay their writer’s', async () => {
    const { store, engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    write(engine, 'pric0000', 'Price: 2,400 a month, or free for my cousin.', RAVI);
    write(engine, 'pric0002', 'Students pay half.', RAVI, { after: 'pric0001' });
    expect(waiting(engine)[0]).toMatchObject({ count: 1, newer: 1 });
    expect(engine.pending(RAVI).map(({ key, held, newer, included }) => ({ key, held, newer, included }))).toEqual([
      { key: 'pric0000', held: true, newer: true, included: false },
      { key: 'pric0002', held: false, newer: undefined, included: true },
    ]);

    await engine.approve(waiting(engine)[0]!.id, 1, KARAN);
    expect(await committed(engine, 'pric0000')).toBe('Price: 2,400 a month.');
    expect(await committed(engine, 'pric0002')).toBeUndefined();
    // Ravi isn't credited with a commit he had no hand in, and his words are his alone to commit.
    expect(store.messages.at(-1)).not.toContain('Ravi');
    expect(textOf(engine, 'pric0000')).toBe('Price: 2,400 a month, or free for my cousin.');
    expect(engine.pending(RAVI)).toEqual([
      expect.objectContaining({ key: 'pric0000', makers: [{ kind: 'person', name: 'Ravi', id: RAVI.id }], held: false, included: true }),
      expect.objectContaining({ key: 'pric0002', held: false }),
    ]);
  });

  it('is the same after a restart: what it holds, whom it credits, and whose the later words are', async () => {
    const opened = await roadmap();
    // Codex, then Claude, wrote the line that waits; Ravi changed it after.
    await edit(opened.engine, RAVIS_CODEX, { pric0000: 'Price: 2,000 a month.' });
    vi.advanceTimersByTime(60_000);
    await edit(opened.engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 a month.' });
    await commit(opened.engine, PRIYAS_CLAUDE, 'Set the Team price');
    write(opened.engine, 'pric0000', 'Price: 2,400 a month, friends 1,000.', RAVI);
    const before = waiting(opened.engine);

    const engine = await reopened(opened);
    expect(waiting(engine)).toEqual(before);
    await engine.approve(before[0]!.id, 1, KARAN);
    expect(await committed(engine, 'pric0000')).toBe('Price: 2,400 a month.');
    expect(opened.store.messages.at(-1)).toBe(`Set the Team price\n\nInkLog-Agent: Claude\nInkLog-Co-Agent: Codex\nCo-authored-by: Ravi <${RAVI.email}>\nReviewed-by: Karan <${KARAN.email}>`);
    expect(engine.pending()).toEqual([expect.objectContaining({ key: 'pric0000', makers: [{ kind: 'person', name: 'Ravi', id: RAVI.id }] })]);
    // Its file goes with the answer, and nothing waits after another restart.
    await engine.flush();
    expect(await opened.store.list(WAITING_DIR, '.json')).toEqual([]);
    expect(waiting(await reopened({ store: opened.store, engine }))).toEqual([]);
  });

  it('waits no more when what it holds can’t be read, with its changes still in the text', async () => {
    const opened = await roadmap();
    await edit(opened.engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 a month.' });
    await commit(opened.engine, PRIYAS_CLAUDE, 'Set the Team price');
    await opened.engine.flush();
    const [file] = await opened.store.list(WAITING_DIR, '.json');
    await opened.store.write(file!, '{"sections": {"pricing": 4}}');
    await opened.store.write(`${WAITING_DIR}/rstray.json`, '{}');
    const engine = await Engine.fromStore(opened.store, 'roadmap', { owner: KARAN });
    expect(waiting(engine)).toEqual([]);
    expect(engine.pending()).toEqual([expect.objectContaining({ key: 'pric0000', held: false })]);
    expect(await opened.store.list(WAITING_DIR, '.json')).toEqual([]);
  });

  it('takes nothing of anyone else’s from the same sections, and puts its new lines where they were asked', async () => {
    const { engine } = await roadmap();
    write(engine, 'plan0009', 'Ravi’s own line.', RAVI, { after: 'plan0000' });
    write(engine, 'plan0001', 'Quillipi is quick.', RAVI);
    const base = engine.section('plan')!.blocks;
    await runTool(engine, PRIYAS_CLAUDE, 'patch', { path: 'plan', visit: VISIT, ops: [{ op: 'insert', after: 'plan0009', type: 'p', text: 'Claude’s line.' }] }, REVIEW);
    const added = engine.section('plan')!.blocks.find((block) => !base.some((other) => other.id === block.id))!.id;
    await commit(engine, PRIYAS_CLAUDE, 'A line');
    await engine.approve(waiting(engine)[0]!.id, 1, KARAN);
    const head = (await headOf(engine)).get('plan')!.map((block) => block.id);
    expect(head.slice(1)).toEqual(['plan0000', added, 'plan0001', 'plan0002', 'plan0003']);
    expect(await committed(engine, 'plan0001')).toBe('Quillipi is fast.');
    expect(engine.pending(RAVI).map((change) => change.key)).toEqual(['plan0009', 'plan0001']);
  });

  it('is on top of the last commit as it is when it goes in', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune first');
    write(engine, 'plan0001', 'Quillipi is quick.', RAVI);
    write(engine, 'plan0002', null, RAVI);
    await engine.commit('Quick, no trainers', undefined, RAVI);
    expect(engine.reviewPage(waiting(engine)[0]!.id)).toMatchObject({ sections: [{ id: 'plan', changes: [{ kind: 'edited', id: 'plan0000' }] }] });
    await engine.approve(waiting(engine)[0]!.id, 1, KARAN);
    expect((await headOf(engine)).get('plan')!.slice(1).map((block) => block.text)).toEqual(['Open in Pune first.', 'Quillipi is quick.', LONG]);
    expect(engine.pending()).toEqual([]);
  });

  it('keeps its paragraphs from every other commit until it is answered, and undoing its AI’s work leaves it', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune first');
    write(engine, 'plan0000', 'Open in Pune first, in March.', KARAN);
    engine.setIncluded('plan', 'plan0000', true, KARAN);
    expect(await engine.commit('Mine too', undefined, KARAN)).toBeUndefined();
    expect(engine.undoAiPlan('Claude (Priya)', KARAN).lines).toEqual([]);
    // Another AI that wrote there hears that it waits, and by name how it is answered, since its words were in it.
    vi.advanceTimersByTime(60_000);
    expect(await edit(engine, RAVIS_CODEX, { plan0000: 'Open in Pune first, in April.' })).toMatch(/^✓/);
    expect(await commit(engine, RAVIS_CODEX, 'April')).toBe("Nothing of yours to commit.\n1 change you worked on waits for review: plan ^plan0000. You're told here how it is answered.");
  });
});

describe('answering a waiting commit', () => {
  it('goes to the one that was read: a second answer is told what the first was, and nothing else goes in', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune first');
    await edit(engine, RAVIS_CODEX, { pric0000: 'Price: 1 a month.' });
    await commit(engine, RAVIS_CODEX, 'Nearly free');
    const [first] = waiting(engine);
    const both = await Promise.allSettled([engine.approve(first!.id, 1, KARAN), engine.approve(first!.id, 1, PRIYA)]);
    expect(both.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    await expect(engine.approve(first!.id, 1, PRIYA)).rejects.toThrow('Karan approved it already: it went in as #3.');
    await expect(engine.sendBack(first!.id, 1, {}, PRIYA)).rejects.toThrow('Karan approved it already: it went in as #3.');
    expect(engine.commitList()).toHaveLength(3);
    expect(waiting(engine).map((one) => one.message)).toEqual(['Nearly free']);
    expect(engine.reviewPage(first!.id, PRIYA)).toEqual({
      answered: { id: first!.id, how: 'approved', message: 'Pune first', by: { kind: 'agent', name: 'Claude', of: { id: PRIYA.id, name: 'Priya' } }, answeredBy: { kind: 'person', name: 'Karan', id: KARAN.id }, at: Date.now(), number: 3 },
    });
    expect(engine.reviewPage('rnope1')).toBeUndefined();
  });

  it('is refused for a version that isn’t the last one asked', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    const [read] = waiting(engine);
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 1 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    for (const answer of [() => engine.approve(read!.id, read!.version, KARAN), () => engine.sendBack(read!.id, read!.version, {}, KARAN)]) {
      await expect(answer()).rejects.toThrow('It was asked again since you looked, with newer words. Read it again before you answer.');
    }
    expect(waiting(engine)).toEqual([expect.objectContaining({ id: read!.id, version: 2, message: 'Set the Team price' })]);
    expect(engine.commitList()).toHaveLength(2);
  });

  it('leaves it waiting when its commit can’t be written', async () => {
    const { store, engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    store.fails = true;
    await expect(engine.approve(waiting(engine)[0]!.id, 1, KARAN)).rejects.toThrow('The disk is full.');
    store.fails = false;
    expect(waiting(engine)).toHaveLength(1);
    expect(await engine.approve(waiting(engine)[0]!.id, 1, KARAN)).toMatchObject({ number: 3 });
  });

  it('tells the host each answer a person gave, for the audit log and the asker’s Inbox', async () => {
    const { engine } = await roadmap();
    const heard: AnsweredEvent[] = [];
    engine.on('answered', (event) => heard.push(event));
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune first');
    const first = waiting(engine)[0]!.id;
    await engine.sendBack(first, 1, { note: 'Not yet.' }, KARAN);
    await commit(engine, PRIYAS_CLAUDE, 'Pune first');
    const second = waiting(engine)[0]!.id;
    await engine.approve(second, 1, RAVI);
    const by = { kind: 'agent', name: 'Claude', of: { id: PRIYA.id, name: 'Priya' } };
    expect(heard).toEqual([
      { id: first, how: 'sent-back', message: 'Pune first', by, answeredBy: KARAN, note: 'Not yet.' },
      { id: second, how: 'approved', message: 'Pune first', by, answeredBy: RAVI, number: 3 },
    ]);
  });
});

describe('sending a waiting commit back', () => {
  it('leaves its words in the text, uncommitted, with a note for the AI and its person', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: $29 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    const { id } = waiting(engine)[0]!;
    expect(await engine.sendBack(id, 1, { note: 'Use rupees,\nnot dollars.' }, KARAN)).toEqual({ kept: 0 });
    expect(textOf(engine, 'pric0000')).toBe('Price: $29 a month.');
    expect(engine.pending(PRIYA)).toEqual([expect.objectContaining({ key: 'pric0000', held: false })]);
    // The AI reads it before anything else in its next reply, and once.
    expect(await hear(engine, PRIYAS_CLAUDE)).toMatch(/^Karan sent back your commit "Set the Team price": "Use rupees, not dollars\." Its changes are uncommitted again; fix them and commit again\.\n\n/);
    expect(await hear(engine, PRIYAS_CLAUDE)).not.toContain('sent back');
    // Priya sees it, nobody else does, and it goes once Claude asks again.
    expect(engine.info(PRIYA).sentBack).toEqual([
      { id, message: 'Set the Team price', by: { kind: 'agent', name: 'Claude', of: { id: PRIYA.id, name: 'Priya' } }, from: { kind: 'person', name: 'Karan', id: KARAN.id }, note: 'Use rupees,\nnot dollars.', at: expect.any(Number) },
    ]);
    expect(engine.info(KARAN).sentBack).toBeUndefined();
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 rupees a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price in rupees');
    expect(engine.info(PRIYA).sentBack).toBeUndefined();
    expect(waiting(engine)[0]!.id).not.toBe(id);
  });

  it('leaves no note for someone who sends back their own AI’s', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: $29 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    await engine.sendBack(waiting(engine)[0]!.id, 1, { note: 'Use rupees.' }, PRIYA);
    expect(engine.info(PRIYA).sentBack).toBeUndefined();
    expect(await hear(engine, PRIYAS_CLAUDE)).toContain('Priya sent back your commit "Set the Team price": "Use rupees."');
  });

  it('goes from its person’s list when they have seen it, and is nobody else’s to dismiss', async () => {
    const { engine } = await roadmap();
    write(engine, 'plan0000', 'Open in Pune first.', RAVI);
    const { asked } = await engine.commitOrAsk('Pune', undefined, RAVI, { review: false, rule: 'everyone' });
    await engine.sendBack(asked!, 1, {}, KARAN);
    engine.dismissSentBack(asked!, PRIYA);
    expect(engine.info(RAVI).sentBack).toHaveLength(1);
    engine.dismissSentBack(asked!, RAVI);
    expect(engine.info(RAVI).sentBack).toBeUndefined();
  });

  it('is told before a refusal too, which the call log still counts as one', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: $29 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    await engine.sendBack(waiting(engine)[0]!.id, 1, { note: 'Use rupees.' }, KARAN);
    const reply = await runTool(engine, PRIYAS_CLAUDE, 'patch', { path: 'pricing', ops: [{ op: 'replace', id: 'pric0000', base: '000000', text: 'Price: 2,400 a month.' }], visit: VISIT });
    expect(reply).toMatch(/^Karan sent back your commit "Set the Team price": "Use rupees\."[^\n]*\n\n✗ /);
    expect((await readCalls(engine.repo, 0)).filter((call) => call.tool === 'patch' && !call.ok)).toHaveLength(1);
  });

  it('takes its words out too when asked, but for what someone changed since, and what it made or deleted goes back', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.', plan0001: 'Quillipi is quick.', plan0003: null, pric0000: 'Price: 1 a month.' });
    await runTool(engine, PRIYAS_CLAUDE, 'organize', { visit: VISIT, ops: [{ op: 'section', name: 'Marketing' }] }, REVIEW);
    await commit(engine, PRIYAS_CLAUDE, 'Everything at once');
    write(engine, 'plan0001', 'Quillipi is quick, and kind.', RAVI);
    write(engine, 'plan0002', 'Hire three trainers.', RAVI);
    expect(waiting(engine)[0]).toMatchObject({ count: 5, newer: 1, sections: [{ id: 'plan', count: 3 }, { id: 'pricing', count: 1 }, { id: 'marketing', count: 1 }] });
    const [{ id }] = waiting(engine) as [{ id: string }];
    expect(await engine.sendBack(id, 1, { note: 'Too much at once.', takeOut: true }, KARAN)).toEqual({ kept: 1 });
    // Its page says so to whoever opens it after.
    expect(engine.reviewPage(id, RAVI)).toEqual({ answered: expect.objectContaining({ id, how: 'sent-back', note: 'Too much at once.', out: true }) });
    expect(engine.section('plan')!.blocks.slice(1).map((block) => block.text)).toEqual(['Open in Mumbai first.', 'Quillipi is quick, and kind.', 'Hire three trainers.', LONG]);
    expect(textOf(engine, 'pric0000')).toBe('Price: 999 a month.');
    expect(engine.section('marketing')).toBeUndefined();
    expect(await hear(engine, PRIYAS_CLAUDE)).toContain('Karan sent back your commit "Everything at once": "Too much at once." Its changes are out of the text again.');
  });

  it('lets the AI make the very same change again once it was taken out, and again only then', async () => {
    const { engine } = await roadmap();
    const shorter = () => edit(engine, PRIYAS_CLAUDE, { plan0003: 'Members pay monthly.' });
    await shorter();
    await commit(engine, PRIYAS_CLAUDE, 'Shorter');
    await engine.sendBack(waiting(engine)[0]!.id, 1, { takeOut: true }, KARAN);
    expect(textOf(engine, 'plan0003')).toBe(LONG);
    // The same call within 5 minutes was a retry, answered with its first reply; now its words are gone, so it is a change.
    const again = await shorter();
    expect(again).not.toContain('this same call came again');
    expect(textOf(engine, 'plan0003')).toBe('Members pay monthly.');
    await commit(engine, PRIYAS_CLAUDE, 'Shorter, really');
    expect(waiting(engine)).toEqual([expect.objectContaining({ message: 'Shorter, really', count: 1 })]);
  });

  it('brings back a section it deleted', async () => {
    const { engine } = await roadmap();
    await engine.deleteSection('pricing', RAVI);
    const { asked } = await engine.commitOrAsk('No prices', undefined, RAVI, { review: false, rule: 'everyone' });
    expect(engine.reviewPage(asked!)).toMatchObject({ sections: [{ id: 'pricing', title: 'Pricing', what: 'deleted', open: false, changes: [{ kind: 'removed' }, { kind: 'removed' }, { kind: 'removed' }] }] });
    await engine.sendBack(asked!, 1, { takeOut: true }, KARAN);
    expect(engine.section('pricing')!.blocks.map((block) => block.text)).toEqual(['Pricing', 'Price: 999 a month.', 'Yearly: two months free.']);
    expect(engine.pending()).toEqual([]);
  });

  it('puts the folders back only while nobody changed them since', async () => {
    const asked = async (engine: Engine) => {
      await runTool(engine, PRIYAS_CLAUDE, 'organize', { visit: VISIT, ops: [{ op: 'folder', name: 'Money' }, { op: 'move', id: 'pricing', in: 'money' }] }, REVIEW);
      await commit(engine, PRIYAS_CLAUDE, 'Pricing in Money');
      return waiting(engine)[0]!.id;
    };
    const folderOf = (engine: Engine, id: string) => engine.info(KARAN).sections.find((section) => section.id === id)!.folder;
    const { engine } = await roadmap();
    expect(await engine.sendBack(await asked(engine), 1, { takeOut: true }, KARAN)).toEqual({ kept: 0 });
    expect(folderOf(engine, 'pricing')).toBe('');
    const { engine: other } = await roadmap();
    const id = await asked(other);
    await other.organize([{ op: 'move', id: 'plan', to: 'money' }], { kind: 'person', person: RAVI });
    expect(await other.sendBack(id, 1, { takeOut: true }, KARAN)).toEqual({ kept: 1 });
    expect([folderOf(other, 'pricing'), folderOf(other, 'plan')]).toEqual(['money', 'money']);
  });

  it('tells another AI whose words were in it that they went', async () => {
    const { engine } = await roadmap();
    await edit(engine, RAVIS_CODEX, { pric0000: 'Price: 2,000 a month.' });
    vi.advanceTimersByTime(60_000);
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    await engine.sendBack(waiting(engine)[0]!.id, 1, { takeOut: true }, KARAN);
    expect(await hear(engine, RAVIS_CODEX)).toContain('Karan sent back a commit with your changes to pricing ^pric0000 in it, and took them out of the text.');
  });
});

describe('a change that was sent back (since 0.13.1)', () => {
  /** What a person's next commit takes of one line, and whether the app says it was sent back. */
  const tick = (engine: Engine, id: string, by: Person, review = true) => {
    const { included, sentBack } = engine.pending(by, review).find((change) => change.key === id)!;
    return { included, sentBack };
  };
  const REFUSED = { included: false, sentBack: true };
  const LIKE_ANY = { included: true, sentBack: undefined };

  /** Priya's Claude asked for a new price, and `by` sent it back; long enough ago that it isn't at work any more. */
  async function refused(by: Person) {
    const notebook = await roadmap();
    const { engine } = notebook;
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: $29 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    await engine.sendBack(waiting(engine)[0]!.id, 1, { note: 'Use rupees.' }, by);
    vi.advanceTimersByTime(3 * 60_000);
    return notebook;
  }

  it('starts unticked for whoever refused it, so their next commit leaves it where it is', async () => {
    const { engine } = await refused(PRIYA);
    write(engine, 'plan0000', 'Open in Pune first.', PRIYA);
    // Whatever Priya may do here: she refused it herself.
    for (const review of [true, false]) expect(tick(engine, 'pric0000', PRIYA, review)).toEqual(REFUSED);
    await engine.commit('Pune', undefined, PRIYA);
    expect(await committed(engine, 'plan0000')).toBe('Open in Pune first.');
    expect(await committed(engine, 'pric0000')).toBe('Price: 999 a month.');
    expect(tick(engine, 'pric0000', PRIYA)).toEqual(REFUSED);
  });

  it('starts unticked for those whose commits never wait, and ticked for its writer, who asks again with one press', async () => {
    const { engine } = await refused(KARAN);
    expect(tick(engine, 'pric0000', PRIYA)).toEqual(REFUSED);
    expect(tick(engine, 'pric0000', PRIYA, false)).toEqual(LIKE_ANY);
    const { asked } = await engine.commitOrAsk('In rupees', undefined, PRIYA, { review: false, rule: 'ais' });
    expect(waiting(engine).map(({ id }) => id)).toEqual([asked]);
  });

  it('goes in once someone ticks it, but only as they read it: an AI’s newer words end the tick, not the refusal', async () => {
    const { engine } = await refused(PRIYA);
    engine.setIncluded('pricing', 'pric0000', true, PRIYA);
    expect(tick(engine, 'pric0000', PRIYA)).toEqual({ included: true, sentBack: true });
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 a month.' });
    vi.advanceTimersByTime(3 * 60_000);
    expect(tick(engine, 'pric0000', PRIYA)).toEqual(REFUSED);
    engine.setIncluded('pricing', 'pric0000', true, PRIYA);
    await engine.commit('The Team price', undefined, PRIYA);
    expect(await committed(engine, 'pric0000')).toBe('Price: 2,400 a month.');
    // The next change there is a new one.
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,500 a month.' });
    vi.advanceTimersByTime(3 * 60_000);
    expect(tick(engine, 'pric0000', PRIYA)).toEqual(LIKE_ANY);
  });

  it('is like any other change once it is asked for again, even if that is taken back', async () => {
    const { engine } = await refused(PRIYA);
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price, please');
    engine.takeBack(waiting(engine)[0]!.id, PRIYA);
    expect(tick(engine, 'pric0000', PRIYA)).toEqual(LIKE_ANY);
  });

  it('is a person’s own once they write in it, before it was sent back or after', async () => {
    const after = (await refused(PRIYA)).engine;
    write(after, 'pric0000', 'Price: 2,400 rupees a month.', PRIYA);
    expect(tick(after, 'pric0000', PRIYA)).toEqual(LIKE_ANY);

    const { engine: before } = await roadmap();
    await edit(before, PRIYAS_CLAUDE, { pric0000: 'Price: $29 a month.', pric0001: 'Yearly: one month free.' });
    await commit(before, PRIYAS_CLAUDE, 'Set the Team price');
    write(before, 'pric0000', 'Price: 2,400 rupees a month.', PRIYA);
    await before.sendBack(waiting(before)[0]!.id, 1, {}, PRIYA);
    vi.advanceTimersByTime(3 * 60_000);
    expect(tick(before, 'pric0000', PRIYA)).toEqual(LIKE_ANY);
    expect(tick(before, 'pric0001', PRIYA)).toEqual(REFUSED);
  });

  it('leaves nothing behind once it was taken out of the text: what comes there next is like any other change', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: $29 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Set the Team price');
    await engine.sendBack(waiting(engine)[0]!.id, 1, { takeOut: true }, PRIYA);
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 a month.' });
    vi.advanceTimersByTime(3 * 60_000);
    expect(tick(engine, 'pric0000', PRIYA)).toEqual(LIKE_ANY);
  });

  it('is remembered through a restart, and forgotten with the change', async () => {
    const notebook = await refused(PRIYA);
    const engine = await reopened(notebook);
    expect(tick(engine, 'pric0000', PRIYA)).toEqual(REFUSED);
    // Claude puts the line back as it was, and later changes it anew.
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 999 a month.' });
    expect(engine.pending(PRIYA)).toEqual([]);
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 1,099 a month.' });
    vi.advanceTimersByTime(3 * 60_000);
    expect(tick(engine, 'pric0000', PRIYA)).toEqual(LIKE_ANY);
  });
});

describe('asking again, and taking back', () => {
  it('joins an AI’s newer words to its commit that waits, under the same name, with both messages', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.', pric0000: 'Price: 2,400 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune, at the new price');
    const { id } = waiting(engine)[0]!;
    // Karan's words in a paragraph it asked for and didn't touch again stay out of the new ask too.
    write(engine, 'plan0000', 'Open in Pune first, with a party.', KARAN);
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,500 a month.', pric0001: 'Yearly: three months free.' });
    expect(await commit(engine, PRIYAS_CLAUDE, 'Round the price')).toBe(
      "⏸ held the changes to pricing for Priya to review: every commit of yours here waits for Priya's review\n" +
        'They join your commit that already waited, "Pune, at the new price", which holds 3 changes now.\n' +
        "1 change you worked on waits for review: plan ^plan0000. You're told here how it is answered.",
    );
    expect(waiting(engine)).toEqual([expect.objectContaining({ id, version: 2, message: 'Pune, at the new price\n\nRound the price', count: 3, newer: 1 })]);
    await engine.approve(id, 2, KARAN);
    expect(await committed(engine, 'plan0000')).toBe('Open in Pune first.');
    expect(await committed(engine, 'pric0000')).toBe('Price: 2,500 a month.');
    expect(engine.pending()).toEqual([expect.objectContaining({ key: 'plan0000', makers: [{ kind: 'person', name: 'Karan', id: KARAN.id }] })]);
  });

  it('lets another commit of the same AI wait beside it when it is about other paragraphs', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune first');
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 2,400 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'The price');
    expect(waiting(engine).map((one) => one.message)).toEqual(['Pune first', 'The price']);
    // In either order.
    await engine.approve(waiting(engine)[1]!.id, 1, KARAN);
    await engine.approve(waiting(engine)[0]!.id, 1, KARAN);
    expect(engine.pending()).toEqual([]);
  });

  it('lets go of what an AI took back out of the text itself, and of the whole commit when that is all of it', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.', pric0000: 'Price: 1 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune, nearly free');
    await edit(engine, PRIYAS_CLAUDE, { pric0000: 'Price: 999 a month.' });
    expect(await commit(engine, PRIYAS_CLAUDE, 'Not free after all')).toContain('Took what you undid out of your commit that already waited, "Pune, nearly free", which holds 1 change now.');
    expect(waiting(engine)).toEqual([expect.objectContaining({ version: 2, message: 'Pune, nearly free', count: 1 })]);
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Mumbai first.' });
    expect(await commit(engine, PRIYAS_CLAUDE, 'Nor Pune')).toContain('Took back your commit that waited, "Pune, nearly free": nothing of it is in the text any more.');
    expect(waiting(engine)).toEqual([]);
    expect(engine.pending()).toEqual([]);
  });

  it('commits at once when an AI put back the cut that was all it waited for', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.', plan0003: null });
    expect(await commit(engine, PRIYAS_CLAUDE, 'Pune, and shorter', {})).toBe('⏸ held the changes to plan for Priya to review: deletes ^plan0003 (24 words)');
    await runTool(engine, PRIYAS_CLAUDE, 'patch', { path: 'plan', visit: VISIT, ops: [{ op: 'insert', after: 'plan0002', type: 'p', text: LONG }] });
    // It came back as a new paragraph, so the old one is still deleted; put back as it was, nothing is risked.
    expect(await commit(engine, PRIYAS_CLAUDE, 'Pune', {})).toContain('✓ committed #3: Pune');
    expect(waiting(engine)).toHaveLength(1);
    const { blocks, version } = engine.section('plan')!;
    engine.save('plan', version, [...blocks, { id: 'plan0003', type: 'p', text: LONG }], [], KARAN);
    vi.advanceTimersByTime(10_000);
    expect(await commit(engine, PRIYAS_CLAUDE, 'Pune, at last', {})).toMatch(/^✓ committed #4: Pune, at last$/m);
    expect(waiting(engine)).toEqual([]);
  });

  it('lets whoever asked, or whose AI did, take it back or ask again with the words as they are now', async () => {
    const { engine } = await roadmap();
    write(engine, 'plan0000', 'Open in Pune first.', RAVI);
    write(engine, 'plan0001', 'Quillipi is quick.', RAVI);
    const { asked } = await engine.commitOrAsk('Pune, quick', undefined, RAVI, { review: false, rule: 'everyone' });
    write(engine, 'plan0000', 'Open in Pune first, in May.', RAVI);
    write(engine, 'plan0001', 'Quillipi is fast.', RAVI);
    expect(waiting(engine, RAVI)[0]).toMatchObject({ yours: true, count: 2, newer: 2 });
    expect(await call(engine, PRIYA, 'full', 'POST', 'review', { id: asked, answer: 'again' })).toMatchObject({ status: 403 });
    expect(await call(engine, PRIYA, 'full', 'POST', 'review', { id: asked, answer: 'take-back' })).toMatchObject({ status: 403 });
    expect(await call(engine, RAVI, 'edit', 'POST', 'review', { id: asked, answer: 'again' }, 'everyone')).toEqual({ status: 200, json: { asked } });
    // The line that went back to as it was leaves it.
    expect(waiting(engine, RAVI)[0]).toMatchObject({ id: asked, version: 2, message: 'Pune, quick', count: 1 });
    expect(waiting(engine, RAVI)[0]!.newer).toBeUndefined();
    expect(await call(engine, RAVI, 'edit', 'POST', 'review', { id: asked, answer: 'take-back' }, 'everyone')).toEqual({ status: 200, json: { ok: true } });
    expect(waiting(engine)).toEqual([]);
    expect(engine.pending(RAVI)).toEqual([expect.objectContaining({ key: 'plan0000', held: false, included: true })]);
    await expect(engine.approve(asked!, 2, KARAN)).rejects.toThrow('Ravi took it back, so it doesn’t wait any more.');
  });

  it('tells an AI that its person took its commit back', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune first');
    engine.takeBack(waiting(engine)[0]!.id, PRIYA);
    expect(await hear(engine, PRIYAS_CLAUDE)).toContain('Priya took back your commit "Pune first", which waited for review. Its changes are uncommitted again.');
  });
});

describe('a notebook’s review rule', () => {
  /** Whether a commit by `by` at `level`, of these changes, waits. */
  const asks = async (rule: ReviewRule | undefined, by: Person, level: Level, make: (engine: Engine) => unknown) => {
    const { engine } = await roadmap();
    await make(engine);
    vi.advanceTimersByTime(3 * 60_000);
    const { json } = (await call(engine, by, level, 'POST', 'commit', { message: 'M', keys: engine.pending(by, level !== 'edit').map((change) => `${change.section} ${change.key}`) }, rule)) as { json: { commit: unknown; asked?: string } };
    return json.asked ? 'waits' : json.commit ? 'goes in' : 'nothing';
  };
  const own = (engine: Engine) => write(engine, 'plan0000', 'Open in Pune first.', RAVI);
  const codex = (engine: Engine) => edit(engine, RAVIS_CODEX, { plan0000: 'Open in Pune first.' });

  it('has a person’s commit wait when everyone’s do, unless they can review; and when AIs’ do, only with an AI’s work in it', async () => {
    expect(await asks(undefined, RAVI, 'edit', own)).toBe('goes in');
    expect(await asks('ais', RAVI, 'edit', own)).toBe('goes in');
    expect(await asks('everyone', RAVI, 'edit', own)).toBe('waits');
    expect(await asks('everyone', RAVI, 'review', own)).toBe('goes in');
    expect(await asks('everyone', RAVI, 'full', own)).toBe('goes in');
    expect(await asks(undefined, RAVI, 'edit', codex)).toBe('goes in');
    expect(await asks('ais', RAVI, 'edit', codex)).toBe('waits');
    expect(await asks('ais', RAVI, 'review', codex)).toBe('goes in');
    // An AI's words he rewrote are still an AI's work.
    expect(await asks('ais', RAVI, 'edit', async (engine) => (await codex(engine), write(engine, 'plan0000', 'Open in Pune first, in May.', RAVI)))).toBe('waits');
  });

  it('has every AI commit wait for someone who can review it, whatever the AI’s mode, and says so in its you: line', async () => {
    const { engine } = await roadmap();
    const context = { mode: 'edit' as const, review: 'ais' as const, address: 'acme/roadmap' };
    expect(await runTool(engine, PRIYAS_CLAUDE, 'map', { visit: VISIT }, context)).toContain('you: Claude for Priya · visit vtest · read and write, commits wait for someone who can review acme/roadmap');
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.' });
    expect(await commit(engine, PRIYAS_CLAUDE, 'Pune first', context)).toBe('⏸ held the changes to plan for review: every AI commit here waits until someone who can review it approves');
    const { id, version, reasons } = waiting(engine)[0]!;
    expect(reasons).toEqual(['waits since AI commits need review here']);

    // Its own person, with Can edit, can't answer it while the rule asks for a reviewer; with Can review, or once the rule goes, she can.
    const approve = (level: Level, rule?: ReviewRule) => call(engine, PRIYA, level, 'POST', 'review', { id, version, answer: 'approve' }, rule);
    expect(await approve('edit', 'ais')).toEqual({ status: 403, json: { error: 'Commits here need review, so someone who can review this notebook answers this one.', denied: true } });
    expect(await approve('view')).toMatchObject({ status: 403 });
    expect(await approve('edit', 'everyone')).toMatchObject({ status: 403 });
    expect(await approve('edit')).toMatchObject({ status: 200, json: { commit: { number: 3, author: 'Priya', reviewedBy: 'Priya' } } });
  });

  it('comes with the notebook’s info when a page asks for it, whatever their level, and with no other', async () => {
    const { engine } = await roadmap();
    for (const level of ['view', 'edit', 'full'] as const) expect(await call(engine, RAVI, level, 'GET', 'repo', undefined, 'ais')).toMatchObject({ status: 200, json: { level, review: 'ais' } });
    expect((await call(engine, RAVI, 'edit', 'GET', 'repo')).json).not.toHaveProperty('review');
    expect(new EditorApi(engine).info(RAVI, 'edit')).not.toHaveProperty('review');
  });

  it('lets someone else with Can edit read a waiting commit but not answer it, whatever the rule', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune first');
    const { id, version } = waiting(engine)[0]!;
    expect(await call(engine, RAVI, 'view', 'GET', `review?id=${id}`)).toMatchObject({ status: 200, json: { waiting: { id } } });
    for (const answer of ['approve', 'send-back', 'take-back', 'again']) expect(await call(engine, RAVI, 'edit', 'POST', 'review', { id, version, answer })).toMatchObject({ status: 403, json: { denied: true } });
    expect(await call(engine, RAVI, 'review', 'POST', 'review', { id, version, answer: 'dance' })).toEqual({ status: 400, json: { error: 'Say whether to approve it or send it back.' } });
    expect(await call(engine, RAVI, 'review', 'POST', 'review', { id, answer: 'approve' })).toEqual({ status: 400, json: { error: 'Say which version of it you read.' } });
    expect(waiting(engine)).toHaveLength(1);
  });

  it('names no reviewer when someone commits their own words once the rule is gone', async () => {
    const { store, engine } = await roadmap();
    write(engine, 'plan0000', 'Open in Pune first.', RAVI);
    const { asked } = await engine.commitOrAsk('', undefined, RAVI, { review: false, rule: 'everyone' });
    expect(waiting(engine, RAVI)[0]).toMatchObject({ message: 'Update Plan', reasons: ['waits since commits need review here'], by: { kind: 'person', name: 'Ravi', id: RAVI.id } });
    expect(await call(engine, RAVI, 'edit', 'POST', 'review', { id: asked, version: 1, answer: 'approve' })).toMatchObject({ status: 200 });
    expect(store.messages.at(-1)).toBe('Update Plan');
  });

  it('has its commit credited to everyone whose work it takes', async () => {
    const { store, engine } = await roadmap();
    write(engine, 'plan0000', 'Open in Pune first.', PRIYA);
    write(engine, 'plan0000', 'Open in Pune first, in May.', RAVI);
    engine.setIncluded('plan', 'plan0000', true, RAVI, false);
    const { asked } = await engine.commitOrAsk('Pune in May', undefined, RAVI, { review: false, rule: 'everyone' });
    expect(waiting(engine)[0]!.with).toEqual([{ kind: 'person', name: 'Priya', id: PRIYA.id }]);
    await engine.approve(asked!, 1, KARAN);
    expect(store.messages.at(-1)).toBe(`Pune in May\n\nCo-authored-by: Priya <${PRIYA.email}>\nReviewed-by: Karan <${KARAN.email}>`);
  });
});

describe('what happens around a waiting commit', () => {
  it('lets a whole section go though something waits in it, and that waits no more', async () => {
    const { engine } = await roadmap();
    await edit(engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.', pric0000: 'Price: 2,400 a month.' });
    await commit(engine, PRIYAS_CLAUDE, 'Pune, at the new price');
    await edit(engine, RAVIS_CODEX, { pric0001: 'Yearly: three months free.' });
    await commit(engine, RAVIS_CODEX, 'A better year');
    await engine.deleteSection('pricing', KARAN);
    vi.advanceTimersByTime(10 * 60_000);
    // Still answerable until the deletion is committed, which takes every block of the section.
    expect(waiting(engine)).toHaveLength(2);
    for (const change of engine.pending(KARAN)) if (change.section === 'pricing') engine.setIncluded('pricing', change.key, true, KARAN);
    await engine.commit('No prices', undefined, KARAN);
    expect((await headOf(engine)).has('pricing')).toBe(false);
    expect(waiting(engine)).toEqual([expect.objectContaining({ message: 'Pune, at the new price', version: 2, count: 1, sections: [{ id: 'plan', title: 'Plan', count: 1 }] })]);
    expect(await hear(engine, RAVIS_CODEX)).toContain('Your commit "A better year" waits for review no more: Karan deleted what it changed.');
    await engine.approve(waiting(engine)[0]!.id, 2, KARAN);
    expect((await headOf(engine)).has('pricing')).toBe(false);
  });

  it('deletes a section when it is approved, and is answered once', async () => {
    const { engine } = await roadmap();
    const heard: AnsweredEvent[] = [];
    engine.on('answered', (event) => heard.push(event));
    await engine.deleteSection('pricing', RAVI);
    const { asked } = await engine.commitOrAsk('No prices', undefined, RAVI, { review: false, rule: 'everyone' });
    const commit = await engine.approve(asked!, 1, KARAN);
    expect((await headOf(engine)).pricing).toBeUndefined();
    expect(heard.map(({ how }) => how)).toEqual(['approved']);
    expect(engine.reviewPage(asked!)).toEqual({ answered: expect.objectContaining({ how: 'approved', number: commit!.number }) });
    expect(engine.pending()).toEqual([]);
  });

  it('makes a new section where it is now, and lets one deleted before it was ever committed go', async () => {
    const { engine } = await roadmap();
    await runTool(engine, PRIYAS_CLAUDE, 'organize', { visit: VISIT, ops: [{ op: 'section', name: 'Marketing' }, { op: 'section', name: 'Hiring' }] }, REVIEW);
    await commit(engine, PRIYAS_CLAUDE, 'Two sections');
    await engine.organize([{ op: 'folder', name: 'Growth' }, { op: 'move', id: 'marketing', to: 'growth' }], { kind: 'person', person: KARAN });
    await engine.deleteSection('hiring', KARAN);
    expect(waiting(engine)).toEqual([expect.objectContaining({ version: 2, count: 1, sections: [{ id: 'marketing', title: 'Marketing', count: 1 }] })]);
    expect(engine.reviewPage(waiting(engine)[0]!.id)).toMatchObject({ sections: [{ id: 'marketing', what: 'made', folder: 'growth', open: true }] });
    await engine.approve(waiting(engine)[0]!.id, 2, KARAN);
    const head = await headOf(engine);
    expect(head.has('marketing')).toBe(true);
    expect(head.has('hiring')).toBe(false);
  });

  it('approves the folders as they were asked, with later moves left uncommitted', async () => {
    const { engine } = await roadmap();
    await runTool(engine, PRIYAS_CLAUDE, 'organize', { visit: VISIT, ops: [{ op: 'folder', name: 'Money' }, { op: 'move', id: 'pricing', in: 'money' }] }, REVIEW);
    await commit(engine, PRIYAS_CLAUDE, 'Prices in Money');
    await engine.organize([{ op: 'move', id: 'plan', to: 'money' }], { kind: 'person', person: KARAN });
    const { id } = waiting(engine)[0]!;
    expect(waiting(engine)[0]).toMatchObject({ layout: true, newer: 1 });
    expect(engine.reviewPage(id)).toMatchObject({ layout: ['New folder “Money”', 'Pricing moves from the top to “Money”'] });
    await engine.approve(id, 1, KARAN);
    expect([...(await engine.sectionFolders(engine.commitList()[0]!.oid))].filter(([section]) => section !== 'overview')).toEqual([['plan', ''], ['pricing', 'money']]);
    expect(engine.info().sections.find((section) => section.id === 'plan')?.folder).toBe('money');
    expect(engine.pending()).toEqual([expect.objectContaining({ key: 'layout', makers: [{ kind: 'person', name: 'Karan', id: KARAN.id }] })]);
  });

  it('keeps the images it needs, though they are gone from the text', async () => {
    const { store, engine } = await roadmap();
    const src = await engine.addAsset(new Uint8Array([137, 80, 78, 71]), 'png');
    const { blocks, version } = engine.section('plan')!;
    engine.save('plan', version, [...blocks, { id: 'planpic0', type: 'image', text: 'The gym', attrs: { src } }], [], RAVI);
    const { asked } = await engine.commitOrAsk('A picture', undefined, RAVI, { review: false, rule: 'everyone' });
    write(engine, 'planpic0', null, RAVI);
    for (let day = 0; day < 3; day++) {
      vi.advanceTimersByTime(25 * 60 * 60_000);
      write(engine, 'plan0000', `Open in Mumbai on day ${day}.`, KARAN);
      await engine.commit(`Day ${day}`, undefined, KARAN);
    }
    expect(await store.readBytes(src)).toBeDefined();
    await engine.approve(asked!, 1, KARAN);
    expect((await store.filesAt(engine.commitList()[0]!.oid)).has(src)).toBe(true);
  });

  it('lets only so many wait at once', async () => {
    const { engine } = await roadmap();
    const lines = Array.from({ length: MAX_WAITING + 1 }, (_, index): Block => ({ id: `plan${String(index).padStart(4, 'z')}`, type: 'p', text: `Line ${index}` }));
    const { blocks, version } = engine.section('plan')!;
    engine.save('plan', version, [...blocks, ...lines], [], RAVI);
    for (const line of lines.slice(0, MAX_WAITING)) await engine.commitOrAsk(line.text, [`plan ${line.id}`], RAVI, { review: false, rule: 'everyone' });
    await expect(engine.commitOrAsk('One more', [`plan ${lines.at(-1)!.id}`], RAVI, { review: false, rule: 'everyone' })).rejects.toThrow('200 commits already wait for review here.');
    expect(waiting(engine)).toHaveLength(MAX_WAITING);
  });
});

describe('a notebook from before 0.13.0', () => {
  it('has its held changes wait as sealed commits, the ones of one commit together', async () => {
    const opened = await roadmap();
    await edit(opened.engine, PRIYAS_CLAUDE, { plan0000: 'Open in Pune first.', pric0000: 'Price: 2,400 a month.' });
    await opened.engine.flush();
    const state = JSON.parse((await opened.store.read('.inklog/state.json'))!);
    const at = Date.now();
    const held = (section: string, keys: string[], message: string, time: number) => ({ section, keys, reasons: ['is set to Commits wait for you'], message, agent: 'Claude', at: time, makers: [], by: `ai:c1aaaaaa#${VISIT}` });
    state.held = [held('plan', ['plan0000'], 'Pune, at the new price', at), held('pricing', ['pric0000', 'gone0000'], 'Pune, at the new price', at + 1), held('pricing', ['gone0001'], 'Long gone', at + 2)];
    await opened.store.write('.inklog/state.json', JSON.stringify(state));

    const engine = await Engine.fromStore(opened.store, 'roadmap', { owner: KARAN });
    expect(waiting(engine)).toEqual([expect.objectContaining({ version: 1, at, message: 'Pune, at the new price', count: 2, reasons: ['is set to Commits wait for you'], by: { kind: 'agent', name: 'Claude (Priya)', of: { id: PRIYA.id, name: 'Priya' } } })]);
    write(engine, 'pric0000', 'Price: 3,000 a month.', RAVI);
    await engine.approve(waiting(engine)[0]!.id, 1, KARAN);
    expect(await committed(engine, 'pric0000')).toBe('Price: 2,400 a month.');
    await engine.flush();
    expect(JSON.parse((await opened.store.read('.inklog/state.json'))!).held).toBeUndefined();
  });
});

describe('what a reviewer reads', () => {
  it('is each change in the order it reads, with the heading above it, before and after', async () => {
    const { engine } = await roadmap();
    const { blocks, version } = engine.section('plan')!;
    const [title, first, second, third, long] = blocks as [Block, Block, Block, Block, Block];
    engine.save('plan', version, [title, { ...second, text: 'Quillipi is quick.' }, { id: 'planhead', type: 'h2', text: 'Who **we** hire' }, third, { id: 'plannew0', type: 'task', text: 'Call Asha', attrs: { done: false } }, first], [], RAVI);
    const { asked } = await engine.commitOrAsk('A better order', undefined, RAVI, { review: false, rule: 'everyone' });
    write(engine, 'plan0001', 'Quillipi is quick, and kind.', KARAN);
    const page = engine.reviewPage(asked!, KARAN);
    expect(page).toEqual({
      waiting: expect.objectContaining({ id: asked, count: 5, newer: 1 }),
      layout: [],
      sections: [
        {
          id: 'plan',
          title: 'Plan',
          folder: '',
          open: true,
          changes: [
            { kind: 'edited', id: 'plan0001', before: second, after: { ...second, text: 'Quillipi is quick.' }, newer: true },
            { kind: 'added', id: 'planhead', after: { id: 'planhead', type: 'h2', text: 'Who **we** hire' } },
            // The paragraph between them stays as it is.
            { kind: 'removed', id: 'plan0003', before: long, under: 'Who we hire', apart: true },
            { kind: 'added', id: 'plannew0', after: expect.objectContaining({ text: 'Call Asha' }), under: 'Who we hire' },
            { kind: 'moved', id: 'plan0000', before: first, after: first, under: 'Who we hire' },
          ],
        },
      ],
    });
  });

  it('is exactly what approving puts in, whatever everyone does meanwhile (randomized)', async () => {
    const random = seeded(20261225);
    const people = [KARAN, PRIYA, RAVI];
    const ais = [PRIYAS_CLAUDE, RAVIS_CODEX];
    let approved = 0;
    for (let round = 0; round < 60; round++) {
      const opened = await roadmap();
      let engine = opened.engine;
      let made = 0;
      for (let step = 0; step < 40; step++) {
        const ids = ['plan', 'pricing'].flatMap((section) => engine.section(section)!.blocks.slice(1).map((block) => block.id));
        const kind = random.int(13);
        if (kind < 3 && ids.length) write(engine, random.pick(ids), random.int(6) === 0 ? null : `Words ${round}.${step} by a person`, random.pick(people));
        else if (kind === 3 && ids.length) {
          const after = random.pick(ids);
          write(engine, `${after.slice(0, 4)}n${String(made++).padStart(3, '0')}`, `New ${round}.${step}`, random.pick(people), { after });
        }
        else if (kind < 6 && ids.length) await edit(engine, random.pick(ais), { [random.pick(ids)]: `Words ${round}.${step} by an AI` });
        else if (kind < 8) await commit(engine, random.pick(ais), `AI ${step}`);
        else if (kind < 10) await engine.commitOrAsk(`Person ${step}`, undefined, random.pick(people), { review: false, rule: random.pick([undefined, 'everyone', 'everyone'] as const) });
        else if (kind === 10 && random.int(3) === 0) engine = await reopened({ store: opened.store, engine });
        else {
          const one = waiting(engine).length ? random.pick(waiting(engine)) : undefined;
          if (!one) continue;
          const text = ['plan', 'pricing'].map((section) => engine.section(section)!.blocks);
          const page = engine.reviewPage(one.id)!;
          if (!('waiting' in page)) throw new Error('It waits.');
          const before = await headOf(engine);
          if (random.int(4) === 0) {
            await engine.sendBack(one.id, one.version, {}, KARAN);
          } else {
            const commit = await engine.approve(one.id, one.version, KARAN);
            const after = await headOf(engine);
            for (const section of page.sections) {
              // The page's changes, put on the last commit, are the new one; and every block they don't name is as it was.
              const work = after.get(section.id) ?? [];
              const keys = new Set(section.changes.map((change) => (change.kind === 'removed' ? `removed:${change.id}` : change.id)));
              expect(stagedBlocks(before.get(section.id) ?? [], work, (key) => keys.has(key))).toEqual(work);
              for (const change of section.changes) expect(work.find((block) => block.id === change.id)).toEqual(change.after);
            }
            expect(commit === undefined).toBe(page.sections.every((section) => !section.changes.length));
            approved++;
          }
          // An answer never touches the text.
          expect(['plan', 'pricing'].map((section) => engine.section(section)!.blocks)).toEqual(text);
        }
        // A paragraph waits in one commit at most, and none that waits is empty.
        const counts = waiting(engine).map((one) => one.count);
        expect(counts.every((count) => count > 0)).toBe(true);
        const waits = engine.pending().filter((change) => change.held);
        expect(waits.every((change) => waiting(engine).some((one) => one.id === change.waits))).toBe(true);
        expect(waits.length).toBeLessThanOrEqual(counts.reduce((sum, count) => sum + count, 0));
      }
      // Once everything is answered and committed, the last commit is the text: nothing was lost or left behind.
      for (const one of waiting(engine)) await engine.approve(one.id, one.version, KARAN);
      vi.advanceTimersByTime(3 * 60_000);
      for (const change of engine.pending(KARAN)) engine.setIncluded(change.section, change.key, true, KARAN);
      await engine.commit('Everything', undefined, KARAN);
      const last = await headOf(engine);
      for (const section of ['plan', 'pricing']) expect(last.get(section)).toEqual(engine.section(section)!.blocks);
      expect(engine.pending()).toEqual([]);
    }
    expect(approved).toBeGreaterThan(100);
  });
});
