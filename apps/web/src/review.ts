/**
 * Review in the app (since 0.13.0, step T6a of Design: Teams, chosen from previews on 2026-12-24):
 * which waiting commits you may answer, in the open notebook and across every one on Home; whether
 * what you commit would wait; the words for them, the same in the History panel, on the review page, on
 * Home and in the bell; and how each change a waiting commit makes is shown to its reviewer.
 *
 * Who may do what is core's to say (its review.ts), as the rooms ask it too, so a button never offers
 * what the room refuses. Kept apart from the components, so it is tested in Node.
 */
import {
  type Block,
  type DiffPart,
  type InlinePart,
  type Level,
  type Maker,
  type NotebookAccess,
  type NotebookCard,
  type PendingChange,
  type RepoInfo,
  type ReviewChange,
  type ReviewRule,
  type WaitingBrief,
  type WaitingCommit,
  can,
  diffCanvas,
  inlineDiff,
  isTextBlock,
  lineDiff,
  mayAnswer,
  needsReview,
  parseInline,
  plainText,
  rank,
  stableStringify,
} from '@inklog/core';
import { TYPE_NAMES } from './editor/names';
import { aiCalled, isYou, listed, othersThan } from './makers';

// Whom a commit waits for --------------------------------------------------------------------------

/**
 * Whose commits need review in the open notebook: as its card says, which the library keeps live.
 * Until the cards are in, as when a page is opened by its address, it is as the notebook's info came
 * with it, so nobody is offered an answer that is taken away a moment later.
 */
export function ruleHere(card: Pick<NotebookCard, 'review'> | undefined, info: Pick<RepoInfo, 'review'> | undefined): ReviewRule | undefined {
  return card ? card.review : info?.review;
}

/** Newer info of a notebook with the rule the page's own call said, since news on the live connection says none. */
export function keepRule(info: RepoInfo, before: Pick<RepoInfo, 'review'> | undefined): RepoInfo {
  const review = info.review ?? before?.review;
  return review ? { ...info, review } : info;
}

/**
 * The uncommitted changes the next commits can take, so "4 uncommitted changes" is one number wherever
 * it is said (since 0.13.1): those in a commit that waits for review are told of as that commit.
 */
export function uncommittedIn({ pending }: Pick<RepoInfo, 'pending'>): PendingChange[] {
  return pending.filter((change) => !change.held);
}

/** How many those are in a notebook, from its card. */
export function uncommittedOn({ summary }: Pick<NotebookCard, 'summary'>): number {
  const waiting = (summary?.waiting ?? []).reduce((sum, commit) => sum + commit.count, 0);
  return Math.max(0, (summary?.uncommitted ?? 0) - waiting);
}

/** Why someone's changes aren't ticked, when they were in a commit that was sent back (since 0.13.1); nothing once they are ticked, or asked for again. */
export function sentBackLine(changes: readonly PendingChange[]): string | undefined {
  const back = changes.filter((change) => change.sentBack && !change.included).length;
  if (!back) return undefined;
  const which = back === changes.length ? 'Sent back' : `${back} of these ${back === 1 ? 'was' : 'were'} sent back`;
  return `${which}, so ${back === 1 ? 'it starts' : 'they start'} unticked`;
}

/** Whether you may approve a waiting commit of the open notebook, or send it back, at your level under its rule. */
export function youMayAnswer({ by, ai, yours }: Pick<WaitingCommit, 'by' | 'ai' | 'yours'>, level: Level = 'full', rule?: ReviewRule): boolean {
  return mayAnswer({ ...(rule ? { rule } : {}), reviews: can(level, 'review'), writes: can(level, 'write'), yours: yours === true, byAi: by.kind === 'agent', holdsAi: ai === true });
}

/** The commits of the open notebook that wait for you, the longest waiting first. */
export function waitingForYou(info: Pick<RepoInfo, 'waiting' | 'level'>, rule?: ReviewRule): WaitingCommit[] {
  return (info.waiting ?? []).filter((waiting) => youMayAnswer(waiting, info.level, rule));
}

/**
 * What waits for you in a notebook, from its card: how many commits, and those the card names, at most
 * 20. `me` is your GitHub number. A card from before its room updated says only how many.
 */
export function toReview(card: NotebookCard, me: string | undefined): { count: number; commits: WaitingBrief[] } {
  const { summary } = card;
  if (!summary?.held) return { count: 0, commits: [] };
  const level = card.access?.level ?? 'full';
  if (!summary.waiting) return { count: can(level, 'write') ? summary.held : 0, commits: [] };
  const commits = summary.waiting.filter((brief) => youMayAnswer({ ...brief, ...(isYours(brief.by, me) ? { yours: true } : {}) }, level, card.review));
  // Whoever can review answers every one of them, those past the card's 20 too.
  return { count: can(level, 'review') ? summary.held : commits.length, commits };
}

/** Whether a commit someone asked for is yours: you asked, or your AI did. With nobody known, as on a laptop, it is. */
function isYours(by: Maker, me: string | undefined): boolean {
  if (me === undefined) return true;
  return by.kind === 'person' ? by.id === me : by.of?.id === me;
}

/** Whether what you are about to commit would wait for someone who can review it. */
export function wouldWait(included: readonly PendingChange[], level: Level = 'full', rule?: ReviewRule): boolean {
  return included.length > 0 && needsReview({ ...(rule ? { rule } : {}), reviews: can(level, 'review'), byAi: false, holdsAi: included.some(holdsAi) });
}

const holdsAi = (change: PendingChange) => change.makers.some((maker) => maker.kind === 'agent');

/** Why it would, under the commit box: and, where only AIs' work needs review, that your own words needn't wait for it. */
export function waitsLine(included: readonly PendingChange[], rule: ReviewRule): string {
  if (rule === 'everyone') return 'Commits here need review, so this waits for someone who can review it.';
  const yours = included.some((change) => !holdsAi(change));
  return `It takes in an AI’s work, which needs review here, so it waits for someone who can review it.${yours ? ' Untick that to commit your own words at once.' : ''}`;
}

// The words ----------------------------------------------------------------------------------------

/** Who asks, in a sentence: "You asked", "Priya Shah asks", "Claude via claude.ai asks". */
export function asks(by: Maker, me: string | undefined): { who: string; asks: string } {
  const you = by.kind === 'person' && isYou(by, me);
  return { who: you ? 'You' : by.name, asks: you ? 'asked' : 'asks' };
}

/** The same for a card on Home, which names everyone alike: someone else's AI with its person's name. */
export function askerOnHome(by: Maker, me: string | undefined): string {
  if (by.kind === 'agent') return aiCalled(by.name, by.of, me);
  return me !== undefined && by.id === me ? 'You' : by.name;
}

/** Who else's work it holds: ", with changes by ChatGPT and you", or nothing. */
export function alsoBy({ by, with: others = [] }: Pick<WaitingCommit, 'by' | 'with'>, me: string | undefined): string {
  const names = othersThan(by, others, me);
  return names.length ? `, with changes by ${listed(names)}` : '';
}

/** What it holds, for a card: "3 changes in Pricing and Plan", "7 changes in 4 sections". With `count`, always how many sections. */
export function holdsText({ count, sections, layout }: Pick<WaitingCommit, 'count' | 'sections' | 'layout'>, by: 'name' | 'count' = 'name'): string {
  const changes = `${count} ${count === 1 ? 'change' : 'changes'}`;
  if (!sections.length) return layout ? `${changes} to the folders and order` : `${changes} to the AI instructions`;
  const where = sections.length > (by === 'name' ? 2 : 1) ? `${sections.length} sections` : listed(sections.map((section) => section.title));
  return `${changes} in ${where}`;
}

/** A reason to wait that is about a cut an AI makes, not a rule: "cuts ^p4 from 60 to 20 words", "deletes ^p4 (84 words)". */
const CUT = /^(cuts|deletes) \^[0-9a-z]+/;

/** What it cuts, each in a sentence for a reader, who can't know a paragraph by its ID: "It cuts a paragraph from 60 to 20 words." */
export function cutsText(reasons: readonly string[]): string {
  const cuts = reasons
    .filter((reason) => CUT.test(reason))
    .map((reason) =>
      reason
        .replace(/^cuts \^\S+/, 'cuts a paragraph')
        .replace(/^deletes \^\S+ \((\d+) words?\)/, (_, words: string) => `deletes a paragraph of ${words} ${words === '1' ? 'word' : 'words'}`)
        .replace(/^deletes \^\S+/, 'deletes a paragraph'),
    );
  return cuts.length ? `It ${listed([...new Set(cuts)])}.` : '';
}

/** Whether it waits only for what it cuts, not under any rule: saying no then usually means the words come back. */
export function onlyCuts(reasons: readonly string[]): boolean {
  return reasons.length > 0 && reasons.every((reason) => CUT.test(reason));
}

/** Up to two people who can answer what waits, other than you: "Karan Bhutak or Ravi Rao", "Karan Bhutak, Ravi Rao or 2 others". */
export function whoCanReview(access: Pick<NotebookAccess, 'people'> | undefined, me: string | undefined): string | undefined {
  const names = (access?.people ?? []).filter((person) => rank(person.level) >= rank('review') && person.id !== me).map((person) => person.name);
  if (names.length < 2) return names[0];
  if (names.length === 2) return `${names[0]} or ${names[1]}`;
  return `${names[0]}, ${names[1]} or ${names.length === 3 ? names[2] : `${names.length - 2} others`}`;
}

/** Whoever reads a note that goes back with a commit: its AI on its next call, and the person it comes back to in History. */
export function noteReadBy(by: Maker, me: string | undefined): string {
  if (by.kind === 'person') return `${first(by.name)} sees this in History.`;
  const ai = by.of && by.name.endsWith(` (${by.of.name})`) ? by.name.slice(0, -(by.of.name.length + 3)) : by.name;
  // An organization's own key works for nobody in particular; your own AI's note is yours already.
  const person = by.of && !by.of.id.startsWith('org:') && by.of.id !== me ? by.of.name : undefined;
  return `${ai} reads this on its next call${person ? `, and ${first(person)} sees it in History` : ''}.`;
}

function first(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

// What a reviewer reads ----------------------------------------------------------------------------

/** One change as its reviewer sees it: how its text is shown, and what else changed about it, in a few words each. */
export interface ChangeLook {
  look:
    /** The words, the old struck through beside the new. */
    | { as: 'words'; parts: InlinePart[] }
    /** The block as it was and then as it would be: too much of it changed to read side by side. */
    | { as: 'both' }
    /** Line by line, as code reads; `fold` stands for lines that stay the same. */
    | { as: 'lines'; lines: ({ kind: DiffPart['kind']; text: string } | { fold: number })[] }
    /** A table of the same shape, cell by cell. */
    | { as: 'cells'; rows: InlinePart[][][] }
    /** The block as it would be: its words stay, and `notes` say what doesn't. */
    | { as: 'after' };
  notes: string[];
}

/** With less than this share of its text kept, a changed block shows as it was and then as it would be. */
const ALIKE = 0.5;
/** Unchanged lines shown at each side of a change in code. */
const AROUND = 3;

/** How an edited block is shown to its reviewer: every difference between the two is in the text or in the notes. */
export function changeLook(before: Block, after: Block): ChangeLook {
  const notes = changeNotes(before, after);
  if (before.type === after.type) {
    if (after.type === 'code') return { look: { as: 'lines', lines: folded(lineDiff(before.text, after.text)) }, notes };
    if (after.type === 'table') return { look: tableLook(before.attrs?.rows ?? [], after.attrs?.rows ?? []), notes };
    if (after.type === 'image' && before.attrs?.src !== after.attrs?.src) return { look: { as: 'both' }, notes };
  } else if (!isTextBlock(before) || !isTextBlock(after)) return { look: { as: 'both' }, notes };
  if (before.text === after.text) return { look: { as: 'after' }, notes };
  const parts = inlineDiff(before.text, after.text);
  // A picture's words are its caption, shown under it as a note is.
  if (!isTextBlock(after)) return { look: { as: 'after' }, notes: [...notes, before.text ? `Its caption was “${plainText({ ...before, attrs: {} })}”` : 'A new caption'] };
  return { look: alike(parts) < ALIKE ? { as: 'both' } : { as: 'words', parts }, notes };
}

/** What changed about a block besides its words. */
function changeNotes(before: Block, after: Block): string[] {
  const [was, now] = [before.attrs ?? {}, after.attrs ?? {}];
  const notes: string[] = [];
  if (before.type !== after.type) notes.push(`${TYPE_NAMES[before.type]} → ${TYPE_NAMES[after.type]}`);
  if (after.type === 'task' && before.type === 'task' && Boolean(was.done) !== Boolean(now.done)) notes.push(now.done ? 'Ticked' : 'Unticked');
  if (after.type === 'task' && before.type !== 'task' && now.done) notes.push('Ticked');
  if (after.type === 'callout' && before.type === 'callout' && was.kind !== now.kind) notes.push(`${kindName(was.kind)} → ${kindName(now.kind)}`);
  if (after.type === 'code' && before.type === 'code' && was.language !== now.language) notes.push(`${was.language ?? 'No language'} → ${now.language ?? 'no language'}`);
  if (after.type === 'image' && before.type === 'image' && was.src !== now.src) notes.push('Another picture');
  if (after.type === 'canvas' && before.type === 'canvas') notes.push(...diffCanvas(was.elements ?? [], now.elements ?? []).map(capital));
  const placed = (attrs: NonNullable<Block['attrs']>) => stableStringify({ wrap: attrs.wrap ?? null, width: attrs.width ?? null, aspect: attrs.aspect ?? null });
  if (before.type === after.type && placed(was) !== placed(now)) notes.push('Placed or sized differently on the page');
  return notes;
}

/** A callout's kind as GitHub names it, `NOTE` when it has none: "Note", "Warning". */
function kindName(kind: string | undefined): string {
  return capital((kind ?? 'NOTE').toLowerCase());
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A table whose rows and columns stay is compared cell by cell; any other shows whole, as it was and as it would be. */
function tableLook(before: readonly string[][], after: readonly string[][]): ChangeLook['look'] {
  if (before.length !== after.length || before.some((row, index) => row.length !== after[index]!.length)) return { as: 'both' };
  return { as: 'cells', rows: after.map((row, r) => row.map((cell, c) => inlineDiff(before[r]![c]!, cell))) };
}

/** How much of the text both versions share, from 0 to 1, by the longer one's length. */
export function alike(parts: readonly InlinePart[]): number {
  const length = (kinds: InlinePart['kind'][]) => parts.reduce((sum, part) => sum + (kinds.includes(part.kind) ? part.text.length : 0), 0);
  const most = Math.max(length(['same', 'removed']), length(['same', 'added']));
  return most ? length(['same']) / most : 1;
}

/** Lines with the long runs that stay the same folded away, but for a few around each change. */
export function folded(parts: readonly DiffPart[]): ({ kind: DiffPart['kind']; text: string } | { fold: number })[] {
  const near = new Set<number>();
  parts.forEach((part, index) => {
    if (part.kind !== 'same') for (let at = index - AROUND; at <= index + AROUND; at++) near.add(at);
  });
  const lines: ({ kind: DiffPart['kind']; text: string } | { fold: number })[] = [];
  parts.forEach((part, index) => {
    const last = lines.at(-1);
    // One line folded away would take as much room as the line itself.
    const alone = !near.has(index) && (near.has(index - 1) || index === 0) && (near.has(index + 1) || index === parts.length - 1);
    if (near.has(index) || alone) lines.push({ kind: part.kind, text: part.text });
    else if (last && 'fold' in last) last.fold += 1;
    else lines.push({ fold: 1 });
  });
  return lines;
}

/**
 * Changes as the page draws them: new blocks that follow each other, or gone ones, read as one piece of
 * text, and every other change is its own. `under` names the heading above, where the reader hasn't
 * just read it; `apart` says that text which didn't change lies before it.
 */
export interface Piece {
  kind: ReviewChange['kind'];
  changes: ReviewChange[];
  under?: string;
  apart?: true;
}

export function pieces(changes: readonly ReviewChange[]): Piece[] {
  const list: Piece[] = [];
  /** The heading the reader is under, as far as the page has said. */
  let known: string | undefined;
  for (const change of changes) {
    const run = list.at(-1);
    const under = change.under === known ? undefined : change.under;
    const whole = change.kind === 'added' || change.kind === 'removed';
    if (whole && run?.kind === change.kind && !change.apart && !under && run.changes[0]!.newer === change.newer) run.changes.push(change);
    else list.push({ kind: change.kind, changes: [change], ...(under ? { under } : {}), ...(change.apart ? { apart: true } : {}) });
    const heading = change.after && (change.after.type === 'h2' || change.after.type === 'h3');
    known = heading ? plainText(change.after!) : change.under;
  }
  return list;
}

/** Where the links in some blocks go, each once, so a reviewer sees an address a link's words don't say. */
export function linksIn(blocks: readonly Block[]): string[] {
  const texts = blocks.flatMap((block) => (block.type === 'code' ? [] : block.type === 'table' ? (block.attrs?.rows ?? []).flat() : [block.text]));
  const links = texts.flatMap((text) => parseInline(text).flatMap((run) => (run.href && run.href !== run.text ? [run.href] : [])));
  return [...new Set(links)];
}

/** An address a link may open from the page: the web, an email or a phone number. Anything else shows as text. */
export function opensSafely(href: string): boolean {
  return /^(?:https?|mailto|tel):/i.test(href.trim());
}
