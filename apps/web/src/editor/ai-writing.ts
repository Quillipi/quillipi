/**
 * An AI's edit shown as it writes (since 0.12.1, step T5b of Design: Teams, TD11; Karan's choice,
 * word by word): its new words come in one after another behind an orange cursor with its name, each
 * glowing orange and fading in 4 seconds, and a whole edit takes WRITES_MS at most, however long.
 *
 * The text itself is on the page at once, as any change is. Only how it looks waits, by decorations
 * that each have their time (presence.ts, editor.css), so nothing that saves, merges or undoes ever
 * meets a word that isn't there yet; and a paragraph that you or anyone changes meanwhile shows whole
 * at once. Kept apart from the page, so it runs in tests without one.
 */
import { type Spot, diffBlocks, hunks, wordTokens } from '@inklog/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { docToBlocks } from './convert';
import { endOf } from './presence';

/** A whole edit has come in after this long, at most: long enough to see where and what it writes, and never a wait to read it (Karan's choice, 2026-12-24; 1.6 s in 0.12.1). */
export const WRITES_MS = 3000;
/** How long each word glows, from when it comes in (editor.css). */
export const GLOWS_MS = 4000;
/** The pace of a short edit, for each word. */
const WORD_MS = 80;
/** A long edit comes in several words at a time, in this many steps at most: about one for every other frame. */
const MAX_STEPS = 100;

/** Sent when an AI's edit has come in on the page that is open, for screen readers (People.tsx). */
export const AI_WROTE_EVENT = 'inklog:ai-wrote';
export interface AiWrote {
  name: string;
  /** How many blocks it changed. */
  blocks: number;
}

/** New words that come in together: where they are in their block, as the editor counts from its start, and when, in milliseconds from the edit. With no length, a place where words went, which only the cursor visits. */
export interface NewWords {
  from: number;
  to: number;
  at: number;
}

/** A block an AI wrote in, and how that comes in. */
export interface WrittenBlock {
  block: string;
  /** The block as the AI left it: once anyone changes it again, it shows whole. */
  node: PMNode;
  words: NewWords[];
  /** It glows as a whole: a drawing or an image, or a block that moved, or changed in its look alone. */
  whole?: true;
}

/** One AI chat's latest edit in the section, while it comes in and glows. */
export interface Writing {
  /** The chat (core's aiChatId), and when its edit came, by this device's clock. */
  id: string;
  at: number;
  blocks: WrittenBlock[];
}

/**
 * How an AI's edit comes in, from the page before it and after it: each block it changed, in page
 * order, with its new words. `skip` names blocks that show it at once.
 */
export function writingOf(before: PMNode, after: PMNode, skip: (block: string) => boolean = () => false): WrittenBlock[] {
  const was = new Map<string, PMNode>();
  before.forEach((node) => was.set(node.attrs.id, node));
  const { changes } = diffBlocks(docToBlocks(before), docToBlocks(after));
  const found: { block: string; node: PMNode; words: [number, number][] }[] = [];
  after.forEach((node) => {
    const block: string = node.attrs.id;
    const change = changes.get(block);
    if (change && !skip(block)) found.push({ block, node, words: change === 'moved' ? [] : wordsIn(was.get(block), node) });
  });

  // Every word gets its turn, in page order; past MAX_STEPS words, several share one.
  const turns = found.reduce((count, { words }) => count + Math.max(1, words.length), 0);
  const together = Math.ceil(turns / MAX_STEPS);
  const pace = Math.min(WORD_MS, WRITES_MS / Math.ceil(turns / together));
  let turn = 0;
  const next = () => Math.round(Math.floor(turn++ / together) * pace);
  return found.map(({ block, node, words }) => {
    if (!words.length) {
      const end = endOf(node);
      return { block, node, words: [{ from: end, to: end, at: next() }], whole: true as const };
    }
    const joined: NewWords[] = [];
    for (const [from, to] of words) {
      const at = next();
      const last = joined.at(-1);
      if (last?.at === at && last.to === from) last.to = to;
      else joined.push({ from, to, at });
    }
    return { block, node, words: joined };
  });
}

/** How long an edit takes to come in: when its last words do. */
export function writesFor(blocks: readonly WrittenBlock[]): number {
  return blocks.at(-1)?.words.at(-1)?.at ?? 0;
}

/** Where the AI's cursor is this long into its edit: after the last words that came in. */
export function cursorAt(blocks: readonly WrittenBlock[], elapsed: number): Spot | undefined {
  let spot: Spot | undefined;
  for (const { block, words } of blocks) {
    for (const { to, at } of words) {
      if (at > elapsed && spot) return spot;
      spot = { block, offset: to };
    }
  }
  return spot;
}

/** The words in a block that weren't in it before, as places in it; none when its words are as they were. */
function wordsIn(before: PMNode | undefined, after: PMNode): [number, number][] {
  if (after.isTextblock) return newWords(before?.isTextblock ? textOf(before) : '', textOf(after), 1);
  return after.type.name === 'table' ? wordsInTable(before?.type === after.type ? before : undefined, after) : [];
}

/** A table's new words, cell by cell. Rows that changed one for one are compared; any others are new. */
function wordsInTable(before: PMNode | undefined, after: PMNode): [number, number][] {
  const old = before ? cellsOf(before) : [];
  const now = cellsOf(after);
  const same = (a: Cell[], b: Cell[]) => a.length === b.length && a.every((cell, column) => cell.text === b[column]!.text);
  return hunks(old, now, same).flatMap(({ aStart, aEnd, bStart, bEnd }) =>
    now.slice(bStart, bEnd).flatMap((row, index) => {
      const was = aEnd - aStart === bEnd - bStart ? old[aStart + index] : undefined;
      return row.flatMap(({ text, start }, column) => newWords(was?.[column]?.text ?? '', text, start));
    }),
  );
}

interface Cell {
  text: string;
  /** Where its words start in the table. */
  start: number;
}

function cellsOf(table: PMNode): Cell[][] {
  const rows: Cell[][] = [];
  table.forEach((row, rowAt) => {
    const cells: Cell[] = [];
    // Past the starts of the table, the row, the cell and the paragraph in it.
    row.forEach((cell, cellAt) => cells.push({ text: cell.firstChild ? textOf(cell.firstChild) : '', start: rowAt + cellAt + 4 }));
    rows.push(cells);
  });
  return rows;
}

/** A text's new stretches over an earlier one: each word with the spaces after it, and an empty one where words only went. `start` is where the text starts in its block. */
function newWords(before: string, after: string, start: number): [number, number][] {
  const tokens = wordTokens(after);
  const starts = [0];
  for (const token of tokens) starts.push(starts.at(-1)! + token.length);
  const stretches: [number, number][] = [];
  for (const { bStart, bEnd } of hunks(wordTokens(before), tokens, (a, b) => a === b)) {
    const last = stretches.at(-1);
    // Two new words with only the same space between them are one stretch.
    if (last && !after.slice(last[1], starts[bStart]).trim()) last[1] = starts[bEnd]!;
    else stretches.push([starts[bStart]!, starts[bEnd]!]);
  }
  return stretches.flatMap(([from, to]) => {
    const words = [...after.slice(from, to).matchAll(/\s*\S+\s*/g)].map((word): [number, number] => [from + word.index, from + word.index + word[0].length]);
    return (words.length ? words : [[from, to] as [number, number]]).map(([a, b]): [number, number] => [start + a, start + b]);
  });
}

/** A paragraph's text, with a character for anything in it that isn't text, so places in one are places in the other. */
function textOf(node: PMNode): string {
  return node.textBetween(0, node.content.size, undefined, '\ufffc');
}
