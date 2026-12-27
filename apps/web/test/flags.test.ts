/**
 * Where the name on someone's cursor goes (0.13.1, editor/flags.ts), so it covers none of the page's
 * words. The page here has lines 28 px apart, 20 px tall, as the app's text has, and 700 px wide.
 */
import { describe, expect, it } from 'vitest';
import { type Box, FLAG_HEIGHT, covers, placeFlag } from '../src/editor/flags';

const PAGE = 700;
const WIDTH = 120;
/** A line of words from the page's left edge to `right`, whose top is at `top`. */
const line = (top: number, right: number): Box => ({ left: 0, top, right, bottom: top + 20 });
const cursor = (left: number, top: number): Box => ({ left, top, right: left, bottom: top + 20 });
const flag = (at: Box, words: Box[], more: Partial<Parameters<typeof placeFlag>[0]> = {}) => placeFlag({ cursor: at, width: WIDTH, page: PAGE, words, flags: [], ...more });

/** A paragraph of three lines, the last ending at 400, with a line above it and one below, and the usual space between paragraphs. */
const PARAGRAPH = [line(100, 690), line(128, 680), line(156, 400)];
const AROUND = [line(59, 600), ...PARAGRAPH, line(197, 650)];

describe('the name on a cursor', () => {
  it('is above it on a paragraph’s first line, in the space before the paragraph', () => {
    const { place, box } = flag(cursor(300, 100), AROUND);
    expect(place).toBe('above');
    expect(box).toEqual({ left: 299, top: 100 - FLAG_HEIGHT, right: 299 + WIDTH, bottom: 100 });
  });

  it('is after it where the line’s words end, as while someone types on', () => {
    const { place, box } = flag(cursor(400, 156), AROUND);
    expect(place).toBe('after');
    expect(box.left).toBeGreaterThan(400);
    expect(AROUND.some((words) => covers(box, words))).toBe(false);
  });

  it('is under it on a paragraph’s last line, in its words or at the page’s side', () => {
    expect(flag(cursor(200, 156), AROUND).place).toBe('under');
    const full = [...AROUND.slice(0, 3), line(156, 690), line(197, 650)];
    const { place, box, shifted } = flag(cursor(690, 156), full);
    expect([place, box.right, shifted]).toEqual(['under', PAGE, true]);
  });

  it('is a small mark between the lines for an AI in the middle of a paragraph, and stays above for a person', () => {
    const ai = flag(cursor(300, 128), AROUND, { ai: true });
    expect(ai.place).toBe('small');
    expect(AROUND.some((words) => covers(ai.box, words))).toBe(false);
    expect(flag(cursor(300, 128), AROUND).place).toBe('above');
  });

  it('is under an AI’s words while they come in, and goes where it covers none once they are there', () => {
    expect(flag(cursor(300, 128), AROUND, { ai: true, comes: true }).place).toBe('under');
    expect(flag(cursor(400, 156), AROUND, { ai: true }).place).toBe('after');
  });

  it('covers no words of the list item before it', () => {
    const items = [line(100, 300), line(130, 280), line(160, 310)];
    expect(flag(cursor(280, 130), items).place).toBe('after');
    expect(flag(cursor(100, 130), items, { ai: true }).place).toBe('small');
  });

  it('goes around the names already there, and over them last of all', () => {
    const first = flag(cursor(300, 100), AROUND);
    const second = flag(cursor(340, 100), AROUND, { flags: [first.box] });
    expect(covers(second.box, first.box)).toBe(false);
    const middle = [flag(cursor(300, 128), AROUND).box];
    for (const x of [310, 320]) middle.push(flag(cursor(x, 128), AROUND, { flags: middle }).box);
    expect(middle.map((box) => box.top)).toEqual([110, 91, 72]);
  });
});
