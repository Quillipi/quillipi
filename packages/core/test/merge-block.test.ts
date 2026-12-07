/**
 * One block merged three ways (M4, 0.7.0): when two AIs edit the same block from the same version,
 * whatever they didn't both change is kept from each, and only the same words, lines, cells or
 * attribute changed differently clash.
 */
import { describe, expect, it } from 'vitest';
import type { Block } from '../src/blocks.js';
import { describeChange } from '../src/diff.js';
import { mergeBlock } from '../src/merge.js';
import { seeded } from './random.js';

const p = (text: string): Block => ({ id: 'p1', type: 'p', text });
const merged = (base: Block, ours: Block, theirs: Block) => {
  const result = mergeBlock(base, ours, theirs);
  return 'block' in result ? result.block : result.clash;
};

describe('mergeBlock', () => {
  it('keeps both changes to different words, and the same change once', () => {
    const base = p('Quillipi is fast and cheap for small teams.');
    expect(merged(base, p('Quillipi is quick and cheap for small teams.'), p('Quillipi is fast and cheap for small teams and agencies.'))).toEqual(
      p('Quillipi is quick and cheap for small teams and agencies.'),
    );
    expect(merged(base, p('Quillipi is quick and cheap.'), p('Quillipi is quick and cheap.'))).toEqual(p('Quillipi is quick and cheap.'));
    expect(merged(base, base, p('Changed.'))).toEqual(p('Changed.'));
    expect(merged(base, p('Changed.'), base)).toEqual(p('Changed.'));
  });

  it('clashes on the same words changed differently, and on two insertions at one place', () => {
    const base = p('Quillipi is fast and cheap.');
    expect(merged(base, p('Quillipi is quick and cheap.'), p('Quillipi is rapid and cheap.'))).toBe('words');
    expect(merged(base, p('Quillipi is fast and very cheap.'), p('Quillipi is fast and quite cheap.'))).toBe('words');
    // An edit beside the other's, with no word between, is one stretch too.
    expect(merged(base, p('Quillipi is fast, and cheap.'), p('Quillipi is quick and cheap.'))).toBe('words');
  });

  it('merges code line by line', () => {
    const code = (text: string): Block => ({ id: 'c1', type: 'code', text, attrs: { language: 'ts' } });
    const base = code('const a = 1;\nconst b = 2;\nconst c = 3;');
    expect(merged(base, code('const a = 10;\nconst b = 2;\nconst c = 3;'), code('const a = 1;\nconst b = 2;\nconst c = 30;'))).toEqual(
      code('const a = 10;\nconst b = 2;\nconst c = 30;'),
    );
    expect(merged(base, code('const a = 10;\nconst b = 2;\nconst c = 3;'), code('const a = 11;\nconst b = 2;\nconst c = 3;'))).toBe('lines');
  });

  it('merges a table cell by cell, rows added beside rows edited, and clashes on the same cell or changed columns', () => {
    const table = (rows: string[][]): Block => ({ id: 't1', type: 'table', text: '', attrs: { rows } });
    const base = table([
      ['Plan', 'Price'],
      ['Solo', 'Free'],
      ['Team', '$29'],
    ]);
    // Two cells of one row.
    expect(merged(base, table([['Plan', 'Price'], ['Solo', 'Free'], ['Teams', '$29']]), table([['Plan', 'Price'], ['Solo', 'Free'], ['Team', '$29 a month']]))).toEqual(
      table([
        ['Plan', 'Price'],
        ['Solo', 'Free'],
        ['Teams', '$29 a month'],
      ]),
    );
    // A row added at the end while another row's cell changes.
    expect(merged(base, table([['Plan', 'Price'], ['Solo', 'Free'], ['Team', '$29'], ['Org', 'Ask']]), table([['Plan', 'Price'], ['Solo', '$0'], ['Team', '$29']]))).toEqual(
      table([
        ['Plan', 'Price'],
        ['Solo', '$0'],
        ['Team', '$29'],
        ['Org', 'Ask'],
      ]),
    );
    expect(merged(base, table([['Plan', 'Price'], ['Solo', 'Free'], ['Team', '$19']]), table([['Plan', 'Price'], ['Solo', 'Free'], ['Team', '$39']]))).toBe('cells');
    // Rows that don't line up, such as a row taken out and another added beside the other side's edits, are never merged cell by cell.
    const two = table([
      ['Plan', 'Price'],
      ['Solo', 'Free'],
      ['Team', 'Free'],
    ]);
    expect(merged(two, table([['Plan', 'Price'], ['Team', 'Free'], ['Org', 'Free']]), table([['Plan', 'Price'], ['Solo', '$0'], ['Team', '$29']]))).toBe('cells');
    const wider = table([
      ['Plan', 'Price', 'Seats'],
      ['Solo', 'Free', '1'],
      ['Team', '$29', '10'],
    ]);
    expect(merged(base, wider, table([['Plan', 'Price'], ['Solo', '$0'], ['Team', '$29']]))).toBe('cells');
  });

  it('keeps a task’s tick apart from its text, and a type change apart from the words', () => {
    const task = (text: string, done: boolean): Block => ({ id: 'k1', type: 'task', text, attrs: { done } });
    expect(merged(task('Ship the matcher', false), task('Ship the matcher', true), task('Ship the sound matcher', false))).toEqual(task('Ship the sound matcher', true));
    expect(merged(task('Ship it', false), task('Ship it', true), task('Ship it today', false))).toEqual(task('Ship it today', true));
    expect(merged({ id: 'p1', type: 'p', text: 'Pricing' }, { id: 'p1', type: 'h2', text: 'Pricing' }, { id: 'p1', type: 'p', text: 'Pricing and plans' })).toEqual({
      id: 'p1',
      type: 'h2',
      text: 'Pricing and plans',
    });
    expect(merged({ id: 'p1', type: 'p', text: 'Pricing' }, { id: 'p1', type: 'h2', text: 'Pricing' }, { id: 'p1', type: 'h3', text: 'Pricing' })).toBe('type');
    // A task made a paragraph keeps no tick, and has none to clash over.
    expect(merged(task('Call Priya', false), { id: 'k1', type: 'p', text: 'Call Priya' }, task('Call Priya today', true))).toEqual({ id: 'k1', type: 'p', text: 'Call Priya today' });
    expect(merged(task('Call Priya', false), task('Call Priya', true), { id: 'k1', type: 'p', text: 'Call Priya' })).toEqual({ id: 'k1', type: 'p', text: 'Call Priya' });
    // A paragraph turned into a task gets its tick.
    expect(merged({ id: 'p1', type: 'p', text: 'Call Priya' }, { id: 'p1', type: 'task', text: 'Call Priya', attrs: { done: false } }, { id: 'p1', type: 'p', text: 'Call Priya today' })).toEqual({
      id: 'p1',
      type: 'task',
      text: 'Call Priya today',
      attrs: { done: false },
    });
  });

  it('never loses a change: random edits of different words always merge into both, either way round', () => {
    const random = seeded(7);
    const words = ['plan', 'price', 'team', 'solo', 'fast', 'cheap', 'notes', 'AI', 'commit', 'draft', 'idea', 'ship'];
    for (let round = 0; round < 300; round++) {
      const base = Array.from({ length: 6 + random.int(10) }, () => random.pick(words));
      // Each side changes words only in its own half, leaving the word between the halves alone.
      const middle = Math.floor(base.length / 2);
      const edit = (from: number, to: number) => {
        const copy = [...base];
        for (let i = from; i < to; i++) if (random.next() < 0.4) copy[i] = `${random.pick(words)}${random.int(9)}`;
        if (random.next() < 0.3) copy.splice(from + random.int(to - from), 0, `new${random.int(99)}`);
        return copy;
      };
      const ours = edit(0, middle);
      const theirs = edit(middle + 1, base.length);
      const text = (list: string[]) => list.join(' ');
      const expected = text([...ours.slice(0, ours.length - (base.length - middle)), ...base.slice(middle, middle + 1), ...theirs.slice(middle + 1)]);
      expect(merged(p(text(base)), p(text(ours)), p(text(theirs)))).toEqual(p(expected));
      expect(merged(p(text(base)), p(text(theirs)), p(text(ours)))).toEqual(p(expected));
    }
  });

  it('agrees either way round: both orders clash, or both give the same block', () => {
    const random = seeded(11);
    const words = ['a', 'b', 'c', 'd', 'e'];
    for (let round = 0; round < 500; round++) {
      const base = Array.from({ length: 1 + random.int(6) }, () => random.pick(words));
      const edit = () => {
        const copy = [...base];
        const at = random.int(copy.length + 1);
        if (random.next() < 0.5) copy.splice(at, random.int(2), random.pick(words));
        else copy.splice(at, 1);
        return copy;
      };
      const [ours, theirs] = [edit(), edit()].map((list) => p(list.join(' ')));
      expect(merged(p(base.join(' ')), ours, theirs)).toEqual(merged(p(base.join(' ')), theirs, ours));
    }
  });
});

describe('describeChange', () => {
  it('says what changed in a few words', () => {
    expect(describeChange(p('Quillipi is fast and cheap.'), p('Quillipi is quick and cheap today.'))).toBe('"fast" → "quick"; added "today"');
    expect(describeChange({ id: 'k1', type: 'task', text: 'Ship', attrs: { done: false } }, { id: 'k1', type: 'task', text: 'Ship', attrs: { done: true } })).toBe('ticked it');
    expect(describeChange({ id: 'c1', type: 'code', text: 'a\nb\nc' }, { id: 'c1', type: 'code', text: 'a\nB\nC\nd' })).toBe('changed lines 2–4');
    expect(describeChange({ id: 't1', type: 'table', text: '', attrs: { rows: [['a', 'b'], ['c', 'd']] } }, { id: 't1', type: 'table', text: '', attrs: { rows: [['a', 'B'], ['c', 'D']] } })).toBe(
      'changed cells B1, B2',
    );
    expect(describeChange(p('one two three four five'), p('1 two 3 four 5 six'))).toBe('"one" → "1"; "three" → "3"; "five" → "5 six"');
    expect(describeChange(p('Cheap for small teams.'), p('Cheap for solo founders.'))).toBe('"small teams" → "solo founders"');
    expect(describeChange(p('one two three four five six seven'), p('1 two 3 four 5 six 7'))).toBe('"one" → "1"; "three" → "3"; "five" → "5"; and 1 more');
  });
});
