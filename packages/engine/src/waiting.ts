/**
 * Commits that wait for review, as the engine keeps them (since 0.13.0, step T6a of Design: Teams;
 * core's review.ts says who waits and who answers).
 *
 * A waiting commit is sealed: what it holds is kept as it was when it was asked, the sections it
 * changes whole, in a file of its own under `.inklog/waiting/`, and never read from the text again. So
 * a reviewer approves exactly what they read, whatever anyone types in the same paragraphs meanwhile.
 * Its record, small, is in local state with everything else that isn't committed: who asked, the
 * message, why it waits, and each of its changes with who had made it by then. The changes themselves
 * stay in the notebook's text, uncommitted, where everyone reads them; no other commit takes them until
 * this one is answered.
 *
 * Before 0.13.0 a held change was a list of blocks in one section, committed as they were when someone
 * approved it: a commit across two sections waited as two, and words typed after the reviewer read it
 * went in with it.
 */
import type { Answer, Block, PendingChange, TreeItem } from '@inklog/core';
import { LAYOUT } from './store.js';

export const WAITING_DIR = `${LAYOUT.local}/waiting`;
/** The most commits that wait in one notebook at once. */
export const MAX_WAITING = 200;
/** Answers kept for a page still open on a commit that was answered, and for how long. */
export const MAX_ANSWERED = 50;
export const ANSWERED_KEPT_MS = 30 * 24 * 60 * 60_000;
/** Commits sent back that are kept for whoever they came back to, at most. */
export const MAX_SENT_BACK = 50;

/** One change in a waiting commit: what it is, everyone who had made it when it was asked, by maker key, the last to change it last, and the change count then. */
export interface WaitingPart {
  change: PendingChange['change'];
  by: string[];
  n: number;
}

/** A commit that waits for an answer, in local state. */
export interface WaitingRecord {
  id: string;
  /** Goes up each time it is asked again, so an answer is always to what was read. */
  version: number;
  /** Who asked, by maker key: a person, or an AI's chat. */
  by: string;
  /** For an AI's, the name it asked under, which its commit credits. */
  agent?: string;
  message: string;
  /** When it was asked, the last time. */
  at: number;
  /** Why it waits, each a phrase after "It" (core's WaitingCommit). */
  reasons: string[];
  /** Its changes, each as `section key`. */
  parts: Record<string, WaitingPart>;
  /** Everyone who made them, by maker key, the first to change first: whom its commit credits. */
  makers: string[];
}

/** One section as a waiting commit has it. */
export interface SealedSection {
  file: string;
  frontMatter: string;
  blocks: Block[];
}

/**
 * What a waiting commit holds, as it was asked: each section it changes, whole, but for one it
 * deletes; and, when it changes them, the folders and order, and the notebook's AI instructions (null
 * when it takes them away).
 */
export interface Sealed {
  sections: Record<string, SealedSection>;
  arrangement?: { files: Record<string, string>; tree: TreeItem[] };
  agents?: { text: string | null };
}

/** How a commit that waited was answered, by whom, kept a while for a page still open on it. */
export interface AnsweredRecord {
  id: string;
  how: Answer;
  message: string;
  by: string;
  agent?: string;
  answeredBy: string;
  at: number;
  oid?: string;
  note?: string;
  out?: true;
}

/** A commit sent back, kept for the person it came back to, `for`, until they have seen to it. */
export interface SentBackRecord {
  id: string;
  message: string;
  by: string;
  agent?: string;
  from: string;
  for: string;
  note: string;
  at: number;
  out?: true;
  /** The blocks it changed, as `section block`: asking again, or committing, any of them has seen to it. */
  slots: string[];
}

/** A change held before 0.13.0: some blocks of one section, committed as they were when it was approved. */
export interface HeldBefore {
  section: string;
  keys: string[];
  reasons: string[];
  message: string;
  agent: string;
  at: number;
  by?: string;
}

export function waitingFile(id: string): string {
  return `${WAITING_DIR}/${id}.json`;
}

/** What a waiting commit holds, from its file; undefined when it can't be read. */
export function readSealed(text: string | undefined): Sealed | undefined {
  try {
    const value = JSON.parse(text ?? '') as Partial<Sealed> | null;
    if (!value || typeof value !== 'object' || typeof value.sections !== 'object' || !value.sections) return undefined;
    const fine = Object.values(value.sections).every((section) => section && typeof section.file === 'string' && typeof section.frontMatter === 'string' && Array.isArray(section.blocks));
    if (!fine) return undefined;
    const { arrangement, agents } = value;
    return {
      sections: value.sections,
      ...(arrangement && typeof arrangement.files === 'object' && Array.isArray(arrangement.tree) ? { arrangement } : {}),
      ...(agents && (agents.text === null || typeof agents.text === 'string') ? { agents } : {}),
    };
  } catch {
    return undefined;
  }
}

/**
 * Held changes from before 0.13.0 that were one commit: an AI's commit held each section apart, one
 * right after the other, with the same message.
 */
export function joinHeld(held: readonly HeldBefore[]): HeldBefore[][] {
  const groups: HeldBefore[][] = [];
  for (const item of held) {
    const last = groups.at(-1)?.at(-1);
    if (last && last.by === item.by && last.message === item.message && last.agent === item.agent && Math.abs(item.at - last.at) < 1000) groups.at(-1)!.push(item);
    else groups.push([item]);
  }
  return groups;
}

/** The block a reason to wait is about, for a cut or a deletion ("cuts ^p4 from 60 to 20 words"); undefined for a rule. */
export function reasonBlock(reason: string): string | undefined {
  return /^(?:deletes|cuts) \^([0-9a-z]+)/.exec(reason)?.[1];
}
