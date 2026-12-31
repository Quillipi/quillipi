/** Blocks another page sent, checked before anything keeps or shows them (0.14.0). */
import { describe, expect, it } from 'vitest';
import { type Block, parseSection, readBlocks, sameBlocks, serializeSection } from '../src/index.js';

const block = (more: Partial<Record<keyof Block, unknown>>) => ({ id: 'k3f9b2m4', type: 'p', text: 'Gyms pay monthly.', ...more });

describe('reading the blocks of a save', () => {
  it('keeps every kind of block an editor makes, as it is', () => {
    const blocks: Block[] = [
      { id: 'aaaa1111', type: 'h1', text: 'Pricing' },
      { id: 'aaaa1112', type: 'p', text: 'Gyms pay **monthly**, see [the page](https://example.com/a_b).' },
      { id: 'aaaa1113', type: 'task', text: 'Ask Priya', attrs: { done: true } },
      { id: 'aaaa1114', type: 'callout', text: 'Not yet', attrs: { kind: 'TIP' } },
      { id: 'aaaa1115', type: 'code', text: 'const a = 1;\n\nconst b = 2;', attrs: { language: 'ts' } },
      { id: 'aaaa1116', type: 'hr', text: '' },
      { id: 'aaaa1117', type: 'table', text: '', attrs: { rows: [['Plan', 'Price'], ['Team', '$29']] } },
      { id: 'aaaa1118', type: 'image', text: 'The front', attrs: { src: 'assets/9f2c41d0.png', wrap: 'left', width: 40 } },
      { id: 'aaaa1119', type: 'image', text: 'From the web', attrs: { src: 'https://example.com/a.png', wrap: 'inline', width: 100 } },
      { id: 'aaaa111a', type: 'canvas', text: 'How it flows', attrs: { wrap: 'inline', width: 100, aspect: 1.6, elements: [{ id: 'k1', kind: 'box', label: 'Start', x: 10, y: 10, w: 112, h: 44 }] } },
      { id: '', type: 'p', text: 'New, with no ID yet' },
    ];
    expect(readBlocks(blocks)).toEqual(blocks);
    // As it arrives, through JSON, from an editor whose attributes are null when they aren't set.
    expect(readBlocks(JSON.parse(JSON.stringify([block({ type: 'code', attrs: { language: null } }), block({ attrs: null })])))).toEqual([block({ type: 'code' }), block({})]);
  });

  it('refuses the whole save when one of its blocks isn’t one', () => {
    const spoilt: Partial<Record<keyof Block, unknown>>[] = [
      { type: 'evil' },
      { type: undefined },
      { text: 7 },
      { id: 7 },
      { id: 'a b' },
      { id: '../../x' },
      { id: 'K3F9B2M4' },
      { id: 'k3f9b2m4\n\n# Injected ^bbbb2222' },
      { id: 'a'.repeat(5000) },
      { attrs: [1, 2] },
      { attrs: 'x' },
      { type: 'task', attrs: { done: 'yes' } },
      { type: 'table', attrs: { rows: [[1, null], 'x'] } },
      { type: 'table', attrs: { rows: [['Plan', 'Price'], ['Team', 29]] } },
      { type: 'table', attrs: { rows: 'x' } },
      { type: 'image', attrs: { src: { a: 1 } } },
      { type: 'image', attrs: { src: 'assets/a.png', wrap: 'over', width: 10 } },
      { type: 'image', attrs: { src: 'assets/a.png', width: '10' } },
      { type: 'canvas', attrs: { elements: 'boom' } },
      { type: 'canvas', attrs: { aspect: Number.NaN, elements: [] } },
    ];
    for (const more of spoilt) expect(readBlocks([block({ id: 'aaaa1111' }), block(more)]), JSON.stringify(more)).toBeUndefined();
    for (const value of [undefined, null, {}, 'x', [null], ['x'], [[]]]) expect(readBlocks(value)).toBeUndefined();
  });

  it('tidies what a section’s file couldn’t hold, so a line break never makes another block', () => {
    const read = readBlocks([
      block({ id: 'aaaa1111', text: 'one\n\n# two\r\nthree' }),
      block({ id: 'aaaa1112', type: 'table', text: '', attrs: { rows: [['a\nb', 'c']] } }),
      block({ id: 'aaaa1113', type: 'code', text: 'a\r\nb\rc', attrs: { language: 'js\nx `y`' } }),
      block({ id: 'aaaa1114', type: 'callout', text: 'x', attrs: { kind: 'tip]\n\n# x' } }),
      block({ id: 'aaaa1116', type: 'callout', text: 'x', attrs: { kind: 'NOTE' } }),
      block({ id: 'aaaa1115', type: 'image', text: 'x', attrs: { src: 'assets/a\n.png' } }),
    ])!;
    expect(read).toEqual([
      block({ id: 'aaaa1111', text: 'one  # two three' }),
      block({ id: 'aaaa1112', type: 'table', text: '', attrs: { rows: [['a b', 'c']] } }),
      block({ id: 'aaaa1113', type: 'code', text: 'a\nb\nc', attrs: { language: 'js' } }),
      block({ id: 'aaaa1114', type: 'callout', text: 'x', attrs: { kind: 'TIP' } }),
      block({ id: 'aaaa1116', type: 'callout', text: 'x' }),
      block({ id: 'aaaa1115', type: 'image', text: 'x', attrs: { src: 'assets/a.png' } }),
    ]);
    // What is kept reads back from the section's file as it is.
    const placed = read.map((each) => (each.type === 'image' ? { ...each, attrs: { ...each.attrs, wrap: 'inline', width: 100 } } : each));
    expect(parseSection(serializeSection({ blocks: read })).blocks).toEqual(placed);
  });

  it('keeps only a block’s own fields, and a drawing’s well-formed elements', () => {
    const elements = [{ id: 'k1', kind: 'box', label: 'Start', x: 10, y: 10, w: 112, h: 44, onclick: 'x' }, null, { id: '"><script>', kind: 'box', label: '', x: 0, y: 0, w: 1, h: 1 }];
    const sent = JSON.parse(`[{"id":"aaaa1111","type":"canvas","text":"x","evil":1,"attrs":{"__proto__":{"polluted":1},"constructor":"x","aspect":1.6,"elements":${JSON.stringify(elements)}}}]`);
    const [read] = readBlocks(sent)!;
    expect(read).toEqual({ id: 'aaaa1111', type: 'canvas', text: 'x', attrs: { aspect: 1.6, elements: [{ id: 'k1', kind: 'box', label: 'Start', x: 10, y: 10, w: 112, h: 44 }] } });
    expect(({} as { polluted?: number }).polluted).toBeUndefined();
    expect(sameBlocks(readBlocks([read])!, [read!])).toBe(true);
  });
});
