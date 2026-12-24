import { describe, expect, it } from 'vitest';
import { AI_BUSY_MS, AI_HERE_MS, AI_QUIET_MS, type AiHere, aiChatId, aisNow, nextChange } from '../src/ai-here.js';

const claude = (extra: Partial<AiHere> = {}): AiHere => ({ id: 'ai-1', name: 'Claude', quiet: 0, ...extra });
const reading = (...sections: string[]): AiHere => claude({ at: { sections, writing: false, ago: 0 } });

describe('AIs at work in a notebook (0.12.1)', () => {
  it('are here for 5 minutes after their last call, and fade after one', () => {
    const ais = [claude({ quiet: 10_000 })];
    expect(aisNow(ais, 0)).toEqual([{ id: 'ai-1', name: 'Claude', quiet: 10_000, sections: [], busy: false, faded: false }]);
    expect(aisNow(ais, AI_QUIET_MS - 10_000)[0]!.faded).toBe(true);
    expect(aisNow(ais, AI_HERE_MS - 10_001)).toHaveLength(1);
    expect(aisNow(ais, AI_HERE_MS - 10_000)).toEqual([]);
  });

  it('show in every section they are reading for half a minute, then only in the last one', () => {
    const ais = [reading('plan', 'pricing', 'research')];
    expect(aisNow(ais, 0)[0]).toMatchObject({ doing: 'reading', busy: true, section: 'research', sections: ['plan', 'pricing', 'research'] });
    expect(aisNow(ais, AI_BUSY_MS)[0]).toMatchObject({ doing: 'reading', busy: false, section: 'research', sections: ['research'] });
  });

  it('show only in the last section they wrote in, with where their cursor is', () => {
    const ais = [claude({ at: { sections: ['plan', 'pricing'], writing: true, ago: 0 }, wrote: { section: 'pricing', block: 'k1' } })];
    expect(aisNow(ais, 0)[0]).toMatchObject({ doing: 'writing', busy: true, section: 'pricing', sections: ['pricing'], wrote: { section: 'pricing', block: 'k1' } });
  });

  it('say when the next of this changes, so a page looks again then', () => {
    const ais = [reading('plan')];
    let age = 0;
    const steps: number[] = [];
    for (let next = nextChange(ais, age); next !== undefined; next = nextChange(ais, age)) steps.push((age += next));
    expect(steps).toEqual([AI_BUSY_MS, AI_QUIET_MS, AI_HERE_MS]);
    expect(nextChange([], 0)).toBeUndefined();
  });

  it('go by a name that is the same for one chat and tells nobody its connection', () => {
    const id = aiChatId({ connection: 'c1aaaaaa', visit: 'v7k2q' });
    expect(id).toMatch(/^ai-[0-9a-f]{8}$/);
    expect(aiChatId({ connection: 'c1aaaaaa', visit: 'v7k2q' })).toBe(id);
    expect(aiChatId({ connection: 'c1aaaaaa', visit: 'v7k2r' })).not.toBe(id);
    expect(aiChatId({ connection: 'c1aaaaaa' })).toBe(aiChatId({ connection: 'c1aaaaaa', visit: 'v0' }));
  });
});
