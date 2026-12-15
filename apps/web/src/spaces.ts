/**
 * Spaces in the app (since 0.9.0): your own notebooks, or an organization's. The space you are in
 * follows the address (router.ts): /o/acme… is Acme's, anything else is yours, and Agents, which
 * spans every space, keeps the last one you were in. Home, the panel and New notebook show the
 * space you are in; the switcher at the top of the rail changes it.
 *
 * Pure functions, so they are tested without a browser.
 */
import { type Me, type NotebookCard, type Org, canInOrg } from '@inklog/core';
import { type Route, orgOf } from './router';

/** The space you are in: yours, or an organization you are in. */
export type Here = { kind: 'person' } | { kind: 'org'; org: Org };

/** The space a route is in; on a page that spans every space, `last`, the organization's address you were in last. */
export function spaceHere(route: Route, orgs: readonly Org[], last?: string): Here {
  const slug = route.page === 'agents' ? last : orgOf(route);
  const org = slug ? orgs.find((each) => each.slug === slug) : undefined;
  return org ? { kind: 'org', org } : { kind: 'person' };
}

/** A notebook's address: `inklog`, or `acme/roadmap`. A card from before 0.9.0 has none, and is named by its room. */
export function addressOf(card: NotebookCard): string {
  return card.address ?? card.id;
}

/** Whether a card is in the space: an organization's by its ID, or yours (every card that is no organization's). */
export function inSpace(card: NotebookCard, here: Here): boolean {
  return here.kind === 'org' ? card.space?.kind === 'org' && card.space.id === here.org.id : card.space?.kind !== 'org';
}

/** The card at an address, or for a link from before a notebook moved, at its room. */
export function cardAt(cards: readonly NotebookCard[], address: string): NotebookCard | undefined {
  return cards.find((card) => addressOf(card) === address) ?? cards.find((card) => card.id === address);
}

/** A space's Home. */
export function homeOf(here: Here): Route {
  return here.kind === 'org' ? { page: 'home', org: here.org.slug } : { page: 'home' };
}

/** A space's name in a sentence or a list: "Acme", or "Your notebooks". */
export function spaceName(here: Here): string {
  return here.kind === 'org' ? here.org.name : 'Your notebooks';
}

/** The organization a card is in, among yours. */
export function orgOfCard(card: NotebookCard, orgs: readonly Org[]): Org | undefined {
  return card.space?.kind === 'org' ? orgs.find((org) => org.id === card.space!.id) : undefined;
}

/** The space a card is in, among yours: an organization's, or yours (any card that is no organization's you are in). */
export function spaceOfCard(card: NotebookCard, orgs: readonly Org[]): Here {
  const org = orgOfCard(card, orgs);
  return org ? { kind: 'org', org } : { kind: 'person' };
}

/** A notebook named where every space's are listed together: "Acme / Roadmap", or its title alone for one of yours. */
export function notebookLabel(card: NotebookCard, orgs: readonly Org[]): string {
  const org = orgOfCard(card, orgs);
  return org ? `${org.name} / ${card.title}` : card.title;
}

/**
 * The spaces you can make notebooks in, and move one to: yours, and each organization where you
 * may make them (Members, unless its Owners and Admins turned that off; since 0.10.0).
 */
export function spacesToMakeIn(orgs: readonly Org[]): Here[] {
  return [{ kind: 'person' }, ...orgs.filter((org) => canInOrg(org.role, 'make notebooks', org.rules)).map((org) => ({ kind: 'org' as const, org }))];
}

/** Where a notebook can move: the spaces you can make notebooks in, apart from the one it is in. */
export function placesToMove(card: NotebookCard, orgs: readonly Org[]): Here[] {
  return spacesToMakeIn(orgs).filter((space) => !inSpace(card, space));
}

/** What an organization's band says under its name: its plan, and who is in it. */
export function orgLine(org: Org): string {
  const plan = org.plan.state === 'early-access' ? 'Teams, early access' : org.plan.state === 'read-only' ? 'Read-only: its plan ended' : 'Teams';
  return `${plan} · ${org.members === 1 ? 'Just you' : `${org.members} people`}`;
}

/** Your initials, for your space's tile when your GitHub picture can't load. */
export function initialsOf(me: Pick<Me, 'name' | 'login'> | undefined): string {
  const words = (me?.name || me?.login || '?').trim().split(/\s+/).filter(Boolean);
  const first = [...(words[0] ?? '?')][0] ?? '?';
  const second = words.length > 1 ? ([...words[words.length - 1]!][0] ?? '') : '';
  return `${first}${second}`.toUpperCase();
}

/** Your GitHub picture, by your account's number: GitHub serves it to anyone. */
export function avatarUrl(me: Pick<Me, 'id'> | undefined, size = 64): string | undefined {
  return me?.id && /^\d+$/.test(me.id) ? `https://avatars.githubusercontent.com/u/${me.id}?s=${size}&v=4` : undefined;
}

/** Remembered for pages that span every space, such as Agents: the organization you were in last, by its address. */
const LAST_SPACE_KEY = 'inklog:space';

export function lastSpace(): string | undefined {
  try {
    return localStorage.getItem(LAST_SPACE_KEY) || undefined;
  } catch {
    return undefined;
  }
}

export function rememberSpace(slug: string | undefined): void {
  try {
    if (slug) localStorage.setItem(LAST_SPACE_KEY, slug);
    else localStorage.removeItem(LAST_SPACE_KEY);
  } catch {
    // a browser that keeps nothing still works
  }
}
