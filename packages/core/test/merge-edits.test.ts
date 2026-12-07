/**
 * A person's edit meets everyone else's (0.7.1): mergeEdits, which the engine runs on a save and the
 * editor on a change from elsewhere, and mergeBlockKeeping, the kept version's Merge.
 */
import { describe, expect, it } from 'vitest';
import type { Block } from '../src/blocks.js';
import { mergeBlockKeeping, mergeEdits } from '../src/merge.js';

const p = (id: string, text = id): Block => ({ id, type: 'p', text });
const ids = (blocks: readonly Block[]) => blocks.map((block) => block.id);
const texts = (blocks: readonly Block[]) => blocks.map((block) => block.text);

describe('mergeEdits', () => {
  const base = [p('a', 'Quillipi is fast and cheap for small teams.'), p('b', 'It keeps every change.'), p('c', 'Pricing: $29 a month.')];

  it('combines changes to different blocks, and new blocks from both', () => {
    const other = [base[0]!, p('b', 'It keeps every change, forever.'), p('n1', "ChatGPT's new line."), base[2]!];
    const person = [base[0]!, base[1]!, base[2]!, p('n2', "Karan's new line.")];
    const merge = mergeEdits(base, other, person);
    expect(texts(merge.blocks)).toEqual(['Quillipi is fast and cheap for small teams.', 'It keeps every change, forever.', "ChatGPT's new line.", 'Pricing: $29 a month.', "Karan's new line."]);
    expect(merge).toMatchObject({ merged: [], clashes: [] });
  });

  it('merges a block both changed word by word', () => {
    const other = [p('a', 'Quillipi is fast and cheap for solo founders.'), base[1]!, base[2]!];
    const person = [p('a', 'Quillipi is quick and cheap for small teams.'), base[1]!, base[2]!];
    const merge = mergeEdits(base, other, person);
    expect(merge.blocks[0]!.text).toBe('Quillipi is quick and cheap for solo founders.');
    expect(merge).toMatchObject({ merged: ['a'], clashes: [] });
  });

  it("keeps the person's words where both changed the same ones, and reports the other's version", () => {
    const other = [p('a', 'Quillipi is rapid and cheap for small teams.'), base[1]!, base[2]!];
    const person = [p('a', 'Quillipi is quick and cheap for small teams.'), base[1]!, base[2]!];
    const merge = mergeEdits(base, other, person);
    expect(merge.blocks[0]!.text).toBe('Quillipi is quick and cheap for small teams.');
    expect(merge.clashes).toEqual([{ id: 'a', how: 'replaced', base: base[0], other: other[0] }]);
  });

  it('counts the same change on both sides once, with no clash', () => {
    const both = [p('a', 'Quillipi is quick and cheap for small teams.'), base[1]!, base[2]!];
    expect(mergeEdits(base, both, both)).toEqual({ blocks: both, merged: [], clashes: [] });
  });

  it("keeps a block the person deleted deleted, reporting the other's change to it", () => {
    const other = [base[0]!, p('b', 'It keeps every change, forever.'), base[2]!];
    const person = [base[0]!, base[2]!];
    const merge = mergeEdits(base, other, person);
    expect(ids(merge.blocks)).toEqual(['a', 'c']);
    expect(merge.clashes).toEqual([{ id: 'b', how: 'deleted', base: base[1], other: other[1] }]);
    // Deleted on one side and left alone on the other: just deleted.
    expect(mergeEdits(base, base, person)).toEqual({ blocks: person, merged: [], clashes: [] });
  });

  it('keeps a block the person changed when the other deleted it, and reports that', () => {
    const other = [base[0]!, base[2]!];
    const person = [base[0]!, p('b', 'It keeps every change, and who made it.'), base[2]!];
    const merge = mergeEdits(base, other, person);
    expect(texts(merge.blocks)[1]).toBe('It keeps every change, and who made it.');
    expect(merge.clashes).toEqual([{ id: 'b', how: 'kept', base: base[1] }]);
    // Left alone by the person, it goes.
    expect(ids(mergeEdits(base, other, base).blocks)).toEqual(['a', 'c']);
  });

  it('merges against the version a pinned block started from', () => {
    // The editor kept Karan's words over Claude's change: its next save says where they started.
    const claude = p('a', 'Quillipi is rapid and cheap for small teams.');
    const now = [claude, base[1]!, base[2]!];
    const person = [p('a', 'Quillipi is quick and cheap for small teams.'), base[1]!, base[2]!];
    // Against Claude's version, as the save's base says, Karan's words would silently replace Claude's.
    expect(mergeEdits(now, now, person).clashes).toEqual([]);
    const merge = mergeEdits(now, now, person, new Map([['a', base[0]!]]));
    expect(merge.blocks[0]!.text).toBe('Quillipi is quick and cheap for small teams.');
    expect(merge.clashes).toEqual([{ id: 'a', how: 'replaced', base: base[0], other: claude }]);
  });

  it("knows a pinned block's deletion and its own edit of a block the other deleted", () => {
    const changed = p('b', 'It keeps every change, forever.');
    // The editor had Claude's change to b when Karan deleted it: pinned with the version he deleted.
    expect(mergeEdits([base[0]!, changed, base[2]!], [base[0]!, changed, base[2]!], [base[0]!, base[2]!], new Map([['b', base[1]!]])).clashes).toEqual([{ id: 'b', how: 'deleted', base: base[1], other: changed }]);
    // The editor knew Claude deleted b while Karan wrote in it: b isn't in the base the save names.
    const kept = p('b', 'It keeps every change, and who made it.');
    const merge = mergeEdits([base[0]!, base[2]!], [base[0]!, base[2]!], [base[0]!, kept, base[2]!], new Map([['b', base[1]!]]));
    expect(ids(merge.blocks)).toEqual(['a', 'b', 'c']);
    expect(merge.clashes).toEqual([{ id: 'b', how: 'kept', base: base[1] }]);
  });

  it("follows the person's order, with blocks only the other added or moved in their place", () => {
    const other = [base[2]!, base[0]!, p('n', 'New, after a.'), base[1]!]; // moved c to the top, added n after a
    const person = [base[1]!, base[0]!, base[2]!]; // moved b to the top
    expect(ids(mergeEdits(base, other, person).blocks)).toEqual(['c', 'b', 'a', 'n']);
  });
});

describe("mergeBlockKeeping: a kept version's Merge", () => {
  it("takes the other's changes where the person left those words alone, and the person's words where both changed", () => {
    const base = p('a', 'Quillipi is fast and cheap for small teams.');
    const theirs = p('a', 'Quillipi is rapid and cheap for solo founders.');
    const keep = p('a', 'Quillipi is quick and cheap for small teams.');
    expect(mergeBlockKeeping(base, theirs, keep).text).toBe('Quillipi is quick and cheap for solo founders.');
  });

  it('works line by line in code, cell by cell in tables, and keeps the person’s tick, type and drawing', () => {
    const code = (text: string): Block => ({ id: 'c', type: 'code', text });
    // Lines 1 and 5 changed by the other, 3 and 5 by the person: line 5 is the person's.
    expect(mergeBlockKeeping(code('a\nb\nc\nd\ne'), code('A\nb\nc\nd\nE'), code('a\nb\nC\nd\nE2')).text).toBe('A\nb\nC\nd\nE2');

    const table = (rows: string[][]): Block => ({ id: 't', type: 'table', text: '', attrs: { rows } });
    const merged = mergeBlockKeeping(table([['Plan', 'Price'], ['Team', '29']]), table([['Plan', 'Cost'], ['Team', '19']]), table([['Plan', 'Price'], ['Team', '39']]));
    expect(merged.attrs?.rows).toEqual([['Plan', 'Cost'], ['Team', '39']]);

    const task = (text: string, done: boolean): Block => ({ id: 'k', type: 'task', text, attrs: { done } });
    expect(mergeBlockKeeping(task('Ship it', false), task('Ship it now', true), task('Ship it today', false))).toEqual(task('Ship it today', true));

    const heading = { id: 'h', type: 'h2', text: 'Plan' } as const;
    expect(mergeBlockKeeping(p('h', 'Plan'), heading, { id: 'h', type: 'h3', text: 'Plan' }).type).toBe('h3');

    const drawing = (labels: string[]): Block => ({ id: 'd', type: 'canvas', text: 'Flow', attrs: { elements: labels.map((label, index) => ({ id: `e${index}`, kind: 'box', label, x: 0, y: 0, w: 10, h: 10 })) } });
    expect(mergeBlockKeeping(drawing(['Upload']), drawing(['Upload', 'Match']), drawing(['Upload', 'Pay']))).toEqual(drawing(['Upload', 'Pay']));
  });
});
