import { type AgentActor, type Block, type NotebookSummary, type ServerMessage, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DurableStore } from '../src/durable-store.js';
import { NotebookHost, REPORT_GAP_MS, TIMES_GAP_MS } from '../src/notebook-host.js';
import type { ReviewAnswer } from '../src/library.js';
import { nodeSql } from './node-sql.js';

const OWNER = { name: 'The Octocat', email: 'karan@example.com' };
const AGENT = 'Claude via claude.ai';

function host(sql = nodeSql()): NotebookHost {
  return new NotebookHost(new DurableStore(sql, OWNER), 'inklog-notebook-test', OWNER);
}

describe('a notebook in the cloud', () => {
  it("gives agents the owner's instructions from its AGENTS.md, and remembers who had them across a nap", async () => {
    const sql = nodeSql();
    const first = host(sql);
    await (await first.open()).setInstructions('Write completely and correctly.');
    expect(await first.runTool(AGENT, 'map', {})).toMatch(/^Instructions from The Octocat, who owns this notebook\.[\s\S]*Write completely and correctly\.[\s\S]*inklog-notebook-test · 1 sections/);
    // The room sleeps and wakes; the agent had them a moment ago, so a read doesn't repeat them.
    expect(await host(sql).runTool(AGENT, 'read', { path: 'overview' })).toMatch(/^overview "Inklog Notebook Test"/);
  });

  it('starts empty on first use, without being started by a status check', async () => {
    const notebook = host();
    expect(await notebook.status()).toEqual({ exists: false });
    expect(await notebook.runTool(AGENT, 'map', {})).toContain('inklog-notebook-test · 1 sections');
    expect(await notebook.status()).toEqual({ exists: true, sections: 1, commits: 1, uncommitted: 0 });
  });

  it('runs the agent tools, and keeps work and history when the object restarts', async () => {
    const sql = nodeSql();
    const first = host(sql);
    await first.runTool(AGENT, 'map', {});
    const heading = (await first.open()).section('overview')!.blocks[0]!;
    const reply = await first.runTool(AGENT, 'patch', {
      path: 'overview',
      ops: [
        { op: 'insert', after: heading.id, type: 'p', text: 'Written in the cloud.' },
        { op: 'insert', after: heading.id, type: 'p', text: 'Committed in the same call.' },
      ],
      commit: 'First words from the cloud',
    });
    expect(reply).toMatch(/✓ committed #2: First words from the cloud/);
    await first.runTool(AGENT, 'patch', { path: 'overview', ops: [{ op: 'insert', after: null, type: 'p', text: 'Not committed yet.' }] });

    // A Durable Object can be stopped at any time and started again; nothing may be lost.
    const again = host(sql);
    const history = await again.runTool(AGENT, 'history', {});
    expect(history).toMatch(/#2 .*First words from the cloud[\s\S]*#1 /);
    const texts = (await again.open()).section('overview')!.blocks.map((block) => block.text);
    expect(texts).toEqual(['Not committed yet.', 'Inklog Notebook Test', 'Written in the cloud.', 'Committed in the same call.']);
    expect(await again.status()).toMatchObject({ commits: 2, uncommitted: 1 });

    const calls = await again.store.read('.inklog/calls/' + new Date().toISOString().slice(0, 7) + '.jsonl');
    expect(calls?.trim().split('\n')).toHaveLength(4);
    expect(blockHash(heading)).toMatch(/^[0-9a-f]{6}$/);
  });

  it('passes a mistake back as an error, and keeps working', async () => {
    const notebook = host();
    await expect(notebook.runTool(AGENT, 'read', { path: 'nope' })).rejects.toThrow('No section "nope"');
    expect(await notebook.runTool(AGENT, 'read', { path: 'overview' })).toContain('overview');
  });
});

describe("the editor in a notebook's room (step 3.4a)", () => {
  function room(sql = nodeSql()) {
    const sent: { message: ServerMessage; except?: unknown }[] = [];
    const notebook = new NotebookHost(new DurableStore(sql, OWNER), 'inklog-notebook-test', OWNER, undefined, { broadcast: (update, except) => void sent.push({ message: update(OWNER), except }) });
    return { notebook, sent };
  }
  const save = (section: string, base: string, blocks: Block[], request = 1) => JSON.stringify({ type: 'save', request, section, base, blocks });

  it('answers a save on its live connection, and tells every other editor, not the one that saved', async () => {
    const { notebook, sent } = room();
    const engine = await notebook.open();
    const before = engine.section('overview')!;
    const blocks = [...before.blocks, { id: 'k1k1k1k1', type: 'p' as const, text: 'Typed on the phone' }];
    const reply = await notebook.editorMessage(save('overview', before.version, blocks), 'phone', OWNER, 'edit');
    expect(reply).toMatchObject({ type: 'saved', request: 1, section: 'overview' });
    const update = sent.find((entry) => entry.message.type === 'section');
    expect(update).toMatchObject({ except: 'phone', message: { section: 'overview', blocks, actor: { kind: 'person' } } });
    // An agent's edit reaches every open editor.
    sent.length = 0;
    await notebook.runTool(AGENT, 'patch', { path: 'overview', ops: [{ op: 'insert', after: 'k1k1k1k1', type: 'p', text: 'Claude replies' }] });
    expect(sent.find((entry) => entry.message.type === 'section')).toMatchObject({ except: undefined, message: { actor: { kind: 'agent', agent: AGENT } } });
    // After the call the room flushed, and open editors heard about the notebook too.
    expect(sent.some((entry) => entry.message.type === 'repo')).toBe(true);
  });

  it('keeps the words typed before a nap: a save based on a version from before is answered as stale, and changes nothing', async () => {
    const sql = nodeSql();
    const first = room(sql).notebook;
    const engine = await first.open();
    const before = engine.section('overview')!;
    await first.editorMessage(save('overview', before.version, [...before.blocks, { id: 'k1k1k1k1', type: 'p', text: 'Before the nap' }]), 'laptop', OWNER, 'edit');
    await engine.flush();

    // The room naps: its memory goes, the editor's connection stays, and the next message wakes it.
    const woken = room(sql).notebook;
    const stale = await woken.editorMessage(save('overview', before.version, [...before.blocks, { id: 'k1k1k1k1', type: 'p', text: 'Before the nap' }, { id: 'k2k2k2k2', type: 'p', text: 'After' }], 2), 'laptop', OWNER, 'edit');
    expect(stale).toMatchObject({ type: 'saved', request: 2, stale: true });
    expect((await woken.open()).section('overview')!.blocks.map((block) => block.text)).toEqual([before.blocks[0]!.text, 'Before the nap']);
  });

  it('answers editor calls, saves before replying, and shows how the backup stands', async () => {
    const sql = nodeSql();
    const { notebook } = room(sql);
    const call = (method: string, path: string, body = '') =>
      notebook.editorCall({ method, path, query: new URLSearchParams(), body: async () => new TextEncoder().encode(body) }, OWNER, 'full');
    expect(await call('GET', 'repo')).toMatchObject({ status: 200, json: { backup: { state: 'off', text: 'Not backed up: the GitHub App is not set up here.' } } });
    expect(await call('POST', 'details', JSON.stringify({ name: 'Renamed' }))).toMatchObject({ status: 200, json: { commit: { number: 2 } } });
    expect(await call('POST', 'sections', JSON.stringify({ title: 'Plan' }))).toMatchObject({ status: 200, json: { id: 'plan' } });
    // Saved before the reply, not 300 ms later: a room opened on the same database at once has both.
    const woken = await room(sql).notebook.open();
    expect(woken.name).toBe('Renamed');
    expect(woken.sectionIds()).toEqual(['overview', 'plan']);
  });
});

describe('a person and an AI in the room (M5)', () => {
  const save = (section: string, base: string, blocks: Block[], request = 1) => JSON.stringify({ type: 'save', request, section, base, blocks });

  it('hears the typing signal: no reply, nothing to report, and AIs leave the block alone', async () => {
    let reports = 0;
    const notebook = new NotebookHost(new DurableStore(nodeSql(), OWNER), 'inklog-notebook-test', OWNER, undefined, { report: async () => void reports++ });
    const engine = await notebook.open();
    const heading = engine.section('overview')!.blocks[0]!;
    await notebook.reportSoon();
    const before = reports;
    const send: ServerMessage[] = [];
    expect(await notebook.editorMessage(JSON.stringify({ type: 'typing', section: 'overview', blocks: [heading.id] }), 'laptop', OWNER, 'edit', (reply) => send.push(reply))).toBeUndefined();
    expect(send).toEqual([]);
    expect(reports).toBe(before);
    expect(await notebook.runTool(AGENT, 'patch', { path: 'overview', ops: [{ op: 'replace', id: heading.id, base: blockHash(heading), text: 'Renamed' }] })).toMatch(/The Octocat is typing in it now/);
  });

  it("sends a save's reply before anything the room does after it, so the editor knows what its save took in", async () => {
    const order: string[] = [];
    let notebook!: NotebookHost;
    notebook = new NotebookHost(new DurableStore(nodeSql(), OWNER), 'inklog-notebook-test', OWNER, undefined, {
      // What reaches the saving editor: everything but the news of its own save.
      broadcast: (update, except) => {
        const message = update(OWNER);
        if (message.type === 'section' && except !== 'laptop') order.push(`news from ${message.actor.kind}`);
      },
      // While the room reports to the library, an AI's call comes in and changes the section.
      report: async () => {
        order.push('report');
        if (order.length < 3) await notebook.runTool(AGENT, 'patch', { path: 'overview', ops: [{ op: 'insert', after: null, type: 'p', text: 'From Claude.' }] });
      },
    });
    const before = (await notebook.open()).section('overview')!;
    await notebook.editorMessage(save('overview', before.version, [...before.blocks, { id: 'k1k1k1k1', type: 'p', text: 'Typed.' }]), 'laptop', OWNER, 'edit', () => order.push('reply'));
    expect(order.slice(0, 3)).toEqual(['reply', 'report', 'news from agent']);
  });

  it('tells the library how many versions are kept for the person', async () => {
    const notebook = new NotebookHost(new DurableStore(nodeSql(), OWNER), 'inklog-notebook-test', OWNER);
    const engine = await notebook.open();
    const [heading] = engine.section('overview')!.blocks;
    const before = engine.section('overview')!;
    await notebook.runTool(AGENT, 'patch', { path: 'overview', ops: [{ op: 'replace', id: heading!.id, base: blockHash(heading!), text: 'Gym plan' }] });
    // The person's save, sent before the editor heard of Claude's title, changed the same words.
    await notebook.editorMessage(save('overview', before.version, [{ ...heading!, text: 'Gym rollup' }]), 'laptop', OWNER, 'edit');
    expect(engine.section('overview')!.blocks[0]!.text).toBe('Gym rollup');
    expect((await notebook.summary()).kept).toBe(1);
    // Words that another person saved over are told of in the Inbox instead (since 0.13.1).
    const priya = { id: '9001', name: 'Priya Shah', email: 'p@example.com' };
    const both = engine.section('overview')!;
    for (const [person, text] of [[OWNER, 'Gym chain'], [priya, 'Gym network']] as const) await notebook.editorMessage(save('overview', both.version, [{ ...both.blocks[0]!, text }]), 'laptop', person, 'edit');
    expect(engine.conflicts(OWNER)).toHaveLength(2);
    expect((await notebook.summary()).kept).toBe(1);
  });

  it('tells the library who asked for a commit that was answered: a person, or whose AI; and nobody for an organization’s key', async () => {
    const told: [string, ReviewAnswer][] = [];
    const notebook = new NotebookHost(new DurableStore(nodeSql(), OWNER), 'roadmap', OWNER, undefined, { reviewed: async (person, answer) => void told.push([person, answer]) });
    const ravi = { id: '9002', name: 'Ravi Rao', email: 'r@example.com' };
    const priya = { id: '9001', name: 'Priya Shah', email: 'p@example.com' };
    const claude: AgentActor = { kind: 'agent', agent: 'Claude', connection: 'c1aaaaaa', person: priya };
    const bot: AgentActor = { kind: 'agent', agent: 'n8n', connection: 'k1aaaaaa', org: { id: 'o1', name: 'Acme', email: 'o1+acme@quillipi.invalid' } };
    for (const [ai, text] of [[claude, 'Open in Pune.'], [bot, 'Open in Thane.']] as const) {
      await notebook.runTool(ai, 'patch', { path: 'overview', ops: [{ op: 'insert', after: null, type: 'p', text }], commit: text }, { mode: 'review' });
      const { id, version } = (await notebook.open()).info(ravi).waiting![0]!;
      await notebook.editorCall({ method: 'POST', path: 'review', query: new URLSearchParams(), contentType: 'application/json', body: async () => new TextEncoder().encode(JSON.stringify({ id, version, answer: 'approve' })) }, ravi, 'review');
    }
    expect(told).toEqual([
      [ravi.id, { id: expect.any(String), how: 'approved', message: 'Open in Pune.', by: 'Claude (Priya Shah)', asker: priya.id, agent: 'Claude', number: expect.any(Number) }],
      [ravi.id, { id: expect.any(String), how: 'approved', message: 'Open in Thane.', by: 'n8n (Acme)', agent: 'n8n', number: expect.any(Number) }],
    ]);
  });

  it('tells the library of a paragraph held for AIs after an edit war, for Home’s bell', async () => {
    const notebook = new NotebookHost(new DurableStore(nodeSql(), OWNER), 'inklog-notebook-test', OWNER);
    const engine = await notebook.open();
    const claude = { kind: 'agent' as const, agent: AGENT, connection: 'c1aaaaaa', visit: 'vcla1' };
    const gpt = { kind: 'agent' as const, agent: 'ChatGPT', connection: 'c2bbbbbb', visit: 'vgpt1' };
    const title = engine.section('overview')!.blocks[0]!.text;
    const set = (ai: typeof claude, from: string, to: string) => {
      const heading = engine.section('overview')!.blocks[0]!;
      return notebook.runTool(ai, 'patch', { path: 'overview', visit: ai.visit, ops: [{ op: 'replace', id: heading.id, base: blockHash(heading), find: from, with: to }] });
    };
    await set(claude, title, 'Gym plan');
    await set(gpt, 'Gym plan', title);
    expect((await notebook.summary()).holds).toBeUndefined();
    // ChatGPT undid Claude's title; Claude putting it back is the second revert, sent another way than
    // its first call, which would otherwise count as that call sent again.
    const heading = engine.section('overview')!.blocks[0]!;
    await notebook.runTool(claude, 'patch', { path: 'overview', visit: claude.visit, ops: [{ op: 'replace', id: heading.id, base: blockHash(heading), text: 'Gym plan' }] });
    expect((await notebook.summary()).holds).toEqual([{ section: 'overview', title: 'Gym plan', ais: ['ChatGPT', AGENT], until: expect.any(Number) }]);
  });
});

describe('what a room tells the library while someone types (0.12.1)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A room on a clock of the test's, with its reports, the alarms it asked for, and how often it kept who edited what. */
  async function typed() {
    vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const store = new DurableStore(nodeSql(), OWNER);
    const reports: { at: number; summary: NotebookSummary }[] = [];
    const alarms: { asked: number; for: number }[] = [];
    let kept = 0;
    const setMeta = store.setMeta.bind(store);
    store.setMeta = (key, value) => {
      if (key === 'recent-edits') kept++;
      setMeta(key, value);
    };
    let down = false;
    const notebook = new NotebookHost(store, 'inklog-notebook-test', OWNER, undefined, {
      report: async (summary) => {
        if (down) throw new Error('The library is down.');
        reports.push({ at: Date.now(), summary });
      },
      schedule: async (time) => void alarms.push({ asked: Date.now(), for: time }),
    });
    const engine = await notebook.open();
    await notebook.reportSoon();
    let request = 0;
    const type = async (text: string, section = 'overview') => {
      const { version, blocks } = engine.section(section)!;
      const others = blocks.filter((block) => block.id !== 'k1k1k1k1');
      await notebook.editorMessage(JSON.stringify({ type: 'save', request: ++request, section, base: version, blocks: [...others, { id: 'k1k1k1k1', type: 'p', text }] }), 'laptop', OWNER, 'edit');
      await notebook.reportSoon();
    };
    /** Lets time pass, with the room's own timers and what they start. */
    const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
    return { notebook, engine, reports, alarms, type, pass, kept: () => kept, fail: (value: boolean) => (down = value) };
  }

  it('says at once what is new, and then every half a minute that the same person goes on', async () => {
    const { reports, alarms, type, pass, kept } = await typed();
    reports.length = 0;
    await pass(10_000);
    const start = Date.now();
    // Nearly a minute of typing, saved every second.
    for (let second = 0; second < 55; second++) {
      await type(`Typed for ${second} s.`);
      await pass(1000);
    }
    // The change is new; then only its time moves on.
    expect(reports.map((report) => report.at - start)).toEqual([0, TIMES_GAP_MS]);
    expect(kept()).toBe(2);
    // The last time reaches the library too, by the alarm if the room has slept meanwhile.
    expect(alarms.at(-1)!.for).toBe(start + 2 * TIMES_GAP_MS);
    // An alarm asked for in the past would come at once, and ask again, over and over.
    expect(alarms.filter((alarm) => alarm.for <= alarm.asked)).toEqual([]);
  });

  it('says within two seconds that something else changed, such as a commit', async () => {
    const { notebook, engine, reports, type, pass } = await typed();
    await pass(10_000);
    reports.length = 0;
    await type('One.');
    expect(reports).toHaveLength(1);
    await pass(500);
    await engine.commit('Say it');
    await notebook.reportSoon();
    expect(reports).toHaveLength(1);
    await pass(REPORT_GAP_MS);
    expect(reports).toHaveLength(2);
    expect(reports[1]!.summary.uncommitted).toBe(0);
  });

  it('sends a report that failed with the next one', async () => {
    const { reports, type, pass, fail } = await typed();
    await pass(10_000);
    reports.length = 0;
    fail(true);
    await type('One.');
    expect(reports).toEqual([]);
    fail(false);
    await pass(3000);
    await type('Two.');
    expect(reports).toHaveLength(1);
  });

  it('remembers who edited what across a nap, with the time at most half a minute behind', async () => {
    const sql = nodeSql();
    let now = 1_800_000_000_000;
    const open = () => new NotebookHost(new DurableStore(sql, OWNER), 'inklog-notebook-test', OWNER, undefined, { now: () => now });
    const first = open();
    const engine = await first.open();
    const save = (text: string) => engine.save('overview', engine.section('overview')!.version, [engine.section('overview')!.blocks[0]!, { id: 'k1k1k1k1', type: 'p', text }]);
    save('One.');
    const start = now;
    now += 20_000;
    save('Two.');
    expect((await first.summary()).recent[0]!.at).toBe(start + 20_000);
    await engine.flush();
    expect((await open().summary()).recent[0]!.at).toBe(start);
    now += 10_000;
    save('Three.');
    await engine.flush();
    expect((await open().summary()).recent[0]!.at).toBe(start + 30_000);
  });
});
