/**
 * Long input to the engine, read in time in step with its length (0.8.1): a commit message, the
 * visit an AI passes back, and a folder's name each went through a regular expression that, on a
 * long run of one character, took time growing with the square of the length. The laptop program
 * runs one engine for everything, so one such call could stop it answering anyone.
 */
import type { AgentActor } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/engine.js';
import { commitMessage } from '../src/git-objects.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const LONG = 100_000;
/** Far longer than any of these takes now, and far shorter than the patterns they replaced took. */
const FAST_MS = 500;
const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CHATGPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb' };

async function timed(run: () => unknown): Promise<number> {
  const start = performance.now();
  await run();
  return performance.now() - start;
}

async function notebook(): Promise<Engine> {
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'gym-rollup', person: KARAN });
  return Engine.fromStore(store);
}

describe('long input to the engine', () => {
  it('a commit message is kept as Git keeps it, however many blank lines it has', async () => {
    expect(commitMessage('\r\n\nFix it\r\n\n\n')).toBe('Fix it\n');
    expect(commitMessage('\n\n')).toBe('\n');
    expect(commitMessage('One\n\n\nTwo')).toBe('One\n\n\nTwo\n');
    const long = `Fix${'\n'.repeat(LONG)}it`;
    expect(await timed(() => expect(commitMessage(long)).toBe(`${long}\n`))).toBeLessThan(FAST_MS);
  });

  it('a visit is read with its quotes and spaces taken off, and a long one is refused in a moment', async () => {
    const engine = await notebook();
    expect(engine.visitCall(CHATGPT, ' "V7K2Q" ')).toEqual({ actor: { ...CHATGPT, visit: 'v7k2q' } });
    expect(engine.visitCall(CHATGPT, '`v0`').actor).toEqual(CHATGPT);
    const long = `v${'"'.repeat(LONG)}x`;
    expect(await timed(() => expect(engine.visitCall(CHATGPT, long).problem).toMatch(/isn't one Quillipi gave/))).toBeLessThan(FAST_MS);
  });

  it('a folder named with a long run of slashes inside is looked for in a moment', async () => {
    const engine = await notebook();
    await engine.organize([{ op: 'folder', name: 'Research' }], { kind: 'person' });
    expect(await engine.deleteFolder('/research/')).toBe(0);
    const long = `a${'/'.repeat(LONG)}b`;
    expect(await timed(() => expect(engine.deleteFolder(long)).rejects.toThrow('No folder'))).toBeLessThan(FAST_MS);
  });
});
