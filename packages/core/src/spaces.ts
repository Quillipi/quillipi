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

/** A person's own notebooks, by their GitHub account's number, or an organization's, by its permanent ID. */
export type Space = { kind: 'person'; id: string } | { kind: 'org'; id: string };

/**
 * A person's role in an organization (TD6). T2a has Owners only, each organization's maker; T2b
 * brings the others with invites, and T3 what each may do in each notebook.
 */
export type OrgRole = 'owner' | 'admin' | 'member' | 'guest';

/** Each role as the app names it. */
export const ROLE_WORDS: Record<OrgRole, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', guest: 'Guest' };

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
  /** How many people are in it. */
  members: number;
  plan: OrgPlan;
  made: number;
}

/** The longest organization name, and address (as GitHub's organization names). */
export const MAX_ORG_NAME = 60;
export const MAX_ORG_SLUG = 39;
/** An address an organization gave up stays its own this long, so old links and AIs still reach it. */
export const OLD_SLUG_DAYS = 90;
/** How long the audit log keeps an entry (TD15). */
export const AUDIT_DAYS = 90;

/** Who did something the audit log records: a person, or an AI working for one. */
export type AuditWho = { kind: 'person'; id: string; name: string } | { kind: 'ai'; name: string; person?: string };

/**
 * One entry of an organization's audit log (TD15): who did what, to what, and when. Changes to text
 * stay in History; this records who may do what, and where notebooks are. Nobody can edit it.
 */
export interface AuditEntry {
  id: number;
  at: number;
  who: AuditWho;
  what: 'org made' | 'org renamed' | 'org address' | 'org colour' | 'notebook made' | 'notebook moved in' | 'notebook moved out';
  /** The organization's name, or a notebook's title, as it was then. */
  name?: string;
  /** Before and after, for a rename, an address or a colour; for a move, the space it came from or went to. */
  was?: string;
  now?: string;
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
