/**
 * What a person may do in a notebook at their level (0.10.0, T3a of Design: Teams), as the cloud's
 * room answers the editor: Can view reads; Can edit writes and commits their own work and their own
 * AIs'; Can review also takes, approves and undoes other people's work; Full access also changes the
 * notebook's settings and AI instructions. A laptop gives no level, and its one person may do it all.
 */
import { type AgentActor, type Block, LEVELS, type Level, type Person, type ServerMessage, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { EditorApi } from '../src/editor-api.js';
import { Engine, UserError } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN: Person = { id: '583231', login: 'karan', name: 'Karan', email: '583231+karan@users.noreply.github.com' };
const PRIYA: Person = { id: '1234', login: 'priya', name: 'Priya', email: '1234+priya@users.noreply.github.com' };
const RAVI: Person = { id: '5678', login: 'ravi', name: 'Ravi', email: '5678+ravi@users.noreply.github.com' };
const PRIYAS_GPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb', person: PRIYA };
const RAVIS_CODEX: AgentActor = { kind: 'agent', agent: 'Codex', connection: 'c3cccccc', person: RAVI };

afterEach(() => {
  vi.useRealTimers();
});

/** Karan's notebook with "plan", three lines committed long ago, answered as a cloud room answers. */
async function room() {
  vi.useFakeTimers({ now: new Date('2026-12-14T10:00:00Z') });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'roadmap', person: KARAN });
  const engine = await Engine.fromStore(store, 'roadmap', { owner: KARAN });
  await engine.createSection('Plan');
  const section = engine.section('plan')!;
  const lines = ['Open in Mumbai first.', 'Quillipi is fast.', 'Hire two trainers.'];
  engine.save('plan', section.version, [...section.blocks, ...lines.map((text, index): Block => ({ id: `plan000${index}`, type: 'p', text }))]);
  await engine.commit('Start');
  vi.advanceTimersByTime(10 * 60_000);
  return { engine, api: new EditorApi<string>(engine) };
}

/** One call, as the room makes it for `by` at `level`. */
function ask(api: EditorApi<string>, by: Person, level: Level | undefined, method: string, address: string, body: unknown = {}) {
  const [path, query = ''] = address.split('?');
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  return api.call({ method, path: path!, query: new URLSearchParams(query), contentType: 'application/json', body: async () => bytes }, by, level);
}

/** A person's save of one line, as their editor sends it. */
function write(engine: Engine, id: string, text: string, by: Person) {
  const section = engine.section('plan')!;
  return engine.save('plan', section.version, section.blocks.map((block) => (block.id === id ? { ...block, text } : block)), [], by);
}

/** An AI's edit of one line. */
function edit(engine: Engine, ai: AgentActor, id: string, text: string, mode?: 'review') {
  const block = engine.section('plan')!.blocks.find((candidate) => candidate.id === id)!;
  return runTool(engine, ai, 'patch', { path: 'plan', ops: [{ op: 'replace', id, base: blockHash(block), text }] }, mode ? { mode } : {});
}

const DENIED = { status: 403, json: expect.objectContaining({ denied: true }) };

describe('what each level may call', () => {
  /** Every call that changes something, each with what it needs. */
  const CALLS: [string, string, unknown, 'write' | 'manage'][] = [
    ['POST', 'sections', { title: 'Notes' }, 'write'],
    ['POST', 'organize', { ops: [{ op: 'folder', name: 'Money' }] }, 'write'],
    ['POST', 'delete', { section: 'plan' }, 'write'],
    ['POST', 'commit', { message: 'Nothing' }, 'write'],
    ['POST', 'include', { section: 'plan', key: 'plan0000', included: false }, 'write'],
    ['POST', 'undo', { commit: '#2' }, 'write'],
    ['POST', 'details', { name: 'Road map' }, 'manage'],
    ['POST', 'instructions', { text: 'Write simply.' }, 'manage'],
  ];

  it('lets everyone who can see a notebook read it, and says their level in its info', async () => {
    for (const level of LEVELS) {
      const { api } = await room();
      expect(await ask(api, PRIYA, level, 'GET', 'repo')).toMatchObject({ status: 200, json: { level, person: PRIYA } });
      expect(await ask(api, PRIYA, level, 'GET', 'section?id=plan')).toMatchObject({ status: 200 });
      expect(await ask(api, PRIYA, level, 'GET', 'overview')).toMatchObject({ status: 200 });
      expect(await ask(api, PRIYA, level, 'POST', 'visit')).toMatchObject({ status: 200 });
      expect(await ask(api, PRIYA, level, 'GET', 'instructions')).toMatchObject({ status: 200 });
    }
  });

  it('refuses each call above the level, saying why, and changes nothing', async () => {
    for (const level of LEVELS) {
      for (const [method, path, body, needs] of CALLS) {
        const { api, engine } = await room();
        const before = JSON.stringify(engine.info(KARAN));
        const reply = await ask(api, PRIYA, level, method, path, body);
        const allowed = needs === 'write' ? level !== 'view' : level === 'full';
        if (allowed) {
          expect(reply.status, `${level} ${path}`).not.toBe(403);
        } else {
          expect(reply, `${level} ${path}`).toEqual(DENIED);
          expect(JSON.stringify(engine.info(KARAN)), `${level} ${path}`).toBe(before);
        }
      }
    }
  });

  it('says why in the refusal', async () => {
    const { api } = await room();
    expect(await ask(api, PRIYA, 'view', 'POST', 'sections', { title: 'Notes' })).toEqual({ status: 403, json: { error: 'You can view this notebook only, so you can’t change it.', denied: true } });
    expect(await ask(api, PRIYA, 'review', 'POST', 'details', { name: 'x' })).toEqual({ status: 403, json: { error: 'Only people with Full access change this notebook’s settings and who can see it.', denied: true } });
  });

  it('gives a laptop, which has no levels, everything as before', async () => {
    const { api } = await room();
    expect(await ask(api, KARAN, undefined, 'POST', 'details', { name: 'Road map' })).toMatchObject({ status: 200 });
    expect((await ask(api, KARAN, undefined, 'GET', 'repo')).json).not.toHaveProperty('level');
  });
});

describe('a live connection at each level', () => {
  it('refuses a viewer’s save with denied, and their typing holds nothing from AIs', async () => {
    const { api, engine } = await room();
    const section = engine.section('plan')!;
    const save = JSON.stringify({ type: 'save', request: 7, section: 'plan', base: section.version, blocks: section.blocks.map((block) => (block.id === 'plan0000' ? { ...block, text: 'Pune.' } : block)) });
    expect(api.receive(save, 'tab', PRIYA, 'view')).toEqual({ type: 'error', request: 7, error: 'You can view this notebook only, so you can’t change it.', denied: true } satisfies ServerMessage);
    expect(engine.section('plan')!.blocks[1]!.text).toBe('Open in Mumbai first.');
    api.receive(JSON.stringify({ type: 'typing', section: 'plan', blocks: ['plan0000'] }), 'tab', PRIYA, 'view');
    expect(await edit(engine, PRIYAS_GPT, 'plan0000', 'Open in Delhi first.')).toMatch(/^✓/);
    expect(api.receive(save, 'tab', PRIYA, 'edit')).toMatchObject({ type: 'saved', request: 7 });
  });

  it('gives each editor its own level with the notebook’s news', async () => {
    const { api, engine } = await room();
    const heard: ServerMessage[] = [];
    api.listen((update) => heard.push(update(RAVI, 'view')));
    await engine.createSection('Notes');
    await vi.advanceTimersByTimeAsync(300);
    expect(heard.find((message) => message.type === 'repo')).toMatchObject({ type: 'repo', info: { level: 'view', person: RAVI } });
  });
});

describe('other people’s work needs Can review', () => {
  it('lets someone who can edit tick only what they had a hand in, and commit only that', async () => {
    const { api, engine } = await room();
    write(engine, 'plan0000', 'Open in Pune first.', PRIYA);
    write(engine, 'plan0001', 'Quillipi is quick.', RAVI);
    // Both wrote in the third line: a change Priya co-wrote is hers to tick.
    write(engine, 'plan0002', 'Hire one trainer.', RAVI);
    write(engine, 'plan0002', 'Hire one great trainer.', PRIYA);
    const info = (await ask(api, PRIYA, 'edit', 'GET', 'repo')).json as { pending: { key: string; included: boolean; others?: true }[] };
    expect(info.pending.map(({ key, included, others }) => [key, included, others ?? false])).toEqual([
      ['plan0000', true, false],
      ['plan0001', false, true],
      ['plan0002', false, false],
    ]);
    expect(await ask(api, PRIYA, 'edit', 'POST', 'include', { section: 'plan', key: 'plan0001', included: true })).toEqual(DENIED);
    expect(await ask(api, PRIYA, 'edit', 'POST', 'include', { section: 'plan', key: 'plan0002', included: true })).toEqual({ status: 200, json: { ok: true } });
    const committed = await ask(api, PRIYA, 'edit', 'POST', 'commit', { message: 'Pune, and one trainer', keys: ['plan plan0000', 'plan plan0001', 'plan plan0002'] });
    // Ravi co-wrote the third line, so he is its co-author (T1).
    expect(committed).toMatchObject({ status: 200, json: { commit: { message: 'Pune, and one trainer', coAuthors: ['Ravi'] } } });
    // Ravi's own line stays uncommitted, for him or someone who can review.
    expect(engine.pending(KARAN).map((change) => change.key)).toEqual(['plan0001']);
  });

  it('lets someone who can review take anyone’s changes', async () => {
    const { api, engine } = await room();
    write(engine, 'plan0001', 'Quillipi is quick.', RAVI);
    expect(await ask(api, PRIYA, 'review', 'POST', 'include', { section: 'plan', key: 'plan0001', included: true })).toEqual({ status: 200, json: { ok: true } });
    expect(await ask(api, PRIYA, 'review', 'POST', 'commit', { message: 'Quick', keys: ['plan plan0001'] })).toMatchObject({ json: { commit: { coAuthors: ['Ravi'] } } });
  });

  it('leaves out what someone ticked while they could review, once they can only edit', async () => {
    const { api, engine } = await room();
    write(engine, 'plan0001', 'Quillipi is quick.', RAVI);
    expect(await ask(api, PRIYA, 'review', 'POST', 'include', { section: 'plan', key: 'plan0001', included: true })).toMatchObject({ status: 200 });
    expect(await ask(api, PRIYA, 'edit', 'POST', 'commit', { message: 'Quick', keys: ['plan plan0001'] })).toEqual({ status: 200, json: { commit: null } });
    expect(engine.pending(KARAN).map((change) => change.key)).toEqual(['plan0001']);
  });

  it('lets a person approve or send back their own AI’s waiting commit with Can edit, and someone else’s only with Can review', async () => {
    const { api, engine } = await room();
    await edit(engine, PRIYAS_GPT, 'plan0000', 'Open in Pune first.');
    await runTool(engine, PRIYAS_GPT, 'commit', { message: 'Pune first' }, { mode: 'review' });
    const first = (viewer: Person) => engine.info(viewer).waiting![0]!;
    expect(first(PRIYA).yours).toBe(true);
    expect(first(RAVI).yours).toBeUndefined();
    const { id, version } = first(KARAN);
    expect(await ask(api, RAVI, 'edit', 'POST', 'review', { id, version, answer: 'approve' })).toEqual(DENIED);
    expect(engine.info(KARAN).waiting).toHaveLength(1);
    expect(await ask(api, PRIYA, 'edit', 'POST', 'review', { id, version, answer: 'approve' })).toMatchObject({ status: 200, json: { commit: { message: 'Pune first' } } });

    await edit(engine, PRIYAS_GPT, 'plan0001', 'Quillipi is quick.');
    await runTool(engine, PRIYAS_GPT, 'commit', { message: 'Quick' }, { mode: 'review' });
    expect(await ask(api, RAVI, 'review', 'POST', 'review', { id: first(KARAN).id, version: 1, answer: 'send-back' })).toEqual({ status: 200, json: { kept: 0 } });
    expect(engine.info(KARAN).waiting).toEqual([]);
  });

  it('lets a person undo their own and their own AIs’ uncommitted work with Can edit, and others’ only with Can review', async () => {
    const { api, engine } = await room();
    write(engine, 'plan0000', 'Open in Pune first.', PRIYA);
    write(engine, 'plan0001', 'Quillipi is quick.', RAVI);
    await edit(engine, RAVIS_CODEX, 'plan0002', 'Hire one trainer.');
    // The app hears which AIs' work they may undo without Can review; anyone who can review may undo any.
    expect(engine.info(RAVI, false).yourAis).toEqual(['Codex']);
    expect(engine.info(PRIYA, false).yourAis).toEqual([]);
    expect(engine.info(PRIYA, true).yourAis).toBeUndefined();
    expect(await ask(api, PRIYA, 'edit', 'POST', 'undo-ai', { person: RAVI.id })).toEqual(DENIED);
    expect(await ask(api, PRIYA, 'edit', 'POST', 'undo-ai', { name: 'Codex' })).toEqual(DENIED);
    expect(await ask(api, RAVI, 'edit', 'POST', 'undo-ai', { name: 'Codex' })).toMatchObject({ status: 200 });
    expect(await ask(api, PRIYA, 'edit', 'POST', 'undo-ai', { person: PRIYA.id })).toMatchObject({ status: 200 });
    expect(await ask(api, PRIYA, 'review', 'POST', 'undo-ai', { person: RAVI.id })).toMatchObject({ status: 200 });
    expect(engine.pending(KARAN)).toEqual([]);
  });

  it('names two people’s AIs of one name apart, so each undoes only their own with Can edit (since 0.11.0)', async () => {
    const { api, engine } = await room();
    const ravisGpt: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c4dddddd', person: RAVI };
    await edit(engine, PRIYAS_GPT, 'plan0000', 'Open in Pune first.');
    await edit(engine, ravisGpt, 'plan0001', 'Quillipi is quick.');
    // Priya reads her own ChatGPT by its name alone and Ravi's with his; T3a had to refuse both.
    expect(engine.aiIsTheirs('ChatGPT', PRIYA)).toBe(true);
    expect(engine.aiIsTheirs('ChatGPT (Ravi)', PRIYA)).toBe(false);
    expect(engine.info(PRIYA, false).yourAis).toEqual(['ChatGPT']);
    expect(engine.info(RAVI, false).yourAis).toEqual(['ChatGPT']);
    expect(await ask(api, PRIYA, 'edit', 'POST', 'undo-ai', { name: 'ChatGPT (Ravi)' })).toEqual(DENIED);
    expect(await ask(api, PRIYA, 'edit', 'POST', 'undo-ai', { name: 'ChatGPT', of: RAVI.id })).toEqual(DENIED);
    expect(await ask(api, PRIYA, 'edit', 'POST', 'undo-ai', { name: 'ChatGPT' })).toMatchObject({ status: 200 });
    // Only Priya's came out; Ravi's stays, and a reviewer reaches it by its name as they read it.
    expect(engine.section('plan')!.blocks.map((block) => block.text)).toContain('Quillipi is quick.');
    expect(engine.section('plan')!.blocks.map((block) => block.text)).not.toContain('Open in Pune first.');
    expect(await ask(api, KARAN, 'review', 'POST', 'undo-ai', { name: 'ChatGPT (Ravi)', of: RAVI.id })).toMatchObject({ status: 200 });
    expect(engine.pending(KARAN)).toEqual([]);
    expect(engine.aiIsTheirs('Nobody', PRIYA)).toBe(false);
  });

  it('keeps the engine’s own guard for ticking others’ work, whoever calls it', async () => {
    const { engine } = await room();
    write(engine, 'plan0001', 'Quillipi is quick.', RAVI);
    expect(() => engine.setIncluded('plan', 'plan0001', true, PRIYA, false)).toThrow(UserError);
    expect(() => engine.setIncluded('plan', 'plan0001', false, PRIYA, false)).not.toThrow();
  });
});

describe('an AI whose person can only view', () => {
  it('only reads, and hears why, from what its host says limits it', async () => {
    const { engine } = await room();
    const context = { mode: 'read' as const, limits: ['person' as const], address: 'roadmap' };
    const refused = runTool(engine, PRIYAS_GPT, 'patch', { path: 'plan', ops: [] }, context);
    await expect(refused).rejects.toThrow('Priya can only view roadmap, so you may only read it, and can’t use patch. Someone with Full access to it can change that, in its Share.');
    const map = await runTool(engine, PRIYAS_GPT, 'map', {}, context);
    expect(map).toMatch(/you: ChatGPT for Priya · visit v\w{4} · read only, since Priya can only view roadmap \(pass visit/);
  });
});
