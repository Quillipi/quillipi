/**
 * The words on a kept version's card (since 0.7.1): when the person's edit and someone else's met in
 * one block and couldn't both stay, the person's words stayed and the other version was kept for
 * them (core's Conflict). Between two people the later save stays, and the earlier one's words are
 * kept for their writer, whose card names the other person (since 0.12.0). Kept apart from the
 * margin, so they are tested in Node.
 */
import { type Block, type Conflict, formatAgo } from '@inklog/core';

/** What the card says, and which of its buttons it has besides Dismiss. */
export interface KeptWords {
  /** Its title, after ✦ when an AI's version is kept. */
  title: string;
  line: string;
  /** How to read the differences: which colour is which. */
  legend?: string;
  /** Use the kept version instead, and Merge it in. */
  use?: string;
  merge?: boolean;
  /** Put a block back that the person deleted, or delete one that the other deleted. */
  restore?: string;
  remove?: string;
}

const KINDS: Record<Block['type'], string> = {
  p: 'paragraph',
  h1: 'title',
  h2: 'heading',
  h3: 'subheading',
  li: 'item',
  ol: 'item',
  task: 'task',
  quote: 'quote',
  callout: 'callout',
  code: 'code block',
  hr: 'divider',
  table: 'table',
  image: 'image',
  canvas: 'drawing',
};

/** The longest AI name a button says in full. */
const SHORT_NAME = 14;

/**
 * Whose save met the person's words, when it was another person's (since 0.12.0): their name. A
 * person's version kept for them is always their own; the one who saved is themselves in another
 * window, or, since 0.8.0, someone else, whom the card then names. Versions kept before 0.8.0 don't
 * say, and were always two windows of one person.
 */
export function otherSaver(conflict: Conflict): string | undefined {
  const { by, savedBy } = conflict;
  if (by.kind !== 'person' || savedBy?.kind !== 'person') return undefined;
  const same = by.id || savedBy.id ? by.id === savedBy.id : by.name === savedBy.name;
  return same ? undefined : savedBy.name;
}

/** The card's words for a kept version of a block of `type`. */
export function keptWords(conflict: Conflict, type: Block['type'], now: number): KeptWords {
  const ago = formatAgo(conflict.at, now);
  const kind = KINDS[type];
  // Another person's save met your words (since 0.12.0, step T5a): the card says whose.
  const other = otherSaver(conflict);
  if (other) {
    if (conflict.how === 'replaced') return { title: 'Your version, kept for you', line: `${other}’s edit replaced it ${ago}.`, legend: `Red: ${other}’s, in the page · green: yours`, use: 'Use yours', merge: true };
    if (conflict.how === 'deleted') return { title: 'Your version, kept for you', line: `${other} deleted this ${kind} ${ago}, after you had changed it.`, restore: 'Put it back' };
    return { title: `${other} was editing this ${kind}`, line: `You deleted it, but ${other}’s edit kept it (${ago}).`, remove: 'Delete it' };
  }
  if (conflict.by.kind === 'agent') {
    const name = conflict.by.name;
    // A long name, such as "Claude via claude.ai", is in the title; the button stays short.
    const use = name.length <= SHORT_NAME ? `Use ${name}’s` : 'Use this version';
    if (conflict.how === 'replaced') return { title: `${name}’s version, kept for you`, line: `Your edit replaced it ${ago}.`, legend: `Red: yours now · green: ${name}’s`, use, merge: true };
    if (conflict.how === 'deleted') return { title: `${name}’s version, kept for you`, line: `You deleted this ${kind} ${ago}, after ${name} had changed it.`, restore: 'Put it back' };
    return { title: `${name} deleted this ${kind}`, line: `You were editing it, so it stays (${ago}).`, remove: 'Delete it' };
  }
  if (conflict.how === 'replaced') {
    return {
      title: 'Your other version, kept for you',
      line: `Two of your windows changed the same words here ${ago}. The later one is in the page.`,
      legend: 'Red: in the page · green: the other version',
      use: 'Use it',
      merge: true,
    };
  }
  if (conflict.how === 'deleted') return { title: 'Your other version, kept for you', line: `You deleted this ${kind} ${ago}, after changing it in another window.`, restore: 'Put it back' };
  return { title: `Your other window deleted this ${kind}`, line: `This one was editing it, so it stays (${ago}).`, remove: 'Delete it' };
}

/** The margin's label for a kept version's clip. */
export function clipLabel(conflict: Conflict): string {
  const other = otherSaver(conflict);
  if (other) return conflict.how === 'kept' ? `${other} was editing this, so it stays: show` : `Your version is kept for you, after ${other}’s edit: show it`;
  if (conflict.how === 'kept') return conflict.by.kind === 'agent' ? `${conflict.by.name} deleted this; you kept it: show` : 'Your other window deleted this; you kept it: show';
  return conflict.by.kind === 'agent' ? `${conflict.by.name}’s version is kept for you: show it` : 'Your other version is kept for you: show it';
}

/**
 * The section with a block put where a kept version says: in its own place when it is there, else
 * after the block it followed (at the top when that is gone too), or without it for `null`.
 */
export function withBlock(blocks: readonly Block[], id: string, block: Block | null, after: string | null | undefined): Block[] {
  const at = blocks.findIndex((candidate) => candidate.id === id);
  if (!block) return blocks.filter((candidate) => candidate.id !== id);
  const placed = { ...block, id };
  if (at >= 0) return blocks.map((candidate, index) => (index === at ? placed : candidate));
  const before = after ? blocks.findIndex((candidate) => candidate.id === after) : -1;
  return [...blocks.slice(0, before + 1), placed, ...blocks.slice(before + 1)];
}
