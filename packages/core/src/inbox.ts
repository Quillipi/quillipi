/**
 * The Inbox (since 0.13.1, step T6b of Design: Teams, TD14): what concerns one person, as a tray on
 * their desk. On top, what waits for them until someone answers it: commits to review, which every
 * card already names (review.ts), and invites to join. Under it, letters: what a person or an AI did
 * that changed something for them, such as answering their commit, giving them another role, or
 * joining the organization they run. Edits and commits aren't in it; the bell tells of those since
 * the last visit.
 *
 * The library writes a letter once, when it happens, and keeps it 90 days (apps/cloud/src/inbox.ts).
 * What it names is looked up again each time it is read, so a letter about a notebook or an
 * organization its reader can't see any more isn't shown, and a renamed one goes by its name now.
 */
import type { Level } from './access.js';
import type { AiMode } from './protocol.js';
import type { OrgRole } from './spaces.js';

export const INBOX_DAYS = 90;
/** The newest letters every open page has, and how many more come at a time on the Inbox's page. */
export const INBOX_NEWEST = 30;
export const INBOX_MORE = 50;

export type LetterWhat =
  /** Your commit that waited, or your AI's, was answered; your words were kept when someone saved over them. */
  | 'commit approved'
  | 'commit sent back'
  | 'words kept'
  /** For an organization's Owners and Admins: who came and went. */
  | 'person joined'
  | 'person left'
  | 'person removed'
  | 'invite declined'
  /** What you may do changed, or what you could see went, or came back. */
  | 'role changed'
  | 'you were removed'
  | 'notebook shared'
  | 'level changed'
  | 'notebook unshared'
  | 'notebook moved out'
  | 'notebook deleted'
  | 'notebook restored'
  | 'org deleted'
  | 'org restored'
  /** An AI or a key that works as you; and for Owners and Admins, those that work in their organization. */
  | 'ai connected'
  | 'key made'
  | 'org ai'
  | 'org key made';

/** The Inbox's tabs beside All: each letter is in one of them, or only in All. */
export type InboxTab = 'reviews' | 'invites' | 'ais';

export function isInboxTab(value: unknown): value is InboxTab {
  return value === 'reviews' || value === 'invites' || value === 'ais';
}

const TABS: Partial<Record<LetterWhat, InboxTab>> = {
  'commit approved': 'reviews',
  'commit sent back': 'reviews',
  'words kept': 'reviews',
  'person joined': 'invites',
  'person left': 'invites',
  'person removed': 'invites',
  'invite declined': 'invites',
  'role changed': 'invites',
  'you were removed': 'invites',
  'notebook shared': 'invites',
  'level changed': 'invites',
  'notebook unshared': 'invites',
  'ai connected': 'ais',
  'key made': 'ais',
  'org ai': 'ais',
  'org key made': 'ais',
};

export function tabOf(what: LetterWhat): InboxTab | undefined {
  return TABS[what];
}

/** Letters about something their reader lost: shown though they can't see it any more, since they say why. */
export const ABOUT_LOSS: ReadonlySet<LetterWhat> = new Set(['you were removed', 'notebook unshared', 'notebook moved out', 'notebook deleted', 'org deleted']);
/** Letters for those who run an organization: hidden from someone who no longer does. */
export const FOR_RUNNERS: ReadonlySet<LetterWhat> = new Set(['person joined', 'person left', 'person removed', 'invite declined', 'org ai', 'org key made']);

/** Whoever a letter is about, for their face and name: a person by their GitHub number, or an AI, with whom it works for. */
export interface LetterWho {
  kind: 'person' | 'ai';
  name: string;
  /** A person's GitHub number; for an AI, its person's. */
  id?: string;
  /** For an AI, its person's name. */
  of?: string;
}

/** What the library keeps of a letter. */
export interface LetterText {
  what: LetterWhat;
  /** Who did it: missing when Quillipi did. */
  by?: LetterWho;
  org?: { id: string; name: string };
  notebook?: { id: string; title: string };
  /** A commit that waited: the name of its page, its message, the AI of yours that asked, and how it was answered. */
  commit?: { id: string; message: string; agent?: string; number?: number; note?: string };
  /** Where your words are kept. */
  section?: { id: string; title: string; block: string };
  /** Whom it is about, when not the one who did it. */
  about?: LetterWho;
  role?: { now: OrgRole; was?: OrgRole };
  level?: { now?: Level; was?: Level };
  /** What an AI or a key may do. */
  mode?: AiMode;
  /** Until when what was deleted can be restored. */
  until?: number;
}

/** A letter as its reader gets it. */
export interface Letter extends Omit<LetterText, 'org' | 'notebook'> {
  id: number;
  at: number;
  read?: true;
  /** With its address and colour while the reader is in it. */
  org?: { id: string; name: string; slug?: string; colour?: string };
  /** With its address and colour while the reader may open it. */
  notebook?: { id: string; title: string; address?: string; colour?: string };
  /** What it says was deleted still waits in Recently deleted, and the reader may restore it. */
  restore?: true;
}

/**
 * Letters that say how one thing stands now, in groups: words of yours kept in a paragraph, your
 * role, your level in a notebook, and a notebook or an organization that went or came back. A newer
 * one stands in for one of its group about the same thing that its reader hasn't read yet, so what
 * changed again before they looked is told once.
 */
const STANDINGS: readonly ReadonlySet<LetterWhat>[] = [
  new Set(['words kept']),
  new Set(['role changed']),
  new Set(['notebook shared', 'level changed', 'notebook unshared']),
  new Set(['notebook deleted', 'notebook restored']),
  new Set(['org deleted', 'org restored']),
];

/** Whether a letter says how something stands now, and so may stand in for an earlier one. */
export function isStanding(what: LetterWhat): boolean {
  return STANDINGS.some((group) => group.has(what));
}

/** Whether a letter not read yet is about the same thing as a newer one. */
export function sameThing(unread: LetterText, letter: LetterText): boolean {
  const group = STANDINGS.find((each) => each.has(letter.what));
  return group !== undefined && group.has(unread.what) && unread.org?.id === letter.org?.id && unread.notebook?.id === letter.notebook?.id && unread.section?.block === letter.section?.block;
}

/** The letter to write in place of an unread one: a role or a level is told from where that one found it, or not at all when it is back there. */
export function inPlaceOf(unread: LetterText, letter: LetterText): LetterText | undefined {
  if (letter.role) {
    const was = unread.role?.was;
    return was === letter.role.now ? undefined : { ...letter, role: { now: letter.role.now, ...(was ? { was } : {}) } };
  }
  if (letter.level) {
    const was = unread.level?.was;
    const { now } = letter.level;
    return was === now ? undefined : { ...letter, ...levelLetter(now, was) };
  }
  return letter;
}

/** What a letter says of someone's level in a notebook, by what it is now and what it was: none is out of their reach. */
export function levelLetter(now: Level | undefined, was: Level | undefined): Pick<LetterText, 'what' | 'level'> {
  return { what: now ? (was ? 'level changed' : 'notebook shared') : 'notebook unshared', level: { ...(now ? { now } : {}), ...(was ? { was } : {}) } };
}

/** What every open page has of the Inbox: the newest letters, newest first, how many of all of them are new, and whether there are older ones. */
export interface InboxNow {
  letters: Letter[];
  unread: number;
  older?: true;
}
