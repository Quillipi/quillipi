/**
 * What the bell says ("since your last visit") and how Home's top bar reads the backups, worked out
 * from the library's cards and a notebook's info. Kept apart from the components, so it is tested
 * in Node.
 *
 * The bell shows a dot only for what happened while you were away: an AI committed, a commit
 * waits for your review or came back to you with a note (since 0.13.0 each by its name, and only those
 * you can answer), a version is kept for you (since 0.7.1), when your edit and another's couldn't both
 * stay, or two AIs kept undoing each other, so a paragraph is held for AIs (since 0.7.3), or an AI app
 * connected or an access key was made (since 0.7.4), or someone joined or left an organization you run
 * (since 0.9.1). Uncommitted work is listed, as it always was, but it is yours, so it doesn't ring the
 * bell.
 */
import { type Hold, type Maker, type Me, type NotebookCard, type PeopleNews, type RepoInfo, type ReviewRule, type RightsChange, type Updates, firstLine, formatAgo } from '@inklog/core';
import { otherSaver } from './kept';
import { aiCalled, aisIn, commitAi, listed } from './makers';
import { askerOnHome, asks, toReview, waitingForYou } from './review';
import { rightsNews } from './rights';
import type { Route } from './router';
import { addressOf } from './spaces';

export interface NewsItem {
  key: string;
  text: string;
  /** An AI did it: drawn with ✦ in orange. */
  agent: boolean;
  /** Something that happened while you were away, which puts the dot on the bell. */
  ring: boolean;
}

export interface News {
  items: NewsItem[];
  /** At most two: the first is the main one. */
  actions: { label: string; to: Route }[];
}

/** A time of day as the bell says it, such as 14:32, in the device's own time and way. */
export type Clock = (at: number) => string;

export const localClock: Clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Two AIs that kept undoing each other: "Claude and ChatGPT", or "Two chats of Codex" ("two chats of Codex" within a sentence). */
export function pairOf([one, two]: readonly string[], within = false): string {
  return one === two ? `${within ? 'two' : 'Two'} chats of ${one}` : `${one} and ${two}`;
}

/** What the bell says of a paragraph held for AIs after an edit war (since 0.7.3). */
export function holdText(ais: readonly string[], title: string, until: number, clock: Clock, notebook?: string): string {
  return `${pairOf(ais)} keep undoing each other in a paragraph of ${title}${notebook ? `, in ${notebook}` : ''}. AIs can’t change it until ${clock(until)}; you still can.`;
}

/** What the margin's ⏸ card says of a paragraph held for AIs: its title, then why (since 0.7.3). */
export function holdWords(hold: Pick<Hold, 'ais' | 'until'>, clock: Clock = localClock): { title: string; line: string } {
  return { title: `Held for AIs until ${clock(hold.until)}`, line: `${pairOf(hold.ais, true)} kept undoing each other here. You can edit it.` };
}

/** The same in one sentence, for the ⏸ itself, on pointing and to a screen reader. */
export function holdSentence(hold: Pick<Hold, 'ais' | 'until'>, clock: Clock = localClock): string {
  const { title, line } = holdWords(hold, clock);
  return `${title}: ${line}`;
}

/**
 * Home's news, across every notebook not archived. `lastVisit` is missing on the first visit.
 * `rights` are the AIs that connected and the keys made since then, newest first (since 0.7.4);
 * `people`, who joined or left an organization you run (since 0.9.1).
 */
export function homeNews(
  cards: NotebookCard[],
  lastVisit: number | undefined,
  now: number,
  clock: Clock = localClock,
  rights: readonly RightsChange[] = [],
  people: readonly PeopleNews[] = [],
  me?: Pick<Me, 'id' | 'name'>,
): News {
  const live = cards.filter((card) => !card.archived);
  const commits = live
    .flatMap((card) => (card.summary?.agentCommits ?? []).filter((commit) => lastVisit === undefined || commit.at > lastVisit).map((commit) => ({ card, commit })))
    .sort((a, b) => b.commit.at - a.commit.at);
  // Only what waits for you (since 0.13.0), the longest waiting first; a card from before its room updated says only how many.
  const waiting = live.map((card) => ({ card, ...toReview(card, me?.id) })).filter(({ count }) => count > 0);
  const toAnswer = waiting.flatMap(({ card, commits }) => commits.map((commit) => ({ card, commit }))).sort((a, b) => a.commit.at - b.commit.at);
  const held = waiting.reduce((sum, { count }) => sum + count, 0);
  // Changes that wait for review are told as the commits they are (since 0.13.0).
  const uncommitted = live.map((card) => ({ card, count: (card.summary?.uncommitted ?? 0) - (card.summary?.waiting ?? []).reduce((sum, commit) => sum + commit.count, 0) })).filter(({ count }) => count > 0);
  const keeping = live.filter((card) => (card.summary?.kept ?? 0) > 0);
  const holds = live.flatMap((card) => (card.summary?.holds ?? []).filter((hold) => hold.until > now).map((hold) => ({ card, hold })));
  const items: NewsItem[] = [];

  const titleOf = (id: string) => cards.find((card) => card.id === id)?.title ?? id;
  for (const change of people) items.push({ key: `people:${change.id}`, agent: false, ring: true, text: `${change.name} ${change.what === 'joined' ? 'joined' : 'left'} ${change.org}, ${formatAgo(change.at, now)}` });
  for (const change of rights) items.push({ key: `rights:${change.id}`, agent: true, ring: true, text: rightsNews(change, titleOf) });
  if (commits.length) {
    // Someone else's AI with its person's name, by its commit's Git author (since 0.11.0).
    const agents = [...new Set(commits.map(({ commit }) => commitAi(commit.agent, commit.author, me?.name)))].join(', ');
    const notebooks = new Set(commits.map(({ card }) => card.id)).size;
    items.push({ key: 'commits', agent: true, ring: true, text: `${agents} committed ${times(commits.length)} in ${plural(notebooks, 'notebook')}, last ${formatAgo(commits[0]!.commit.at, now)}` });
  }
  if (toAnswer.length === held && held <= WAITING_NAMED) {
    for (const { card, commit } of toAnswer) {
      const agent = commit.by.kind === 'agent';
      items.push({ key: `waits:${card.id}:${commit.id}`, agent, ring: true, text: `${askerOnHome(commit.by, me?.id)} asks to commit “${firstLine(commit.message)}” in ${card.title}` });
    }
  } else items.push({ key: 'held', agent: true, ring: true, text: waits(held) });
  for (const { card, hold } of holds) {
    const ais = hold.ais.map((name, index) => aiCalled(name, hold.of?.[index], me?.id));
    items.push({ key: `hold:${card.id}:${hold.section}:${hold.until}`, agent: true, ring: true, text: holdText(ais, hold.title, hold.until, clock, card.title) });
  }
  if (keeping.length) {
    const kept = keeping.reduce((sum, card) => sum + card.summary!.kept!, 0);
    items.push({ key: 'kept', agent: false, ring: true, text: `${keptText(kept)} in ${listed(keeping.slice(0, 3).map((card) => card.title))}${keeping.length > 3 ? '…' : ''}` });
  }
  if (uncommitted.length > 3) {
    const total = uncommitted.reduce((sum, { count }) => sum + count, 0);
    items.push({ key: 'wet', agent: false, ring: false, text: `${plural(total, 'uncommitted change')} in ${plural(uncommitted.length, 'notebook')}` });
  } else {
    for (const { card, count } of uncommitted) items.push({ key: `wet:${card.id}`, agent: false, ring: false, text: `${plural(count, 'uncommitted change')} in ${card.title}` });
  }

  const actions: News['actions'] = [];
  const [review] = toAnswer;
  if (review) actions.push({ label: 'Review', to: { page: 'review', id: addressOf(review.card), review: review.commit.id } });
  else if (waiting[0]) actions.push({ label: 'Review', to: { page: 'notebook', id: addressOf(waiting[0].card), folder: '' } });
  else if (holds[0]) {
    actions.push({ label: 'Review', to: { page: 'section', id: addressOf(holds[0].card), section: holds[0].hold.section } });
  }
  const changed = commits[0]?.card ?? keeping[0] ?? uncommitted[0]?.card;
  if (changed) actions.push({ label: `Open ${changed.title}`, to: { page: 'notebook', id: addressOf(changed), folder: '' } });
  if (rights.length && actions.length < 2) actions.push({ label: 'Open Agents', to: { page: 'agents' } });
  return { items, actions };
}

/**
 * A notebook's news: what AIs committed since you last opened it (`before`: null the first time,
 * undefined until the visit is known), what an AI changed that isn't committed, what waits for your
 * review under the notebook's `rule`, and what was sent back to you (since 0.13.0).
 */
export function notebookNews(info: RepoInfo, notebook: string, before: number | null | undefined, now = Date.now(), clock: Clock = localClock, rule?: ReviewRule): News {
  const commits = before === undefined ? [] : info.commits.filter((commit) => commit.agent && (before === null || commit.at > before));
  // What waits for review is told as the commit it is.
  const byAi = info.pending.filter((change) => change.section && change.by.includes('agent') && (!change.held || change.newer));
  const changed = [...new Set(byAi.map((change) => change.section))];
  const titles = new Map(info.sections.map((section) => [section.id, section.title]));
  const items: NewsItem[] = [];

  if (commits.length) {
    const agents = [...new Set(commits.map((commit) => commitAi(commit.agent!, commit.author, info.person.name)))].join(', ');
    const latest = commits.slice(0, 2).map((commit) => `#${commit.number} ${commit.message}`).join('; ');
    items.push({ key: 'commits', agent: true, ring: true, text: `${agents} committed ${times(commits.length)}: ${latest}${commits.length > 2 ? '…' : ''}` });
  }
  if (changed.length) {
    const names = changed.slice(0, 3).map((id) => titles.get(id) ?? id).join(', ');
    items.push({ key: 'changed', agent: true, ring: true, text: `${listed(aisIn(byAi))} changed ${names}${changed.length > 3 ? '…' : ''}, not committed yet` });
  }
  const waiting = waitingForYou(info, rule);
  if (waiting.length > WAITING_NAMED) items.push({ key: 'held', agent: true, ring: true, text: waits(waiting.length) });
  else {
    for (const commit of waiting) {
      const { who, asks: verb } = asks(commit.by, info.person.id);
      items.push({ key: `waits:${commit.id}`, agent: commit.by.kind === 'agent', ring: true, text: `${who} ${verb} to commit “${firstLine(commit.message)}”` });
    }
  }
  const back = info.sentBack ?? [];
  for (const { id, from, by, message, note } of back.slice(-WAITING_NAMED)) {
    items.push({ key: `back:${id}`, agent: by.kind === 'agent', ring: true, text: `${from.name} sent back ${whoseCommit(by)} “${firstLine(message)}”${note ? `: “${firstLine(note)}”` : ''}` });
  }
  const holds = holdsNow(info, now);
  for (const hold of holds) {
    items.push({ key: `hold:${hold.section}:${hold.block}`, agent: true, ring: true, text: holdText(hold.ais, titles.get(hold.section) ?? hold.section, hold.until, clock) });
  }
  const kept = info.conflicts ?? [];
  if (kept.length) {
    const sections = [...new Set(kept.map((conflict) => conflict.section))];
    const where = listed(sections.slice(0, 3).map((id) => titles.get(id) ?? id));
    const ais = [...new Set(kept.flatMap((conflict) => (conflict.by.kind === 'agent' ? [conflict.by.name] : [])))];
    // Another person's save met your words: it is your version that is kept (since 0.12.0).
    const whose = kept.length === 1 ? (ais.length ? `${ais[0]}’s version` : otherSaver(kept[0]!) ? 'Your version' : 'Your other version') : keptText(kept.length);
    items.push({ key: 'kept', agent: ais.length > 0, ring: true, text: `${kept.length === 1 ? `${whose} is kept for you` : whose} in ${where}${sections.length > 3 ? '…' : ''}` });
  }

  const actions: News['actions'] = [];
  if (waiting[0]) actions.push({ label: 'Review', to: { page: 'review', id: notebook, review: waiting[0].id } });
  else if (back.length) actions.push({ label: 'See what came back', to: { page: 'review', id: notebook, review: back.at(-1)!.id } });
  const section = holds[0]?.section || kept.at(-1)?.section || changed[0];
  if (section) actions.push({ label: 'Review changes', to: { page: 'section', id: notebook, section } });
  return { items, actions };
}

/** Up to this many commits that wait, or came back, are named one by one in the bell. */
const WAITING_NAMED = 3;

/** A commit sent back to you: yours, or your AI's by its name. */
function whoseCommit(by: Maker): string {
  return by.kind === 'agent' ? `${by.name}’s commit` : 'your commit';
}

/** The paragraphs held for AIs whose time isn't past (since 0.7.3). */
export function holdsNow(info: Pick<RepoInfo, 'holds'>, now: number): Hold[] {
  return (info.holds ?? []).filter((hold) => hold.until > now);
}

/** When the next hold ends, so a page can draw again then; undefined when none lasts. */
export function nextHoldEnd(holds: readonly { until: number }[] | undefined, now: number): number | undefined {
  const ends = (holds ?? []).map((hold) => hold.until).filter((until) => until > now);
  return ends.length ? Math.min(...ends) : undefined;
}

/** How the notebooks' backups to GitHub stand, for Home's top bar. */
export function backups(cards: NotebookCard[]): { safe: number; total: number; trouble: number } {
  const states = cards.filter((card) => !card.archived && card.summary).map((card) => card.summary!.backup.state);
  return {
    safe: states.filter((state) => state === 'backed-up' || state === 'pushing').length,
    total: states.length,
    trouble: states.filter((state) => state === 'off' || state === 'retrying' || state === 'stopped').length,
  };
}

/**
 * The backup's sentence for a card under `title`, without its first words when they say the title
 * again: "Not backed up: the GitHub App is not set up here." under "Not backed up" reads "The
 * GitHub App is not set up here."
 */
export function backupDetail(text: string, title: string): string {
  const prefix = `${title}:`.toLowerCase();
  if (!text.toLowerCase().startsWith(prefix)) return text;
  const rest = text.slice(prefix.length).trim();
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export type NotebookOrder = 'changed' | 'title' | 'made';

/** The notebooks in the order Home's row is sorted by: last changed, by title, or newest made. */
export function sortNotebooks(cards: NotebookCard[], order: NotebookOrder): NotebookCard[] {
  const sorted = [...cards];
  if (order === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title));
  else if (order === 'made') sorted.sort((a, b) => b.createdAt - a.createdAt);
  else sorted.sort((a, b) => b.updatedAt - a.updatedAt);
  return sorted;
}

function times(n: number): string {
  return n === 1 ? 'once' : `${n} times`;
}

function waits(n: number): string {
  return n === 1 ? '1 commit waits for your review' : `${n} commits wait for your review`;
}

function keptText(n: number): string {
  return n === 1 ? '1 version kept for you' : `${n} versions kept for you`;
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * Home's Get started card: which of its steps are done, and whether it shows at all. A copy made
 * with the Deploy to Cloudflare button has a first step, Turn on updates, until its build finds
 * the update workflow; a Quillipi with no copy's repository has only the other two.
 */
export interface GetStarted {
  /** Missing where there is no Turn on updates step. */
  updates?: boolean;
  /** An AI app has connected. */
  ai: boolean;
  /** A notebook that isn't archived. */
  notebook: boolean;
  done: number;
  total: number;
  show: boolean;
}

export function getStarted(cards: NotebookCard[], aiConnected: boolean, updates?: Updates): GetStarted {
  const notebook = cards.some((card) => !card.archived);
  const steps = [...(updates ? [updates.on] : []), aiConnected, notebook];
  const done = steps.filter(Boolean).length;
  return { ...(updates ? { updates: updates.on } : {}), ai: aiConnected, notebook, done, total: steps.length, show: done < steps.length };
}

/**
 * Whether an AI made or added a notebook, from a chat. Cards say so since 0.5.0; an older card was
 * made by an AI when it names anyone but the owner, since the app credits the owner by name.
 */
export function madeByAgent(card: NotebookCard, owner: string | undefined): boolean {
  return card.byAgent ?? (owner !== undefined && card.createdBy !== owner);
}
