/**
 * The change log (M4, 0.7.0): each block's changes with who, when and its @hash before and after,
 * and its earlier versions; one file per section in .inklog/log/, small and bounded.
 */
import { type Block, blockHash, diffBlocks } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { ChangeLog, LOG_DIR } from '../src/change-log.js';
import { MemoryStore } from '../src/memory-store.js';

const KARAN = { name: 'Karan', email: 'karan@example.com' };
const DAY = 24 * 60 * 60_000;
const p = (id: string, text: string): Block => ({ id, type: 'p', text });

/** Records a section going from `before` to `after`. */
function change(log: ChangeLog, section: string, before: Block[], after: Block[], by: string, n: number, at: number): void {
  log.record(section, before, after, diffBlocks(before, after), by, n, at);
}

const none = () => undefined;

describe('the change log', () => {
  it('notes each change with its versions, and finds what changed after a version', () => {
    const log = new ChangeLog();
    const one = p('a1', 'One');
    const two = p('a1', 'One, two');
    const three = p('a1', 'One, two, three');
    change(log, 'plan', [], [one], 'ai:c1', 1, 1000);
    change(log, 'plan', [one], [two], 'ai:c2', 2, 2000);
    change(log, 'plan', [two], [three, p('b2', 'Next')], 'person', 3, 3000);
    expect(log.version('plan', 'a1', blockHash(one))).toEqual(one);
    expect(log.version('plan', 'a1', blockHash(two))).toEqual(two);
    expect(log.version('plan', 'a1', blockHash(three))).toBeUndefined(); // the block now holds it
    expect(log.since('plan', 'a1', blockHash(one))?.map((entry) => entry.by)).toEqual(['ai:c2', 'person']);
    expect(log.since('plan', 'a1', blockHash(three))).toEqual([]);
    expect(log.since('plan', 'a1', 'abcdef')).toBeUndefined();
    expect(log.added('plan', 'b2')).toMatchObject({ n: 3, by: 'person' });
    change(log, 'plan', [three, p('b2', 'Next')], [p('b2', 'Next')], 'ai:c1', 4, 4000);
    expect(log.last('plan', 'a1')).toEqual({ n: 4, by: 'ai:c1', at: 4000, how: 'deleted', was: blockHash(three), after: null });
    // A move changes no block's content.
    change(log, 'plan', [p('b2', 'Next'), p('c3', 'Last')], [p('c3', 'Last'), p('b2', 'Next')], 'ai:c1', 5, 5000);
    expect(log.last('plan', 'c3')).toBeUndefined();
  });

  it('keeps one file per section, the arrangement’s apart, and removes a file once its log is empty', async () => {
    const store = new MemoryStore(KARAN);
    const log = new ChangeLog();
    change(log, 'plan', [], [p('a1', 'One')], 'ai:c1', 1, Date.now());
    log.recordArrangement('person', 2, Date.now());
    await log.save(store);
    expect(await store.list(LOG_DIR, '.json')).toEqual([`${LOG_DIR}/_arrangement.json`, `${LOG_DIR}/plan.json`]);
    const loaded = await ChangeLog.load(store);
    expect(loaded.last('', 'layout')).toMatchObject({ n: 2, by: 'person' });
    expect(loaded.last('plan', 'a1')).toMatchObject({ n: 1, by: 'ai:c1', how: 'added' });
    loaded.tidy(Date.now() + 8 * DAY, none, true);
    await loaded.save(store);
    expect(await store.list(LOG_DIR, '.json')).toEqual([]);
    // A damaged file starts afresh, as local state does.
    await store.write(`${LOG_DIR}/plan.json`, '{"blocks": ');
    expect((await ChangeLog.load(store)).last('plan', 'a1')).toBeUndefined();
  });

  it('forgets changes after a week and versions a day after they were replaced, except a block’s uncommitted ones', () => {
    const log = new ChangeLog();
    const v1 = p('a1', 'One');
    const v2 = p('a1', 'Two');
    const v3 = p('a1', 'Three');
    change(log, 'plan', [v1], [v2], 'ai:c1', 1, 0);
    // Committed at v2; then changed again, uncommitted.
    change(log, 'plan', [v2], [v3], 'ai:c2', 2, 2 * DAY);
    log.tidy(3 * DAY + 1, (section, block) => (section === 'plan' && block === 'a1' ? blockHash(v2) : undefined), true);
    expect(log.version('plan', 'a1', blockHash(v1))).toBeUndefined();
    expect(log.version('plan', 'a1', blockHash(v2))).toEqual(v2);
    log.tidy(10 * DAY, (section, block) => (section === 'plan' && block === 'a1' ? blockHash(v2) : undefined), true);
    expect(log.since('plan', 'a1', blockHash(v1))).toBeUndefined();
    expect(log.since('plan', 'a1', blockHash(v2))?.map((entry) => entry.n)).toEqual([2]);
    expect(log.version('plan', 'a1', blockHash(v2))).toEqual(v2);
    // Committed, both go.
    log.tidy(10 * DAY, none, true);
    expect(log.last('plan', 'a1')).toBeUndefined();
    expect(log.version('plan', 'a1', blockHash(v2))).toBeUndefined();
  });

  it('keeps at most 50,000 changes and 2 million characters of versions, the oldest going first', async () => {
    const log = new ChangeLog();
    const now = Date.now();
    for (let n = 1; n <= 50_010; n++) log.recordArrangement('person', n, now);
    log.tidy(now, none, true);
    const store = new MemoryStore(KARAN);
    await log.save(store);
    const changes: { n: number }[] = JSON.parse((await store.read(`${LOG_DIR}/_arrangement.json`))!).blocks.layout;
    expect([changes.length, changes[0]!.n, changes.at(-1)!.n]).toEqual([50_000, 11, 50_010]);
    const big = (id: string, text: string) => p(id, text.repeat(100_000));
    for (let n = 1; n <= 30; n++) change(log, 'plan', [big(`b${n}`, 'x')], [big(`b${n}`, 'y')], 'person', 100_000 + n, now);
    log.tidy(now, none, true);
    expect(log.version('plan', 'b1', blockHash(big('b1', 'x')))).toBeUndefined();
    expect(log.version('plan', 'b30', blockHash(big('b30', 'x')))).toBeDefined();
    const kept = Array.from({ length: 30 }, (_, index) => log.version('plan', `b${index + 1}`, blockHash(big(`b${index + 1}`, 'x')))).filter(Boolean);
    expect(kept.length).toBeLessThanOrEqual(20);
    expect(kept.length).toBeGreaterThan(10);
  });
});
