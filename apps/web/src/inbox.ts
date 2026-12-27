/**
 * What the Inbox shows (since 0.13.1, step T6b of Design: Teams): what waits for you, from the cards'
 * waiting commits and your invites, until someone answers it; and your letters (core's inbox.ts), each
 * as one sentence that opens its place. The panel under the bell (frame/Bell.tsx) and the Inbox's page
 * (pages/Inbox.tsx) both draw these. Kept pure, so the sentences are tested without a browser.
 */
import {
  type InboxNow,
  type InboxTab,
  LEVEL_WORDS,
  type Letter,
  MODE_WORDS,
  type NotebookCard,
  ORG_KEY_MODE_WORDS,
  type Org,
  ROLE_WORDS,
  type RepoInfo,
  type ReviewRule,
  type WaitingInvite,
  aRole,
  daysLeft,
  firstLine,
  leftText,
  tabOf,
} from '@inklog/core';
import { aiCalled, listed } from './makers';
import { plural } from './news';
import { askerOnHome, asks, holdsText, toReview, waitingForYou } from './review';
import { type Route, href } from './router';
import { addressOf, orgOfCard } from './spaces';

/** One thing in the Inbox, as a row draws it. */
export interface InboxItem {
  key: string;
  /** Whose face it has: a person's or an AI's, or an organization's or a notebook's tile. */
  face: { kind: 'person'; name: string; id?: string } | { kind: 'ai'; name: string } | { kind: 'org'; name: string; colour: string } | { kind: 'notebook'; colour: string };
  /** The sentence: who or what it starts with, and the rest. */
  name: string;
  text: string;
  /** The line under it, before the time: where, and on the page, which has room for it, what is in a commit. */
  detail?: string;
  more?: string;
  at?: number;
  tab?: InboxTab;
  /** Where it opens; an invite's page is served by the Worker, not the app. */
  to?: string;
  /** Its button, for what waits for you, and how much it stands for when it is more than one. */
  button?: 'Review' | 'Open';
  many?: number;
  /** For a letter: its number, and that you haven't read it; and the paragraph it opens at. */
  letter?: number;
  unread?: true;
  block?: { notebook: string; section: string; block: string };
}

/** The commits that wait for you, the longest waiting first, then the invites, the first to end first. */
export function waitsForYou(cards: readonly NotebookCard[], orgs: readonly Org[], invites: readonly WaitingInvite[], me: string | undefined, now: number): InboxItem[] {
  const reviews: InboxItem[] = [];
  const more: InboxItem[] = [];
  for (const card of cards) {
    if (card.archived) continue;
    const { count, commits } = toReview(card, me);
    const notebook = notebookIn(card.title, orgOfCard(card, orgs)?.name);
    for (const { id, message, by, at, count: changes, sections } of commits) {
      const name = askerOnHome(by, me);
      reviews.push({
        key: `review:${card.id}:${id}`,
        face: by.kind === 'agent' ? { kind: 'ai', name } : { kind: 'person', name: by.name, ...(by.id ? { id: by.id } : {}) },
        name,
        text: `${name === 'You' ? 'asked' : 'asks'} to commit “${firstLine(message)}”`,
        detail: notebook,
        more: `${plural(changes, 'change')}${sections.length ? ` in ${listed(sections.slice(0, 2))}${sections.length > 2 ? '…' : ''}` : ''}`,
        at,
        tab: 'reviews',
        to: href({ page: 'review', id: addressOf(card), review: id }),
        button: 'Review',
      });
    }
    // A card names at most 20, and one from before its room updated says only how many.
    const rest = count - commits.length;
    if (rest > 0) more.push({ key: `reviews:${card.id}`, face: { kind: 'notebook', colour: card.colour }, name: plural(rest, commits.length ? 'more commit' : 'commit'), text: `${rest === 1 ? 'waits' : 'wait'} for your review`, detail: notebook, tab: 'reviews', to: href({ page: 'notebook', id: addressOf(card), folder: '' }), button: 'Open', many: rest });
  }
  const open = [...invites].filter((invite) => invite.ends > now).sort((a, b) => a.ends - b.ends);
  return [...reviews.sort((a, b) => a.at! - b.at!), ...more, ...open.map((invite) => inviteItem(invite, now))];
}

/** The same for a laptop's one notebook, from its info. */
export function waitsHere(info: RepoInfo, notebook: string, rule?: ReviewRule): InboxItem[] {
  return waitingForYou(info, rule).map((commit) => {
    const { who, asks: verb } = asks(commit.by, info.person.id);
    return {
      key: `review:${commit.id}`,
      face: commit.by.kind === 'agent' ? { kind: 'ai', name: who } : { kind: 'person', name: commit.by.name },
      name: who,
      text: `${verb} to commit “${firstLine(commit.message)}”`,
      detail: holdsText(commit),
      at: commit.at,
      tab: 'reviews',
      to: href({ page: 'review', id: notebook, review: commit.id }),
      button: 'Review',
    };
  });
}

function inviteItem({ id, org, role, notebooks, by, ends, link }: WaitingInvite, now: number): InboxItem {
  const days = daysLeft(ends, now);
  const shared = role === 'guest' && notebooks?.length ? listed(notebooks.map(({ title, level }) => `${title} (${LEVEL_WORDS[level].name})`)) : undefined;
  return {
    key: `invite:${id}`,
    face: { kind: 'org', name: org.name, colour: org.colour },
    name: by,
    text: shared ? `shared ${shared} with you, in ${org.name}, as a Guest` : `invites you to ${org.name}, as ${aRole(role)}`,
    detail: `Ends in ${days === 1 ? '1 day' : `${days} days`}`,
    tab: 'invites',
    to: link,
    button: 'Open',
  };
}

/** A letter as a row. */
export function letterItem(letter: Letter, me: string | undefined, now: number): InboxItem {
  const { what, by, org, notebook, commit, section, about, role, level, mode, until, restore } = letter;
  const name = by ? (by.kind === 'ai' ? aiCalled(by.name, by.id && by.of ? { id: by.id, name: by.of } : undefined, me) : by.name) : 'Quillipi';
  const title = notebook?.title ?? 'a notebook';
  const orgName = org?.name ?? 'an organization';
  const notebookAt = (route: (id: string) => Route) => (notebook?.address === undefined ? undefined : href(route(notebook.address)));
  const overview = notebookAt((id) => ({ page: 'notebook', id, folder: '' }));
  const settings = (tab: string) => (org?.slug === undefined ? undefined : `${href({ page: 'settings', org: org.slug })}#${tab}`);
  const home = org?.slug === undefined ? undefined : href({ page: 'home', org: org.slug });
  const whose = commit?.agent ? `${commit.agent}’s` : 'your';
  // What became of something deleted, after the organization it was in, if it is named.
  const since = (back: boolean, where?: string) => {
    const state = back ? 'restored since' : until === undefined ? undefined : until > now ? `${leftText(until, now)} to restore it` : 'erased since';
    return where && state ? `${where}, ${state}` : (where ?? (state && state[0]!.toUpperCase() + state.slice(1)));
  };

  const [text, detail, to]: [string, string | undefined, string | undefined] = (() => {
    switch (what) {
      case 'commit approved':
        return [`approved ${whose} commit “${commit?.message ?? ''}”${commit?.number ? ` as #${commit.number}` : ''}`, notebookIn(title, org?.name), notebookAt((id) => ({ page: 'review', id, review: commit?.id ?? '' }))];
      case 'commit sent back':
        return [`sent back ${whose} commit “${commit?.message ?? ''}”${commit?.note ? `: “${commit.note}”` : ''}`, notebookIn(title, org?.name), notebookAt((id) => ({ page: 'review', id, review: commit?.id ?? '' }))];
      case 'words kept':
        return [`saved over your words in ${section?.title ?? 'a section'}. Yours are kept for you there`, notebookIn(title, org?.name), notebookAt((id) => ({ page: 'section', id, section: section?.id ?? '' }))];
      case 'person joined':
        return [`joined ${orgName}, as ${aRole(role?.now)}`, undefined, settings('people')];
      case 'person left':
        return [`left ${orgName}`, undefined, settings('people')];
      case 'person removed':
        return [`removed ${about?.name ?? 'someone'} from ${orgName}`, undefined, settings('people')];
      case 'invite declined':
        return [`declined the invite to ${orgName}`, undefined, settings('people')];
      case 'role changed':
        return [`made you ${aRole(role?.now)} of ${orgName}`, role?.was ? `Was ${ROLE_WORDS[role.was]}` : undefined, home];
      case 'you were removed':
        return [`removed you from ${orgName}`, undefined, undefined];
      case 'notebook shared':
        return [`shared ${title} with you: ${LEVEL_WORDS[level?.now ?? 'view'].name}`, org?.name, overview];
      case 'level changed':
        return [`changed what you can do in ${title} to ${LEVEL_WORDS[level?.now ?? 'view'].name}`, `Was ${LEVEL_WORDS[level?.was ?? 'view'].name}${org ? `, ${orgName}` : ''}`, overview];
      case 'notebook unshared':
        return [`stopped sharing ${title} with you`, org?.name, overview];
      case 'notebook moved out':
        return [`moved ${title} out of ${orgName}, so you can’t open it any more`, undefined, overview];
      case 'notebook deleted':
        return [`deleted ${title}`, since(overview !== undefined, org?.name), overview ?? (restore ? href({ page: 'deleted', ...(org?.slug ? { org: org.slug } : {}) }) : undefined)];
      case 'notebook restored':
        return [`restored ${title}`, org?.name, overview];
      case 'org deleted':
        return [`deleted ${orgName}, with its notebooks`, since(home !== undefined), home ?? (restore ? href({ page: 'deleted' }) : undefined)];
      case 'org restored':
        return [`restored ${orgName}, with its notebooks and people`, undefined, home];
      case 'ai connected':
        return ['connected, and works as you', MODE_WORDS[mode ?? 'edit'].name, '/agents'];
      case 'key made':
        return ['has a new access key, and works as you', MODE_WORDS[mode ?? 'edit'].name, '/agents'];
      case 'org ai':
        return [`started working in ${orgName}`, ORG_KEY_MODE_WORDS[mode ?? 'edit'].name, settings('ais')];
      case 'org key made':
        return [`made an access key for ${orgName}, ${about?.name ?? 'a bot'}`, ORG_KEY_MODE_WORDS[mode ?? 'edit'].name, settings('ais')];
      default:
        // One a later Quillipi wrote, which this one can't word, as after going back to an earlier release.
        return ['did something this version of Quillipi has no words for', undefined, undefined];
    }
  })();
  return {
    key: `letter:${letter.id}`,
    face: by?.kind === 'ai' ? { kind: 'ai', name } : { kind: 'person', name, ...(by?.id ? { id: by.id } : {}) },
    name,
    text,
    ...(detail ? { detail } : {}),
    at: letter.at,
    ...(tabOf(what) ? { tab: tabOf(what)! } : {}),
    ...(to ? { to } : {}),
    letter: letter.id,
    ...(letter.read ? {} : { unread: true as const }),
    ...(what === 'words kept' && notebook?.address && section ? { block: { notebook: notebook.address, section: section.id, block: section.block } } : {}),
  };
}

/** A notebook with its organization, where both are said: "Roadmap in Acme". */
function notebookIn(title: string, org: string | undefined): string {
  return org ? `${title} in ${org}` : title;
}

/** How much these are: a row for the commits a card doesn't name stands for each of them. */
export function countOf(items: readonly InboxItem[]): number {
  return items.reduce((sum, { many = 1 }) => sum + many, 0);
}

export type Tab = 'all' | InboxTab;

/**
 * The letters the Inbox's page has. The library keeps the newest live on every page (InboxNow); those
 * that slid out of them since this page opened are kept here, and older ones come as they are asked
 * for, in all or in one tab.
 */
export interface PageLetters {
  had: ReadonlyMap<number, Letter>;
  /** The oldest that has been among the newest: from it on, every letter is here. */
  from: number;
  /** The same for a tab whose older letters were asked for, and whether there are more. */
  back: Partial<Record<Tab, { to: number; more: boolean }>>;
}

export const NO_LETTERS: PageLetters = { had: new Map(), from: Infinity, back: {} };

const byId = (letters: readonly Letter[]) => letters.map((letter) => [letter.id, letter] as const);

/** The library told of the newest again. With none of them here before, as after a night asleep, some may be missing between, so the older ones are asked for anew. */
export function withNewest(page: PageLetters, newest: readonly Letter[]): PageLetters {
  const { had, from, back } = newest.some(({ id }) => page.had.has(id)) ? page : NO_LETTERS;
  return { had: new Map([...had, ...byId(newest)]), from: Math.min(from, newest.at(-1)?.id ?? Infinity), back };
}

/** Older letters came, asked for in `tab` and before `before`. */
export function withOlder(page: PageLetters, tab: Tab, before: number, { letters, older = false }: { letters: readonly Letter[]; older?: boolean }): PageLetters {
  return { ...page, had: new Map([...page.had, ...byId(letters)]), back: { ...page.back, [tab]: { to: letters.at(-1)?.id ?? before, more: older } } };
}

/** Some letters were read: one, or every one here. */
export function withRead(page: PageLetters, id?: number): PageLetters {
  return { ...page, had: new Map([...page.had].map(([each, letter]) => [each, id === undefined || each === id ? { ...letter, read: true as const } : letter])) };
}

/** A tab's letters, newest first, as far back as none is missing: down to letter `to`, and whether there are more. The library's word is the last one on the newest. */
export function lettersIn(tab: Tab, page: PageLetters, { letters: newest, older = false }: Pick<InboxNow, 'letters'> & { older?: boolean }): { letters: Letter[]; to: number; more: boolean } {
  const oldest = newest.at(-1)?.id ?? Infinity;
  // As far back as this tab's or All's older letters reach; where both reach as far, the tab knows whether it has more.
  const { to, more } = [page.back.all, page.back[tab]].reduce<{ to: number; more: boolean }>((far, each) => (each && each.to <= far.to ? each : far), { to: Math.min(page.from, oldest), more: true });
  const rest = [...page.had.values()].filter(({ id }) => id < oldest && id >= to).sort((a, b) => b.id - a.id);
  const letters = [...newest, ...(older ? rest : [])].filter(({ what }) => tab === 'all' || tabOf(what) === tab);
  return { letters, to, more: older && more };
}

export type Day = 'Today' | 'Yesterday' | 'Last 7 days' | 'Earlier';

/** Letters in the groups their days make on this device, newest first. */
export function byDay(items: readonly InboxItem[], now: number): { day: Day; items: InboxItem[] }[] {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const daysBack = (count: number) => new Date(midnight).setDate(midnight.getDate() - count);
  const dayOf = (at = now): Day => (at >= midnight.getTime() ? 'Today' : at >= daysBack(1) ? 'Yesterday' : at >= daysBack(7) ? 'Last 7 days' : 'Earlier');
  const groups: { day: Day; items: InboxItem[] }[] = [];
  for (const item of items) {
    const day = dayOf(item.at);
    if (groups.at(-1)?.day !== day) groups.push({ day, items: [] });
    groups.at(-1)!.items.push(item);
  }
  return groups;
}
