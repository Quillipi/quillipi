/**
 * Organization keys (T4b of Design: Teams, 0.11.2): an AI can work for an organization rather than a
 * person, as a key its Owners and Admins made for a bot does. Its work goes as "n8n (Acme)" to
 * everyone and "Acme's n8n" to other AIs; its commits are authored by the organization, which a
 * person committing its changes credits as a co-author; with no person of its own, its held commits
 * and its undo wait for someone who can review; and its own lines say it works for the organization.
 */
import { type AgentActor, type Block, type Person, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN: Person = { id: '583231', login: 'karan', name: 'Karan', email: '583231+karan@users.noreply.github.com' };
const PRIYA: Person = { id: '1234', login: 'priya', name: 'Priya', email: '1234+priya@users.noreply.github.com' };
const ACME = { id: 'o7k2m9p4', name: 'Acme', email: 'o7k2m9p4+acme@quillipi.example.workers.dev' };
/** Acme's own key for n8n, and Priya's ChatGPT. */
const N8N: AgentActor = { kind: 'agent', agent: 'n8n', connection: 'k1nnnnnn', org: ACME, visit: 'vbot1' };
const PRIYAS_GPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb', person: PRIYA, visit: 'vgpt1' };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** An organization's notebook, in a room whose own person is Karan, the Quillipi's owner: "plan", three lines committed. */
async function room() {
  vi.useFakeTimers({ now: new Date('2026-12-19T10:00:00Z') });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'acme-roadmap', person: KARAN });
  const engine = await Engine.fromStore(store, 'acme-roadmap', { owner: KARAN });
  await engine.createSection('Plan');
  const section = engine.section('plan')!;
  const lines = ['Open in Mumbai first.', 'Quillipi is fast.', 'Hire two trainers.'];
  engine.save('plan', section.version, [...section.blocks, ...lines.map((text, index): Block => ({ id: `plan000${index}`, type: 'p', text }))]);
  await engine.commit('Start');
  vi.advanceTimersByTime(10 * 60_000);
  return { engine, store };
}

/** An AI's edit of one line, in its chat. */
function edit(engine: Engine, ai: AgentActor, id: string, text: string) {
  const block = engine.section('plan')!.blocks.find((candidate) => candidate.id === id)!;
  return runTool(engine, ai, 'patch', { path: 'plan', ops: [{ op: 'replace', id, base: blockHash(block), text }], visit: ai.visit }, {});
}

describe('an AI that works for an organization', () => {
  it('goes as "n8n (Acme)" to every person, never as anyone’s own, and as "Acme’s n8n" to other AIs', async () => {
    const { engine } = await room();
    await edit(engine, N8N, 'plan0000', 'Open in Pune first.');
    const acme = { id: `org:${ACME.id}`, name: 'Acme' };
    for (const viewer of [KARAN, PRIYA]) expect(engine.pending(viewer).flatMap((change) => change.makers)).toEqual([{ kind: 'agent', name: 'n8n (Acme)', of: acme }]);
    expect(engine.info(PRIYA).agents).toEqual(['n8n (Acme)']);
    expect(engine.lastAgent()).toMatchObject({ agent: 'n8n', of: acme });
    // It is nobody's AI, so nobody undoes its changes as their own.
    expect(engine.aiIsTheirs('n8n (Acme)', KARAN, acme.id)).toBe(false);
    expect(engine.aiIsTheirs('n8n (Acme)', PRIYA, acme.id)).toBe(false);
    await runTool(engine, PRIYAS_GPT, 'read', { path: ['plan'], visit: 'vgpt1' });
    expect(engine.hereNow(PRIYAS_GPT)).toBe("here now: Acme's n8n in plan (just now)");
    expect(engine.uncommittedLine('plan', PRIYAS_GPT)).toBe("uncommitted: ^plan0000 edited by Acme's n8n just now");
    // Two chats of it are one AI of Acme's, as two chats of a person's app are theirs.
    await runTool(engine, { ...N8N, visit: 'vbot2' }, 'read', { path: ['plan'], visit: 'vbot2' });
    expect(engine.hereNow({ ...N8N, visit: 'vbot2' })).toBe("here now: your other chat vbot1 in plan (just now) · Priya's ChatGPT in plan (just now)");
  });

  it('says in its you: line that it works for the organization, and that its commits wait for anyone who can review them', async () => {
    const { engine } = await room();
    const map = await runTool(engine, N8N, 'map', { visit: 'vbot1' }, { mode: 'review', address: 'acme/roadmap', org: 'Acme' });
    expect(map).toContain('you: n8n for Acme · visit vbot1 · read and write, commits wait for review by someone who can review them');
    await expect(runTool(engine, N8N, 'patch', { path: 'plan', ops: [], visit: 'vbot1' }, { mode: 'read' })).rejects.toThrow(
      'You may only read here, so you can’t use patch. Acme’s Owners and Admins change what it may do, in its Settings → AIs.',
    );
  });

  it('commits as the organization, its Git author, naming the key in its trailers', async () => {
    const { engine, store } = await room();
    const commit = vi.spyOn(store, 'commit');
    await edit(engine, N8N, 'plan0000', 'Open in Pune first.');
    const reply = await runTool(engine, N8N, 'commit', { message: 'Pune', visit: 'vbot1' }, {});
    expect(reply).toMatch(/✓ committed #3: Pune/);
    expect(commit.mock.calls.at(-1)![2]).toEqual({ name: 'Acme', email: ACME.email });
    expect(engine.info().commits[0]).toMatchObject({ author: 'Acme', agent: 'n8n' });
    expect(commit.mock.calls.at(-1)![1]).toBe('Pune\n\nInkLog-Agent: n8n');
  });

  it('is credited as a co-author when a person commits its changes, which needs Can review', async () => {
    const { engine, store } = await room();
    const commit = vi.spyOn(store, 'commit');
    await edit(engine, N8N, 'plan0000', 'Open in Pune first.');
    vi.advanceTimersByTime(3 * 60_000);
    // Someone who can't review can't take it; Karan, who can, ticks it in.
    const change = engine.pending(PRIYA, false)[0]!;
    expect(change.others).toBe(true);
    expect(() => engine.setIncluded(change.section, change.key, true, PRIYA, false)).toThrow('Only people who can review this notebook commit other people’s changes.');
    engine.setIncluded(change.section, change.key, true, KARAN, true);
    await engine.commit('Pune, from n8n', [`${change.section} ${change.key}`], KARAN, true);
    expect(commit.mock.calls.at(-1)![1]).toBe(`Pune, from n8n\n\nInkLog-Co-Agent: n8n\nCo-authored-by: Acme <${ACME.email}>`);
    expect(commit.mock.calls.at(-1)![2]).toEqual({ name: 'Karan', email: KARAN.email });
  });

  it('has its commits wait for someone who can review them, who approves them as the organization’s', async () => {
    const { engine, store } = await room();
    const commit = vi.spyOn(store, 'commit');
    await edit(engine, N8N, 'plan0000', 'Open in Pune first.');
    const own = await runTool(engine, N8N, 'commit', { message: 'Pune', visit: 'vbot1' }, { mode: 'review' });
    expect(own).toContain('⏸ held the changes to plan for review: every commit of yours here waits for someone in Acme who can review it');
    expect(engine.uncommittedLine('plan', N8N)).toContain('waits for review');
    // Nobody's own to approve with Can edit alone.
    const { id } = engine.info(KARAN).waiting![0]!;
    expect(engine.isTheirsWaiting(id, PRIYA)).toBe(false);
    expect(engine.isTheirsWaiting(id, KARAN)).toBe(false);
    await engine.approve(id, 1, KARAN);
    expect(commit.mock.calls.at(-1)![2]).toEqual({ name: 'Acme', email: ACME.email });

    // Under the organization's rule, it waits for someone who can review it, never a person of its own.
    await edit(engine, N8N, 'plan0001', 'Quillipi is quick.');
    const ruled = await runTool(engine, N8N, 'commit', { message: 'Quick', visit: 'vbot1' }, { mode: 'review', limits: ['org'], org: 'Acme', address: 'acme/roadmap' });
    expect(ruled).toContain('⏸ held the changes to plan for review: every AI commit here waits under Acme’s rule for AIs, until someone who can review it approves');
  });

  it('is undone by someone who can review, picked out by the organization', async () => {
    const { engine } = await room();
    await edit(engine, N8N, 'plan0000', 'Open in Pune first.');
    await edit(engine, PRIYAS_GPT, 'plan0001', 'Quillipi is quick.');
    expect(engine.undoAiPlan('n8n (Acme)', KARAN, `org:${ACME.id}`).lines.map((line) => line.block)).toEqual(['plan0000']);
    await engine.undoAi('n8n (Acme)', KARAN, `org:${ACME.id}`);
    expect(engine.section('plan')!.blocks.map((block) => block.text)).toEqual(['Plan', 'Open in Mumbai first.', 'Quillipi is quick.', 'Hire two trainers.']);
  });

  it('gets the organization’s instructions and the notebook’s own, with no person’s part', async () => {
    const { engine } = await room();
    await engine.setInstructions('Every item needs an owner and a date.');
    const map = await runTool(engine, N8N, 'map', { visit: 'vbot1' }, { sharedInstructions: { address: 'acme/roadmap', org: { name: 'Acme', text: 'Write in British English.' } } });
    expect(map.startsWith('Instructions for acme/roadmap. Follow them in everything you do here; where they differ, the later ones win.')).toBe(true);
    expect(map).toContain('From Acme, for every notebook in it (set by its Owners and Admins):\nWrite in British English.');
    expect(map).not.toContain('whom you work for');
  });
});
