/**
 * Spaces (since 0.9.0, step T2a of Design: Teams): where a notebook lives. Every notebook belongs to
 * a person, as their own notebooks, or to an organization, whose members share it. A person sees
 * their own notebooks and those of the organizations they are in, and nothing else.
 *
 * A notebook has three names, each for its own reader:
 *
 *   its room      permanent and unique in the Quillipi: its Durable Object, its GitHub repo, its card's key
 *                 (`inklog`, `acme-roadmap`); it never changes, even when the notebook moves
 *   its name      unique in its space (`roadmap`); a notebook made before 0.9.0 is named by its room
 *   its address   how people and AIs reach it: its name alone in its person's own space (`inklog`),
 *                 or the organization's address and its name (`acme/roadmap`), which is
 *                 /o/acme/n/roadmap in the app
 */
import type { Level, OrgRules } from './access.js';
import type { AiRules } from './ai-rules.js';
import type { AiMode, OrgKey } from './protocol.js';

/** A person's own notebooks, by their GitHub account's number, or an organization's, by its permanent ID. */
export type Space = { kind: 'person'; id: string } | { kind: 'org'; id: string };

/**
 * A person's role in an organization (TD6). T2a had Owners only, each organization's maker; T2b
 * brings Admins and Members with invites; T3a what each may do in each notebook (access.ts); T3b
 * (0.10.2) Guests, from outside it, who see only the notebooks shared with them.
 */
export type OrgRole = 'owner' | 'admin' | 'member' | 'guest';

/** Each role as the app names it. */
export const ROLE_WORDS: Record<OrgRole, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', guest: 'Guest' };

/** A role in a sentence: "an Owner", "a Member"; one this release doesn't know is a Member's. */
export function aRole(role: string | undefined): string {
  const word = ROLE_WORDS[role as OrgRole] ?? ROLE_WORDS.member;
  return `${word === ROLE_WORDS.owner || word === ROLE_WORDS.admin ? 'an' : 'a'} ${word}`;
}

/** What each role lets a person do, in one sentence, as Invite, People and the invite page say it (T2b). */
export const ROLE_TEXT: Record<OrgRole, string> = {
  owner: 'Everything, also the plan, deleting the organization and other Owners.',
  admin: 'Full access to every notebook in it, and manages its people and settings.',
  member: 'Works in the notebooks open to everyone in it, and in those shared with them.',
  guest: 'Only the notebooks shared with them.',
};

/**
 * The roles an invite can give (T2b): by username, Member or Admin; a link only ever makes Members,
 * so a forwarded link can't make someone an Admin. Owners are made from People, by an Owner.
 */
export type InviteRole = 'admin' | 'member';

export function isInviteRole(value: unknown): value is InviteRole {
  return value === 'admin' || value === 'member';
}

/**
 * What a waiting invite makes someone (since 0.10.2): a Member or an Admin, from Invite, or a Guest
 * of the notebooks shared with them by username, from those notebooks' Share.
 */
export type InviteAs = InviteRole | 'guest';

export function isInviteAs(value: unknown): value is InviteAs {
  return isInviteRole(value) || value === 'guest';
}

/** A notebook shared with someone as a Guest, as People, the invites and the invite page list it (since 0.10.2). */
export interface SharedNotebook {
  /** Its room, which never changes, and its address and title now. */
  room: string;
  address: string;
  title: string;
  /** Their level there. */
  level: Level;
}

/** How long an invite waits, by username or by link, before it ends (TD5). */
export const INVITE_DAYS = 7;
/** GitHub usernames one Invite takes at once. */
export const MAX_INVITES_AT_ONCE = 10;

/**
 * An organization's plan (TD16). The code asks what an organization is entitled to, never who
 * takes the payments: today the one provider is early access, which costs nothing and says what
 * Teams will cost. Each organization keeps the price it joined at.
 */
export interface OrgPlan {
  name: 'teams';
  /** Early access is free; `active` and `read-only` come with payments. */
  state: 'early-access' | 'active' | 'read-only';
  /** A month, per team, in `currency`: the price this organization keeps for life. */
  price: number;
  currency: 'USD';
  /** How many members and how many guests the plan covers. */
  members: number;
  guests: number;
  since: number;
}

/** The Teams plan during early access: $29 a month per team later, kept for life; up to 10 members and 10 guests, free now. */
export const TEAMS_PRICE = 29;
export const TEAMS_MEMBERS = 10;
export const TEAMS_GUESTS = 10;

/** An organization, as one of its members sees it. */
export interface Org {
  /** Permanent, whatever its address becomes. */
  id: string;
  /** Its address, such as `acme`: unique in the Quillipi, and it can change. */
  slug: string;
  name: string;
  colour: string;
  /** The role of the person it is shown to. */
  role: OrgRole;
  /** How many people are in it, its Guests apart (since 0.10.2; before, everyone, when nobody was a Guest). */
  members: number;
  /** How many Guests are in it (since 0.10.2). */
  guests: number;
  plan: OrgPlan;
  made: number;
  /** What its Members may do, which its Owners and Admins choose (since 0.10.0); everyone in it sees them. */
  rules: OrgRules;
  /** What AIs may do in its notebooks, which its Owners and Admins choose (since 0.11.0, ai-rules.ts); everyone in it sees them. */
  ai: AiRules;
}

/**
 * One AI that works in an organization's notebooks, as its Settings → AIs lists them for its Owners
 * and Admins (since 0.11.0): whose it is, which app, and what it may do there now.
 */
export interface OrgAi {
  /** Its connection's ID. */
  id: string;
  /** The person it works for, and their role in the organization; missing for the organization's own key (since 0.11.2). */
  person?: { id: string; name: string; login?: string };
  role?: OrgRole;
  /** The organization's own key, which works for it rather than for a person (since 0.11.2). */
  own?: true;
  /** The app's own name, as it signed in, which the organization's list of apps goes by; for an access key, its name. */
  app: string;
  /** It is an access key. */
  key?: boolean;
  /** What it may do in the organization's notebooks now: its own mode, capped by the organization's rule. */
  mode: AiMode;
  /** How many of the organization's notebooks it may use; missing for all of them. */
  notebooks?: number;
  /** The organization's rules keep it out: its app isn't on the list, or access keys may not come in. */
  out?: 'app' | 'key';
  used?: number;
}

/** An organization's Settings → AIs, for its Owners and Admins (since 0.11.0): the AIs at work in it, and the apps its people use. */
export interface OrgAis {
  ais: OrgAi[];
  /** The apps its people have signed in with, by their own names, each once, for the list of apps that may come in. */
  apps: string[];
  /** Its own access keys that can be used, for bots that work for it, the one used most recently first (since 0.11.2). */
  keys: OrgKey[];
}

/** An organization's instructions for every notebook in it (since 0.11.0), as its Settings → Instructions shows them. */
export interface OrgInstructions {
  text: string;
  tokens: number;
  /** Who saved them last, and when; missing when none were ever saved. */
  by?: { id: string; name: string };
  at?: number;
}

/** The longest organization name, and address (as GitHub's organization names). */
export const MAX_ORG_NAME = 60;
export const MAX_ORG_SLUG = 39;
/** An address an organization gave up stays its own this long, so old links and AIs still reach it. */
export const OLD_SLUG_DAYS = 90;
/** How long the audit log keeps an entry (TD15). */
export const AUDIT_DAYS = 90;

/**
 * Who did something the audit log records: a person, or an AI working for one; or since 0.10.3
 * Quillipi itself, which erases what waited 30 days in Recently deleted.
 */
/** An AI goes with whom it worked for: their GitHub number, and their name as known now (since 0.11.0, added when the log is read). */
export type AuditWho = { kind: 'person'; id: string; name: string } | { kind: 'ai'; name: string; person?: string; personName?: string } | { kind: 'quillipi' };

/**
 * One entry of an organization's audit log (TD15): who did what, to what, and when. Changes to text
 * stay in History; this records who may do what, and where notebooks are. Nobody can edit it.
 * People's comings and goings joined it in T2b: invites, joining, leaving, removal and roles.
 */
export interface AuditEntry {
  id: number;
  at: number;
  who: AuditWho;
  what:
    | 'org made'
    | 'org renamed'
    | 'org address'
    | 'org colour'
    | 'notebook made'
    | 'notebook moved in'
    | 'notebook moved out'
    | 'person invited'
    | 'invite cancelled'
    | 'invite declined'
    | 'invite link made'
    | 'invite link reset'
    | 'joined'
    | 'left'
    | 'removed'
    | 'role changed'
    /** Since 0.10.0 (T3a): what everyone gets in a notebook, a person's own level there, the Members' rules, archiving. */
    | 'notebook access'
    | 'notebook shared'
    | 'notebook unshared'
    | 'org rules'
    | 'notebook archived'
    | 'notebook unarchived'
    /**
     * Since 0.10.2 (T3b): someone from outside it invited as a Guest of a notebook, with their level
     * there; and a Guest left with no notebook shared with them, who is then no longer in it.
     */
    | 'guest invited'
    | 'guest out'
    /**
     * Since 0.10.3 (T3c): a notebook or the organization deleted, to wait 30 days in Recently deleted,
     * and restored; and a deleted notebook's copy erased by Quillipi after its 30 days, `now` saying
     * whether GitHub had all of it (`backed up` or `not backed up`).
     */
    | 'notebook deleted'
    | 'notebook restored'
    | 'notebook erased'
    | 'org deleted'
    | 'org restored'
    /**
     * Since 0.11.0 (T4a): the organization's rules for AIs (`rule` says which part: `mode`, `apps` or
     * `keys`), a notebook's own rule for AIs, and the organization's instructions for every notebook.
     */
    | 'ai rules'
    | 'notebook ai rule'
    | 'org instructions'
    /**
     * Since 0.11.2 (T4b): the organization's own keys, for bots, each by its name then: made, with its
     * mode (`now`) and its notebooks; renamed (`was`, `now`); what it may do changed, its mode (`was`,
     * `now`) or its notebooks (`notebooks`, `wasNotebooks`); and deleted.
     */
    | 'org key made'
    | 'org key renamed'
    | 'org key mode'
    | 'org key notebooks'
    | 'org key deleted'
    /**
     * Since 0.13.0 (T6a): whose commits need review in a notebook (`was` and `now`: `ais`, `everyone` or
     * `none`), and each commit that waited there and was approved or sent back by a person (`commit`).
     */
    | 'notebook review rule'
    | 'commit approved'
    | 'commit sent back';
  /** The organization's name, a notebook's title, or since 0.11.2 one of its keys' names, as it was then. */
  name?: string;
  /** For an organization key, the titles of the notebooks it may use then, after and before a change; missing for all of them (since 0.11.2). */
  notebooks?: string[];
  wasNotebooks?: string[];
  /**
   * Before and after, for a rename, an address, a colour or a role; for a move, the space it came from
   * or went to; for an invite, its role; for a notebook's access, what everyone or the person gets
   * (a level, or `none`); for a rule, its value (`on`, `off`, or what new notebooks give); for a
   * notebook restored under another name, that name; for one erased, whether GitHub had all of it.
   */
  was?: string;
  now?: string;
  /** Which of the Members' rules changed (since 0.10.0), or which part of the rules for AIs (since 0.11.0). */
  rule?: keyof OrgRules | keyof AiRules;
  /** The person an entry is about, when it isn't who did it: the one invited, removed or given a role. */
  about?: { id: string; name: string; login?: string };
  /** How someone joined: with the invite link, or with an invite for their account, and who sent it. */
  how?: 'link' | 'invite';
  by?: string;
  /** For a commit that waited for review (since 0.13.0): its message's first line, who asked for it, the number it went in as, and the note it was sent back with. */
  commit?: { message: string; by: string; number?: number; note?: string };
}

/** A page of an organization's audit log, newest first; `older` when there are entries before these (since 0.14.0). */
export interface AuditPage {
  entries: AuditEntry[];
  older?: true;
}

/** How often, at most, Quillipi writes down that someone uses it, so a time younger than this only says that they did lately. */
export const ACTIVE_EVERY_MS = 60 * 60_000;

/** A person in an organization, as its People list shows them (T2b). */
export interface OrgPerson {
  /** Their GitHub account's number, by which Quillipi knows them. */
  id: string;
  login?: string;
  name: string;
  role: OrgRole;
  joined: number;
  /** When they last used Quillipi, written at most every ACTIVE_EVERY_MS; missing until they have since 0.9.1. */
  active?: number;
  /** Whether they have Quillipi open now (since 0.14.0). */
  here?: true;
  /** How many of their AI apps and access keys can use this Quillipi now. */
  ais: number;
  /** For a Guest (since 0.10.2): the notebooks shared with them, of those the person looking may see. */
  notebooks?: SharedNotebook[];
  /** For its Owners and Admins (since 0.14.0): its own keys this person made, by name, which go on working when they are gone. */
  keys?: string[];
}

/** An invite waiting, as People lists it for Owners and Admins (T2b). */
export interface OrgInvite {
  id: string;
  /** For one GitHub account, or for anyone holding the link (only ever Members). */
  kind: 'person' | 'link';
  /** The account a person's invite waits for, by its number, as GitHub named it when invited. */
  for?: { id: string; login: string; name?: string };
  /** Member or Admin; or, since 0.10.2, Guest, of `notebooks`. */
  role: InviteAs;
  /** For a Guest's invite: the notebooks shared with them, of those the person looking may see. */
  notebooks?: SharedNotebook[];
  made: number;
  ends: number;
  /** Who made it. */
  by: { id: string; name: string };
  /** Its address, `<Quillipi>/invite/<id>.<signature>`, which the Worker signs (invite.ts). */
  link: string;
  /** For the link: how many people joined with it. */
  joined?: number;
}

/** An organization's People: who is in it, and for its Owners and Admins the invites waiting. */
export interface OrgPeople {
  people: OrgPerson[];
  invites?: OrgInvite[];
  /**
   * For the Quillipi's owner, while its GitHub App is private (since 0.9.2): GitHub then lets only
   * the members of the App's own organization sign in, so invited people get GitHub's 404 until it
   * is made public at `settings`, the App's Advanced settings.
   */
  githubApp?: { private: true; settings: string };
}

/** An invite waiting for the person signed in, as Home and the invite page show it (T2b). */
export interface WaitingInvite {
  id: string;
  org: { id: string; slug: string; name: string; colour: string };
  /** Member or Admin; or, since 0.10.2, Guest, of `notebooks`, which they may see named since the invite is theirs. */
  role: InviteAs;
  notebooks?: { title: string; level: Level }[];
  /** Who invited them, by name. */
  by: string;
  ends: number;
  link: string;
}

/** `person:<number>` or `org:<id>`, as the library keeps a space in one column. */
export function spaceKey(space: Space): string {
  return `${space.kind}:${space.id}`;
}

export function spaceFromKey(key: string): Space | undefined {
  const at = key.indexOf(':');
  const kind = key.slice(0, at);
  const id = key.slice(at + 1);
  if (at < 1 || !id || (kind !== 'person' && kind !== 'org')) return undefined;
  return { kind, id };
}

export function sameSpace(a: Space | undefined, b: Space | undefined): boolean {
  return a !== undefined && b !== undefined && a.kind === b.kind && a.id === b.id;
}

/** An organization's name as it is kept: one line, its spaces tidied. */
export function orgName(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The address a name suggests, as GitHub makes an organization's: lowercase letters, digits and
 * single hyphens, at most 39 characters. Walks the text once.
 */
export function orgSlug(text: string): string {
  let slug = '';
  let gap = false;
  for (const char of text.toLowerCase().normalize('NFKD')) {
    if ((char >= 'a' && char <= 'z') || (char >= '0' && char <= '9')) {
      if (gap && slug) slug += '-';
      slug += char;
      gap = false;
      if (slug.length >= MAX_ORG_SLUG) break;
    } else if (!/\p{M}/u.test(char)) {
      gap = true;
    }
  }
  return slug.slice(0, MAX_ORG_SLUG).replace(/-+$/, '');
}

/** Why an address can't be an organization's, or undefined when it can (whether it is free is the library's to say). */
export function slugProblem(slug: string): string | undefined {
  if (!slug) return 'Give it an address.';
  if (slug.length > MAX_ORG_SLUG) return `An address can be at most ${MAX_ORG_SLUG} characters.`;
  if (!/^[a-z0-9-]+$/.test(slug)) return 'An address has only lowercase letters, digits and hyphens.';
  if (slug.startsWith('-') || slug.endsWith('-') || slug.includes('--')) return 'An address can’t start or end with a hyphen, or have two together.';
  return undefined;
}

/**
 * Whether text is a GitHub username, as GitHub allows them (since 0.9.1, for invites): letters,
 * digits and single hyphens, not at either end, at most 39 characters. Checked by walking it once.
 */
export function isGitHubLogin(text: string): boolean {
  if (!text || text.length > 39 || text.startsWith('-') || text.endsWith('-')) return false;
  let hyphen = false;
  for (const char of text) {
    if (char === '-') {
      if (hyphen) return false;
      hyphen = true;
    } else if ((char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || (char >= '0' && char <= '9')) {
      hyphen = false;
    } else {
      return false;
    }
  }
  return true;
}

/** An organization's initials for its tile, such as `Ac` for Acme or `KM` for Ki Met. */
export function orgInitials(name: string): string {
  const words = orgName(name).split(' ').filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (!words.length) return '?';
  const first = [...words[0]!].find((char) => /[\p{L}\p{N}]/u.test(char)) ?? '?';
  if (words.length === 1) {
    const second = [...words[0]!].slice([...words[0]!].indexOf(first) + 1).find((char) => /[\p{L}\p{N}]/u.test(char));
    return `${first.toUpperCase()}${second ? second.toLowerCase() : ''}`;
  }
  const next = [...words[1]!].find((char) => /[\p{L}\p{N}]/u.test(char)) ?? '';
  return `${first}${next}`.toUpperCase();
}

/**
 * What an organization's tile is painted with, behind its initials in white: its colour, or where that
 * is too light for them, such as amber, as much darker as they need to be easy to read (4.5 to 1; since
 * 0.14.0). Quillipi's violet when the colour isn't one.
 */
export function tileGround(colour: string): string {
  let ground = /^#[0-9a-f]{6}$/i.test(colour) ? [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)) : [115, 80, 242];
  while (whiteOn(ground) < 4.7) ground = ground.map((part) => part * 0.97);
  const shade = (by: number) => `rgb(${ground.map((part) => Math.round(part * by)).join(' ')})`;
  return `linear-gradient(145deg, ${shade(1)}, ${shade(0.84)})`;
}

/** How well white words stand out on a colour, as WCAG measures it: from 1, not at all, to 21, on black. */
function whiteOn(colour: readonly number[]): number {
  const [red, green, blue] = colour.map((part) => (part / 255 <= 0.03928 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05);
}

/**
 * Where everything in someone's Quillipi is kept, as it is told to the people they invite (since 0.14.0):
 * the accounts are its owner's, who can read there what Quillipi shows to nobody else, other people's own
 * notebooks included.
 */
export function whereKept(owner = 'its owner'): string {
  return `Everything here is kept in the Cloudflare and GitHub accounts of ${owner}, who can read it there.`;
}

/** A notebook's address (see above), given its organization's address when it is in one; its room when that is unknown. */
export function notebookAddress(card: { id: string; name?: string; space?: Space }, slugOf: (org: string) => string | undefined): string {
  const name = card.name ?? card.id;
  if (card.space?.kind !== 'org') return name;
  const slug = slugOf(card.space.id);
  return slug ? `${slug}/${name}` : card.id;
}

/** An address split into its organization's address, if any, and the notebook's name: `acme/roadmap` → acme, roadmap. */
export function splitAddress(address: string): { org?: string; name: string } {
  const at = address.indexOf('/');
  return at < 0 ? { name: address } : { org: address.slice(0, at), name: address.slice(at + 1) };
}
