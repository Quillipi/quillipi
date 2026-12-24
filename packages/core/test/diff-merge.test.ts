import { describe, expect, it } from 'vitest';
import type { Block } from '../src/blocks.js';
import { countChanges, diffBlocks, inlineDiff, lineDiff, wordDiff } from '../src/diff.js';
import { mergeBlocks } from '../src/merge.js';
import { removalKey, stagedBlocks } from '../src/partial.js';
import { seeded } from './random.js';

const p = (id: string, text = id): Block => ({ id, type: 'p', text });
const ids = (blocks: Block[]) => blocks.map((block) => block.id).join(' ');

describe('diffBlocks', () => {
  it('finds added, modified, moved and removed blocks', () => {
    const base = [p('a'), p('b'), p('c'), p('d')];
    const current = [p('a'), p('c'), p('b', 'B!'), p('e')];
    const diff = diffBlocks(base, current);
    expect([...diff.changes]).toEqual([
      ['c', 'moved'],
      ['b', 'modified'],
      ['e', 'added'],
    ]);
    expect(diff.removed).toEqual([{ after: 'c', blocks: [p('d')] }]);
    expect(countChanges(diff)).toEqual({ added: 1, modified: 1, moved: 1, removed: 1 });
  });

  it('reports the fewest moves', () => {
    const base = 'abcdef'.split('').map((id) => p(id));
    const current = 'bcdefa'.split('').map((id) => p(id));
    expect([...diffBlocks(base, current).changes]).toEqual([['a', 'moved']]);
  });
});

describe('wordDiff', () => {
  it('marks changed words only', () => {
    expect(wordDiff('Launch in May with ads.', 'Launch in June with ads.')).toEqual([
      { kind: 'same', text: 'Launch in ' },
      { kind: 'removed', text: 'May' },
      { kind: 'added', text: 'June' },
      { kind: 'same', text: ' with ads.' },
    ]);
  });
});

describe('mergeBlocks', () => {
  const base = [p('a'), p('b'), p('c')];

  it('combines edits to different blocks', () => {
    const { blocks, conflicts } = mergeBlocks(base, [p('a', 'A1'), p('b'), p('c')], [p('a'), p('b'), p('c', 'C2')]);
    expect(blocks).toEqual([p('a', 'A1'), p('b'), p('c', 'C2')]);
    expect(conflicts).toEqual([]);
  });

  it('keeps theirs when both sides changed a block, and says so', () => {
    const { blocks, conflicts } = mergeBlocks(base, [p('a', 'mine'), p('b'), p('c')], [p('a', 'theirs'), p('b'), p('c')]);
    expect(blocks[0]).toEqual(p('a', 'theirs'));
    expect(conflicts).toEqual(['a']);
  });

  it('lets an edit beat a delete, on either side', () => {
    expect(ids(mergeBlocks(base, [p('a'), p('c')], [p('a'), p('b', 'edited'), p('c')]).blocks)).toBe('a b c');
    expect(ids(mergeBlocks(base, [p('a'), p('b', 'edited'), p('c')], [p('a'), p('c')]).blocks)).toBe('a b c');
    expect(ids(mergeBlocks(base, [p('a'), p('c')], [p('a'), p('b'), p('c')]).blocks)).toBe('a c');
  });

  it('places blocks only ours added or moved after their predecessor in ours', () => {
    const ours = [p('a'), p('x'), p('c'), p('b')];
    const theirs = [p('y'), p('a'), p('b'), p('c')];
    expect(ids(mergeBlocks(base, ours, theirs).blocks)).toBe('y a x c b');
  });

  it('with nothing on one side, the result is the other side', () => {
    const random = seeded(11);
    for (let i = 0; i < 500; i++) {
      const edited = base.filter(() => random.next() < 0.8).map((block) => (random.next() < 0.3 ? p(block.id, 'edit') : block));
      if (random.next() < 0.5) edited.push(p(`n${i}`));
      expect(mergeBlocks(base, base, edited).blocks).toEqual(edited);
      expect(mergeBlocks(base, edited, base).blocks).toEqual(edited);
    }
  });
});

describe('stagedBlocks', () => {
  const base = [p('a'), p('b'), p('c'), p('d'), p('e')];
  // a edited, x added, b moved below d, e removed, y added at the end.
  const work = [p('a', 'A!'), p('x'), p('c'), p('d'), p('b'), p('y')];

  it('applies only the included changes', () => {
    const include = new Set(['a', 'y', removalKey('e')]);
    expect(stagedBlocks(base, work, (key) => include.has(key))).toEqual([p('a', 'A!'), p('b'), p('c'), p('d'), p('y')]);
  });

  it('includes moves on their own', () => {
    expect(ids(stagedBlocks(base, work, (key) => key === 'b'))).toBe('a c d b e');
  });

  it('equals work when everything is included, and base when nothing is', () => {
    const random = seeded(5);
    for (let i = 0; i < 500; i++) {
      const shuffled = [...base].sort(() => random.next() - 0.5).filter(() => random.next() < 0.8);
      const next = shuffled.map((block) => (random.next() < 0.3 ? p(block.id, 'edit') : block));
      next.splice(random.int(next.length + 1), 0, p(`n${i}`));
      expect(stagedBlocks(base, next, () => true)).toEqual(next);
      expect(stagedBlocks(base, next, () => false)).toEqual(base);
    }
  });
});

describe('inlineDiff, for a reviewer (0.13.0)', () => {
  const read = (before: string, after: string) =>
    inlineDiff(before, after).map(({ kind, text, marks, href }) => `${kind === 'same' ? '' : kind === 'added' ? '+' : '-'}${text}${marks.length ? `{${marks.join()}}` : ''}${href ? `<${href}>` : ''}`);

  it('marks the words that changed, and reads words replaced side by side as one replacement', () => {
    expect(read('Open in Mumbai first.', 'Open in Pune first.')).toEqual(['Open in ', '-Mumbai', '+Pune', ' first.']);
    expect(read('We open in Navi Mumbai first.', 'We open in New Delhi first.')).toEqual(['We open in ', '-Navi Mumbai', '+New Delhi', ' first.']);
    // A word taken out beside one replaced stays apart from it: the space between them is in both.
    expect(read('One two three', 'One 2')).toEqual(['One ', '-two three', '+2']);
    expect(read('', 'New words')).toEqual(['+New words']);
    expect(read('Old words', '')).toEqual(['-Old words']);
    expect(read('Same', 'Same')).toEqual(['Same']);
  });

  it('shows what only looks different: a word made bold, and a link whose words stay but whose address changes', () => {
    expect(read('Pay **now** please', 'Pay now please')).toEqual(['Pay ', '-now{bold}', '+now', ' please']);
    expect(read('Read [the terms](https://acme.in/terms) first', 'Read [the terms](https://elsewhere.example/terms) first')).toEqual([
      'Read ',
      '-the terms<https://acme.in/terms>',
      '+the terms<https://elsewhere.example/terms>',
      ' first',
    ]);
  });

  it('compares two very long texts without stalling, as one replacement', () => {
    const long = (word: string) => Array.from({ length: 3000 }, (_, index) => `${word}${index}`).join(' ');
    const started = Date.now();
    const parts = inlineDiff(long('a'), long('b'));
    expect(parts.map((part) => part.kind)).toEqual(['removed', 'added']);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('lineDiff', () => {
  it('goes line by line, for code', () => {
    expect(lineDiff('a\nb\nc', 'a\nB\nc\nd').map(({ kind, text }) => `${kind} ${text}`)).toEqual(['same a', 'removed b', 'added B', 'same c', 'added d']);
    expect(lineDiff('', 'x')).toEqual([{ kind: 'removed', text: '' }, { kind: 'added', text: 'x' }]);
    expect(lineDiff('x', 'x')).toEqual([{ kind: 'same', text: 'x' }]);
  });
});
