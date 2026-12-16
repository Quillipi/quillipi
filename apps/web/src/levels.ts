/**
 * What you may do in a notebook (since 0.10.0, step T3a of Design: Teams): Can view, Can edit, Can
 * review or Full access, as core's access.ts defines them. Inside a notebook the room says your level
 * in its info (useLevel and useCan, in store.ts); on Home each card says it. The app shows only what
 * you may use, and the room refuses anything above it anyway. A laptop has no levels, and its one
 * person may do everything.
 *
 * Pure functions, so they are tested without a browser.
 */
import { GUEST_LEVELS, LEVELS, type Level, LEVEL_WORDS, type MembersGet, type NotebookAccess, type NotebookCard, type OrgPerson, isGitHubLogin } from '@inklog/core';

/** The levels a person can be given, in order, each with its name and what it lets them do. */
export const LEVEL_CHOICES: { level: Level; name: string; text: string }[] = LEVELS.map((level) => ({ level, ...LEVEL_WORDS[level] }));

/** The levels a Guest can be given (since 0.10.2): Full access stays with the organization's own people. */
export const GUEST_LEVEL_CHOICES: { level: Level; name: string; text: string }[] = GUEST_LEVELS.map((level) => ({ level, ...LEVEL_WORDS[level] }));

/** What everyone in an organization can get in a notebook, as Share offers it, with what it means. */
export const MEMBERS_CHOICES: { members: MembersGet; name: string; text: string }[] = [
  { members: 'edit', name: 'Can edit', text: 'Everyone in it writes and commits their own work.' },
  { members: 'view', name: 'Can view', text: 'Everyone in it reads; only those you add can write.' },
  { members: 'none', name: 'No access', text: 'Only its Owners and Admins, and those you add.' },
];

/**
 * Who can give you more here, for the line above a page you can only view: up to two people with
 * Full access other than you, by name ("Karan Bhutak or Priya Shah"); undefined when nobody is named.
 */
export function whoCanGive(access: NotebookAccess | undefined, me: string | undefined): string | undefined {
  const names = (access?.people ?? []).filter((person) => person.level === 'full' && person.id !== me).map((person) => person.name);
  if (!names.length) return undefined;
  return names.length === 1 ? names[0] : `${names[0]} or ${names[1]}`;
}

/** The calm line above a notebook you can only view, naming who can give you edit access when they are known. */
export function viewOnlyLine(access: NotebookAccess | undefined, me: string | undefined, org?: string): string {
  const who = whoCanGive(access, me);
  return `You can view this notebook. ${who ?? `An Owner or Admin${org ? ` of ${org}` : ''}`} can give you edit access.`;
}

/** The people in an organization who can be given a level of their own here: its Members and Guests not listed yet, by name (Guests since 0.10.2). */
export function addable(people: readonly OrgPerson[], access: NotebookAccess): OrgPerson[] {
  const listed = new Set(access.people.map((person) => person.id));
  return people.filter((person) => (person.role === 'member' || person.role === 'guest') && !listed.has(person.id)).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** Of those who can be added, the ones whose name or GitHub username has what was typed in Share's box, the closest first. */
export function matching(people: readonly OrgPerson[], typed: string): OrgPerson[] {
  const words = typed.trim().replace(/^@/, '').toLowerCase();
  if (!words) return [...people];
  const score = (person: OrgPerson) => {
    const name = person.name.toLowerCase();
    const login = person.login?.toLowerCase() ?? '';
    if (login === words || name === words) return 0;
    if (login.startsWith(words) || name.startsWith(words)) return 1;
    if (name.split(/\s+/).some((part) => part.startsWith(words))) return 2;
    return name.includes(words) || login.includes(words) ? 3 : -1;
  };
  return people.filter((person) => score(person) >= 0).sort((a, b) => score(a) - score(b));
}

/**
 * The GitHub username typed in Share's box, when it is one that nobody among those listed or able to
 * be added has (since 0.10.2): sharing with it invites someone from outside the organization as a Guest.
 */
export function guestUsername(typed: string, people: readonly OrgPerson[], access: NotebookAccess): string | undefined {
  const login = typed.trim().replace(/^@/, '');
  if (!isGitHubLogin(login)) return undefined;
  const known = (other?: string) => other?.toLowerCase() === login.toLowerCase();
  if (people.some((person) => known(person.login)) || access.people.some((person) => known(person.login)) || access.invited?.some((invite) => known(invite.for.login))) return undefined;
  return login;
}

/**
 * What Share's button says about who can see a notebook, for its tooltip: everyone in its
 * organization at a level, or only its Owners and Admins, and how many people were added by name;
 * or, for a notebook of your own, only you.
 */
export function shareText(card: NotebookCard | undefined, org: string | undefined): string {
  if (!card || card.space?.kind !== 'org') return 'Only you can see this notebook';
  const where = org ?? 'the organization';
  const added = card.access?.people ? ` · ${card.access.people === 1 ? '1 person' : `${card.access.people} people`} added` : '';
  const who = card.members === 'none' ? `Only ${where}’s Owners and Admins can see it` : `Everyone in ${where} ${card.members === 'view' ? 'can view' : 'can edit'} it`;
  return who + added;
}

/** Whether you may change a notebook's settings and who can see it, move or archive it: with Full access to it (since 0.10.0; before, in your own space or as its organization's Owner or Admin). */
export function mayManage(card: NotebookCard): boolean {
  return card.access?.level === 'full';
}
