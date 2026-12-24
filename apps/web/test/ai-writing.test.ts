/**
 * How an AI's edit comes in (T5b, 0.12.1): which words are new, in which order and when, where the AI's
 * cursor goes with them, and what comes in whole; and that the page's text never waits for any of it.
 */
import type { Block } from '@inklog/core';
import { Node } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import type { DecorationSet } from '@tiptap/pm/view';
import { describe, expect, it, vi } from 'vitest';
import { type WrittenBlock, WRITES_MS, cursorAt, writesFor, writingOf } from '../src/editor/ai-writing';
import { togetherIn, togetherKey, togetherPlugin } from '../src/editor/presence';
import { p, schema } from './two-pages';

vi.stubGlobal('location', new URL('http://127.0.0.1/n/test'));
const { blocksToDoc } = await import('../src/editor/convert');

const doc = (blocks: Block[]) => Node.fromJSON(schema, blocksToDoc(blocks));
const edit = (before: Block[], after: Block[], skip?: (block: string) => boolean) => writingOf(doc(before), doc(after), skip);
/** The words of a block as they come in, each time's together. */
const words = ({ node, words: found }: WrittenBlock) => found.map(({ from, to }) => node.textBetween(from - 1, to - 1));

describe('an AI’s new words', () => {
  it('come in one after another, each with the space beside it, where the paragraph changed', () => {
    const [block, ...rest] = edit([p('aaaaaaaa', 'We launch for founders first.'), p('bbbbbbbb', 'Same.')], [p('aaaaaaaa', 'We launch for solo founders in May first.'), p('bbbbbbbb', 'Same.')]);
    expect(rest).toEqual([]);
    expect(block!.whole).toBeUndefined();
    expect(words(block!)).toEqual(['solo ', ' in ', 'May']);
    const ats = block!.words.map((word) => word.at);
    expect(ats[0]).toBe(0);
    expect(ats).toEqual([...ats].sort((a, b) => a - b));
  });

  it('are all of a new paragraph’s, block after block down the page', () => {
    const written = edit([p('aaaaaaaa', 'One.')], [p('bbbbbbbb', 'Zero first.'), p('aaaaaaaa', 'One.'), p('cccccccc', 'Two last.')]);
    expect(written.map((block) => [block.block, words(block)])).toEqual([
      ['bbbbbbbb', ['Zero ', 'first.']],
      ['cccccccc', ['Two ', 'last.']],
    ]);
    expect(written.flatMap((block) => block.words.map((word) => word.at))).toEqual([0, 80, 160, 240]);
  });

  it('join up where a sentence is written anew, though its spaces are the same', () => {
    const [block] = edit([p('aaaaaaaa', 'Alpha beta gamma.')], [p('aaaaaaaa', 'Delta epsilon zeta.')]);
    expect(words(block!)).toEqual(['Delta ', 'epsilon ', 'zeta']);
  });

  it('are nothing where words only went, but the cursor goes there', () => {
    const written = edit([p('aaaaaaaa', 'We really launch first.')], [p('aaaaaaaa', 'We launch first.')]);
    expect(words(written[0]!)).toEqual(['']);
    expect(cursorAt(written, 0)).toEqual({ block: 'aaaaaaaa', offset: 1 + 'We '.length });
  });

  it('come in cell by cell in a table, and only a new row’s when one is added', () => {
    const table = (rows: string[][]): Block => ({ id: 'tttttttt', type: 'table', text: '', attrs: { rows } });
    const text = (written: WrittenBlock[]) => written[0]!.words.map(({ from, to }) => written[0]!.node.textBetween(from - 1, to - 1, ' '));
    const before = table([['Plan', 'Price'], ['Solo', '$9'], ['Team', '$29']]);
    expect(text(edit([before], [table([['Plan', 'Price'], ['Solo', '$12 a month'], ['Team', '$29']])]))).toEqual(['12 ', 'a ', 'month']);
    expect(text(edit([before], [table([['Plan', 'Price'], ['Free', '$0'], ['Solo', '$9'], ['Team', '$29']])]))).toEqual(['Free', '$0']);
  });

  it('take 3 seconds at most: a sentence less, a long paragraph a word at a time, and any longer edit several at a time', () => {
    const line = (count: number) => Array.from({ length: count }, (_, word) => `word${word}`).join(' ');
    const takes = (count: number) => writesFor(edit([p('aaaaaaaa', 'One.')], [p('aaaaaaaa', 'One.'), p('bbbbbbbb', line(count))]));
    expect(takes(15)).toBe(14 * 80);
    expect(takes(60)).toBe(59 * 50);
    const long = Array.from({ length: 40 }, (_, n) => p(`para${String(n).padStart(4, '0')}`, Array.from({ length: 60 }, (_, word) => `word${word}`).join(' ')));
    const written = edit([p('aaaaaaaa', 'One.')], [p('aaaaaaaa', 'One.'), ...long]);
    expect(written).toHaveLength(40);
    expect(writesFor(written)).toBeLessThan(WRITES_MS);
    expect(writesFor(written)).toBeGreaterThan(WRITES_MS * 0.9);
    expect(written.flatMap((block) => block.words).length).toBeLessThanOrEqual(140);
    // Every word is in it still, once.
    expect(words(written[0]!).join('')).toBe(long[0]!.text);
  });

  it('leave out a block where the person is at work, which shows at once', () => {
    const before = [p('aaaaaaaa', 'One.'), p('bbbbbbbb', 'Two.')];
    expect(edit(before, [p('aaaaaaaa', 'One more.'), p('bbbbbbbb', 'Two more.')], (block) => block === 'aaaaaaaa').map((block) => block.block)).toEqual(['bbbbbbbb']);
  });
});

describe('a block that comes in whole', () => {
  it('is a drawing, a ticked task, one that moved, and one that changed in its look alone', () => {
    const box = (x: number) => [{ id: 'k1', kind: 'box' as const, label: 'A', x, y: 0, w: 10, h: 10 }];
    const drawing = (x: number): Block => ({ id: 'dddddddd', type: 'canvas', text: 'Map', attrs: { elements: box(x), aspect: 1.6, wrap: 'inline', width: 100 } });
    const task = (done: boolean): Block => ({ id: 'tttttttt', type: 'task', text: 'Ship it', attrs: { done } });
    const written = edit([p('aaaaaaaa', 'One.'), task(false), drawing(0), p('bbbbbbbb', 'Bold here.'), p('cccccccc', 'Last.')], [p('cccccccc', 'Last.'), p('aaaaaaaa', 'One.'), task(true), drawing(40), p('bbbbbbbb', '**Bold** here.')]);
    expect(written.map((block) => [block.block, block.whole])).toEqual([
      ['cccccccc', true],
      ['tttttttt', true],
      ['dddddddd', true],
      ['bbbbbbbb', true],
    ]);
    // The cursor is at the end of a paragraph's words, and at the top of a drawing.
    expect(written.map((block) => block.words[0]!.to)).toEqual([1 + 'Last.'.length, 1 + 'Ship it'.length, 0, 1 + 'Bold here.'.length]);
  });
});

describe('the AI’s cursor', () => {
  it('goes along with the words, and stays after the last', () => {
    const written = edit([p('aaaaaaaa', 'One.')], [p('aaaaaaaa', 'One.'), p('bbbbbbbb', 'Two words here.')]);
    expect([0, 80, 159, 160, Infinity].map((elapsed) => cursorAt(written, elapsed)!.offset)).toEqual([5, 11, 11, 16, 16]);
    expect(cursorAt([], 0)).toBeUndefined();
  });
});

describe('on the page', () => {
  it('each new word has its time, and a paragraph that anyone changes meanwhile shows whole', () => {
    const before = doc([p('aaaaaaaa', 'One.'), p('bbbbbbbb', 'Two.')]);
    const after = doc([p('aaaaaaaa', 'One more.'), p('bbbbbbbb', 'Two more.')]);
    const plugin = togetherPlugin();
    let state = EditorState.create({ schema, doc: after, plugins: [plugin] });
    state = state.apply(state.tr.setMeta(togetherKey, { writing: [{ id: 'ai-1', at: 0, blocks: writingOf(before, after) }] }));
    const shown = () =>
      (plugin.props.decorations!.call(plugin, state) as DecorationSet | null)?.find().map((word) => [state.doc.textBetween(word.from, word.to), (word as unknown as { type: { attrs: { style: string } } }).type.attrs.style]);
    expect(shown()).toEqual([
      [' more', '--at: 0ms'],
      [' more', '--at: 80ms'],
    ]);
    // The text itself is all there from the start.
    expect(state.doc.textContent).toBe('One more.Two more.');
    // Typing in the first paragraph: its words show at once; the second's still come in, though it moved.
    state = state.apply(state.tr.insertText('!', 1));
    expect(shown()).toEqual([[' more', '--at: 80ms']]);
    state = state.apply(state.tr.insertText('!', state.doc.content.size - 1));
    expect(togetherIn(state).writing).toEqual([]);
    expect(shown()).toBeUndefined();
  });
});
