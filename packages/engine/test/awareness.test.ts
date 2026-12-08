/**
 * Who's here, and who wrote what (M6a, 0.7.3): map's `here now:` line and a patch reply's, read's
 * `uncommitted:` line and `who: true`, changes grouped by who made them, an AI told when someone
 * else moved a section it had moved, and "chat idle" for the app.
 */
import { type AgentActor, type Block, WORKING_MS, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { Engine, IDLE_VISIT_MS } from '../src/engine.js';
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
    ['Plan', ['Open in Mumbai first.', 'Quillipi is fast and cheap.', 'Hire two trainers.']],
    ['Pricing', ['Price: 999 a month.']],
  ] as const) {
    const id = await engine.createSection(title);
    const section = engine.section(id)!;
    engine.save(id, section.version, [...section.blocks, ...lines.map((text, index) => ({ id: `${id.slice(0, 4)}000${index}`.padEnd(8, 'x'), type: 'p' as const, text }))]);
  }
  vi.advanceTimersByTime(60_000);
  await engine.commit('Start');
  vi.advanceTimersByTime(10 * 60_000);
  return { store, engine };
}

const blocks = (engine: Engine, section = 'plan'): Block[] => engine.section(section)!.blocks;
const line = (engine: Engine, start: string, section = 'plan'): Block => blocks(engine, section).find((block) => block.text.startsWith(start))!;

/** A new chat's first map, which hands it a visit. */
async function chat(engine: Engine, ai: AgentActor, read: string[] = []): Promise<string> {
  const map = await runTool(engine, ai, 'map', read.length ? { read } : {});
  return /visit (v[0-9a-z]{4}) \(pass visit/.exec(map)![1]!;
}

/** An AI chat changes a line, by the words it starts with, from the text now. */
function edit(engine: Engine, ai: AgentActor, visit: string, start: string, text: string, section = 'plan'): Promise<string> {
  const block = line(engine, start, section);
  return runTool(engine, ai, 'patch', { path: section, visit, ops: [{ op: 'replace', id: block.id, base: blockHash(block), text }] });
}

/** Karan types in a line and saves it, as the editor does. */
function karanTypes(engine: Engine, start: string, text: string, section = 'plan'): void {
  const data = engine.section(section)!;
  const id = line(engine, start, section).id;
  engine.typingIn(section, [id]);
  engine.save(section, data.version, data.blocks.map((block) => (block.id === id ? { ...block, text } : block)));
}

const hereLine = (reply: string) => reply.split('\n').find((text) => text.startsWith('here now:'));

// ---------------------------------------------------------------------------

describe('here now', () => {
  it('names the other chats at work and where, and the person typing, the latest first, in map’s header', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const gpt = await chat(engine, CHATGPT, ['plan']);
    vi.advanceTimersByTime(60_000);
    await edit(engine, CHATGPT, gpt, 'Hire', 'Hire three trainers.');
    vi.advanceTimersByTime(30_000);
    const other = await chat(engine, CLAUDE);
    await runTool(engine, CLAUDE, 'read', { path: ['pricing'], visit: other });
    vi.advanceTimersByTime(20_000);
    karanTypes(engine, 'Open', 'Open in Pune first.');
    const map = await runTool(engine, CLAUDE, 'map', { visit: claude });
    const lines = map.split('\n');
    expect(lines[2]).toBe(`you: Claude via claude.ai · visit ${claude}`);
    expect(lines[3]).toBe(`here now: Karan typing in plan (just now) · your other chat ${other} in pricing (just now) · ChatGPT in plan (1m ago)`);
  });

  it('leaves out the chat itself, visits handed out and never passed back, and a shared visit whose last call handed one out', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    // ChatGPT's map handed out a visit it never passed back: nobody is at work.
    await chat(engine, CHATGPT);
    expect(hereLine(await runTool(engine, CLAUDE, 'map', { visit: claude }))).toBeUndefined();
    // A call without a visit is its app's shared visit at work.
    await runTool(engine, CHATGPT, 'read', { path: ['pricing'] });
    expect(hereLine(await runTool(engine, CLAUDE, 'map', { visit: claude }))).toBe('here now: ChatGPT in pricing (just now)');
  });

  it('forgets who was here after 5 minutes', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const gpt = await chat(engine, CHATGPT);
    await runTool(engine, CHATGPT, 'read', { path: ['plan'], visit: gpt });
    vi.advanceTimersByTime(1000);
    karanTypes(engine, 'Open', 'Open in Pune first.');
    vi.advanceTimersByTime(4 * 60_000);
    expect(hereLine(await runTool(engine, CLAUDE, 'map', { visit: claude }))).toBe('here now: Karan typing in plan (4m ago) · ChatGPT in plan (4m ago)');
    vi.advanceTimersByTime(60_000);
    expect(hereLine(await runTool(engine, CLAUDE, 'map', { visit: claude }))).toBeUndefined();
  });

  it('names an AI that only read here by its name, not its connection', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const codex = await chat(engine, CODEX);
    await runTool(engine, CODEX, 'search', { query: 'Mumbai', visit: codex });
    expect(hereLine(await runTool(engine, CLAUDE, 'map', { visit: claude }))).toBe('here now: Codex (just now)');
  });

  it('ends a patch reply with the others at work in the sections it edited, and only those', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const gpt = await chat(engine, CHATGPT);
    await runTool(engine, CHATGPT, 'read', { path: ['pricing'], visit: gpt });
    expect(hereLine(await edit(engine, CLAUDE, claude, 'Hire', 'Hire three trainers.'))).toBeUndefined();
    const reply = await edit(engine, CLAUDE, claude, 'Price', 'Price: 1,099 a month.', 'pricing');
    expect(reply.split('\n')).toEqual([expect.stringMatching(/^✓ edited \^/), 'here now: ChatGPT in pricing (just now)']);
    // A failed patch says nothing of who is here.
    const stale = await runTool(engine, CLAUDE, 'patch', { path: 'pricing', visit: claude, ops: [{ op: 'replace', id: line(engine, 'Price', 'pricing').id, base: 'ffffff', text: 'x' }] });
    expect(hereLine(stale)).toBeUndefined();
  });
});

describe('read says who changed what', () => {
  it('ends a section with its uncommitted blocks, who made them and when, in the section’s order, the deleted last', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const gpt = await chat(engine, CHATGPT);
    const hire = line(engine, 'Hire');
    await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is quick and cheap.');
    vi.advanceTimersByTime(60_000);
    await edit(engine, CHATGPT, gpt, 'Quillipi', 'Quillipi is quick and cheap for gyms.');
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'delete', id: hire.id, base: blockHash(hire) }] });
    vi.advanceTimersByTime(3 * 60_000);
    const data = engine.section('plan')!;
    engine.save('plan', data.version, [...data.blocks, { id: 'karannew', type: 'p', text: 'Ask the landlord.' }]);
    const reply = await runTool(engine, CLAUDE, 'read', { path: ['plan'], visit: claude });
    const quick = line(engine, 'Quillipi').id;
    expect(reply.split('\n').at(-1)).toBe(`uncommitted: ^${quick} edited by ChatGPT 3m ago, you before · ^karannew new by Karan just now · ^${hire.id} deleted by ChatGPT 3m ago`);
    // Only some blocks: only theirs.
    expect((await runTool(engine, CLAUDE, 'read', { path: ['plan'], ids: ['karannew'], visit: claude })).split('\n').at(-1)).toBe('uncommitted: ^karannew new by Karan just now');
    // Nothing uncommitted, nothing said; and map's read says it too.
    expect(await runTool(engine, CLAUDE, 'read', { path: ['pricing'], visit: claude })).not.toContain('uncommitted:');
    expect(await runTool(engine, CLAUDE, 'map', { read: ['plan'], visit: claude })).toContain(`uncommitted: ^${quick} edited by ChatGPT`);
  });

  it('names a move without a time, since moves aren’t in the change log', async () => {
    const { engine } = await planned();
    const gpt = await chat(engine, CHATGPT);
    const hire = line(engine, 'Hire');
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'move', id: hire.id, after: blocks(engine)[0]!.id }] });
    expect((await runTool(engine, CLAUDE, 'read', { path: ['plan'] })).split('\n').at(-1)).toBe(`uncommitted: ^${hire.id} moved by ChatGPT`);
  });

  it('names a move without the time of an earlier edit by the same AI, since put back', async () => {
    const { engine } = await planned();
    const gpt = await chat(engine, CHATGPT);
    const hire = line(engine, 'Hire');
    await edit(engine, CHATGPT, gpt, 'Hire', 'Hire three trainers.');
    await edit(engine, CHATGPT, gpt, 'Hire', 'Hire two trainers.');
    vi.advanceTimersByTime(5 * 60_000);
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'move', id: hire.id, after: blocks(engine)[0]!.id }] });
    expect((await runTool(engine, CLAUDE, 'read', { path: ['plan'] })).split('\n').at(-1)).toBe(`uncommitted: ^${hire.id} moved by ChatGPT`);
  });

  it('says when a change waits for the person’s review', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const long = line(engine, 'Quillipi');
    await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is fast and cheap, and it keeps every change people and their AIs make, with who made it.');
    vi.advanceTimersByTime(WORKING_MS);
    await engine.commit('Longer');
    const grown = line(engine, 'Quillipi');
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: claude, ops: [{ op: 'replace', id: long.id, base: blockHash(grown), text: 'Quillipi.' }], commit: 'Shorter' });
    expect((await runTool(engine, CLAUDE, 'read', { path: ['plan'], visit: claude })).split('\n').at(-1)).toBe(`uncommitted: ^${long.id} edited by you just now, held for Karan's review`);
  });

  it('with who, says who last committed each block, grouped by commit, the newest first, the chat’s own as you', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const gpt = await chat(engine, CHATGPT);
    const [heading, open, quick, hire] = blocks(engine).map((block) => block.id);
    // Claude starts the opening line and ChatGPT finishes it, so ChatGPT commits it, crediting Claude.
    await edit(engine, CLAUDE, claude, 'Open', 'Open in Pune first.');
    await edit(engine, CHATGPT, gpt, 'Open', 'Open in Pune first, in May.');
    await edit(engine, CHATGPT, gpt, 'Hire', 'Hire three trainers.');
    await runTool(engine, CHATGPT, 'commit', { message: 'Pune and trainers', visit: gpt });
    vi.advanceTimersByTime(60 * 60_000);
    await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is quick and cheap.');
    await runTool(engine, CLAUDE, 'commit', { message: 'Quick', visit: claude });
    const reply = await runTool(engine, CODEX, 'read', { path: ['plan'], who: true });
    expect(reply.split('\n').at(-1)).toBe(`committed: #4 by Claude via claude.ai just now: ^${quick} · #3 by ChatGPT, with Claude via claude.ai, 1h ago: ^${open} ^${hire} · #2 by Karan 1h ago: ^${heading}`);
    // To Claude's chat, its own commit is "you".
    expect((await runTool(engine, CLAUDE, 'read', { path: ['plan'], who: true, ids: [quick!], visit: claude })).split('\n').at(-1)).toBe(`committed: #4 by you just now: ^${quick}`);
  });

  it('follows a section through a move, notes a drawing whose shapes changed, and starts again after a commit', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    await runTool(engine, CLAUDE, 'patch', { path: 'pricing', visit: claude, ops: [{ op: 'insert', after: line(engine, 'Price', 'pricing').id, type: 'canvas', text: 'Tiers', add: [{ label: 'Basic' }] }] });
    await runTool(engine, CLAUDE, 'commit', { message: 'Tiers', visit: claude });
    const canvas = blocks(engine, 'pricing').find((block) => block.type === 'canvas')!;
    await runTool(engine, CLAUDE, 'organize', { visit: claude, ops: [{ op: 'folder', name: 'Money' }, { op: 'move', id: 'pricing', in: 'money' }], commit: 'File pricing' });
    await runTool(engine, CHATGPT, 'patch', { path: 'pricing', ops: [{ op: 'canvas', id: canvas.id, base: blockHash(canvas), add: [{ label: 'Pro' }] }], commit: 'Pro tier' });
    const heading = blocks(engine, 'pricing')[0]!.id;
    const price = line(engine, 'Price', 'pricing').id;
    // The move in #4 changed no block, so it isn't anyone's words.
    expect((await runTool(engine, CODEX, 'read', { path: ['pricing'], who: true })).split('\n').at(-1)).toBe(`committed: #5 by ChatGPT just now: ^${canvas.id} · #2 by Karan 10m ago: ^${heading} ^${price}`);
    await runTool(engine, CHATGPT, 'patch', { path: 'pricing', ops: [{ op: 'replace', id: price, base: blockHash(line(engine, 'Price', 'pricing')), text: 'Price: 1,299 a month.' }], commit: 'Price up' });
    expect((await runTool(engine, CODEX, 'read', { path: ['pricing'], who: true })).split('\n').at(-1)).toBe(`committed: #6 by ChatGPT just now: ^${price} · #5 by ChatGPT just now: ^${canvas.id} · #2 by Karan 10m ago: ^${heading}`);
  });

  it('leaves out blocks new since the last commit, which the uncommitted line names', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    await runTool(engine, CLAUDE, 'patch', { path: 'pricing', visit: claude, ops: [{ op: 'insert', after: line(engine, 'Price', 'pricing').id, text: 'Annual: 9,999.' }] });
    const lines = (await runTool(engine, CLAUDE, 'read', { path: ['pricing'], who: true, visit: claude })).split('\n');
    expect(lines.at(-2)).toMatch(/^uncommitted: \^\w+ new by you just now$/);
    expect(lines.at(-1)).toMatch(/^committed: #2 by Karan 10m ago: \^\w+ \^\w+$/);
  });
});

describe('changes, grouped by who made them', () => {
  it('puts each change under whoever made it last, with their commits and uncommitted work, others first and the chat itself last', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const gpt = await chat(engine, CHATGPT);
    const hire = line(engine, 'Hire');
    await edit(engine, CHATGPT, gpt, 'Open', 'Open in Pune first.');
    await runTool(engine, CHATGPT, 'commit', { message: 'Pune', visit: gpt });
    await edit(engine, CLAUDE, claude, 'Quillipi', 'Quillipi is quick and cheap.');
    await runTool(engine, CLAUDE, 'commit', { message: 'Quick', visit: claude });
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: gpt, ops: [{ op: 'delete', id: hire.id, base: blockHash(hire) }] });
    karanTypes(engine, 'Price', 'Price: 1,099 a month.', 'pricing');
    await runTool(engine, CHATGPT, 'organize', { visit: gpt, ops: [{ op: 'folder', name: 'Money' }, { op: 'move', id: 'pricing', in: 'money' }] });
    const reply = await runTool(engine, CLAUDE, 'changes', { since: '#2', visit: claude });
    expect(reply).toBe(
      [
        'Changes from #2 to now, by who made them:',
        'ChatGPT (#3, uncommitted):',
        '  plan:',
        `    ~ ^${line(engine, 'Open').id} p: Open in Mumbai first. → Open in Pune first.`,
        `    - ^${hire.id} p: Hire two trainers.`,
        '  pricing:',
        '    ↪ moved from the top to money/',
        'Karan (uncommitted):',
        '  pricing:',
        `    ~ ^${line(engine, 'Price', 'pricing').id} p: Price: 999 a month. → Price: 1,099 a month.`,
        'you (#4):',
        '  plan:',
        `    ~ ^${line(engine, 'Quillipi').id} p: Quillipi is fast and cheap. → Quillipi is quick and cheap.`,
      ].join('\n'),
    );
  });

  it('puts a section moved in a commit under whoever committed the move', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    await runTool(engine, CHATGPT, 'organize', { ops: [{ op: 'folder', name: 'Money' }, { op: 'move', id: 'pricing', in: 'money' }], commit: 'File pricing' });
    expect(await runTool(engine, CLAUDE, 'changes', { since: '#2', visit: claude })).toBe(['Changes from #2 to now, by who made them:', 'ChatGPT (#3):', '  pricing:', '    ↪ moved from the top to money/'].join('\n'));
  });

  it('defaults to since the chat’s last visit, and says when nothing changed', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    expect(await runTool(engine, CLAUDE, 'changes', { visit: claude })).toBe('No changes from #2 to now.');
    await edit(engine, CHATGPT, await chat(engine, CHATGPT), 'Open', 'Open in Pune first.');
    expect((await runTool(engine, CLAUDE, 'changes', { visit: claude })).split('\n').slice(0, 2)).toEqual(['Changes from #2 to now, by who made them:', 'ChatGPT (uncommitted):']);
  });
});

describe('a section moved after an AI moved it', () => {
  it('tells the AI once, in its next reply, who moved it and where it is now', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    const gpt = await chat(engine, CHATGPT);
    await runTool(engine, CLAUDE, 'organize', { visit: claude, ops: [{ op: 'folder', name: 'Money' }, { op: 'move', id: 'pricing', in: 'money' }] });
    await runTool(engine, CHATGPT, 'organize', { visit: gpt, ops: [{ op: 'move', id: 'pricing', in: '' }] });
    expect(await runTool(engine, CLAUDE, 'search', { query: 'nothing', visit: claude })).toBe('No blocks match "nothing".\n\nChatGPT moved pricing after you moved it; it is at the top now.');
    expect(await runTool(engine, CLAUDE, 'search', { query: 'nothing', visit: claude })).toBe('No blocks match "nothing".');
    // Karan moving it after ChatGPT is told too; ChatGPT moving its own move again isn't.
    expect(await runTool(engine, CHATGPT, 'organize', { visit: gpt, ops: [{ op: 'move', id: 'pricing', in: 'money' }] })).toBe('✓ moved pricing to money/');
    expect(await runTool(engine, CHATGPT, 'search', { query: 'nothing', visit: gpt })).toBe('No blocks match "nothing".');
    await engine.organize([{ op: 'move', id: 'pricing', to: '' }], { kind: 'person' });
    expect(await runTool(engine, CHATGPT, 'search', { query: 'nothing', visit: gpt })).toContain('Karan moved pricing after you moved it; it is at the top now.');
  });

  it('forgets the moves once the folders and order are committed', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    await runTool(engine, CLAUDE, 'organize', { visit: claude, ops: [{ op: 'folder', name: 'Money' }, { op: 'move', id: 'pricing', in: 'money' }], commit: 'File pricing' });
    await runTool(engine, CHATGPT, 'organize', { ops: [{ op: 'move', id: 'pricing', in: '' }] });
    // Claude's move was committed before ChatGPT's, so there is nothing to tell.
    expect(await runTool(engine, CLAUDE, 'search', { query: 'nothing', visit: claude })).toBe('No blocks match "nothing".');
  });
});

describe('chat idle', () => {
  it('says how long the chat that made a change has been quiet, from 30 minutes on, and never while it may be at work', async () => {
    const { engine } = await planned();
    const claude = await chat(engine, CLAUDE);
    await edit(engine, CLAUDE, claude, 'Open', 'Open in Pune first.');
    karanTypes(engine, 'Hire', 'Hire three trainers.');
    const idle = () => engine.pending().map((change) => change.idle);
    expect(idle()).toEqual([undefined, undefined]);
    vi.advanceTimersByTime(IDLE_VISIT_MS - 1000);
    expect(idle()).toEqual([undefined, undefined]);
    vi.advanceTimersByTime(1000);
    expect(idle()).toEqual([IDLE_VISIT_MS, undefined]);
    // Its next call wakes it.
    await runTool(engine, CLAUDE, 'search', { query: 'Pune', visit: claude });
    expect(idle()).toEqual([undefined, undefined]);
  });
});
