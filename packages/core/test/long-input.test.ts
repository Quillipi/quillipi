/**
 * Long input, read in time in step with its length (0.8.1). Each place here used a regular
 * expression that, on a long run of one character in the wrong place, tried every place in the
 * run, so its time grew with the square of the length: 100,000 characters took seconds, and a
 * megabyte would take minutes, which anyone who can send Quillipi text could use to keep it busy.
 * Each is checked on such input, and against the pattern it replaced on many short random
 * strings, so everything else reads exactly as before.
 */
import { describe, expect, it } from 'vitest';
import type { Block } from '../src/blocks.js';
import { readCredit, withCredit } from '../src/credit.js';
import { serializeInline } from '../src/inline.js';
import { parseSection, serializeSection } from '../src/markdown.js';
import { trimEnds } from '../src/text.js';
import { seeded } from './random.js';

const LONG = 100_000;
/** Far longer than any of these takes now, a few milliseconds, and far shorter than the patterns they replaced took. */
const FAST_MS = 500;

function timed(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}

/** 3,000 random strings of up to 8 of these characters, the same every run. */
function strings(chars: readonly string[], seed: number): string[] {
  const random = seeded(seed);
  return Array.from({ length: 3000 }, () => Array.from({ length: random.int(9) }, () => random.pick(chars)).join(''));
}

describe('trimEnds', () => {
  it('takes the given characters off both ends, and nothing else', () => {
    expect(trimEnds('/research/pricing/', '/')).toBe('research/pricing');
    expect(trimEnds('///', '/')).toBe('');
    expect(trimEnds('', '/')).toBe('');
    expect(trimEnds(`"'v7k2'"`, '"\'`')).toBe('v7k2');
    expect(trimEnds('\n\nFix it\n\n', '\n')).toBe('Fix it');
  });

  it('does what /^\\/+|\\/+$/g did, and a long run of slashes inside takes a moment', () => {
    for (const text of strings(['/', 'a', ' '], 1)) expect(trimEnds(text, '/'), JSON.stringify(text)).toBe(text.replace(/^\/+|\/+$/g, ''));
    const long = `a${'/'.repeat(LONG)}b`;
    expect(timed(() => expect(trimEnds(long, '/')).toBe(long))).toBeLessThan(FAST_MS);
  });
});

describe('Co-authored-by lines', () => {
  /** How a line's co-author was read, and which emails were written, before 0.8.1. */
  const BEFORE = { value: /^(.+?)\s*<([^<>\s]+)>$/, email: /^[^<>\s]+@[^<>\s]+$/ };

  it('are read as before', () => {
    for (const value of strings(['a', ' ', '<', '>', '@', '\t'], 2)) {
      const found = BEFORE.value.exec(value.trim());
      const { coAuthors } = readCredit(`Fix\n\nCo-authored-by: ${value}`);
      expect(coAuthors, JSON.stringify(value)).toEqual(found ? [{ name: found[1]!.trim(), email: found[2]! }] : undefined);
    }
  });

  it('are written for the same emails as before', () => {
    for (const email of strings(['a', '@', ' ', '<', '.'], 3)) {
      const text = withCredit('Fix', { coAgents: [], coAuthors: [{ name: 'Ann', email }] });
      expect(text.includes('Co-authored-by:'), JSON.stringify(email)).toBe(BEFORE.email.test(email.trim()));
    }
  });

  it('are read and written in a moment, however long the line', () => {
    const spaces = `Fix\n\nCo-authored-by: a${' '.repeat(LONG)}b`;
    expect(timed(() => expect(readCredit(spaces).coAuthors).toBeUndefined())).toBeLessThan(FAST_MS);
    const ats = { name: 'Ann', email: `${'@'.repeat(LONG)}<` };
    expect(timed(() => expect(withCredit('Fix', { coAgents: [], coAuthors: [ats] })).toBe('Fix'))).toBeLessThan(FAST_MS);
  });
});

describe('formatted text with spaces at its edges', () => {
  it('finds its spaces with trim, which takes off exactly the characters \\s matches', () => {
    // The split before 0.8.1 used \s; trimStart and trimEnd take off the same set, on every character.
    const disagree: string[] = [];
    for (let code = 0; code <= 0xffff; code++) {
      const ch = String.fromCharCode(code);
      if (/\s/.test(ch) !== (ch.trim() === '')) disagree.push(code.toString(16));
    }
    expect(disagree).toEqual([]);
  });

  it('moves them outside the formatting, and a long run of spaces inside takes a moment', () => {
    expect(serializeInline([{ text: '  word  ', marks: ['bold'] }])).toBe('  **word**  ');
    const long = `a${' '.repeat(LONG)}b`;
    expect(timed(() => expect(serializeInline([{ text: long, marks: ['bold'] }])).toBe(`**${long}**`))).toBeLessThan(FAST_MS);
  });
});

describe("a section's file with U+2028 or U+2029 in a line", () => {
  // A file is split into lines at \n alone, so a line can hold these two, which a pattern's . didn't
  // match: the line wasn't read as its block, and a long run before one took seconds.
  it('reads each line as its block, as GitHub does, and back exactly', () => {
    const blocks: Block[] = [
      { id: 'g2h7a3k9', type: 'h2', text: 'Plan B' },
      { id: 'c4xnf6p2', type: 'task', text: 'Ship it', attrs: { done: true } },
      { id: 'h7t2m9q4', type: 'li', text: 'one two' },
      { id: 'k3f9b2m4', type: 'ol', text: 'first second' },
      { id: 'u3x5q8r2', type: 'callout', text: 'Careful now', attrs: { kind: 'WARNING' } },
      { id: 'z9x8c7v6', type: 'code', text: 'a b', attrs: { language: 'ts' } },
    ];
    expect(parseSection(serializeSection({ blocks })).blocks).toEqual(blocks);
  });

  it('reads a long run of spaces or backticks before one in a moment', () => {
    const spaces = ' '.repeat(LONG);
    const lines = {
      h1: `#${spaces}a b ^g2h7a3k9`,
      task: `- [ ]${spaces}a b ^g2h7a3k9`,
      li: `-${spaces}a b ^g2h7a3k9`,
      ol: `1.${spaces}a b ^g2h7a3k9`,
      callout: `> [!NOTE]${spaces}a b ^g2h7a3k9`,
      code: `\`\`\`${'`'.repeat(LONG)} \nx\n${'`'.repeat(LONG + 4)}`,
    };
    for (const [type, line] of Object.entries(lines)) {
      expect(timed(() => expect(parseSection(`${line}\n`).blocks[0]?.type, type).toBe(type))).toBeLessThan(FAST_MS);
    }
  });
});
