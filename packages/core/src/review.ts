/**
 * Review (since 0.13.0, step T6a of Design: Teams, TD12): whose commits wait for someone who can
 * review, who answers them, and what the reviewer reads.
 *
 * Like a sealed envelope on the reviewer's desk. Until now a helper wrote in the register in ink. In a
 * notebook whose commits need review, the page goes into an envelope instead, exactly as it was when
 * they asked. The reviewer opens it, sees the old line beside the new one, and stamps it, which puts
 * just that page in the register, or hands it back with a note. What anyone writes on the same page
 * after it was sealed stays outside the envelope.
 *
 *   a commit waits    when the notebook's rule says so: every AI's (`ais`), or everyone's who can't
 *                     review (`everyone`), which takes in the AIs' too; an AI set to Commits wait for
 *                     you, or under a rule for AIs that says so (ai-rules.ts); and an AI's risky cut
 *   it is answered    by anyone who can review the notebook; and by the one it belongs to, the person
 *                     who asked or whose AI did, once no rule needs a reviewer for it
 *
 * The app and the rooms ask these same functions, so a button never offers what the room refuses.
 */
import type { Block } from './blocks.js';
import { diffBlocks } from './diff.js';
import { inlineToPlain } from './inline.js';
import type { Maker } from './protocol.js';

/** Whose commits need review in a notebook: AIs', or everyone's who can't review it. None: nobody's. */
export type ReviewRule = 'ais' | 'everyone';

export function isReviewRule(value: unknown): value is ReviewRule {
  return value === 'ais' || value === 'everyone';
}

/** Each choice as a notebook's Review tab names it, and what it does. */
export const REVIEW_WORDS: Record<ReviewRule | 'none', { name: string; text: string }> = {
  none: { name: 'Nobody’s', text: 'Commits go straight into the history.' },
  ais: { name: 'AIs’', text: 'Every AI commit waits, and so does a person’s commit that takes in an AI’s work.' },
  everyone: { name: 'Everyone’s', text: 'AIs’, and those of everyone who can edit but not review.' },
};

/** A commit as the rule looks at it. */
export interface ReviewCase {
  /** The notebook's rule, if it has one. */
  rule?: ReviewRule;
  /** Whether the person who commits can review the notebook. */
  reviews: boolean;
  /** An AI commits, by its own tool. */
  byAi: boolean;
  /** It holds an AI's work, whoever commits it. */
  holdsAi: boolean;
}

/**
 * Whether the notebook's rule has a commit wait for someone who can review. People who can review
 * never wait; their AIs do, for them or another reviewer. Where only AIs' commits need review, a
 * person's that takes in an AI's work waits too: else committing it for the AI would be a way round.
 */
export function needsReview({ rule, reviews, byAi, holdsAi }: ReviewCase): boolean {
  if (!rule) return false;
  if (byAi) return true;
  return !reviews && (rule === 'everyone' || holdsAi);
}

/** Someone looking at a waiting commit: what they may do in the notebook, and whether it is theirs. */
export interface Answerer {
  rule?: ReviewRule;
  reviews: boolean;
  /** They can edit the notebook. */
  writes: boolean;
  /** They asked for it, or their AI did. */
  yours: boolean;
  byAi: boolean;
  holdsAi: boolean;
}

/**
 * Whether someone may approve a waiting commit or send it back: anyone who can review; and the one it
 * belongs to, while no rule needs a reviewer for it, as with an AI they set to Commits wait for you.
 */
export function mayAnswer({ rule, reviews, writes, yours, byAi, holdsAi }: Answerer): boolean {
  return reviews || (writes && yours && !needsReview({ ...(rule ? { rule } : {}), reviews, byAi, holdsAi }));
}

/** The longest note that goes back with a commit. */
export const MAX_REVIEW_NOTE = 1000;

/** A note as it is kept: tidied, on as many lines as it was written, and no longer than MAX_REVIEW_NOTE. */
export function reviewNote(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]+/g, ' ')
    .split('\n')
    .map((line) => line.replace(/ +/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_REVIEW_NOTE)
    .trimEnd();
}

/** A waiting commit's name in its page's address: 'r' and 5 letters or digits, such as r7k2qa. */
export const REVIEW_ID = /^r[0-9a-z]{5}$/;

/** A commit that waits for an answer, as one person sees it in the notebook's info. */
export interface WaitingCommit {
  /** Its name, which its page's address ends with: `/n/roadmap/review/r7k2qa`. */
  id: string;
  /** Goes up each time it is asked again with newer words, so an answer is always to what was read. */
  version: number;
  message: string;
  /** Who asked: a person, or an AI, with whom it works for. */
  by: Maker;
  /** They asked for it, or their AI did: they may take it back, and ask again. */
  yours?: true;
  /** It holds an AI's work, which a rule for AIs' commits covers whoever asked. */
  ai?: true;
  /** When it was asked, the last time. */
  at: number;
  /** Why it waits, each a phrase after "It": "waits since AI commits need review here", "cuts ^p4 from 60 to 20 words". */
  reasons: string[];
  /** How many changes it holds. */
  count: number;
  /** The sections it changes, in the notebook's order, with how many changes in each. */
  sections: { id: string; title: string; count: number }[];
  /** It changes the folders or the order. */
  layout?: true;
  /** Everyone else whose work it holds. */
  with?: Maker[];
  /** How many of its paragraphs changed again since it was asked: those words aren't in it. */
  newer?: number;
}

/** One change a waiting commit makes, in the order its section reads. */
export interface ReviewChange {
  kind: 'added' | 'edited' | 'moved' | 'removed';
  /** The block's permanent ID. */
  id: string;
  /** As it is in the last commit; none for a new block. */
  before?: Block;
  /** As the commit would leave it; none for a removed one. */
  after?: Block;
  /** The nearest heading above it, so a reader knows where they are; none under the title alone. */
  under?: string;
  /** Text that didn't change lies between it and the change before it. */
  apart?: true;
  /** For a numbered line, its number in its list. */
  number?: number;
  /** It changed again since it was asked, and those words aren't in the commit. */
  newer?: true;
}

/** What a waiting commit changes in one section. */
export interface ReviewSection {
  id: string;
  title: string;
  /** The folder it is in, by path; "" for the top. */
  folder: string;
  /** The commit makes the section, or deletes it whole. */
  what?: 'made' | 'deleted';
  changes: ReviewChange[];
  /** Whether the section is still in the notebook, to be opened. */
  open: boolean;
}

/** How a commit that waited was answered: approved, sent back, taken back by who asked, or gone with a section that was deleted. */
export type Answer = 'approved' | 'sent-back' | 'taken-back' | 'gone';

/** A commit that waited, once it is answered, for its page and whoever still has it open. */
export interface AnsweredCommit {
  id: string;
  how: Answer;
  message: string;
  /** Who asked, and who answered. */
  by: Maker;
  answeredBy: Maker;
  at: number;
  /** The commit it went in as. */
  number?: number;
  /** The note it was sent back with, and whether its changes were taken out of the text too. */
  note?: string;
  out?: true;
}

/** A waiting commit as its page shows it: what it would change, against the last commit now; or how it was answered. */
export type ReviewPage = { waiting: WaitingCommit; sections: ReviewSection[]; layout: string[] } | { answered: AnsweredCommit };

/** A commit that was sent back to someone, theirs or their AI's, until they have seen to it. */
export interface SentBack {
  id: string;
  message: string;
  /** Who had asked, and who sent it back. */
  by: Maker;
  from: Maker;
  note: string;
  at: number;
  /** Its changes were taken out of the text too. */
  out?: true;
}

/** A waiting commit as Home's cards carry it, the same for everyone who can see the notebook, so it names people and not "you". */
export interface WaitingBrief {
  id: string;
  message: string;
  at: number;
  /** Who asked: a person, by GitHub number, or an AI, with whom it works for. */
  by: Maker;
  ai?: true;
  count: number;
  /** The sections it changes, by title. */
  sections: string[];
}

/**
 * What a commit does to one section, change by change in the order the section reads after it, each
 * with the block before and after: what a reviewer reads. A block that went is listed where it was.
 */
export function reviewChanges(before: readonly Block[], after: readonly Block[]): ReviewChange[] {
  const { changes, removed } = diffBlocks(before, after);
  const old = new Map(before.map((block) => [block.id, block]));
  const gone = new Map(removed.map(({ after: place, blocks }) => [place, blocks]));
  const [was, now] = [listNumbers(before), listNumbers(after)];
  const list: ReviewChange[] = [];
  let heading = '';
  /** Whether unchanged text has passed since the last change. */
  let between = false;
  const add = (change: ReviewChange) => {
    const number = (change.after ? now : was).get(change.id);
    list.push({ ...change, ...(heading ? { under: heading } : {}), ...(between && list.length ? { apart: true as const } : {}), ...(number ? { number } : {}) });
    between = false;
  };
  const without = (place: string | null) => {
    for (const block of gone.get(place) ?? []) add({ kind: 'removed', id: block.id, before: block });
  };
  without(null);
  for (const block of after) {
    const change = changes.get(block.id);
    if (change === 'added') add({ kind: 'added', id: block.id, after: block });
    else if (change) add({ kind: change === 'modified' ? 'edited' : 'moved', id: block.id, before: old.get(block.id)!, after: block });
    else between = true;
    // A change to a heading is under the one above it, and what follows it is under it.
    if (block.type === 'h2' || block.type === 'h3') heading = inlineToPlain(block.text);
    without(block.id);
  }
  return list;
}

/** The number each numbered line has in its list, as the page counts: a list ends at anything else. */
function listNumbers(blocks: readonly Block[]): Map<string, number> {
  const numbers = new Map<string, number>();
  let count = 0;
  for (const block of blocks) {
    count = block.type === 'ol' ? count + 1 : 0;
    if (count) numbers.set(block.id, count);
  }
  return numbers;
}

/** A message's first line, short enough for a list or a sentence. */
export function firstLine(message: string, most = 90): string {
  const line = message.trim().split('\n')[0]!.replace(/\s+/g, ' ').trim();
  return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line;
}

/**
 * The message of a commit asked again: the first one stays its first line, and a new one joins below,
 * once, so the reviewer reads what each ask was for.
 */
export function joinMessages(first: string, again: string): string {
  const [old, more] = [first.trim(), again.trim()];
  if (!more || old === more || old.split('\n').some((line) => line.trim() === more)) return old;
  if (!old) return more;
  return `${old}${old.includes('\n\n') ? '\n' : '\n\n'}${more}`;
}
