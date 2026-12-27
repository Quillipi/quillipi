/**
 * AIs seen live (since 0.12.1, step T5b of Design: Teams, TD11): which AI chats are at work in a
 * notebook now, and where. An AI has no page open and no cursor of its own; all Quillipi hears of it
 * is its calls. So it counts as here for a while after each call, in the sections that call named:
 * reading them, or writing in them. The engine says so in the notebook's info, which every open page
 * hears after each call anyway (engine.ts, aisHere), and each page works out from there, by its own
 * clock, what still holds. Kept pure, so the engine and the app share one set of rules.
 */
import { type Block, isTextBlock } from './blocks.js';
import { wordDiff } from './diff.js';
import { inlineToPlain } from './inline.js';
import { textFingerprint } from './instructions.js';
import type { AgentActor, AiPerson } from './protocol.js';

/** An AI chat is here for this long after its last call: as long as `here now` tells other AIs of it. */
export const AI_HERE_MS = 5 * 60_000;
/** Quiet for this long, its face fades, as a person's does while their page is behind other windows. */
export const AI_QUIET_MS = 60_000;
/** It is taken to be still at what its last call did for this long: reading keeps its mark on every section it read, and then only the last one keeps its face. */
export const AI_BUSY_MS = 30_000;

/** An AI chat at work in a notebook, in its info: times are how long ago, when the info was made. */
export interface AiHere {
  /** Its name for the pages here, the same while the chat goes on: what following it follows (aiChatId). */
  id: string;
  /** As the person the info is for reads it: their own AI by its name alone, anyone else's with its person's, "Codex (Ravi Rao)". */
  name: string;
  of?: AiPerson;
  /** How long ago it last called, in milliseconds. */
  quiet: number;
  /** What its last call that named sections did: which ones, whether it wrote in them, and how long ago. None until a call names one. */
  at?: { sections: string[]; writing: boolean; ago: number };
  /**
   * The block it last wrote in, where its cursor is, for a page that opens the section after; and
   * since 0.13.1 how many characters into the block's words it stopped, for a block that has words.
   */
  wrote?: { section: string; block: string; at?: number };
}

/** An AI chat as it stands now, some time after its info was made. */
export interface AiNow extends Omit<AiHere, 'at'> {
  /** The section it is in: the last its latest call named. */
  section?: string;
  /** Every section that shows its face now: all it is reading, else the one it is in. */
  sections: string[];
  /** What its last call that named a section did there, and whether that was just now (AI_BUSY_MS). */
  doing?: 'reading' | 'writing';
  busy: boolean;
  /** It has been quiet for a minute or more, so its face is faded. */
  faded: boolean;
}

/**
 * The name an AI chat goes by between pages: its connection and its visit, as a fingerprint, since
 * neither is anyone else's business. A call without a visit is the connection's shared one, `v0`.
 */
export function aiChatId({ connection, visit }: Pick<AgentActor, 'connection' | 'visit'>): string {
  return `ai-${textFingerprint(`${connection}#${visit ?? 'v0'}`)}`;
}

/** The AI chats still here `age` milliseconds after the info that named them was made. */
export function aisNow(ais: readonly AiHere[], age: number): AiNow[] {
  return ais.flatMap(({ at, ...ai }) => {
    const quiet = ai.quiet + age;
    if (quiet >= AI_HERE_MS) return [];
    const section = at?.sections.at(-1);
    const busy = at !== undefined && at.ago + age < AI_BUSY_MS;
    return [
      {
        ...ai,
        quiet,
        ...(section !== undefined ? { section } : {}),
        sections: busy && !at.writing ? at.sections : section !== undefined ? [section] : [],
        ...(at ? { doing: at.writing ? ('writing' as const) : ('reading' as const) } : {}),
        busy,
        faded: quiet >= AI_QUIET_MS,
      },
    ];
  });
}

/** How long until aisNow says something else of these AIs: one is done with what it did, fades or goes. Undefined when nothing will. */
export function nextChange(ais: readonly AiHere[], age: number): number | undefined {
  const times = ais.flatMap(({ quiet, at }) => [AI_HERE_MS - quiet, AI_QUIET_MS - quiet, ...(at ? [AI_BUSY_MS - at.ago] : [])]).filter((time) => time > age);
  return times.length ? Math.min(...times) - age : undefined;
}

/**
 * Where an AI stopped in a block it changed (since 0.13.1), in characters into its words: after the
 * last ones it put in, or at the block's end when it put none in, as when it only took some out.
 * Undefined for a block without words of its own, such as a drawing.
 */
export function stoppedAt(before: Block | undefined, after: Block): number | undefined {
  const words = plainOf(after);
  if (words === undefined) return undefined;
  let end = 0;
  let last: number | undefined;
  for (const { kind, text } of wordDiff((before && plainOf(before)) ?? '', words)) {
    if (kind !== 'removed') end += text.length;
    if (kind === 'added') last = end;
  }
  return last ?? words.length;
}

/**
 * The same place once someone else changed the block's words `from` into `to` (since 0.13.1): what they
 * put before it moves it along, and what they put right after it stays after it, so none of theirs
 * looks like the AI's. Where they wrote over the words it stopped at, it is where theirs start.
 */
export function stillAt(from: string, to: string, at: number): number {
  const shorter = Math.min(from.length, to.length);
  let start = 0;
  while (start < shorter && from[start] === to[start]) start++;
  if (at <= start) return at;
  let end = 0;
  while (end < shorter - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end++;
  return at > from.length - end ? at + to.length - from.length : start;
}

/** A block's words as they look, without the marks that make them bold or a link; undefined when it has none of its own. */
export function plainOf(block: Block): string | undefined {
  if (block.type === 'code') return block.text;
  return isTextBlock(block) ? inlineToPlain(block.text) : undefined;
}
