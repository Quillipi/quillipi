/**
 * Who made a change, in words, the same everywhere: the margin's card, the History panel, the tabs,
 * the tree, Home and the bell. Each AI app is a connection of its own (0.6.0), so an AI goes by the
 * name its work is credited by, such as ChatGPT; the person is "you".
 */
import type { CommitSummary, Maker, PendingChange } from '@inklog/core';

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

/** Everyone who changed it, in order: "ChatGPT", "ChatGPT, then you", "Codex, then ChatGPT". */
export function madeBy(makers: readonly Maker[]): string {
  return makers.map((maker) => (maker.kind === 'person' ? 'you' : maker.name)).join(', then ');
}

/** Names for a sentence: "ChatGPT", "ChatGPT and Codex", "ChatGPT, Codex and you". */
export function listed(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** Whose a change is in the History panel's Now: its last maker, who would commit it. A change nobody is recorded for is the person's. */
export function ownerOf(change: PendingChange): Maker {
  return change.makers.at(-1) ?? { kind: 'person', name: 'you' };
}

/** The others who changed it besides its owner, for "with …": AIs by name, the person as "you". */
export function othersThan(owner: Maker, makers: readonly Maker[]): string[] {
  return [...new Set(makers.filter((maker) => maker.kind !== owner.kind || maker.name !== owner.name).map((maker) => (maker.kind === 'person' ? 'you' : maker.name)))];
}

/** Who a commit credits, in the History list's words: who made it, and the other AIs whose changes it holds. */
export function creditOf(commit: CommitSummary, person: string): { who: string; agent: boolean; others: string[] } {
  const who = commit.agent ?? (commit.author === person ? 'You' : commit.author);
  return { who, agent: commit.agent !== undefined, others: commit.coAgents ?? [] };
}
