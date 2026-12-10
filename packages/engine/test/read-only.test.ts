/**
 * A caller that may only read (0.6.3 for access keys, 0.7.4 for any connection in the cloud, its
 * mode Read only): it is given only the tools that read, map tells it, and every tool that writes is
 * refused by the engine itself, whichever door the call came in by. modes.test.ts has the others.
 */
import type { AgentActor } from '@inklog/core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { TOOLS, runTool } from '../src/agent.js';
import { Engine } from '../src/engine.js';
import { createMcpServer } from '../src/mcp.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN = { name: 'Karan', email: 'karan@example.com' };
const BOT: AgentActor = { kind: 'agent', agent: 'Support bot', connection: 'k1aaaaaa' };
const READERS = ['map', 'read', 'search', 'changes', 'compare', 'history'];

async function notebook(): Promise<Engine> {
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'gym-rollup', person: KARAN });
  return Engine.fromStore(store);
}

describe('a caller that may only read', () => {
  it('is given only the tools that read, a host’s own included', async () => {
    const engine = await notebook();
    const hostTools = {
      make_thing: { title: 'Make a thing', description: 'Writes.', schema: { name: z.string() }, readOnly: false },
      look_around: { title: 'Look around', description: 'Reads.', schema: {}, readOnly: true },
    };
    const server = createMcpServer({ call: (name, args, agent) => runTool(engine, agent, name, args) }, '0.6.3', { tools: hostTools, readOnly: true });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'support-bot', version: '1.0.0' });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual([...READERS, 'look_around']);
    expect(Object.entries(TOOLS).filter(([, tool]) => tool.readOnly).map(([name]) => name)).toEqual(READERS);
  });

  it('is told so in map’s you: line, and reads as anyone does', async () => {
    const engine = await notebook();
    const map = await runTool(engine, BOT, 'map', {}, { mode: 'read' });
    const visit = /^you: Support bot · visit (v[0-9a-z]{4}) · read only \(pass visit: "\1" with every call/m.exec(map)?.[1];
    expect(visit, map).toBeDefined();
    expect(await runTool(engine, BOT, 'map', { visit }, { mode: 'read' })).toMatch(new RegExp(`^you: Support bot · visit ${visit} · read only$`, 'm'));
    expect(await runTool(engine, BOT, 'read', { path: ['overview'], visit }, { mode: 'read' })).toMatch(/^overview "Gym Rollup"/);
    // Without the host saying, as on the laptop, the same connection is told nothing of the kind.
    expect(await runTool(engine, BOT, 'map', { visit })).toMatch(new RegExp(`^you: Support bot · visit ${visit}$`, 'm'));
  });

  it('is refused every tool that writes, and nothing changes', async () => {
    const engine = await notebook();
    const heading = engine.section('overview')!.blocks[0]!;
    const writes: [string, unknown][] = [
      ['patch', { path: 'overview', ops: [{ op: 'insert', after: heading.id, text: 'Sneaky.' }], commit: 'Sneaky' }],
      ['commit', { message: 'Sneaky' }],
      ['organize', { ops: [{ op: 'section', name: 'Sneaky' }] }],
    ];
    for (const [name, args] of writes) {
      await expect(runTool(engine, BOT, name, args, { mode: 'read' }), name).rejects.toThrow(`You may only read here, so you can’t use ${name}. Only people change what an AI may do, on the Agents page.`);
    }
    expect(engine.pending()).toEqual([]);
    expect(engine.commitList()).toHaveLength(1);
    expect(engine.section('sneaky')).toBeUndefined();
  });
});
