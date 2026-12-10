/**
 * What an AI may do (0.7.4), as the cloud's door tells the engine for each call: Read and write,
 * Commits wait for you, or Read only (read-only.test.ts). map's you: line names it, and an AI whose
 * commits wait has every change it commits held for the person's review, the folders and order
 * included, each to approve or undo as before.
 */
import { type AgentActor, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CHATGPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };

afterEach(() => {
  vi.useRealTimers();
});

/** A notebook with "plan" (a heading and two lines) and "pricing", committed long ago by Karan. */
async function planned(): Promise<Engine> {
  vi.useFakeTimers({ now: new Date('2026-12-10T10:00:00Z') });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'gym', person: KARAN });
  const engine = await Engine.fromStore(store);
  for (const [title, lines] of [
    ['Plan', ['Open in Mumbai first.', 'Quillipi is fast and cheap for small teams, and every change it keeps has a name on it.']],
    ['Pricing', ['Price: 999 a month.']],
  ] as const) {
    const id = await engine.createSection(title);
    const section = engine.section(id)!;
    engine.save(id, section.version, [...section.blocks, ...lines.map((text, index) => ({ id: `${id.slice(0, 4)}000${index}`.padEnd(8, 'x'), type: 'p' as const, text }))]);
  }
  vi.advanceTimersByTime(60_000);
  await engine.commit('Start');
  vi.advanceTimersByTime(10 * 60_000);
  return engine;
}

async function chat(engine: Engine, ai: AgentActor, mode?: 'edit' | 'review' | 'read'): Promise<{ visit: string; map: string }> {
  const map = await runTool(engine, ai, 'map', {}, mode ? { mode } : {});
  return { visit: /visit (v[0-9a-z]{4})/.exec(map)![1]!, map };
}

function edit(engine: Engine, ai: AgentActor, visit: string, start: string, text: string, mode?: 'edit' | 'review'): Promise<string> {
  const block = engine.section('plan')!.blocks.find((candidate) => candidate.text.startsWith(start))!;
  return runTool(engine, ai, 'patch', { path: 'plan', visit, ops: [{ op: 'replace', id: block.id, base: blockHash(block), text }] }, mode ? { mode } : {});
}

describe('map’s you: line', () => {
  it('names what the AI may do when the host says, and nothing on the laptop', async () => {
    const engine = await planned();
    expect((await chat(engine, CLAUDE, 'edit')).map).toMatch(/^you: Claude via claude\.ai · visit v\w{4} · read and write \(pass visit/m);
    expect((await chat(engine, CHATGPT, 'review')).map).toMatch(/^you: ChatGPT · visit v\w{4} · read and write, commits wait for Karan's review \(pass visit/m);
    const { visit } = await chat(engine, CHATGPT);
    expect(await runTool(engine, CHATGPT, 'map', { visit }, { mode: 'read' })).toMatch(new RegExp(`^you: ChatGPT · visit ${visit} · read only$`, 'm'));
    expect(await runTool(engine, CHATGPT, 'map', { visit })).toMatch(new RegExp(`^you: ChatGPT · visit ${visit}$`, 'm'));
  });
});

describe('an AI whose commits wait for you', () => {
  it('edits as any AI does, and every commit it makes is held for Karan’s review, with the reason', async () => {
    const engine = await planned();
    const { visit } = await chat(engine, CHATGPT, 'review');
    expect(await edit(engine, CHATGPT, visit, 'Open', 'Open in Pune first.', 'review')).toMatch(/^✓ edited /);
    const reply = await runTool(engine, CHATGPT, 'commit', { message: 'Pune first', visit }, { mode: 'review' });
    expect(reply.split('\n')[0]).toBe("⏸ held the changes to plan for Karan to review: every commit of yours here waits for Karan's review");
    expect(engine.commitList()).toHaveLength(2);
    expect(engine.info().held).toEqual([expect.objectContaining({ section: 'plan', reasons: ['is set to Commits wait for you'], message: 'Pune first', agent: 'ChatGPT' })]);
    // A second commit with nothing new commits nothing, and says what waits.
    expect(await runTool(engine, CHATGPT, 'commit', { message: 'Again', visit }, { mode: 'review' })).toContain('1 change you worked on waits for Karan\'s review');
    // Approving commits it as ChatGPT's, with its message.
    expect(await engine.approveHeld(0)).toMatchObject({ number: 3, message: 'Pune first', agent: 'ChatGPT' });
    expect(engine.info().held).toEqual([]);
  });

  it('adds the risky reasons after its mode, and leaves other AIs’ commits alone', async () => {
    const engine = await planned();
    const gpt = await chat(engine, CHATGPT, 'review');
    const claude = await chat(engine, CLAUDE, 'edit');
    await edit(engine, CHATGPT, gpt.visit, 'Quillipi', 'Quillipi is fast.', 'review');
    await edit(engine, CLAUDE, claude.visit, 'Open', 'Open in Pune first.', 'edit');
    const held = await runTool(engine, CHATGPT, 'commit', { message: 'Shorter', visit: gpt.visit }, { mode: 'review' });
    expect(held.split('\n')[0]).toMatch(/^⏸ held the changes to plan for Karan to review: every commit of yours here waits for Karan's review, and it cuts \^\w+ from 18 to 3 words$/);
    expect(engine.info().held[0]!.reasons).toEqual(['is set to Commits wait for you', expect.stringMatching(/^cuts \^\w+ from 18 to 3 words$/)]);
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Pune', visit: claude.visit }, { mode: 'edit' })).toMatch(/^✓ committed #3: Pune$/m);
  });

  it('has its folders and order held too: approving commits them, undoing puts them back and tells it', async () => {
    const engine = await planned();
    const { visit } = await chat(engine, CHATGPT, 'review');
    await runTool(engine, CHATGPT, 'organize', { visit, ops: [{ op: 'folder', name: 'Money' }, { op: 'move', id: 'pricing', in: 'money' }] }, { mode: 'review' });
    const reply = await runTool(engine, CHATGPT, 'commit', { message: 'Pricing in Money', visit }, { mode: 'review' });
    expect(reply.split('\n')[0]).toBe("⏸ held the changes to the folders and order for Karan to review: every commit of yours here waits for Karan's review");
    expect(engine.info().held).toEqual([expect.objectContaining({ section: '', message: 'Pricing in Money' })]);
    expect(engine.info().sections.find((section) => section.id === 'pricing')?.folder).toBe('money');

    await engine.rejectHeld(0);
    expect(engine.info().held).toEqual([]);
    expect(engine.info().sections.find((section) => section.id === 'pricing')?.folder ?? '').toBe('');
    expect(engine.info().tree.every((item) => typeof item === 'string')).toBe(true);
    expect(await runTool(engine, CHATGPT, 'search', { query: 'zzzz', visit })).toContain('Karan rejected your changes held for review in the folders and order.');

    // Undoing took the new folder away too. The very same call within 5 minutes would be answered as a retry, so this one names another.
    await runTool(engine, CHATGPT, 'organize', { visit, ops: [{ op: 'folder', name: 'Prices' }, { op: 'move', id: 'pricing', in: 'prices' }] }, { mode: 'review' });
    await runTool(engine, CHATGPT, 'commit', { message: 'Pricing in Money', visit }, { mode: 'review' });
    expect(await engine.approveHeld(0)).toMatchObject({ number: 3, message: 'Pricing in Money', agent: 'ChatGPT' });
    expect(engine.pending()).toEqual([]);
    expect(engine.info().sections.find((section) => section.id === 'pricing')?.folder).toBe('prices');
  });
});
