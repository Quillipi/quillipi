/**
 * Clashes (M4, 0.7.0): two AIs edit one notebook from the same read. Every pair of ops, on one
 * block and on its neighbour, in both orders, ends with no lost work and the right makers: the
 * second op is merged, counted as done, applied, or refused with who changed what; never applied
 * over the first one's work unseen.
 */
import { type AgentActor, type Block, WORKING_MS, applyCanvasOps, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { readCalls } from '../src/calls.js';
import { Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };
const CHATGPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb' };
const INTRO = 'Quillipi is fast and cheap for small teams.';
const SECOND = 'It keeps every change.';

afterEach(() => {
  vi.useRealTimers();
});

/** A notebook whose section "plan" holds a heading, two paragraphs and a drawing, all committed long ago. */
async function planned(): Promise<{ store: MemoryStore; engine: Engine; ids: { heading: string; intro: string; second: string; canvas: string } }> {
  vi.useFakeTimers({ now: new Date('2026-12-07T10:00:00Z') });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'plan', person: KARAN });
  const engine = await Engine.fromStore(store);
  await engine.createSection('Plan');
  const heading = engine.section('plan')!.blocks[0]!.id;
  await runTool(engine, CLAUDE, 'patch', {
    path: 'plan',
    ops: [
      { op: 'insert', after: heading, text: INTRO },
      { op: 'insert', after: heading, text: SECOND },
      { op: 'insert', after: heading, type: 'canvas', text: 'Flow', add: [{ label: 'Upload' }, { label: 'Match' }] },
    ],
  });
  vi.advanceTimersByTime(WORKING_MS);
  await engine.commit('Plan');
  const [, intro, second, canvas] = engine.section('plan')!.blocks.map((block) => block.id);
  return { store, engine, ids: { heading, intro: intro!, second: second!, canvas: canvas! } };
}

const blocks = (engine: Engine): Block[] => engine.section('plan')!.blocks;
const find = (engine: Engine, id: string): Block | undefined => blocks(engine).find((block) => block.id === id);
const texts = (engine: Engine): string[] => blocks(engine).map((block) => block.text);
/** Who made a block's uncommitted change, by name, oldest first. */
const makersOf = (engine: Engine, id: string): string[] =>
  engine
    .info()
    .pending.find((change) => change.section === 'plan' && (change.key === id || change.key === `removed:${id}`))
    ?.makers.map((maker) => maker.name) ?? [];

// ---------------------------------------------------------------------------
// Every pair of ops

type Kind = 'replaceA' | 'replaceB' | 'findWith' | 'insert' | 'delete' | 'move';
type Outcome = 'ok' | 'merged' | 'already' | 'refused';

/** An op on the block `id`, as an AI that read `read` sends it. `other` is the block after it. */
function opOf(kind: Kind, id: string, other: string, read: ReadonlyMap<string, Block>, by: AgentActor): Record<string, unknown> {
  const base = blockHash(read.get(id)!);
  const text = read.get(id)!.text;
  switch (kind) {
    case 'replaceA':
      return { op: 'replace', id, base, text: text.replace('fast', 'quick') };
    case 'replaceB':
      return { op: 'replace', id, base, text: text.replace('small teams', 'solo founders') };
    case 'findWith':
      return { op: 'replace', id, base, find: 'cheap', with: 'affordable' };
    case 'insert':
      return { op: 'insert', after: id, text: `Inserted by ${by.agent}.` };
    case 'delete':
      return { op: 'delete', id, base };
    case 'move':
      return { op: 'move', id, after: other };
  }
}

/** What the second op does, on the same block, after the first: [first][second]. */
const SAME_BLOCK: Record<Kind, Record<Kind, Outcome>> = {
  replaceA: { replaceA: 'already', replaceB: 'merged', findWith: 'merged', insert: 'ok', delete: 'refused', move: 'ok' },
  replaceB: { replaceA: 'merged', replaceB: 'already', findWith: 'merged', insert: 'ok', delete: 'refused', move: 'ok' },
  findWith: { replaceA: 'merged', replaceB: 'merged', findWith: 'already', insert: 'ok', delete: 'refused', move: 'ok' },
  insert: { replaceA: 'ok', replaceB: 'ok', findWith: 'ok', insert: 'ok', delete: 'ok', move: 'ok' },
  delete: { replaceA: 'refused', replaceB: 'refused', findWith: 'refused', insert: 'ok', delete: 'already', move: 'refused' },
  move: { replaceA: 'ok', replaceB: 'ok', findWith: 'ok', insert: 'ok', delete: 'ok', move: 'ok' },
};
const KINDS = Object.keys(SAME_BLOCK) as Kind[];
/** Ops that change the block's content, so their AI becomes one of its makers. A move is credited to whichever block the diff counts as moved. */
const CHANGES_BLOCK: ReadonlySet<Kind> = new Set(['replaceA', 'replaceB', 'findWith', 'delete']);

function outcomeOf(reply: string): Outcome {
  if (reply.startsWith('✗')) return 'refused';
  if (/already (says that|deleted)/.test(reply)) return 'already';
  return /merged with/.test(reply) ? 'merged' : 'ok';
}

/** Checks that an op that succeeded left its mark. */
function expectEffect(engine: Engine, kind: Kind, by: AgentActor, id: string, other: string): void {
  const block = find(engine, id);
  switch (kind) {
    case 'replaceA':
      return void expect(block?.text).toContain('quick');
    case 'replaceB':
      return void expect(block?.text).toContain('solo founders');
    case 'findWith':
      return void expect(block?.text).toContain('affordable');
    case 'insert':
      return void expect(texts(engine)).toContain(`Inserted by ${by.agent}.`);
    case 'delete':
      return void expect(block).toBeUndefined();
    case 'move': {
      if (!block || !find(engine, other)) return;
      const order = blocks(engine).map((candidate) => candidate.id);
      return void expect(order.indexOf(id)).toBeGreaterThan(order.indexOf(other));
    }
  }
}

describe('two AIs, every pair of ops from the same read', () => {
  for (const first of KINDS) {
    for (const second of KINDS) {
      it(`${first} by Claude, then ${second} by ChatGPT, on one paragraph: ${SAME_BLOCK[first][second]}`, async () => {
        const { engine, ids } = await planned();
        const read = new Map(blocks(engine).map((block) => [block.id, block]));
        const one = await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [opOf(first, ids.intro, ids.second, read, CLAUDE)] });
        expect(outcomeOf(one), one).toBe('ok');
        const between = blocks(engine);
        vi.advanceTimersByTime(20_000);
        const two = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [opOf(second, ids.intro, ids.second, read, CHATGPT)] });
        const outcome = outcomeOf(two);
        expect(outcome, two).toBe(SAME_BLOCK[first][second]);

        // Nothing is lost: the first op's work is there, and the second's too unless it was refused, which changed nothing.
        expectEffect(engine, first, CLAUDE, ids.intro, ids.second);
        if (outcome === 'refused') expect(blocks(engine)).toEqual(between);
        else expectEffect(engine, second, CHATGPT, ids.intro, ids.second);
        // A refusal says who changed what, and shows the text now, or who deleted it.
        if (outcome === 'refused') expect(two).toMatch(/Claude via claude\.ai (changed it|just now)|deleted by Claude via claude\.ai/);

        // The paragraph's makers: everyone whose op changed its content, in order; a move is credited to a block it moved.
        const applied = outcome === 'ok' || outcome === 'merged';
        const content = [...(CHANGES_BLOCK.has(first) ? ['Claude via claude.ai'] : []), ...(CHANGES_BLOCK.has(second) && applied ? ['ChatGPT'] : [])];
        expect(makersOf(engine, ids.intro).filter((name) => content.includes(name))).toEqual(content);
        // Unless the paragraph was then deleted, which leaves nothing out of order.
        const moved = [...makersOf(engine, ids.intro), ...makersOf(engine, ids.second)];
        if (first === 'move' && !(second === 'delete' && applied)) expect(moved).toContain('Claude via claude.ai');
        if (second === 'move' && applied && first !== 'move' && first !== 'delete') expect(moved).toContain('ChatGPT');
      });
    }
  }

  for (const first of KINDS) {
    for (const second of ['replaceA', 'delete', 'insert'] as const) {
      it(`${first} by Claude on one paragraph, then ${second} by ChatGPT on the next: both apply`, async () => {
        const { engine, ids } = await planned();
        const read = new Map(blocks(engine).map((block) => [block.id, block]));
        // The next paragraph says "fast" too, so replaceA changes it.
        await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [opOf(first, ids.intro, ids.second, read, CLAUDE)] });
        const neighbour = { ...read.get(ids.second)!, text: SECOND };
        const op =
          second === 'replaceA'
            ? { op: 'replace', id: ids.second, base: blockHash(neighbour), text: 'It keeps every change, fast.' }
            : opOf(second, ids.second, ids.intro, read, CHATGPT);
        const two = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [op] });
        expect(outcomeOf(two), two).toBe('ok');
        expectEffect(engine, first, CLAUDE, ids.intro, ids.second);
        if (second === 'replaceA') expect(find(engine, ids.second)?.text).toBe('It keeps every change, fast.');
        if (second === 'delete') expect(find(engine, ids.second)).toBeUndefined();
        if (second === 'insert') expect(texts(engine)).toContain('Inserted by ChatGPT.');
      });
    }
  }
});

describe('drawings, and sections, from the same read', () => {
  it('lands both AIs’ new shapes; refuses renaming a shape the other renamed, and counts the same name as done', async () => {
    const { engine, ids } = await planned();
    const read = find(engine, ids.canvas)!;
    const base = blockHash(read);
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'canvas', id: ids.canvas, base, add: [{ label: 'Review' }] }] });
    const both = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'canvas', id: ids.canvas, base, add: [{ label: 'Publish' }], link: [{ from: 'Match', to: 'Publish' }] }] });
    expect(both).toContain(`✓ canvas ^${ids.canvas}, merged with the change by Claude via claude.ai (just now)`);
    expect(find(engine, ids.canvas)!.attrs?.elements?.map((element) => element.label)).toEqual(['Upload', 'Match', 'Review', 'Publish', '']);
    expect(makersOf(engine, ids.canvas)).toEqual(['Claude via claude.ai', 'ChatGPT']);

    const now = blockHash(find(engine, ids.canvas)!);
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'canvas', id: ids.canvas, base: now, relabel: [{ id: 'k1', label: 'Import' }] }] });
    const clash = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'canvas', id: ids.canvas, base: now, relabel: [{ id: 'k1', label: 'Upload a meme' }] }] });
    expect(clash.split('\n')[0]).toBe(`✗ ^${ids.canvas}: Claude via claude.ai changed k1 in the drawing just now: renamed "Upload" to "Import"`);
    const same = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'canvas', id: ids.canvas, base: now, relabel: [{ id: 'k1', label: 'Import' }] }] });
    // Claude is still at work in the plan, which the reply says (since 0.7.3).
    expect(same.split('\n')).toEqual([`✓ ^${ids.canvas} already says that: Claude via claude.ai made the same change just now`, 'here now: Claude via claude.ai in plan (just now)']);
  });

  it('tells a second AI making a section with the same title in that folder to write in the first', async () => {
    const { engine } = await planned();
    await runTool(engine, CLAUDE, 'organize', { ops: [{ op: 'section', name: 'Pricing' }] });
    await expect(runTool(engine, CHATGPT, 'organize', { ops: [{ op: 'section', name: ' pricing ' }] })).rejects.toThrow(
      'A section called "pricing" is already in the top: pricing, made by Claude via claude.ai just now. Write in it with path: "pricing", or give the new one another title.',
    );
    // In one call, the second of two is refused too, and nothing is made.
    await expect(runTool(engine, CHATGPT, 'organize', { ops: [{ op: 'section', name: 'Notes' }, { op: 'section', name: 'Notes' }] })).rejects.toThrow(
      'Op 2: A section called "Notes" is already in the top: notes, made by this call.',
    );
    expect(engine.sectionIds()).toEqual(['overview', 'plan', 'pricing']);
    // In another folder it is a section of its own, and the person may name sections as they like.
    await engine.organize([{ op: 'folder', name: 'Research' }], { kind: 'person' });
    await runTool(engine, CHATGPT, 'organize', { ops: [{ op: 'section', name: 'Pricing', in: 'research' }] });
    await engine.createSection('Pricing');
    expect(engine.sectionIds()).toEqual(['overview', 'plan', 'pricing', 'pricing-2', 'pricing-3']);
  });

  it('says who deleted a section a patch names', async () => {
    const { engine, ids } = await planned();
    await engine.deleteSection('plan');
    const reply = await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'delete', id: ids.intro, base: 'x' }] });
    expect(reply.split('\n')[0]).toBe('✗ no section "plan" (Karan deleted it just now). Call map to see the sections.');
  });
});

describe('the change log', () => {
  it('keeps the version an AI read across a restart, so its edit still merges', async () => {
    const { store, engine, ids } = await planned();
    const read = find(engine, ids.intro)!;
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'fast', with: 'quick' }] });
    await engine.flush();
    // The cloud's room starts again between calls; the laptop program restarts.
    const reopened = await Engine.fromStore(store);
    const reply = await runTool(reopened, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'small teams', with: 'solo founders' }] });
    expect(reply.split('\n')[0]).toBe(`✓ edited ^${ids.intro}, merged with the change by Claude via claude.ai (just now)`);
    expect(find(reopened, ids.intro)!.text).toBe('Quillipi is quick and cheap for solo founders.');
  });

  it('merges from the last commit’s version when the change log has none, as for work an older Quillipi did', async () => {
    const { store, engine, ids } = await planned();
    const read = find(engine, ids.intro)!;
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'fast', with: 'quick' }] });
    await engine.flush();
    for (const file of await store.list('.inklog/log', '.json')) await store.remove(file);
    const reopened = await Engine.fromStore(store);
    const reply = await runTool(reopened, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'cheap', with: 'affordable' }] });
    expect(reply.split('\n')[0]).toBe(`✓ edited ^${ids.intro}, merged with a change made since you read it`);
    expect(find(reopened, ids.intro)!.text).toBe('Quillipi is quick and affordable for small teams.');
  });

  it('refuses the same words with who, when, what and the text now, and says the other ops were fine', async () => {
    const { engine, ids } = await planned();
    const read = find(engine, ids.intro)!;
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'fast', with: 'quick' }] });
    vi.advanceTimersByTime(3 * 60_000);
    const reply = await runTool(engine, CHATGPT, 'patch', {
      path: 'plan',
      ops: [
        { op: 'insert', after: ids.heading, text: 'A new first line.' },
        { op: 'replace', id: ids.intro, base: blockHash(read), find: 'fast', with: 'rapid' },
        { op: 'replace', id: ids.second, base: blockHash(find(engine, ids.second)!), text: 'It keeps every change, forever.' },
      ],
    });
    const now = find(engine, ids.intro)!;
    expect(reply).toBe(
      [
        `✗ op 2 · ^${ids.intro}: Claude via claude.ai changed the same words 3m ago: "fast" → "quick"`,
        `  now: ^${ids.intro} p @${blockHash(now)} Quillipi is quick and cheap for small teams.`,
        'Nothing was applied. The other 2 ops were fine: send the call again with op 2 redone.',
      ].join('\n'),
    );
    expect(texts(engine)).not.toContain('A new first line.');
  });

  it('keeps an earlier version a day after a change, and longer while the block is uncommitted', async () => {
    const { engine, ids } = await planned();
    const read = find(engine, ids.intro)!;
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'fast', with: 'quick' }] });
    // Uncommitted, the version ChatGPT read stays past a day, so its edit three days later merges.
    vi.advanceTimersByTime(3 * 24 * 60 * 60_000);
    await engine.organize([{ op: 'folder', name: 'Later' }], { kind: 'person' }); // a change, so the log is looked over
    const late = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'small teams', with: 'solo founders' }] });
    expect(late.split('\n')[0]).toBe(`✓ edited ^${ids.intro}, merged with the change by Claude via claude.ai (3d ago)`);

    // Committed, the versions before go a day after they were replaced.
    const before = find(engine, ids.intro)!;
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(before), find: 'cheap', with: 'affordable' }] });
    vi.advanceTimersByTime(WORKING_MS);
    await engine.commit('Wording');
    vi.advanceTimersByTime(25 * 60 * 60_000);
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'insert', after: ids.heading, text: 'Later.' }] });
    const old = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(before), text: 'Something else.' }] });
    expect(old.split('\n')[0]).toBe(`✗ ^${ids.intro} changed since you read it, by Claude via claude.ai 1d ago, and the version you read isn't kept any more: redo your edit on the text now`);
  });

  it('inserts after the nearest block still there when the one named was deleted, and says who deleted what an edit names', async () => {
    const { engine, ids } = await planned();
    const read = new Map(blocks(engine).map((block) => [block.id, block]));
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'delete', id: ids.intro, base: blockHash(read.get(ids.intro)!) }] });
    const insert = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'insert', after: ids.intro, text: 'After the intro.' }] });
    expect(insert.split('\n')[1]).toBe(`  ^${ids.intro} was deleted by Claude via claude.ai just now, so it went after ^${ids.heading}`);
    expect(texts(engine).slice(0, 2)).toEqual(['Plan', 'After the intro.']);
    const edit = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read.get(ids.intro)!), text: 'Better.' }] });
    expect(edit).toBe(`✗ ^${ids.intro} was deleted by Claude via claude.ai just now. To keep your text, insert it as a new block after ^${ids.heading}.`);
  });

  it('merges an edit with a split of its paragraph when it changed only words the split left there, else shows both parts', async () => {
    const { engine, ids } = await planned();
    const read = find(engine, ids.intro)!;
    // Claude splits the paragraph in two, as Enter in the editor would.
    await runTool(engine, CLAUDE, 'patch', {
      path: 'plan',
      ops: [
        { op: 'replace', id: ids.intro, base: blockHash(read), text: 'Quillipi is fast and cheap' },
        { op: 'insert', after: ids.intro, text: 'for small teams.' },
      ],
    });
    const rest = blocks(engine)[2]!;
    const kept = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'fast', with: 'quick' }] });
    expect(kept.split('\n')[0]).toBe(`✓ edited ^${ids.intro}, merged with the change by Claude via claude.ai (just now)`);
    expect(texts(engine).slice(1, 3)).toEqual(['Quillipi is quick and cheap', 'for small teams.']);
    const clash = await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'small teams', with: 'solo founders' }] });
    expect(clash.split('\n').slice(2)).toEqual(['  and right after it, new in that change:', `  now: ^${rest.id} p @${blockHash(rest)} for small teams.`]);
  });

  it('names another AI’s new block that now comes right after an insert, once', async () => {
    const { engine, ids } = await planned();
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'insert', after: ids.heading, type: 'li', text: 'Claude’s item' }] });
    const claudes = blocks(engine)[1]!.id;
    const reply = await runTool(engine, CHATGPT, 'patch', {
      path: 'plan',
      ops: [
        { op: 'insert', after: ids.heading, type: 'li', text: 'One' },
        { op: 'insert', after: ids.heading, type: 'li', text: 'Two' },
      ],
    });
    expect(reply.split('\n').filter((line) => line.includes('comes right after'))).toEqual([`  ^${claudes} comes right after it, added by Claude via claude.ai just now`]);
  });

  it('takes in who last changed each block from a notebook of 0.6, so ‘since you read’ goes on', async () => {
    const { store, engine, ids } = await planned();
    const map = await runTool(engine, CLAUDE, 'map', { read: ['plan'] });
    const visit = /visit (v[0-9a-z]{4})/.exec(map)![1]!;
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.second, base: blockHash(find(engine, ids.second)!), text: 'Changed.' }] });
    await engine.flush();
    // As 0.6.4 left it: the last change to each block in local state, and no change log.
    const state = JSON.parse((await store.read('.inklog/state.json'))!);
    const entry = JSON.parse((await store.read('.inklog/log/plan.json'))!).blocks[ids.second].at(-1);
    state.stamps = { plan: { [ids.second]: { n: entry.n, by: entry.by, at: entry.at, how: entry.how } } };
    await store.write('.inklog/state.json', JSON.stringify(state));
    for (const file of await store.list('.inklog/log', '.json')) await store.remove(file);
    const reopened = await Engine.fromStore(store);
    expect(await runTool(reopened, CLAUDE, 'search', { query: 'Changed', visit })).toContain(`since you read: plan ^${ids.second} changed by ChatGPT`);
    await reopened.flush();
    expect(JSON.parse((await store.read('.inklog/state.json'))!).stamps).toBeUndefined();
  });
});

describe('a call sent twice', () => {
  it('is applied once within 5 minutes, across a restart, and answered with its first reply', async () => {
    const { store, engine, ids } = await planned();
    const call = { path: 'plan', ops: [{ op: 'insert', after: ids.heading, text: 'Once only.' }], visit: 'v1abc' };
    const first = await runTool(engine, CLAUDE, 'patch', call);
    await engine.flush();
    vi.advanceTimersByTime(90_000);
    const again = await runTool(await Engine.fromStore(store), CLAUDE, 'patch', call);
    expect(again).toBe(`${first}\n\nnote: this same call came again within 5 minutes. It was applied once, 2m ago, and this is its reply.`);
    const reopened = await Engine.fromStore(store);
    expect(texts(reopened).filter((text) => text === 'Once only.')).toHaveLength(1);
    // Another chat sending the same call is its own call; and after 5 minutes, so is this chat's.
    await runTool(reopened, CLAUDE, 'patch', { ...call, visit: 'v2abc' });
    vi.advanceTimersByTime(5 * 60_000);
    await runTool(reopened, CLAUDE, 'patch', call);
    expect(texts(reopened).filter((text) => text === 'Once only.')).toHaveLength(3);
  });

  it('is applied again once a person undid what it did, since then it is no retry (0.13.0)', async () => {
    const { engine, ids } = await planned();
    const call = { path: 'plan', ops: [{ op: 'insert', after: ids.heading, text: 'Once more.' }], visit: 'v1abc' };
    await runTool(engine, CLAUDE, 'patch', call);
    await engine.undoAi('Claude via claude.ai');
    expect(texts(engine)).not.toContain('Once more.');
    expect(await runTool(engine, CLAUDE, 'patch', call)).not.toContain('came again');
    expect(texts(engine).filter((text) => text === 'Once more.')).toHaveLength(1);
    // And from then on it is a retry again.
    expect(await runTool(engine, CLAUDE, 'patch', call)).toContain('came again');
  });

  it('is applied again when the first was refused, and an organize is made once', async () => {
    const { engine, ids } = await planned();
    const refused = { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: '000000', text: 'x' }] };
    expect(await runTool(engine, CLAUDE, 'patch', refused)).toMatch(/^✗/);
    expect(await runTool(engine, CLAUDE, 'patch', refused)).not.toContain('came again');
    const organize = { ops: [{ op: 'section', name: 'Launch' }] };
    const made = await runTool(engine, CLAUDE, 'organize', organize);
    expect(await runTool(engine, CLAUDE, 'organize', organize)).toContain(made);
    expect(engine.sectionIds()).toEqual(['overview', 'plan', 'launch']);
  });
});

describe('the call log', () => {
  it('counts the edits merged with others’ changes and refused for a clash', async () => {
    const { engine, ids } = await planned();
    const read = find(engine, ids.intro)!;
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'fast', with: 'quick' }] });
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'small', with: 'tiny' }] });
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'fast', with: 'rapid' }] });
    const calls = (await readCalls(engine.repo, 0)).filter((call) => call.agent === 'ChatGPT');
    expect(calls.map(({ merged, clashed }) => ({ merged, clashed }))).toEqual([
      { merged: 1, clashed: undefined },
      { merged: undefined, clashed: 1 },
    ]);
  });
});

it('a merged block is committed by the AI that changed it last, crediting the other', async () => {
  const { engine, ids } = await planned();
  const read = find(engine, ids.intro)!;
  await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'fast', with: 'quick' }] });
  await runTool(engine, CHATGPT, 'patch', { path: 'plan', ops: [{ op: 'replace', id: ids.intro, base: blockHash(read), find: 'small teams', with: 'solo founders' }], commit: 'Tighten the intro' });
  expect(engine.commitList()[0]).toMatchObject({ message: 'Tighten the intro', agent: 'ChatGPT', coAgents: ['Claude via claude.ai'] });
  expect(applyCanvasOps).toBeDefined();
});
