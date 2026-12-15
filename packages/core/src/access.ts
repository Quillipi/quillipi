/**
 * Who may do what in a notebook (since 0.10.0, step T3a of Design: Teams, TD6). There are four
 * levels, from the least: Can view, Can edit, Can review and Full access. A person's level comes from
 * where the notebook lives and who they are there; an AI's is never more than its person's. One pure
 * function, `can`, answers every question about a level, so the app shows only what a person may
 * use, and the Worker and the rooms decide the same way.
 *
 * Like key cards for the registers in a cabinet: a sign on the cabinet says what its staff may do
 * with a register ('Everyone in Acme: Can edit'), a register can name people who get more ('Priya:
 * Can review'), and the managers' keys open every register in it.
 *
 *   level in a notebook   Full access   in your own space, or as Owner or Admin of its organization
 *                         the higher of (what Members get, your own)   as a Member
 *                         your own                                    as a Guest (T3b)
 *                         nothing                                     otherwise
 *   an AI's mode there    the lower of (its own mode, its person's level)
 */
import type { AiMode } from './protocol.js';
import type { OrgRole } from './spaces.js';

/** A level in one notebook, from the least to the most. */
export type Level = 'view' | 'edit' | 'review' | 'full';

export const LEVELS: readonly Level[] = ['view', 'edit', 'review', 'full'];

export function isLevel(value: unknown): value is Level {
  return value === 'view' || value === 'edit' || value === 'review' || value === 'full';
}

/** Each level as the app names it, and what it lets someone do, in one sentence. */
export const LEVEL_WORDS: Record<Level, { name: string; text: string }> = {
  view: { name: 'Can view', text: 'Reads it and its history.' },
  edit: { name: 'Can edit', text: 'Writes in it and commits their own work.' },
  review: { name: 'Can review', text: 'Also commits, approves or undoes other people’s work.' },
  full: { name: 'Full access', text: 'Also its settings, who can see it, moving and archiving.' },
};

/**
 * What the people in an organization get in one of its notebooks, unless they are given more (TD6).
 * Its Owners and Admins always have Full access, and its Guests only what is given to them.
 */
export type MembersGet = 'edit' | 'view' | 'none';

export const MEMBERS_GET: readonly MembersGet[] = ['edit', 'view', 'none'];

export function isMembersGet(value: unknown): value is MembersGet {
  return value === 'edit' || value === 'view' || value === 'none';
}

/** What Members get, as the Share dialog names it. */
export const MEMBERS_WORDS: Record<MembersGet, string> = { edit: 'Can edit', view: 'Can view', none: 'No access' };

/** What someone does in a notebook, each needing a level: reading, writing, others' work, its settings. */
export type Action = 'read' | 'write' | 'review' | 'manage';

const NEEDS: Record<Action, Level> = { read: 'view', write: 'edit', review: 'review', manage: 'full' };

/** A level's place in the order, -1 for none, so levels compare as numbers. */
export function rank(level: Level | undefined): number {
  return level === undefined ? -1 : LEVELS.indexOf(level);
}

/** Whether someone at this level may do this. Nobody may do anything in a notebook they have no level in. */
export function can(level: Level | undefined, action: Action): boolean {
  return rank(level) >= rank(NEEDS[action]);
}

/** The higher of two levels, either of which may be none. */
export function higher(a: Level | undefined, b: Level | undefined): Level | undefined {
  return rank(a) >= rank(b) ? a : b;
}

/** The level Members get from a notebook's sign, or none. */
export function membersLevel(members: MembersGet | undefined): Level | undefined {
  const given = members ?? 'edit';
  return given === 'none' ? undefined : given;
}

/** Where a person stands toward one notebook, as the library knows it. */
export interface LevelInputs {
  /** The notebook is in the person's own space. */
  own?: boolean;
  /** Their role in the notebook's organization, when it is in one they are in. */
  role?: OrgRole;
  /** What everyone in its organization gets there; Can edit for a card from before 0.10.0. */
  members?: MembersGet;
  /** The level given to them alone, if any. */
  grant?: Level;
}

/**
 * A person's level in a notebook (TD6), or undefined when they may not see it at all: then it answers
 * them as a notebook that doesn't exist.
 */
export function levelIn({ own = false, role, members, grant }: LevelInputs): Level | undefined {
  if (own || role === 'owner' || role === 'admin') return 'full';
  if (role === 'member') return higher(membersLevel(members), grant);
  if (role === 'guest') return grant;
  return undefined;
}

/**
 * What an AI may do in a notebook (Guarantee 3): the lower of its own mode and its person's level,
 * never more. Undefined when its person can't see the notebook. An AI never approves, changes
 * settings or deletes sections whatever its person may do, so a level above Can edit gives it
 * nothing more than its own mode.
 */
export function aiModeIn(level: Level | undefined, mode: AiMode): AiMode | undefined {
  if (level === undefined) return undefined;
  return level === 'view' ? 'read' : mode;
}

/**
 * Why someone at this level can't do this, in a sentence, for refusals and for controls that say why
 * they are off.
 */
export function whyNot(level: Level | undefined, action: Action): string {
  if (level === undefined) return 'You can’t open this notebook.';
  if (action === 'write') return 'You can view this notebook only, so you can’t change it.';
  if (action === 'review') return 'Only people who can review this notebook commit, approve or undo other people’s work.';
  if (action === 'manage') return 'Only people with Full access change this notebook’s settings and who can see it.';
  return 'You can’t open this notebook.';
}

/**
 * What an organization's Members may do, which its Owners and Admins choose (since 0.10.0): make
 * notebooks in it, invite people (by username, as Members), and what everyone in it gets in a
 * notebook made there or moved in.
 */
export interface OrgRules {
  makeNotebooks: boolean;
  invite: boolean;
  newNotebooks: MembersGet;
}

/** As every organization was before 0.10.0: Members make notebooks, don't invite, and everyone can edit every notebook. */
export const DEFAULT_RULES: OrgRules = { makeNotebooks: true, invite: false, newNotebooks: 'edit' };

/** Rules as kept, with any rule missing taken from the defaults, so an older or partial record still reads. */
export function rulesOf(value: unknown): OrgRules {
  const kept = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof OrgRules, unknown>>;
  return {
    makeNotebooks: typeof kept.makeNotebooks === 'boolean' ? kept.makeNotebooks : DEFAULT_RULES.makeNotebooks,
    invite: typeof kept.invite === 'boolean' ? kept.invite : DEFAULT_RULES.invite,
    newNotebooks: isMembersGet(kept.newNotebooks) ? kept.newNotebooks : DEFAULT_RULES.newNotebooks,
  };
}

/** What someone does in an organization, apart from its notebooks (Design: Teams, who may do what in an organization). */
export type OrgAction = 'see people' | 'make notebooks' | 'invite' | 'manage people' | 'settings' | 'audit' | 'plan' | 'delete';

/**
 * Whether someone with this role may do this in an organization, under its rules. The finer points
 * of managing people (only Owners change who the Owners are, the last Owner stays) are the library's.
 */
export function canInOrg(role: OrgRole | undefined, action: OrgAction, rules: OrgRules = DEFAULT_RULES): boolean {
  const manager = role === 'owner' || role === 'admin';
  switch (action) {
    case 'see people':
      return manager || role === 'member';
    case 'make notebooks':
      return manager || (role === 'member' && rules.makeNotebooks);
    case 'invite':
      return manager || (role === 'member' && rules.invite);
    case 'manage people':
    case 'settings':
    case 'audit':
      return manager;
    case 'plan':
    case 'delete':
      return role === 'owner';
  }
}

/** Who can see a notebook and at what level, as its Share dialog lists them (since 0.10.0). */
export interface NotebookAccess {
  /** Its room, which never changes, its address and its title. */
  room: string;
  address: string;
  title: string;
  /** For an organization's notebook: the organization, and what everyone in it gets. */
  org?: { id: string; slug: string; name: string; colour: string };
  members?: MembersGet;
  /** The level of the person asking: Full access lets them change who can see it. */
  level: Level;
  /** Everyone with Full access by their role, Owners first, then everyone with a level of their own, by name. */
  people: AccessPerson[];
}

/** One person who can see a notebook, as Share lists them. */
export interface AccessPerson {
  /** Their GitHub account's number. */
  id: string;
  name: string;
  login?: string;
  /** Their level here. */
  level: Level;
  /** Their role in its organization; for a personal notebook, its person alone, with none. */
  role?: OrgRole;
  /** A level given to them alone; missing for Owners and Admins, who have Full access by role. */
  grant?: Level;
  /** They made the notebook, or moved it in. */
  maker?: boolean;
}
