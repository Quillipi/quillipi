/**
 * Review (0.13.0, T6a of Design: Teams, TD12): whose commits wait for someone who can review, who
 * answers them, what a reviewer reads, and the note and messages that go with it. The rooms' and the
 * app's tests check that both go by these.
 */
import { describe, expect, it } from 'vitest';
import { LEVELS, can } from '../src/access.js';
import type { Block } from '../src/blocks.js';
import { MAX_REVIEW_NOTE, REVIEW_ID, type ReviewRule, firstLine, isReviewRule, joinMessages, mayAnswer, needsReview, reviewChanges, reviewNote } from '../src/review.js';

const RULES = [undefined, 'ais', 'everyone'] as const;

describe('whose commits wait', () => {
  it('is nobody’s without a rule, every AI’s under one, and people’s only where they can’t review', () => {
    const cases = RULES.flatMap((rule) =>
      [true, false].flatMap((reviews) => [true, false].flatMap((byAi) => [true, false].map((holdsAi) => ({ ...(rule ? { rule } : {}), reviews, byAi, holdsAi, waits: needsReview({ ...(rule ? { rule } : {}), reviews, byAi, holdsAi }) })))),
    );
    for (const { rule, reviews, byAi, holdsAi, waits } of cases) {
      if (!rule) expect(waits).toBe(false);
      else if (byAi) expect(waits).toBe(true);
      else if (reviews) expect(waits).toBe(false);
      else expect(waits).toBe(rule === 'everyone' || holdsAi);
    }
    expect(cases.filter((each) => each.waits)).toHaveLength(11);
  });

  it('knows its rules', () => {
    expect(['ais', 'everyone', 'none', '', undefined, null, 1].filter(isReviewRule)).toEqual(['ais', 'everyone']);
  });
});

describe('who answers', () => {
  it('is anyone who can review; and whoever it belongs to, with Can edit, only while no rule asks for a reviewer', () => {
    for (const rule of RULES) {
      for (const level of LEVELS) {
        for (const yours of [true, false]) {
          for (const [byAi, holdsAi] of [[true, true], [false, true], [false, false]] as const) {
            const may = mayAnswer({ ...(rule ? { rule: rule as ReviewRule } : {}), reviews: can(level, 'review'), writes: can(level, 'write'), yours, byAi, holdsAi });
            const free = !rule || (rule === 'ais' && !byAi && !holdsAi);
            expect(may, `${rule} ${level} ${yours} ${byAi} ${holdsAi}`).toBe(can(level, 'review') || (level === 'edit' && yours && free));
          }
        }
      }
    }
  });
});

describe('the note that goes back', () => {
  it('keeps its lines, and nothing that isn’t text', () => {
    expect(reviewNote('  Use rupees,\r\nnot   dollars. \n\n\n\nAnd round it.\u0007 ')).toBe('Use rupees,\nnot dollars.\n\nAnd round it.');
    expect(reviewNote(undefined)).toBe('');
    expect(reviewNote({ toString: () => 'x' })).toBe('');
    expect(reviewNote('a'.repeat(5000))).toHaveLength(MAX_REVIEW_NOTE);
  });
});

describe('messages', () => {
  it('gives a list their first line, cut short', () => {
    expect(firstLine('Set the price\n\nIn rupees')).toBe('Set the price');
    expect(firstLine(`\n${'word '.repeat(40)}`)).toBe(`${'word '.repeat(18).trim().slice(0, 89)}…`);
    expect(firstLine('')).toBe('');
  });

  it('puts a new ask’s message under the first, once', () => {
    expect(joinMessages('Set the price', 'Round it')).toBe('Set the price\n\nRound it');
    expect(joinMessages('Set the price\n\nRound it', 'In rupees')).toBe('Set the price\n\nRound it\nIn rupees');
    expect(joinMessages('Set the price\n\nRound it', 'Round it')).toBe('Set the price\n\nRound it');
    expect(joinMessages('Set the price', '  ')).toBe('Set the price');
    expect(joinMessages('', 'Round it')).toBe('Round it');
  });

  it('names a waiting commit so an address can hold it', () => {
    expect(REVIEW_ID.test('r7k2qa')).toBe(true);
    for (const name of ['r7k2q', 'v7k2qa', 'r7K2qa', 'r7k2qa/x', 'r7k2qaz']) expect(REVIEW_ID.test(name)).toBe(false);
  });
});

describe('what a reviewer reads', () => {
  const p = (id: string, text: string, type: Block['type'] = 'p'): Block => ({ id, type, text });

  it('lists each change where it reads, under its heading, with what went where it was', () => {
    const before = [p('title', 'Plan', 'h1'), p('gone', 'Out first'), p('a', 'One'), p('head', 'Money', 'h2'), p('b', 'Two'), p('c', 'Three'), p('d', 'Four'), p('last', 'Out last')];
    const after = [p('title', 'Plan', 'h1'), p('a', 'One, edited'), p('head', 'Money and *more*', 'h2'), p('c', 'Three'), p('new', 'New'), p('d', 'Four'), p('b', 'Two')];
    expect(reviewChanges(before, after).map(({ kind, id, under }) => [kind, id, under])).toEqual([
      ['removed', 'gone', undefined],
      ['edited', 'a', undefined],
      ['edited', 'head', undefined],
      ['added', 'new', 'Money and more'],
      ['removed', 'last', 'Money and more'],
      ['moved', 'b', 'Money and more'],
    ]);
    // The title didn't change, so the first edit is apart from what went at the top; the heading is right after it.
    expect(reviewChanges(before, after)[1]).toEqual({ kind: 'edited', id: 'a', before: before[2], after: after[1] });
    expect(reviewChanges(before, after).map(({ apart }) => apart ?? false)).toEqual([false, false, false, true, true, false]);
  });

  it('says a numbered line’s number in its list, as it is after the commit, or was for one that goes', () => {
    const before = [p('a', 'One', 'ol'), p('b', 'Two', 'ol'), p('c', 'Three', 'ol'), p('x', 'Between'), p('d', 'First again', 'ol')];
    const after = [p('a', 'One', 'ol'), p('new', 'One and a half', 'ol'), p('c', 'Three!', 'ol'), p('x', 'Between'), p('d', 'First, again', 'ol')];
    expect(reviewChanges(before, after).map(({ kind, id, number }) => [kind, id, number])).toEqual([
      ['removed', 'b', 2],
      ['added', 'new', 2],
      ['edited', 'c', 3],
      ['edited', 'd', 1],
    ]);
  });

  it('is nothing for the same text, all new for a new section and all gone for a deleted one', () => {
    const blocks = [p('a', 'One'), p('b', 'Two')];
    expect(reviewChanges(blocks, blocks)).toEqual([]);
    expect(reviewChanges([], blocks).map(({ kind }) => kind)).toEqual(['added', 'added']);
    expect(reviewChanges(blocks, []).map(({ kind }) => kind)).toEqual(['removed', 'removed']);
  });
});
