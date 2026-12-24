/**
 * Who made a change, in words, the same everywhere: the margin's card, the History panel, the tabs,
 * the tree, Home and the bell. Each AI app is a connection of its own (0.6.0), so an AI goes by the
 * name its work is credited by, such as ChatGPT; the person looking is "you", and anyone else in the
 * notebook goes by their name (since 0.10.0), told apart by their GitHub number, `me`.
 *
 * Since 0.11.0 someone else's AI goes by its name and its person's, "Codex (Ravi Rao)", so two
 * people's AIs of one name are never one: a notebook's info names them so already for the person it
 * is for, and what everyone is sent alike (Home's cards, the commits) is named here (aiCalled).
 */
import type { AiPerson, CommitSummary, Maker, PendingChange } from '@inklog/core';

/** The AIs among a change's makers, by name, each once, in the order they first changed it. */
export function aiNames(makers: readonly Maker[]): string[] {
  return [...new Set(makers.filter((maker) => maker.kind === 'agent').map((maker) => maker.name))];
}

/** The AIs that made any of these changes, by name, each once. */
export function aisIn(changes: readonly PendingChange[]): string[] {
  return [...new Set(changes.flatMap((change) => aiNames(change.makers)))];
}

/** The AI a change is shown with: the last AI to change it, which is the one that commits it. */
export function lastAi(makers: readonly Maker[]): string | undefined {
  return makers.filter((maker) => maker.kind === 'agent').at(-1)?.name;
}

/**
 * Whether a person among the makers is the one looking: by their GitHub number in the cloud. A
 * laptop's one person has no number, and neither does the viewer there, so every person is them.
 */
export function isYou(maker: Maker, me: string | undefined): boolean {
  return maker.kind === 'person' && (me === undefined || maker.id === undefined || maker.id === me);
}

/** A maker in a sentence: "you", another person by name, an AI by the name its work is credited by. */
export function makerWord(maker: Maker, me?: string): string {
  return maker.kind === 'person' && isYou(maker, me) ? 'you' : maker.name;
}

/** Everyone who changed it, in order: "ChatGPT", "ChatGPT, then you", "Codex, then ChatGPT", "Priya, then you". */
export function madeBy(makers: readonly Maker[], me?: string): string {
  return makers.map((maker) => makerWord(maker, me)).join(', then ');
}

/** Names for a sentence: "ChatGPT", "ChatGPT and Codex", "ChatGPT, Codex and you". */
export function listed(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** Whose a change is in the History panel's Now: its last maker, who would commit it. A change nobody is recorded for is the person's. */
export function ownerOf(change: PendingChange): Maker {
  return change.makers.at(-1) ?? { kind: 'person', name: 'you' };
}

/** The others who changed it besides its owner, for "with …": AIs and other people by name, the person looking as "you". */
export function othersThan(owner: Maker, makers: readonly Maker[], me?: string): string[] {
  return [...new Set(makers.filter((maker) => maker.kind !== owner.kind || maker.name !== owner.name || maker.id !== owner.id).map((maker) => makerWord(maker, me)))];
}

/**
 * Who a commit credits, in the History list's words: who made it, the other AIs whose changes it holds,
 * and since 0.13.0 the other people, and who approved it when it waited for review; the person looking
 * is "you". An AI's commit is authored by the person it works for (since 0.8.0), so someone else's AI's
 * goes with their name (since 0.11.0): "Codex (Ravi Rao)".
 */
export function creditOf(commit: CommitSummary, person: string): { who: string; agent: boolean; others: string[]; people: string[]; reviewedBy?: string } {
  const who = commit.agent ? commitAi(commit.agent, commit.author, person) : commit.author === person ? 'You' : commit.author;
  const named = (name: string) => (name === person ? 'you' : name);
  return { who, agent: commit.agent !== undefined, others: commit.coAgents ?? [], people: (commit.coAuthors ?? []).map(named), ...(commit.reviewedBy ? { reviewedBy: named(commit.reviewedBy) } : {}) };
}

/**
 * An AI named for the person looking, by their GitHub number `me` (since 0.11.0): their own AI, or one
 * whose person isn't known, by its name alone; anyone else's with its person's name, "Codex (Ravi Rao)".
 * For names sent to everyone alike, as on Home's cards.
 */
export function aiCalled(name: string, of: AiPerson | null | undefined, me: string | undefined): string {
  return of && me !== undefined && of.id !== me ? `${name} (${of.name})` : name;
}

/**
 * An AI's name in short, for its cursor's flag and its face (since 0.12.1): "Claude via claude.ai" is
 * Claude, and "Claude via Claude Code (Priya Shah)" is "Claude Code (Priya Shah)"; "ChatGPT" stays ChatGPT.
 */
export function aiShort(name: string): string {
  return name.replace(/^(.+?) via ([^(]+?)(?= \(|$)/, (_, maker: string, app: string) => (app.includes('.') ? maker : app));
}

/**
 * Someone else's AI's name in two parts, for a narrow place that says whose it is on a line of its
 * own: "Codex (Ravi Rao)" is "Codex", for Ravi Rao. The person looking's own AI, or one whose person
 * isn't known, is its name alone.
 */
export function aiParts(maker: { name: string; of?: AiPerson }, me: string | undefined): { app: string; person?: string } {
  const of = maker.of;
  if (!of || of.id === me || !maker.name.endsWith(` (${of.name})`)) return { app: maker.name };
  return { app: maker.name.slice(0, -(of.name.length + 3)), person: of.name };
}

/** An AI's commit for the person looking, by the commit's Git author, the person it works for (since 0.11.0): "Codex (Ravi Rao)". */
export function commitAi(agent: string, author: string | undefined, person: string | undefined): string {
  return author && person !== undefined && author !== person ? `${agent} (${author})` : agent;
}
