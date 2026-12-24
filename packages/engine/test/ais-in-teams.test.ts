/**
 * AIs in teams (T4a of Design: Teams, 0.11.0). Every AI is named with its person for anyone but that
 * person: "ChatGPT (Priya)" in the app, "Priya's ChatGPT" to other AIs, so two people's AIs are never
 * taken for one; an AI's own lines say whom it works for and why it may do less there; a rule's held
 * commits wait under that rule, for the AI's own person; and the instructions come in layers, each
 * signed.
 */
import { type AgentActor, type Block, INSTRUCTIONS_END, type Person, blockHash } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN: Person = { id: '583231', login: 'karan', name: 'Karan', email: '583231+karan@users.noreply.github.com' };
const PRIYA: Person = { id: '1234', login: 'priya', name: 'Priya', email: '1234+priya@users.noreply.github.com' };
/** Karan's Claude, Priya's ChatGPT, and a Claude of Priya's too: two people's AIs of one name. */
const KARANS_CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa', person: KARAN, visit: 'vkar1' };
const PRIYAS_GPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb', person: PRIYA, visit: 'vgpt1' };
const PRIYAS_CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c3cccccc', person: PRIYA, visit: 'vpri1' };

afterEach(() => {
  vi.useRealTimers();
});

/** A notebook of an organization's, in a room whose own person is Karan, the Quillipi's owner: "plan", three lines committed. */
async function room() {
  vi.useFakeTimers({ now: new Date('2026-12-18T10:00:00Z') });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'acme-roadmap', person: KARAN });
  const engine = await Engine.fromStore(store, 'acme-roadmap', { owner: KARAN });
  await engine.createSection('Plan');
  const section = engine.section('plan')!;
  const lines = ['Open in Mumbai first.', 'Quillipi is fast.', 'Hire two trainers.'];
  engine.save('plan', section.version, [...section.blocks, ...lines.map((text, index): Block => ({ id: `plan000${index}`, type: 'p', text }))]);
  await engine.commit('Start');
  vi.advanceTimersByTime(10 * 60_000);
  return engine;
}

/** An AI's edit of one line, in its chat. */
function edit(engine: Engine, ai: AgentActor, id: string, text: string) {
  const block = engine.section('plan')!.blocks.find((candidate) => candidate.id === id)!;
  return runTool(engine, ai, 'patch', { path: 'plan', ops: [{ op: 'replace', id, base: blockHash(block), text }], visit: ai.visit }, {});
}

describe('AIs named with their person, for the app', () => {
  it('names someone else’s AI with its person, and your own alone, in every change and kept version', async () => {
    const engine = await room();
    await edit(engine, PRIYAS_GPT, 'plan0000', 'Open in Pune first.');
    await edit(engine, KARANS_CLAUDE, 'plan0001', 'Quillipi is quick.');
    const makers = (viewer: Person) => engine.pending(viewer).flatMap((change) => change.makers);
    expect(makers(KARAN)).toEqual([
      { kind: 'agent', name: 'ChatGPT (Priya)', of: { id: PRIYA.id, name: 'Priya' } },
      { kind: 'agent', name: 'Claude via claude.ai', of: { id: KARAN.id, name: 'Karan' } },
    ]);
    expect(makers(PRIYA).map((maker) => maker.name)).toEqual(['ChatGPT', 'Claude via claude.ai (Karan)']);
    // Who used the tools lately, as each reads it.
    expect(engine.info(KARAN).agents.sort()).toEqual(['ChatGPT (Priya)', 'Claude via claude.ai']);
    expect(engine.info(PRIYA).agents.sort()).toEqual(['ChatGPT', 'Claude via claude.ai (Karan)']);
  });

  it('tells two people’s Claudes apart everywhere, and undoes only the one named', async () => {
    const engine = await room();
    await edit(engine, KARANS_CLAUDE, 'plan0000', 'Open in Pune first.');
    await edit(engine, PRIYAS_CLAUDE, 'plan0001', 'Quillipi is quick.');
    expect(engine.info(KARAN).pending.map((change) => change.makers.at(-1)!.name)).toEqual(['Claude via claude.ai', 'Claude via claude.ai (Priya)']);
    expect(engine.undoAiPlan('Claude via claude.ai (Priya)', KARAN, PRIYA.id).lines.map((line) => line.block)).toEqual(['plan0001']);
    await engine.undoAi('Claude via claude.ai', KARAN);
    expect(engine.section('plan')!.blocks.map((block) => block.text)).toEqual(['Plan', 'Open in Mumbai first.', 'Quillipi is quick.', 'Hire two trainers.']);
  });

  it('holds a review for the AI’s own person, and names it for anyone else', async () => {
    const engine = await room();
    await edit(engine, PRIYAS_GPT, 'plan0000', 'Open in Pune first.');
    const reply = await runTool(engine, PRIYAS_GPT, 'commit', { message: 'Pune', visit: 'vgpt1' }, { mode: 'review' });
    // Priya reviews her own AI's commits, not the Quillipi's owner (since 0.11.0; before, Karan).
    expect(reply).toContain("⏸ held the changes to plan for Priya to review: every commit of yours here waits for Priya's review");
    expect(engine.info(PRIYA).waiting![0]).toMatchObject({ by: { kind: 'agent', name: 'ChatGPT', of: { id: PRIYA.id } }, yours: true, ai: true });
    expect(engine.info(KARAN).waiting![0]).toMatchObject({ by: { kind: 'agent', name: 'ChatGPT (Priya)' } });
    expect(engine.info(KARAN).waiting![0]!.yours).toBeUndefined();
  });
});

describe('AIs named with their person, for other AIs', () => {
  it('says another person’s AI with its person’s name in here now, uncommitted and recently', async () => {
    const engine = await room();
    await edit(engine, PRIYAS_GPT, 'plan0000', 'Open in Pune first.');
    await runTool(engine, KARANS_CLAUDE, 'read', { path: ['plan'], visit: 'vkar1' });
    expect(engine.hereNow(KARANS_CLAUDE)).toBe("here now: Priya's ChatGPT in plan (just now)");
    expect(engine.uncommittedLine('plan', KARANS_CLAUDE)).toBe("uncommitted: ^plan0000 edited by Priya's ChatGPT just now");
    // An AI of one's own person goes by its name alone, as before; Karan's Claude with his name.
    await runTool(engine, PRIYAS_CLAUDE, 'map', { visit: 'vpri1' });
    expect(engine.hereNow(PRIYAS_CLAUDE)).toBe("here now: ChatGPT in plan (just now) · Karan's Claude via claude.ai in plan (just now)");
    expect(engine.recently(KARANS_CLAUDE)).toContain("uncommitted by others: plan 1 (Priya's ChatGPT)");
  });

  it('names whom it works for in its you: line, and why a rule limits it', async () => {
    const engine = await room();
    const map = await runTool(engine, PRIYAS_GPT, 'map', { visit: 'vgpt1' }, { mode: 'review', limits: ['org'], org: 'Acme', address: 'acme/roadmap' });
    expect(map).toContain('you: ChatGPT for Priya · visit vgpt1 · read and write, commits wait for review (Acme’s rule for AIs)');
    const read = await runTool(engine, PRIYAS_GPT, 'map', { visit: 'vgpt1' }, { mode: 'read', limits: ['org', 'notebook'], org: 'Acme', address: 'acme/roadmap' });
    expect(read).toContain('you: ChatGPT for Priya · visit vgpt1 · read only (Acme’s rule for AIs and acme/roadmap’s own)');
  });

  it('refuses a tool that writes under a rule, naming who changes it', async () => {
    const engine = await room();
    const context = { mode: 'read' as const, limits: ['org' as const], org: 'Acme', address: 'acme/roadmap' };
    await expect(runTool(engine, PRIYAS_GPT, 'patch', { path: 'plan', ops: [], visit: 'vgpt1' }, context)).rejects.toThrow(
      'Acme’s rule for AIs lets them only read its notebooks, so you can’t use patch. Acme’s Owners and Admins change that, in its Settings → AIs.',
    );
  });

  it('holds every commit under a rule, for the AI’s person or someone who can review', async () => {
    const engine = await room();
    await edit(engine, PRIYAS_GPT, 'plan0000', 'Open in Pune first.');
    const reply = await runTool(engine, PRIYAS_GPT, 'commit', { message: 'Pune', visit: 'vgpt1' }, { mode: 'review', limits: ['org'], org: 'Acme', address: 'acme/roadmap' });
    expect(reply).toContain('⏸ held the changes to plan for review: every AI commit here waits under Acme’s rule for AIs, until Priya or someone who can review it approves');
    expect(engine.info(PRIYA).waiting![0]!.reasons).toEqual(['waits for review under Acme’s rule for AIs']);
  });
});

describe('instructions in layers', () => {
  it('opens a reply with the person’s own, the organization’s and the notebook’s, each signed', async () => {
    const engine = await room();
    await engine.setInstructions('Every item needs an owner and a date.');
    const shared = { address: 'acme/roadmap', person: { name: 'Priya', text: 'Write completely and correctly.' }, org: { name: 'Acme', text: 'Write in British English.' } };
    const map = await runTool(engine, PRIYAS_GPT, 'map', { visit: 'vgpt1' }, { sharedInstructions: shared });
    expect(map.startsWith('Instructions for acme/roadmap. Follow them in everything you do here; where they differ, the later ones win.')).toBe(true);
    expect(map).toContain('From Priya, whom you work for, for every notebook:\nWrite completely and correctly.');
    expect(map).toContain('From Acme, for every notebook in it (set by its Owners and Admins):\nWrite in British English.');
    expect(map).toContain(`For this notebook (set by people with Full access):\nEvery item needs an owner and a date.\n\n${INSTRUCTIONS_END}`);
    // A host that passes text alone, as the laptop's, keeps the one owner's form.
    expect(engine.instructionsText('Be brief.')).toContain('Instructions from Karan, who owns this notebook.');
  });
});
