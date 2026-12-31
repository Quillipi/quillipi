/**
 * The library: one card for every notebook in the cloud, kept in its own Durable Object
 * (library-object.ts). It replaces the list of notebooks that used to sit in wrangler.jsonc, so a
 * notebook can be made with one click, with no deploy.
 *
 * - A notebook's ID is made from its title when it is made, such as `gym-rollup`. It is also its
 *   room's name and its GitHub repo's name, and it never changes; the title can.
 * - The door asks the library before touching any room, so a name the library doesn't know
 *   creates nothing.
 * - Each room reports how it stands after a change (notebook-host.ts), so Home can draw every
 *   notebook from one request without waking them.
 * - It also keeps the owner's AI instructions for every notebook, with their earlier versions, and
 *   when each person last visited Home.
 * - And Quillipi's own settings (settings.ts), each under its name in the settings table, beside the
 *   default notebook, whether an AI app has connected yet, and the storage version that wrote it.
 * - And the first-time setups in progress (setup.ts), each for an hour after its last step.
 * - And the AI apps' connections (since 0.6.0): one for each app's sign-in, by the person and the
 *   app's client ID, with the name its work is credited by, which the person can change.
 * - And the access keys (since 0.6.3), each a connection too, for a script or an agent that can't
 *   sign in: only its fingerprint (SHA-256) is kept, never the key.
 * - And what each connection may do (since 0.7.4): its mode, Read and write, Commits wait for you
 *   or Read only, and the notebooks it may use, with a log of every change to them, which only
 *   people make; and how many Workers KV operations Quillipi made each day, for the free plan's
 *   daily limits.
 * - And the people (since 0.8.0): each by their GitHub account's number, with their username and
 *   the name and email their commits carry. The owner is the first, kept from Quillipi's settings;
 *   an AI's actor carries the person it works for, and the app's calls to a room the person signed
 *   in, so every room knows whose each change is. Teams (T2b) adds the people invited.
 * - And the organizations (since 0.9.0, orgs.ts), and where each notebook lives: its space, a
 *   person's own or an organization's, with its name there and its address (spaces.ts in core). A
 *   person sees their own notebooks and their organizations', and every answer here, to the app, to
 *   an AI or to Home's live connection, holds only those.
 * - And, since 0.9.1 (step T2b), the people who join: who may come in (`standing`: the owner, anyone
 *   in an organization here, anyone an invite waits for), each person's 'signed out before' time,
 *   which ends every one of their sessions from before it at once, and when they were last active;
 *   the invites and who left (orgs.ts); and what was the owner's alone before, now each person's
 *   own: the default notebook, the last visit, the AI instructions for every notebook and the log of
 *   changes to what their AIs may do. A notebook's address from before it moved still reaches it for
 *   90 days.
 * - And, since 0.10.0 (step T3a), who may do what in each notebook (core's access.ts): what everyone
 *   in an organization gets in each of its notebooks, a level given to one person there (`grants`),
 *   and the Members' rules. A person's level in a notebook is worked out here for every request, the
 *   app's, an AI's and a live connection's; when it changes, the notebook's room is told at once, so
 *   pages open there turn read-only, gain editing or close, and Home's connections hear of it.
 * - And, since 0.10.2 (step T3b), Guests: a notebook shared by GitHub username with someone outside
 *   its organization invites them as a Guest of it (orgs.ts), who once they join has a level of
 *   their own there, at most Can review, and sees nothing else in it: no People, no other notebook,
 *   no space of their own. A Guest left with no notebook shared with them is no longer in it. And
 *   moving a notebook out of an organization is for its Owners and Admins.
 * - And, since 0.11.0 (step T4a), AIs in teams: each organization's rules for AIs (orgs.ts) and each
 *   notebook's own rule for AIs, which cap what every AI may do there (core's ai-rules.ts, worked out
 *   in `route` for every call); an organization's instructions for every notebook in it, which come
 *   with its person's own and the notebook's, each signed (`hostInstructions`); and for its Owners and
 *   Admins the AIs at work in it (`orgAis`).
 * - And, since 0.11.2 (step T4b), an organization's own keys, for bots such as n8n or CI: access keys
 *   its Owners and Admins make, kept as connections whose `person` is the organization (`org:<id>`,
 *   as its instructions and audit log are kept), with who made each (`by`). Such a key works for the
 *   organization, not a person: it reaches only the organization's notebooks, as Can edit would,
 *   under its own mode and notebooks, the organization's rule for AIs and each notebook's own rule;
 *   it works on when whoever made it leaves, stops while the organization is deleted, and goes when
 *   it is erased. A release before 0.11.2 refuses such a key as someone not let in, and lists it
 *   nowhere, so the library's storage stays 6.
 * - And, since 0.13.0 (step T6a), review: whose commits need review in each of an organization's
 *   notebooks (core's review.ts), on its card, which the people with Full access to it choose and
 *   every call to its room carries; and in the organization's audit log each change of that rule, and
 *   each waiting commit a person approved or sent back.
 * - And, since 0.13.1 (step T6b), everyone's letters for their Inbox (inbox.ts): what a person or an
 *   AI did that concerns them, such as answering their commit, changing what they may do, or joining
 *   the organization they run. Written here, where each of these happens, to those it concerns and
 *   never to whoever did it, and read here too, so none names anything its reader can't see now.
 * - And, since 0.10.3 (step T3c), deleting: a notebook, by anyone with Full access to it, or an
 *   organization, by its Owners, with its name typed. It leaves the live tables whole, to wait 30
 *   days in Recently deleted (trash.ts), and everyone who could see it loses it at once; the people
 *   who may restore it bring it back as it was. Then the library's alarm erases each room's storage,
 *   once GitHub has every commit on its way there; its GitHub repo is never deleted, and its room is
 *   never given to another notebook.
 */
import {
  ACTIVE_EVERY_MS,
  ABOUT_LOSS,
  FOR_RUNNERS,
  INBOX_MORE,
  INBOX_NEWEST,
  type InboxNow,
  type InboxTab,
  type Letter,
  type LetterText,
  type LetterWho,
  type OrgRole,
  aRole,
  levelLetter,
  type AiAccess,
  type AiLimit,
  type HostInstructions,
  type NotebookAiRule,
  type ReviewRule,
  firstLine,
  isReviewRule,
  type OrgAi,
  type OrgAis,
  type OrgInstructions,
  aiAccess,
  estimateTokens,
  isNotebookAiRule,
  lowerMode,
  outText,
  type DeletePreview,
  type DeletedItem,
  type DeletedNotice,
  ERASE_WAIT_DAYS,
  type OrgDeletePreview,
  RECENTLY_DELETED_DAYS,
  type Restored,
  isoDay,
  nameTyped,
  onGitHub,
  spaceFromKey,
  type AccessKey,
  type OrgKey,
  type AccessPerson,
  type AgentActor,
  type AuditEntry,
  type AuditPage,
  type AuditWho,
  CLOSE_NO_ACCESS,
  CLOSE_SIGNED_OUT,
  type InviteRole,
  LEVEL_WORDS,
  type Level,
  type LibraryMessage,
  MEMBERS_WORDS,
  type MembersGet,
  type NotebookAccess,
  type Org,
  type OrgPerson,
  type OrgRules,
  type SharedNotebook,
  type Space,
  type AccessInvite,
  GUEST_MOST,
  canInOrg,
  isLevel,
  isMembersGet,
  levelIn,
  lower,
  mayShareWithGuests,
  notebookAddress,
  sameSpace,
  spaceKey,
  splitAddress,
  type AgentConnection,
  type AiMode,
  type KvUsage,
  MAX_ACCESS_KEYS,
  MAX_RIGHTS_KEPT,
  type RightsChange,
  isAiMode,
  MAX_INSTRUCTIONS,
  MAX_NOTEBOOK_TITLE,
  type NotebookCard,
  type NotebookHere,
  type NotebookSummary,
  type Person,
  aboutLine,
  colourFor,
  isNotebookColour,
  isSectionId,
  newId,
  notebookId,
  notebookTitle,
  slugify,
  trimEnds,
} from '@inklog/core';
import { UserError } from '@inklog/engine';
import { type SqlDatabase, addColumns, claimStorage } from './durable-store.js';
import type { AppVisibility } from './github.js';
import { type KeptLetter, Letters } from './inbox.js';
import type { NewNotebookDetails } from './notebook-host.js';
import { type GuestNotebook, type InviteRecord, type Invitee, type NewEntry, type NewOrg, type OrgChange, type OrgRecord, Orgs, type SlugCheck, isRole } from './orgs.js';
import { SECRETS, SETTINGS, type SettingName, type SettingView, type Settings, isSetting, newSecret, own } from './settings.js';
import type { SetupRecord } from './setup.js';
import { type Admission, SignInLimits } from './sign-in-limits.js';
import { type DeletedNotebook, type GrantRow, Trash, type TrashEntry, roomsOf } from './trash.js';

/** The library's Durable Object has this name; there is one. */
export const LIBRARY_NAME = 'library';
/**
 * New notebooks a day, at most, for each person and their AIs (since 0.9.1; before, for the whole
 * Quillipi), and for everyone together, so a runaway agent can't fill the organization with repos.
 */
export const NEW_NOTEBOOKS_PER_DAY = 20;
export const NEW_NOTEBOOKS_PER_DAY_IN_ALL = 100;
/** The longest title; GitHub allows 100 characters in a repo name, and IDs are cut to 60. */
export const MAX_TITLE = MAX_NOTEBOOK_TITLE;
/** Earlier versions of the instructions for every notebook that are kept. */
const KEPT_INSTRUCTIONS = 50;
/** How many rooms that already hold something New notebook tries before giving up. */
const ROOMS_TRIED = 5;
/** An AI asking again this soon for a notebook it just made, as an app retrying after a timeout, gets that one (since 0.7.0). */
const REPEAT_MS = 5 * 60_000;
/** A setup in progress lasts this long after its last step: GitHub's code for a new App works for an hour too. */
export const SETUP_MS = 60 * 60_000;
/**
 * At most this many setups are kept at once, the oldest going first, so nobody can fill the
 * library by starting setups; an owner whose setup went that way simply starts again.
 */
export const SETUPS_KEPT = 20;
/**
 * The key in the settings table that says an AI app has connected. It was written for Claude, the
 * only app before 0.5.0, and keeps its name so the library's storage stays as it is.
 */
const AI_CONNECTED_KEY = 'claude';
/** The key in the settings table that keeps the name of the AI that connected first (0.6.4), for Get started. */
const FIRST_AI_KEY = 'first_ai';
/** Since when this Quillipi keeps letters for the Inbox (since 0.13.1), in milliseconds since 1970. */
const LETTERS_KEY = 'letters';
/** The key in the settings table that keeps what GitHub last said of the GitHub App's visibility (0.9.2). */
const APP_VISIBILITY_KEY = 'github_app_visibility';
/**
 * The shape of the library's storage that this code reads and writes: its tables and what they
 * hold. 1 is the shape it kept from step 3.3, including before it was recorded; 2 (0.6.0) adds the
 * table of connections. A release that changes the shape so that an older Quillipi would misread
 * it raises this, and moves an older library forward when it opens (durable-store.ts). The access
 * keys of 0.6.3 only add columns that 0.6.2 never reads, so it stays 2: 0.6.2 still opens the
 * library, where keys simply don't work. The modes and notebooks of 0.7.4 only add columns and
 * tables too: 0.7.3 still opens the library, and there every AI may read and write everything.
 * The people of 0.8.0 are a new table that 0.7.4 never reads, and nothing it reads changes, so 0.7.4
 * still opens the library (its rooms are storage 3, which it refuses). 3 (0.9.1) lets other people
 * in: a release before it would give the owner's AI instructions for every notebook to every
 * person's AIs, keep one default notebook for everyone, and let a removed person's AIs and keys go
 * on working, so it refuses the library instead. 4 (0.10.0) keeps who may do what in each notebook:
 * a release before it would let every Member see and change a notebook kept from them, so it refuses
 * the library too. 5 (0.10.2) has Guests: a release before it would read a Guest's invite as a
 * Member's, so whoever joined with it would see every notebook open to Members, and would show
 * People to Guests; so it refuses the library too. 6 (0.11.0) has rules for AIs, which a release
 * before it would let every AI go past. 7 (0.13.0) has review rules: a release before it would let
 * the commits that wait for review into the history, so it refuses the library too.
 */
export const LIBRARY_STORAGE = 7;

const DAY_MS = 24 * 60 * 60_000;
/** The longest name an AI may go by, as an app's name at sign-in is cut to (sign-in.ts). */
export const MAX_AI_NAME = 60;
/** A call marks its connection as used at most this often, so a busy app writes little. */
const USED_EVERY_MS = 60_000;
/**
 * A connection unused this long is forgotten: its sign-ins ended after 90 days without use
 * (index.ts), and the history keeps the name its work was committed under.
 */
const CONNECTION_KEPT_MS = 100 * DAY_MS;
/** Days of Workers KV counts kept; the Agents page shows today's. */
const KV_DAYS_KEPT = 7;
/** The Agents page leaves out a connection that can't sign in and hasn't been used for this long. */
export const SIGNED_OUT_SHOWN_MS = 30 * DAY_MS;
/** An access key's connection has the client ID `key:` and its own ID, which no app's client ID can be. */
const KEY_CLIENT = 'key:';
/** A notebook's address from before it moved reaches it this long (since 0.9.1), as an organization's old address does. */
const OLD_NAME_MS = 90 * DAY_MS;
/** The longest name a person goes by here, from their GitHub profile. */
const MAX_PERSON_NAME = 100;
/** The most people a notebook's card says have it open (since 0.12.0); its tile on Home shows three. */
const MAX_HERE_PEOPLE = 20;
/** The most of a note that went back with a commit the audit log keeps (since 0.13.0). */
const MAX_LOGGED_NOTE = 200;
/** Someone with no level here: their pages there close, saying why. */
type LevelChange = { room: string; person: string; level: Level | undefined };
/** How long something deleted waits in Recently deleted, and how much longer erasing waits for a push on its way (since 0.10.3). */
const DELETED_MS = RECENTLY_DELETED_DAYS * DAY_MS;
const ERASE_WAIT_MS = ERASE_WAIT_DAYS * DAY_MS;
/**
 * Rooms erased in one run of the library's alarm, at most: each is a request to another object, and
 * the free plan allows 50 a run. The rest wait for the next run, ERASE_AGAIN_MS later.
 */
export const ERASE_PER_RUN = 20;
const ERASE_AGAIN_MS = 10_000;
/** A room that waits for GitHub, or couldn't be reached, is asked again this much later. */
export const ERASE_RETRY_MS = 60 * 60_000;

/**
 * Who may come in (since 0.9.1): the Quillipi's owner; anyone in one of its organizations, in any
 * role; anyone an invite waits for, who may see only their invites until they join; or nobody they
 * are. Before the owner is known, before the setup, nobody can sign in, so every caller is the owner.
 */
export type Standing = 'owner' | 'member' | 'invited' | 'none';

/** What a page hears as it closes because its person signed out everywhere. */
export const SIGNED_OUT_REASON = 'You signed out everywhere. Sign in again to go on.';

/**
 * A live connection's close reason, which WebSockets cap at 123 bytes: cut at a character, never
 * inside one, so a long organization name in another script still closes cleanly.
 */
export function closeReason(text: string): string {
  const encoder = new TextEncoder();
  let kept = '';
  for (const char of text) {
    if (encoder.encode(kept + char).length > 120) break;
    kept += char;
  }
  return kept;
}

/** What an AI is told of something deleted that it named (since 0.10.3): what, who by and when, and until when it can be restored. */
function deletedText(notice: DeletedNotice & { address: string }): string {
  const until = `from Recently deleted until ${isoDay(notice.until)} (UTC)`;
  if (notice.org) {
    const which = notice.title === notice.org ? '' : `, ${notice.title} (${notice.address}) among them`;
    return `${notice.org} was deleted by ${notice.by} on ${isoDay(notice.at)}, with its notebooks${which}. Its Owners can restore it ${until}.`;
  }
  return `${notice.title} (${notice.address}) was deleted by ${notice.by} on ${isoDay(notice.at)}. People with Full access to it can restore it ${until}; after that Quillipi erases its copy here.`;
}

/** Whether someone with this standing may use the notebooks: the owner, and the people in an organization. */
export function mayEnter(standing: Standing): boolean {
  return standing === 'owner' || standing === 'member';
}

/** A person's levels in the notebooks they may see, worked out with one query for their roles and one for their own levels. */
type LevelOf = (card: NotebookCard) => Level | undefined;

/** What someone with a notebook open may do there now (since 0.14.0): nothing when they can't see it, or signed out everywhere. */
export interface LevelNow {
  level?: Level;
  signedOut?: true;
}

/** What a browser's session may reach now, from one library call per request (since 0.9.1). */
export interface SessionCheck {
  standing: Standing;
  /** It was signed in before its person signed out everywhere, so it has ended. */
  ended: boolean;
  /** The person, as commits name them, once they are kept here. */
  person?: Person;
  /** The notebook at the address asked for, when they may see it. */
  opened?: Opened;
  /** The organization named in the address, when the person was in it and isn't any more: its name, and why. */
  gone?: { org: string; how: 'left' | 'removed' };
  /** They are only a Guest here (since 0.10.2): no space of their own, so the app takes them to what is shared with them. */
  guest?: boolean;
  /** The notebook at the address was deleted, and this person could see it (since 0.10.3): what, who by, and until when. */
  deleted?: DeletedNotice;
  /** They can't come in because their last organization here was deleted, and waits in Recently deleted (since 0.10.3). */
  lastOrg?: LastOrgDeleted;
}

/** Someone's last organization here, deleted and waiting in Recently deleted (since 0.10.3): its name, who deleted it, when, and until when. */
export interface LastOrgDeleted {
  org: string;
  by: string;
  at: number;
  until: number;
}

/** The titles of the notebooks among these that aren't backed up to GitHub, by title, as their rooms last told. */
function notBackedUpTitles(cards: NotebookCard[]): string[] {
  return cards
    .filter((card) => onGitHub(card.summary?.backup) === 'no')
    .map((card) => card.title)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

/** Why someone whose last organization was deleted can't come in, for the app and the sign-in page. */
export function lastOrgText({ org, by, at, until }: LastOrgDeleted): string {
  return `${org}, your last organization in this Quillipi, was deleted by ${by} on ${isoDay(at)}. Its Owners can restore it from Recently deleted until ${isoDay(until)} (UTC); then you can come in again.`;
}

/** An invite and what its page says: the organization it is to, and who sent it, by name. */
export interface InviteView {
  invite: InviteRecord;
  org: OrgRecord;
  by: string;
  /** For a Guest's invite (since 0.10.2): the notebooks it holds that are still in the organization, for the invited account alone to see. */
  notebooks?: SharedNotebook[];
}

/** Who can see a notebook, as the library gives its Share list; the Worker signs the invites' links (since 0.10.2). */
export type AccessView = Omit<NotebookAccess, 'invited' | 'githubApp'> & { invited?: InvitedGuest[] };

/** A Guest's invite as a notebook's Share lists it, before the Worker signs its link. */
export type InvitedGuest = Omit<AccessInvite, 'link'> & { version: number };

/** An organization's People as the library gives them (the Worker signs the invites' links). */
export interface PeopleView {
  people: OrgPerson[];
  /** For its Owners and Admins: the link first, then each person's invite, with who made each, and a Guest's notebooks the person looking may see. */
  invites?: (InviteRecord & { byName: string; shared?: SharedNotebook[] })[];
}

/** The notebooks' rooms, as the library reaches them. */
export interface Rooms {
  create(id: string, details: NewNotebookDetails): Promise<'made' | 'taken'>;
  adopt(id: string): Promise<string>;
  /** Closes one person's live connections in a room, saying why (since 0.9.1): when they leave, are removed or sign out everywhere. */
  close?(id: string, person: string, code: number, reason: string): Promise<void>;
  /**
   * Gives one person's live connections in a room their new level (since 0.10.0), so their pages
   * there turn read-only or gain editing at once; with none, closes them, saying why.
   */
  access?(id: string, person: string, level: Level | undefined, reason: string): Promise<void>;
  /** Closes every live connection in a room, saying why (since 0.10.3): its notebook was deleted. */
  closeAll?(id: string, code: number, reason: string): Promise<void>;
  /**
   * Erases a deleted notebook's room (since 0.10.3): its storage goes, once GitHub has every commit
   * on its way there, or with `force` whatever its backup; else it says what it waits for.
   */
  erase?(id: string, force: boolean): Promise<EraseResult>;
}

/** What a room answers when asked to erase itself: erased, with whether GitHub had all of it; or what it waits for. */
export type EraseResult = { erased: true; onGitHub: boolean } | { waiting: string };

/**
 * A change Home's live connections hear of, each person only what they may see (messageFor): a
 * card, with who could see it before and can't now (`lost`, since 0.10.0; before, the space it left),
 * so they are told it went, and nobody else hears its name; a card taken back, with who could see
 * it; the first AI; an organization changed, made or deleted, with its members then.
 */
export type LibraryChange =
  | { type: 'card'; card: NotebookCard; lost?: string[] }
  | { type: 'removed'; id: string; lost: string[] }
  | { type: 'ai'; name?: string }
  | { type: 'org'; id: string }
  | { type: 'org-removed'; id: string; members: string[] }
  /** Someone joined, left or was removed, or got another role (since 0.9.1). */
  | { type: 'member'; org: string; person: string; how: 'joined' | 'left' | 'removed' | 'role' }
  /** One person's Home connections are to close, saying why: they signed out everywhere, or can't come in any more (since 0.9.1). */
  | { type: 'closed'; person: string; code: number; reason: string }
  /** What these people may restore from Recently deleted changed: each hears all of theirs again (since 0.10.3). */
  | { type: 'trash'; people: string[] }
  /** A deleted organization came back: its people hear their organizations and cards again (since 0.10.3). */
  | { type: 'org-restored'; id: string; members: string[] }
  /** These people's letters changed, written or read, and these have another invite waiting, or one fewer (since 0.13.1). */
  | { type: 'inbox'; people: string[] }
  | { type: 'invites'; people: string[] };

/**
 * What the door needs: the notebooks, each by its room (`id`) and the address AIs use (`name`,
 * since 0.9.0), and which one tools use when none is named, by its room and its address.
 */
export interface Directory {
  notebooks: { id: string; name: string; title: string }[];
  default?: string;
  defaultName?: string;
}

export interface Route {
  /** The notebook's room. */
  id: string;
  /** Its address, as AIs name it: `inklog`, or `acme/roadmap` in an organization (since 0.9.0). */
  name: string;
  /** The name the call used, when that was the notebook's address before it moved or its organization's changed, so the AI is told the new one. */
  renamed?: string;
  /**
   * The instructions for every notebook the caller gets here, each with who set them (since 0.11.0;
   * before, its person's text alone): its person's own, and for an organization's notebook the
   * organization's.
   */
  shared: HostInstructions;
  /** The notebooks, when asked for: map names them. */
  directory?: Directory;
  /** Who is calling, when the door said: the app's connection, with the name its work is credited by. */
  actor?: AgentActor;
  /**
   * What the caller may do here, when the door said who it is (since 0.7.4): its own mode, never
   * more than its person's level (since 0.10.0), its organization's rule for AIs or the notebook's own
   * (since 0.11.0).
   */
  mode?: AiMode;
  /** What made it lower than its own mode (since 0.11.0; since 0.10.0 a sentence, for its person's level alone). */
  limits?: AiLimit[];
  /** The notebook's review rule, when it has one (since 0.13.0): every AI's commit there waits for someone who can review it. */
  review?: ReviewRule;
  /** The notebook's organization's name, for the sentences that say why (since 0.11.0). */
  org?: string;
}

/** What a caller may do, as the door asks on every request, so a change applies from its very next call (since 0.7.4). */
export interface Access {
  actor: AgentActor;
  mode: AiMode;
  /** The notebooks it may use, by ID; missing for every notebook, new ones too. */
  notebooks?: string[];
  /**
   * The app's own name, as it signed in, which an organization's list of apps goes by; an access
   * key's name; and whether it is an access key (since 0.11.0).
   */
  app: string;
  key?: boolean;
  /** For an organization's own key (since 0.11.2): the organization it works for, by its permanent ID. */
  org?: string;
}

/**
 * What an organization's rules for AIs decide on: the app's own name, whether it is an access key
 * (since 0.11.0), and whether it is the organization's own (since 0.11.2), which they never keep out.
 */
type AiWho = Pick<Access, 'app' | 'key' | 'org'>;

/** A change to what a connection may do, from the Agents page: either part, or both. */
export interface Rights {
  mode?: AiMode;
  /** The notebooks it may use, by ID, or null for every notebook, new ones too. */
  notebooks?: string[] | null;
}

/** Who is calling through the door: the person an app works for, and the app's sign-in or access key. */
export interface Caller {
  /**
   * The person's GitHub account number, which stays the same when they rename the account; or for
   * an organization's own key (since 0.11.2), the organization, as `org:<id>`.
   */
  person: string;
  /** The app's client ID: its published identity (an https address), or what it registered as; for an access key, `key:` and its connection's ID. */
  client: string;
  /** The app's name, as its sign-in credits it (sign-in.ts), or the access key's. */
  app: string;
}

/**
 * Where an app signs in from: a website, or an app on a computer (this computer's address, or an
 * app link); or `key` for an access key, which never signs in.
 */
export type Via = 'web' | 'computer' | 'key';

/** An access key's connection, as the door needs it on every request that sends the key (keys.ts). */
export type KeyCaller = Caller;

/**
 * One app's sign-in for one person. Signing in again from the same app keeps it, so its name, its
 * uncommitted work and its credit carry on.
 */
export interface Connection {
  id: string;
  /** Whose it is: a person's GitHub number, or for an organization's own key the organization, `org:<id>` (since 0.11.2). */
  person: string;
  client: string;
  /** The app's own name, as its sign-in credits it. */
  app: string;
  /** The name its work is credited by: the app's, with " (2)" when another connection has that, or one the person chose. */
  label: string;
  via?: Via;
  made: number;
  used?: number;
  /** For an access key: whether it can still be used (until it is deleted). */
  live?: boolean;
  /** What it may do, and the notebooks it may use, by ID (missing for every notebook, new ones too) (since 0.7.4). */
  mode: AiMode;
  notebooks?: string[];
  /** When it was disconnected, until it signs in again (since 0.7.4). */
  out?: number;
  /** For an organization's own key: who made it, by GitHub number (since 0.11.2). */
  by?: string;
}

/**
 * A new notebook: from the app's New notebook, or from a chat (`byAgent`), credited `by` the person or
 * the AI. `person` is who makes it, or whom the AI works for (the owner when left out), and `space`
 * where it goes: their own notebooks when left out, or an organization they may make notebooks in.
 */
export interface NewNotebook {
  title: string;
  about?: string;
  colour?: string;
  by: string;
  byAgent?: boolean;
  person?: string;
  space?: Space;
  /** For an AI's, what it may do (since 0.11.0): it makes one in an organization only where the organization's rules let AIs read and write. */
  ai?: AiWho & { name: string };
}

/** A notebook added from its repo already on GitHub, by the owner or from a chat. */
export interface AddedNotebook {
  repo: string;
  by: string;
  byAgent?: boolean;
  /** Who adds it, or whom the AI works for: only the Quillipi's owner may, since the repos are in their organization for notebooks. */
  person?: string;
}

/** What one person reaches at an address in the app: the notebook's room, who they are and their level there, for the room, and its address now. */
export interface Opened {
  room: string;
  person: Person;
  /** Its address now, which differs from the one asked for when that was its room or its address before it moved (since 0.9.1). */
  address: string;
  /** What they may do there (since 0.10.0), which the Worker tells the room with every call. */
  level: Level;
  /** Whose commits need review there, when any do (since 0.13.0), which the room hears the same way. */
  review?: ReviewRule;
}

/** A commit that waited for review and a person's answer (since 0.13.0), as its room tells the library: who asked by name, and the number it went in as or the note it was sent back with. */
export interface ReviewAnswer {
  /** The name of the commit's page. */
  id: string;
  how: 'approved' | 'sent-back';
  message: string;
  by: string;
  /** Who asked, or whose AI (`agent`) did, by GitHub number; missing for an organization's own key (since 0.13.1). */
  asker?: string;
  agent?: string;
  number?: number;
  note?: string;
}

/** Words of a person's that are kept for them, as their room tells the library (since 0.13.1): whose save replaced them, by GitHub number, and where. */
export interface KeptWords {
  by: string;
  section: NonNullable<LetterText['section']>;
}

export interface LibraryOptions {
  rooms: Rooms;
  now?: () => number;
  onChange?: (change: LibraryChange) => void;
  /** Asks for eraseDue() to run no later than `time`: the library's Durable Object alarm (since 0.10.3). */
  schedule?: (time: number) => Promise<void>;
  /** Whether a person has a page of Quillipi open now (since 0.14.0): each keeps a live connection to the library. */
  isHere?: (person: string) => boolean;
}

export class Library {
  private readonly now: () => number;
  private readonly signIns: SignInLimits;
  /** The organizations, their members, old addresses and audit log (since 0.9.0). */
  readonly orgs: Orgs;
  /** Recently deleted, and the rooms never to be used again (since 0.10.3). */
  readonly trash: Trash;
  /** Everyone's letters, for the Inbox (since 0.13.1). */
  private readonly letters: Letters;
  /** The Worker's own settings, as keepSettings got them, which win over those kept here (settings.ts). */
  private worker: Settings = {};

  constructor(
    private readonly sql: SqlDatabase,
    private readonly options: LibraryOptions,
  ) {
    this.now = options.now ?? Date.now;
    // The version is checked before anything else is written, so an older Quillipi changes nothing in a newer library.
    sql.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    claimStorage(sql, 'settings', LIBRARY_STORAGE, 'Quillipi’s library');
    sql.exec('CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, card TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS instructions (version INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, at INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS visits (person TEXT PRIMARY KEY, at INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS made (day TEXT PRIMARY KEY, count INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS setups (id TEXT PRIMARY KEY, record TEXT NOT NULL, at INTEGER NOT NULL)');
    sql.exec(`CREATE TABLE IF NOT EXISTS connections (
      id TEXT PRIMARY KEY,
      person TEXT NOT NULL,
      client TEXT NOT NULL,
      app TEXT NOT NULL,
      label TEXT NOT NULL,
      via TEXT,
      made INTEGER NOT NULL,
      used INTEGER,
      secret TEXT,
      mode TEXT,
      UNIQUE (person, client)
    )`);
    // An access key's fingerprint, until it is deleted, and what a connection may do: 'edit', 'review'
    // or 'read' (an app's since 0.7.4, a key's since 0.6.3, when it was 'read' or 'edit'); the notebooks
    // it may use, as a JSON list of IDs, or NULL for every notebook (0.7.4); and when it was
    // disconnected, until it signs in again (0.7.4). A library from 0.6.0 gets the columns here;
    // releases before a column never read it.
    addColumns(sql, 'connections', { secret: 'TEXT', mode: 'TEXT', notebooks: 'TEXT', out: 'INTEGER' });
    sql.exec('CREATE UNIQUE INDEX IF NOT EXISTS connection_secrets ON connections (secret)');
    // Every change to what an AI may do (0.7.4), and Workers KV's operations by day (0.7.4).
    sql.exec('CREATE TABLE IF NOT EXISTS rights (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, entry TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS kv (day TEXT PRIMARY KEY, reads INTEGER NOT NULL, writes INTEGER NOT NULL, deletes INTEGER NOT NULL, lists INTEGER NOT NULL)');
    // The people (0.8.0): each by their GitHub account's number, with what their commits carry.
    sql.exec('CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, login TEXT, name TEXT NOT NULL, email TEXT NOT NULL, made INTEGER NOT NULL)');
    // Since 0.9.1: when each person signed out everywhere, which ends every session from before it,
    // and when they were last active; whose each change to what AIs may do, and each version of the
    // instructions for every notebook, is; each person's default notebook; the addresses notebooks
    // had before they moved, for 90 days; and the new notebooks each person made each day.
    addColumns(sql, 'people', { signed_out: 'INTEGER', active: 'INTEGER' });
    addColumns(sql, 'rights', { person: 'TEXT' });
    addColumns(sql, 'instructions', { person: 'TEXT' });
    // Since 0.11.0 an organization's instructions are kept here too, under its space key (`org:<id>`), with who saved each version.
    addColumns(sql, 'instructions', { by: 'TEXT' });
    sql.exec('CREATE TABLE IF NOT EXISTS defaults (person TEXT PRIMARY KEY, room TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS old_names (space TEXT NOT NULL, name TEXT NOT NULL, room TEXT NOT NULL, until INTEGER NOT NULL, PRIMARY KEY (space, name))');
    sql.exec('CREATE TABLE IF NOT EXISTS made_by (day TEXT NOT NULL, person TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, person))');
    // Since 0.10.0: a level given to one person in one notebook, by its room, and who gave it when.
    sql.exec('CREATE TABLE IF NOT EXISTS grants (room TEXT NOT NULL, person TEXT NOT NULL, level TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (room, person))');
    sql.exec('CREATE INDEX IF NOT EXISTS grants_person ON grants (person)');
    // Since 0.11.2: who made an organization's own key, by GitHub number; its `person` is the organization, `org:<id>`.
    addColumns(sql, 'connections', { by: 'TEXT' });
    this.signIns = new SignInLimits(sql, this.now);
    this.orgs = new Orgs(sql, this.now, (org, entry) => this.lettersAbout(org, entry));
    this.trash = new Trash(sql);
    this.letters = new Letters(sql, this.now);
    this.startLetters();
  }

  // Reading ---------------------------------------------------------------------

  /** Every card, the one changed most recently first. */
  cards(): NotebookCard[] {
    const cards = this.sql.exec('SELECT card FROM cards').toArray().map((row) => JSON.parse(String(row.card)) as NotebookCard);
    return cards.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  }

  card(id: string): NotebookCard | undefined {
    const row = this.sql.exec('SELECT card FROM cards WHERE id = ?', id).toArray()[0];
    return row ? (JSON.parse(String(row.card)) as NotebookCard) : undefined;
  }

  /**
   * The notebooks that aren't archived, for the instructions an AI reads when it connects. With
   * `only`, an AI's notebooks (since 0.7.4): just those, and its default is the owner's when it may
   * use that one, else the first of its own by title.
   */
  directory(only?: readonly string[], person = this.ownerId() ?? '', ai?: AiWho): Directory {
    const levelOf = this.levelsOf(person);
    // An organization that doesn't let the AI's app, or access keys, in keeps its notebooks out of its list (since 0.11.0).
    const notebooks = this.cards()
      .filter((card) => !card.archived && levelOf(card) !== undefined && (!only || only.includes(card.id)) && !(ai && this.aiOut(card, ai)))
      .map((card) => ({ id: card.id, name: this.addressOf(card), title: card.title }));
    const fallback = this.defaultFor(person, only, ai);
    const card = fallback === undefined ? undefined : this.card(fallback);
    return { notebooks, ...(card ? { default: card.id, defaultName: this.addressOf(card) } : {}) };
  }

  /**
   * The notebook a tool call is for: the one named, by its address (`inklog`, `acme/roadmap`), its
   * room or its title, or the default. Only notebooks the caller's person may see are reached or
   * named (since 0.9.0), so another person's notebook answers as one that doesn't exist. An unknown
   * name is answered with the list, and touches no room. `withDirectory` adds the notebooks, for map,
   * and `caller` the app's actor and mode, in the same call (access). An AI limited to some notebooks
   * (since 0.7.4) reaches only those, is told only of those, and its default is one of them. A name
   * the notebook had before it moved or its organization's address changed still reaches it, and the
   * route says so (`renamed`), for the AI to be told the new one. An AI never does more there than
   * its person may (since 0.10.0): where they can only view, it only reads, and the route says why.
   */
  route(name?: string, withDirectory = false, caller?: Caller): Route {
    const access = caller ? this.access(caller) : undefined;
    const person = caller?.person ?? this.ownerId() ?? '';
    const only = access?.notebooks;
    let card: NotebookCard | undefined;
    let renamed: string | undefined;
    if (name === undefined) {
      const id = this.defaultFor(person, only, access);
      card = id === undefined ? undefined : this.card(id);
    } else {
      const found = this.findFor(person, name);
      card = found?.card;
      if (found?.how === 'old' || found?.how === 'room') renamed = name.trim();
    }
    if (!card || (only && !only.includes(card.id))) {
      const known = () => this.directory(only, person, access).notebooks.map((notebook) => notebook.name);
      if (name === undefined) {
        if (only) throw new UserError(`${access!.actor.agent} may use no notebook now. ${this.chooser(access!)}`);
        // An organization whose rules keep it out says so (since 0.11.0), so "no notebooks yet" never hides a rule.
        const out = access ? this.keptOutOf(person, access) : [];
        if (out.length) throw new UserError(`${out.join(' ')} There is no other notebook it may use here.`);
        throw new UserError('There are no notebooks yet. Make one with create_notebook.');
      }
      if (card && only) {
        throw new UserError(`${access!.actor.agent} may use only these notebooks: ${known().join(', ')}. ${this.chooser(access!)}`);
      }
      const list = known();
      const gone = this.goneFrom(person, name);
      const here = list.length ? `The notebooks here are: ${list.join(', ')}.` : 'There are no notebooks yet. Make one with create_notebook.';
      if (gone) throw new UserError(`${this.person(person)?.name ?? 'Your person'} ${gone.how === 'left' ? 'left' : 'was removed from'} ${gone.org}, so its notebooks are out of reach. ${here}`);
      // Deleted, and theirs to have seen (since 0.10.3): what, who by, and until when it can come back.
      const deleted = this.deletedAt(person, name);
      if (deleted) throw new UserError(`${deletedText(deleted)} ${here}`);
      throw new UserError(`No notebook "${name}". ${here}`);
    }
    const address = this.addressOf(card);
    const org = this.orgOf(card);
    // What it may do here (since 0.11.0): the lowest of its own mode, its person's level, its
    // organization's rule for AIs and the notebook's own; an app or key the organization doesn't
    // let in is told why, and nothing is touched.
    const may = access && this.aiIn(person, card, access);
    if (may && 'out' in may) throw new UserError(outText(may.out, { org: org?.name ?? 'This organization', app: access!.app }));
    const mode = access && (may?.mode ?? 'read');
    if (org && access) this.aiCameIn(org, person, access, mode!);
    return {
      id: card.id,
      name: address,
      ...(renamed && renamed !== address ? { renamed } : {}),
      // A person's own instructions go to their own AIs alone (since 0.9.1), and an organization's to every AI in its notebooks (since 0.11.0).
      shared: this.hostInstructions(person, card),
      ...(withDirectory ? { directory: this.directory(only, person, access) } : {}),
      ...(access && mode ? { actor: access.actor, mode } : {}),
      ...(may && 'limits' in may && may.limits.length ? { limits: may.limits } : {}),
      ...(this.reviewIn(card) ? { review: this.reviewIn(card) } : {}),
      ...(org ? { org: org.name } : {}),
    };
  }

  /**
   * What an AI may do in a notebook (since 0.11.0, core's aiAccess): its own mode, capped by its
   * person's level there, the notebook's organization's rule for AIs and the notebook's own rule; or
   * that the organization doesn't let its app, or access keys, in. Undefined when its person can't
   * see the notebook.
   */
  private aiIn(person: string, card: NotebookCard, ai: AiWho & { mode: AiMode }): AiAccess | undefined {
    const org = this.orgOf(card);
    return aiAccess({ level: this.levelOf(person, card), mode: ai.mode, ...(org ? { rules: org.ai } : {}), ...(card.ai ? { notebook: card.ai } : {}), app: ai.app, ...(ai.key ? { key: true } : {}), ...(ai.org ? { own: true } : {}) });
  }

  /** Who chooses an AI's notebooks, as its refusals say: people, on the Agents page; for an organization's own key, its Owners and Admins (since 0.11.2). */
  private chooser(access: Access): string {
    const org = access.org === undefined ? undefined : this.orgs.record(access.org);
    return org ? `${org.name}’s Owners and Admins choose which, in its Settings → AIs.` : 'Only people choose which, on the Agents page.';
  }

  /** Why each of the person's organizations keeps this AI out, if any does (since 0.11.0), in the words a refusal uses. */
  private keptOutOf(person: string, ai: AiWho): string[] {
    return this.orgs.of(person).flatMap((org) => {
      const record = this.orgs.record(org.id);
      const out = record && this.aiOutOf(record, ai);
      return out ? [outText(out, { org: org.name, app: ai.app })] : [];
    });
  }

  /** Whether a notebook's organization keeps an AI out by its app or as an access key (since 0.11.0); undefined when it lets it in. */
  private aiOut(card: NotebookCard, ai: AiWho): 'app' | 'key' | undefined {
    const org = this.orgOf(card);
    return org ? this.aiOutOf(org, ai) : undefined;
  }

  /** A notebook's review rule, if it has one: only an organization's can (since 0.13.0). */
  private reviewIn(card: NotebookCard): ReviewRule | undefined {
    return this.spaceOf(card).kind === 'org' ? card.review : undefined;
  }

  /** The organization a notebook is in, if it is in one. */
  private orgOf(card: NotebookCard): OrgRecord | undefined {
    const space = this.spaceOf(card);
    return space.kind === 'org' ? this.orgs.record(space.id) : undefined;
  }

  // New notebooks -------------------------------------------------------------------

  /**
   * Makes a notebook: picks its name in its space and its permanent room from the title, writes its
   * card, and starts its room with an About section and a first commit by the person who made it,
   * or whom the AI works for. The room is taken before it is asked, so two New notebooks at the same
   * moment never get the same one. `byAgent` says an AI asked, from a chat; an AI asking again within
   * 5 minutes for the notebook it just made for its person, in the same space with the same title and
   * line, gets that one rather than a second.
   *
   * Its name is unique in its space (`roadmap`); its room, which is also its GitHub repo, is unique in
   * the Quillipi and never changes: the name for the owner's own notebooks, as before 0.9.0, and with
   * its organization's address first in one (`acme-roadmap`), so the repos sort by their owner.
   *
   * In an organization (since 0.10.0) everyone gets what its rules give new notebooks, and a Member who
   * makes it gets Full access to it, so they can share it and set it up.
   */
  async create({ title, about, colour, by, byAgent = false, person, space, ai }: NewNotebook): Promise<NotebookCard> {
    const name = notebookTitle(title);
    if (!name) throw new UserError('A new notebook needs a title.');
    if (name.length > MAX_TITLE) throw new UserError(`A title can be at most ${MAX_TITLE} characters.`);
    if (colour !== undefined && !isNotebookColour(colour)) throw new UserError(`"${colour}" is not a colour; give one as #rrggbb.`);
    const line = about === undefined ? '' : aboutLine(about);
    // A new notebook needs a person to set it up and share it, which an organization's own key isn't (since 0.11.2).
    if (person !== undefined && keyOrg(person) !== undefined) throw new UserError('An organization’s key can’t make notebooks: a new notebook needs a person to set it up and share it.');
    const who = person ?? this.ownerId() ?? '';
    // Before the owner is known (only under wrangler dev's routes) a notebook is theirs once they are (fillSpaces).
    const where: Space | undefined = space ?? (who ? { kind: 'person', id: who } : undefined);
    if (where) this.mayMakeIn(who, where);
    if (ai && where?.kind === 'org') this.aiMayMakeIn(where.id, ai);
    if (byAgent) {
      const now = this.now();
      const again = this.cards().find(
        (card) =>
          card.byAgent && card.createdBy === by && (card.maker ?? '') === who && card.from === 'new' && !card.archived && card.title === name && (card.about ?? '') === line && now - card.createdAt < REPEAT_MS && (!where || sameSpace(this.spaceOf(card), where)),
      );
      if (again) return again;
    }
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const madeToday = Number(this.sql.exec('SELECT count FROM made WHERE day = ?', day).toArray()[0]?.count ?? 0);
    const mineToday = Number(this.sql.exec('SELECT count FROM made_by WHERE day = ? AND person = ?', day, who).toArray()[0]?.count ?? 0);
    if (mineToday >= NEW_NOTEBOOKS_PER_DAY) {
      throw new UserError(`Quillipi makes at most ${NEW_NOTEBOOKS_PER_DAY} notebooks a day for each person and their AIs, to stop a runaway agent. Try again tomorrow (UTC), or use a notebook that exists.`);
    }
    if (madeToday >= NEW_NOTEBOOKS_PER_DAY_IN_ALL) {
      throw new UserError(`Quillipi makes at most ${NEW_NOTEBOOKS_PER_DAY_IN_ALL} notebooks a day for everyone here together, to stop a runaway agent. Try again tomorrow (UTC), or use a notebook that exists.`);
    }
    const names = where ? this.namesIn(where) : new Set<string>();
    const short = notebookId(name, (candidate) => names.has(candidate));
    // The room counts its own -2, -3 across the Quillipi, from the title's plain name.
    const plain = notebookId(name, () => false);
    const base = where ? this.roomBase(where, plain) : plain;
    const maker = this.person(who);
    const occupied = new Set<string>();
    for (let tries = 0; tries < ROOMS_TRIED; tries++) {
      // A room that waits in Recently deleted, or was erased, is never given to another notebook (since 0.10.3).
      const id = notebookId(base, (candidate) => occupied.has(candidate) || this.card(candidate) !== undefined || this.trash.roomTaken(candidate));
      const now = this.now();
      const card: NotebookCard = {
        id,
        title: name,
        ...(line ? { about: line } : {}),
        colour: colour ?? colourFor(id),
        createdBy: by,
        byAgent,
        createdAt: now,
        from: 'new',
        archived: false,
        updatedAt: now,
        ...(where ? { space: where, name: short } : {}),
        ...(where?.kind === 'org' ? { members: this.orgs.record(where.id)?.rules.newNotebooks ?? 'edit' } : {}),
        ...(who ? { maker: who } : {}),
      };
      this.save(card);
      let made: 'made' | 'taken';
      try {
        made = await this.options.rooms.create(id, { title: name, ...(line ? { about: line } : {}), colour: card.colour, ...(maker ? { by: maker } : {}) });
      } catch (error) {
        this.remove(id);
        throw error;
      }
      if (made === 'taken') {
        // A room that holds a notebook the library doesn't list, such as one from before it.
        this.remove(id);
        occupied.add(id);
        continue;
      }
      this.sql.exec('INSERT INTO made (day, count) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET count = count + 1', day);
      this.sql.exec('DELETE FROM made WHERE day < ?', day);
      this.sql.exec('INSERT INTO made_by (day, person, count) VALUES (?, ?, 1) ON CONFLICT (day, person) DO UPDATE SET count = count + 1', day, who);
      this.sql.exec('DELETE FROM made_by WHERE day < ?', day);
      // Its name is a notebook's now, not an old address of another.
      if (where) this.sql.exec('DELETE FROM old_names WHERE space = ? AND name = ?', spaceKey(where), short);
      if (where?.kind === 'org') {
        this.makerGetsFull(id, who, where);
        this.orgs.log(where.id, this.auditWho(who, byAgent ? by : undefined), { what: 'notebook made', name });
      }
      const latest = this.card(id) ?? card;
      this.options.onChange?.({ type: 'card', card: latest });
      return latest;
    }
    throw new UserError(`Couldn't find a free ID for "${name}". Try a different title.`);
  }

  /**
   * Adds a notebook whose repo is already in the organization for notebooks, such as one moved
   * there from the laptop. Its history is imported in the background, on its first use.
   */
  async add({ repo, by, byAgent = false, person }: AddedNotebook): Promise<{ card: NotebookCard; status: string }> {
    const owner = this.ownerId() ?? '';
    if (person !== undefined && person !== owner) throw new UserError('Only the owner of this Quillipi can add notebooks from GitHub, since the repos are in their organization for notebooks.');
    const id = repo.trim().replace(/^.*\//, '');
    if (!isSectionId(id)) {
      throw new UserError(`"${id}" can't be a notebook's ID: use a repo whose name has only lowercase letters, digits and hyphens (rename it on GitHub if needed), at most 60 characters.`);
    }
    if (this.card(id)) throw new UserError(`The notebook ${id} is already here.`);
    // Its room waits in Recently deleted, or was erased, and is never used again (since 0.10.3).
    if (this.trash.holding(id)) throw new UserError(`The notebook ${id} was deleted and waits in Recently deleted: restore it there instead.`);
    if (this.trash.gone(id)) {
      throw new UserError(`A notebook here called ${id} was deleted, and its copy erased; its room is never used again. To bring its history back from GitHub, rename the repo there, then add it by its new name.`);
    }
    const now = this.now();
    const card: NotebookCard = { id, title: id, colour: colourFor(id), createdBy: by, byAgent, createdAt: now, from: 'github', archived: false, updatedAt: now, ...(owner ? { space: { kind: 'person', id: owner }, name: id } : {}) };
    if (owner && this.namesIn({ kind: 'person', id: owner }).has(id)) throw new UserError(`You already have a notebook called ${id}. Rename that one's repo on GitHub, or this one's, then add it.`);
    this.save(card);
    let status: string;
    try {
      status = await this.options.rooms.adopt(id);
    } catch (error) {
      this.remove(id);
      throw error;
    }
    const latest = this.card(id) ?? card;
    this.options.onChange?.({ type: 'card', card: latest });
    return { card: latest, status };
  }

  // Changes -----------------------------------------------------------------------------

  /** A room's report: its card takes the title, line and colour the notebook itself keeps. */
  update(id: string, summary: NotebookSummary): void {
    const card = this.card(id);
    if (!card) return this.reportDeleted(id, summary);
    const next: NotebookCard = {
      ...card,
      title: summary.title || card.title,
      colour: summary.colour ?? card.colour,
      summary,
      updatedAt: this.now(),
    };
    if (summary.about) next.about = summary.about;
    else delete next.about;
    this.save(next);
    this.options.onChange?.({ type: 'card', card: next });
  }

  /**
   * A room's word on who has its notebook open (since 0.12.0): Home's tiles show them until `until`,
   * and nobody once the room says so. It isn't an edit, so the card keeps its place on Home.
   */
  here(id: string, here?: NotebookHere): void {
    const card = this.card(id);
    if (!card) return;
    const next: NotebookCard = { ...card };
    if (here?.people.length) next.here = { people: here.people.slice(0, MAX_HERE_PEOPLE).map(herePerson), until: here.until };
    else delete next.here;
    if (JSON.stringify(next.here) === JSON.stringify(card.here)) return;
    this.save(next);
    this.options.onChange?.({ type: 'card', card: next });
  }

  /**
   * Archives a notebook or brings it back; with `person`, only one with Full access to it (since
   * 0.10.0; before, their own or as its organization's Owner or Admin). An organization's audit log
   * says so.
   */
  archive(id: string, archived: boolean, person?: string): NotebookCard {
    const card = this.need(id, person);
    if (person !== undefined && !this.canManage(person, card)) throw new UserError(`Only people with Full access to ${card.title} can archive it.`);
    if (card.archived === archived) return card;
    const next = { ...card, archived, updatedAt: this.now() };
    this.save(next);
    const space = this.spaceOf(next);
    if (space.kind === 'org' && person !== undefined) this.orgs.log(space.id, this.auditWho(person), { what: archived ? 'notebook archived' : 'notebook unarchived', name: card.title });
    this.options.onChange?.({ type: 'card', card: next });
    return next;
  }

  // Who may do what in a notebook (since 0.10.0) --------------------------------------------------

  /**
   * Who can see a notebook and at what level, for its Share dialog: everyone who can see it may ask.
   * Its organization's Owners and Admins, with Full access by their role, then everyone with a level of
   * their own; everyone else in it gets what the notebook gives its Members, which the list says once.
   */
  accessList(person: string, room: string): AccessView {
    const card = this.need(room, person);
    const level = this.levelOf(person, card)!;
    const space = this.spaceOf(card);
    const base = { room: card.id, address: this.addressOf(card), title: card.title, level };
    if (space.kind === 'person') {
      const who = this.person(space.id);
      return { ...base, people: [{ id: space.id, name: who?.name ?? space.id, ...(who?.login ? { login: who.login } : {}), level: 'full' }] };
    }
    const org = this.orgs.record(space.id)!;
    const grants = this.grantsIn(card.id);
    const managers: AccessPerson[] = [];
    const given: AccessPerson[] = [];
    for (const member of this.orgs.memberRecords(org.id)) {
      const grant = grants.get(member.person);
      const manager = member.role === 'owner' || member.role === 'admin';
      const reached = levelIn({ role: member.role, members: card.members, grant });
      if (!reached || (!manager && grant === undefined)) continue;
      const who = this.person(member.person);
      const entry: AccessPerson = {
        id: member.person,
        name: who?.name ?? member.person,
        ...(who?.login ? { login: who.login } : {}),
        level: reached,
        role: member.role,
        // A Guest's own level is what they reach, never above Can review (since 0.10.2).
        ...(manager || grant === undefined ? {} : { grant: member.role === 'guest' ? reached : grant }),
        ...(card.maker === member.person ? { maker: true } : {}),
      };
      (manager ? managers : given).push(entry);
    }
    const byName = (a: AccessPerson, b: AccessPerson) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
    managers.sort((a, b) => Number(a.role !== 'owner') - Number(b.role !== 'owner') || byName(a, b));
    // The Guests invited and not joined yet, for whoever can change who sees it.
    const invited: InvitedGuest[] =
      level === 'full'
        ? this.orgs.guestInvitesFor(org.id, card.id).map((invite) => ({
            id: invite.id,
            version: invite.version,
            for: { id: invite.person!, login: invite.login ?? invite.person!, ...(invite.name ? { name: invite.name } : {}) },
            level: invite.notebooks!.find((each) => each.room === card.id)!.level,
            ends: invite.ends,
            by: { id: invite.by, name: this.person(invite.by)?.name ?? 'Someone' },
          }))
        : [];
    return {
      ...base,
      org: { id: org.id, slug: org.slug, name: org.name, colour: org.colour },
      members: card.members ?? 'edit',
      people: [...managers, ...given.sort(byName)],
      ...(invited.length ? { invited } : {}),
    };
  }

  /**
   * Changes what everyone in its organization gets in a notebook: Can edit, Can view or No access.
   * Only someone with Full access to it; its Owners and Admins keep Full access, and those with a
   * level of their own keep the higher of the two. Everyone whose level changed hears it at once.
   */
  async setMembers(person: string, room: string, members: MembersGet): Promise<NotebookCard> {
    if (!isMembersGet(members)) throw new UserError(`Choose ${Object.values(MEMBERS_WORDS).join(', ')}.`);
    const { card, org } = this.manageAccess(person, room);
    const was = card.members ?? 'edit';
    if (was === members) return this.present(card, this.levelOf(person, card)!);
    const before = this.levelsIn(card);
    const next: NotebookCard = { ...card, members };
    this.save(next);
    this.orgs.log(org.id, this.auditWho(person), { what: 'notebook access', name: card.title, was, now: members });
    await this.accessChanged(next, before, `${this.person(person)?.name ?? 'Someone'} changed who can see ${card.title}, so you can’t open it any more.`, person);
    return this.present(next, this.levelOf(person, next)!);
  }

  /**
   * Gives one person in its organization a level of their own in a notebook, or with null takes it
   * back: only someone with Full access to it. Owners and Admins have Full access by their role, so
   * they need none. Their pages there change at once. Undefined when the person giving it can no
   * longer see the notebook, having taken their own away.
   */
  async grant(person: string, room: string, target: string, level: Level | null): Promise<AccessView | undefined> {
    if (level !== null && !isLevel(level)) throw new UserError(`Choose ${Object.values(LEVEL_WORDS).map((words) => words.name).join(', ')}, or none.`);
    const { card, org } = this.manageAccess(person, room);
    const role = this.orgs.role(target, org.id);
    const about = this.aboutPerson(target);
    // Not by name (since 0.14.0): they may be in another organization here, which is nobody's business in this one.
    if (!role) throw new UserError(`They aren’t in ${org.name}. Share it with their GitHub username to invite them as a Guest, or invite them to ${org.name} first.`);
    if (role === 'owner' || role === 'admin') throw new UserError(`${about.name} is ${aRole(role)} of ${org.name}, with Full access to every notebook in it.`);
    if (role === 'guest' && level !== null && lower(level, GUEST_MOST) !== level) throw new UserError(`${about.name} is a Guest of ${org.name}: Guests get at most Can review. Full access stays with ${org.name}’s own people.`);
    const was = this.grantsIn(card.id).get(target);
    if (was !== (level ?? undefined)) {
      const before = this.levelsIn(card);
      if (level) {
        this.sql.exec(
          'INSERT INTO grants (room, person, level, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (room, person) DO UPDATE SET level = excluded.level, by = excluded.by, at = excluded.at',
          card.id,
          target,
          level,
          person,
          this.now(),
        );
      } else {
        this.sql.exec('DELETE FROM grants WHERE room = ? AND person = ?', card.id, target);
      }
      const who = this.auditWho(person);
      if (level) this.orgs.log(org.id, who, { what: 'notebook shared', name: card.title, about, now: level, ...(was ? { was } : {}) });
      else this.orgs.log(org.id, who, { what: 'notebook unshared', name: card.title, about, was: was! });
      await this.accessChanged(card, before, `${this.person(person)?.name ?? 'Someone'} changed who can see ${card.title}, so you can’t open it any more.`, person);
      // A Guest whose last notebook this was is no longer in the organization (since 0.10.2).
      if (!level && role === 'guest') await this.dropIdleGuests(org.id, this.auditWho(person));
    }
    return this.canSee(person, card) ? this.accessList(person, room) : undefined;
  }

  /**
   * Whether the person may share a notebook with someone outside its organization (since 0.10.2):
   * Full access to it, in an organization, and the right to invite people there; else why not. The
   * Worker asks this before it looks anyone up on GitHub.
   */
  mayShareWithGuestsIn(person: string, room: string): { card: NotebookCard; org: OrgRecord } {
    const found = this.manageAccess(person, room);
    if (!mayShareWithGuests('full', this.orgs.role(person, found.org.id), found.org.rules)) {
      throw new UserError(`Sharing ${found.card.title} with someone outside ${found.org.name} invites them as a Guest, which its Owners and Admins do, and its Members while ${found.org.name} lets Members invite people.`);
    }
    return found;
  }

  /**
   * Shares a notebook with a GitHub account at a level (since 0.10.2): someone in its organization
   * gets a level of their own there, as with grant; anyone else is invited as a Guest of it, at most
   * Can review, by an invite that waits 7 days for that account (orgs.ts, inviteGuest), which holds
   * every notebook shared with them there until they join. Returns the Share list, and the invite
   * when one was made or renewed.
   */
  async shareWith(person: string, room: string, invitee: Invitee, level: Level): Promise<{ access: AccessView | undefined; invite?: InviteRecord }> {
    const { card, org } = this.mayShareWithGuestsIn(person, room);
    if (!isLevel(level)) throw new UserError('Choose Can view, Can edit or Can review.');
    if (invitee.id === person) throw new UserError('That’s you. Someone else with Full access changes your own level here.');
    if (this.orgs.role(invitee.id, org.id)) return { access: await this.grant(person, room, invitee.id, level) };
    if (lower(level, GUEST_MOST) !== level) throw new UserError(`@${invitee.login} isn’t in ${org.name}, so they join as a Guest, and Guests get at most Can review. Full access stays with ${org.name}’s own people.`);
    const invite = this.orgs.inviteGuest(person, this.auditWho(person), org.id, invitee, { room: card.id, level, title: card.title });
    this.options.onChange?.({ type: 'card', card });
    return { access: this.accessList(person, room), invite };
  }

  /**
   * Changes a Guest's invite for one notebook, from its Share (since 0.10.2): their level there once
   * they join, or with null takes the notebook off their invite, which ends when none is left.
   */
  shareInvite(person: string, room: string, inviteId: string, level: Level | null): AccessView {
    const { card, org } = this.mayShareWithGuestsIn(person, room);
    const invite = this.orgs.guestInvitesFor(org.id, card.id).find((each) => each.id === inviteId);
    if (!invite?.person) throw new UserError('That invite has already ended.');
    if (level === null) this.orgs.unshareInvite(person, this.auditWho(person), org.id, inviteId, { room: card.id, title: card.title });
    else {
      if (!isLevel(level) || lower(level, GUEST_MOST) !== level) throw new UserError('Choose Can view, Can edit or Can review: Guests get at most Can review.');
      this.orgs.inviteGuest(person, this.auditWho(person), org.id, { id: invite.person, login: invite.login ?? invite.person, ...(invite.name ? { name: invite.name } : {}) }, { room: card.id, level, title: card.title });
    }
    return this.accessList(person, room);
  }

  /** Changes what an organization's Members may do (its Owners and Admins); everyone in it hears the rules. */
  setRules(person: string, id: string, change: Partial<OrgRules>): Org {
    const { changed } = this.orgs.setRules(person, this.auditWho(person), id, change);
    if (changed) this.options.onChange?.({ type: 'org', id });
    return this.orgs.viewFor(person, id)!;
  }

  /**
   * Changes what AIs may do in an organization's notebooks (since 0.11.0): its Owners and Admins. As
   * the door asks the library on every request, every AI there follows from its very next call;
   * everyone in it hears the organization change.
   */
  setAiRules(person: string, id: string, change: { mode?: unknown; apps?: unknown; keys?: unknown }): Org {
    const { changed } = this.orgs.setAiRules(person, this.auditWho(person), id, change);
    if (changed) this.options.onChange?.({ type: 'org', id });
    return this.orgs.viewFor(person, id)!;
  }

  /**
   * Gives a notebook its own rule for AIs, or with null takes it away (since 0.11.0): every AI commit
   * there waits for review, or AIs only read it, as for a sensitive notebook. Only people with Full
   * access to it, in their own notebooks too. In an organization the audit log says so.
   */
  setNotebookAi(person: string, room: string, rule: NotebookAiRule | null): NotebookCard {
    if (rule !== null && !isNotebookAiRule(rule)) throw new UserError('Choose Commits wait for review or Read only, or none to follow its organization’s rule.');
    const card = this.need(room, person);
    if (!this.canManage(person, card)) throw new UserError(`Only people with Full access to ${card.title} change its rule for AIs.`);
    if ((card.ai ?? null) === rule) return this.present(card, this.levelOf(person, card)!);
    const next: NotebookCard = { ...card };
    if (rule) next.ai = rule;
    else delete next.ai;
    this.save(next);
    const org = this.orgOf(card);
    if (org) this.orgs.log(org.id, this.auditWho(person), { what: 'notebook ai rule', name: card.title, was: card.ai ?? 'none', now: rule ?? 'none' });
    this.options.onChange?.({ type: 'card', card: next });
    return this.present(next, this.levelOf(person, next)!);
  }

  /**
   * Says whose commits need review in a notebook (since 0.13.0, core's review.ts), or with null that
   * nobody's do. Only people with Full access to it, and only in an organization's notebook: in one's
   * own there is nobody else to review anything, and its rule for AIs has theirs wait for its person.
   * The room hears it with every call, so it holds from the very next commit; the audit log says so.
   */
  setReview(person: string, room: string, rule: ReviewRule | null): NotebookCard {
    if (rule !== null && !isReviewRule(rule)) throw new UserError('Choose whose commits need review: AIs’, everyone’s, or nobody’s.');
    const card = this.need(room, person);
    const org = this.orgOf(card);
    if (!org) throw new UserError('A notebook of your own is yours alone, so there is nobody else to review it. Its rule for AIs can have their commits wait for you.');
    if (!this.canManage(person, card)) throw new UserError(`Only people with Full access to ${card.title} change whose commits need review.`);
    if ((card.review ?? null) === rule) return this.present(card, this.levelOf(person, card)!);
    const next: NotebookCard = { ...card };
    if (rule) next.review = rule;
    else delete next.review;
    this.save(next);
    this.orgs.log(org.id, this.auditWho(person), { what: 'notebook review rule', name: card.title, was: card.review ?? 'none', now: rule ?? 'none' });
    this.options.onChange?.({ type: 'card', card: next });
    return this.present(next, this.levelOf(person, next)!);
  }

  /**
   * A room's word that a person approved a commit that waited for review, or sent it back (since
   * 0.13.0): an organization's audit log keeps it, since one sent back leaves nothing in History; and
   * whoever asked, or whose AI did, has a letter (since 0.13.1).
   */
  reviewed(room: string, person: string, answer: ReviewAnswer): void {
    const card = this.card(room);
    const org = card && this.orgOf(card);
    if (!card || !org) return;
    const { id, how, by, asker, agent, number, note } = answer;
    const what = how === 'approved' ? 'commit approved' : 'commit sent back';
    const message = firstLine(answer.message);
    const outcome = { ...(number ? { number } : {}), ...(note ? { note: firstLine(note, MAX_LOGGED_NOTE) } : {}) };
    this.orgs.log(org.id, this.auditWho(person), { what, name: card.title, commit: { message, by, ...outcome } });
    if (asker !== undefined) this.tell([asker], { what, ...this.letterAbout(card), commit: { id, message, ...(agent === undefined ? {} : { agent }), ...outcome } }, person);
  }

  /**
   * A room's word that a person's words are kept for them, since `by` saved over them (since 0.13.1).
   * Two people at work in one paragraph may meet again and again: a letter not read yet gives way to
   * the next (Letters.write).
   */
  wordsKept(room: string, person: string, { by, section }: KeptWords): void {
    const card = this.card(room);
    if (!card) return;
    this.tell([person], { what: 'words kept', ...this.letterAbout(card), section }, by);
  }

  /**
   * The AIs at work in an organization, for its Settings → AIs (since 0.11.0): its Owners and Admins
   * only. Each of its people's AI apps and access keys that can be used now and may use any of its
   * notebooks, with its person, its app's own name (never a name its person gave it, but a key's
   * name), what it may do there under the organization's rule, how many of its notebooks when it is
   * limited to some, and whether the rules keep it out; and the apps its people sign in with, for the
   * list of apps that may come in. Since 0.11.2 the organization's own keys too, in the list with
   * no person, and on their own for its card of keys.
   */
  orgAis(person: string, id: string): OrgAis {
    const org = this.orgs.manage(person, id);
    const rooms = new Set(this.cardsIn({ kind: 'org', id }).map((card) => card.id));
    const apps = new Set(org.ai.apps ?? []);
    const ais: OrgAi[] = [];
    for (const member of this.orgs.memberRecords(id)) {
      const who = this.aboutPerson(member.person);
      for (const connection of this.connectionsOf(member.person)) {
        if (!this.usableNow(connection)) continue;
        const key = connection.via === 'key';
        if (!key) apps.add(connection.app);
        const reach = connection.notebooks?.filter((room) => rooms.has(room));
        if (reach && !reach.length) continue;
        const app = key ? connection.label : connection.app;
        const out = this.aiOutOf(org, { app, key });
        ais.push({
          id: connection.id,
          person: who,
          role: member.role,
          app,
          ...(key ? { key: true } : {}),
          mode: lowerMode(connection.mode, org.ai.mode),
          ...(reach ? { notebooks: reach.length } : {}),
          ...(out ? { out } : {}),
          ...(connection.used !== undefined ? { used: connection.used } : {}),
        });
      }
    }
    // The organization's own keys too (since 0.11.2): they work for it, so they have no person.
    const keys = this.orgKeysOf(id);
    for (const key of keys) {
      if (key.notebooks && !key.notebooks.length) continue;
      ais.push({
        id: key.id,
        own: true,
        app: key.name,
        key: true,
        mode: lowerMode(key.mode, org.ai.mode),
        ...(key.notebooks ? { notebooks: key.notebooks.length } : {}),
        ...(key.used !== undefined ? { used: key.used } : {}),
      });
    }
    const whose = (ai: OrgAi) => ai.person?.name ?? org.name;
    ais.sort((a, b) => (b.used ?? 0) - (a.used ?? 0) || whose(a).localeCompare(whose(b)) || a.app.localeCompare(b.app));
    return { ais, apps: [...apps].sort((a, b) => a.localeCompare(b)), keys };
  }

  /**
   * Whether an AI may make a notebook in an organization (since 0.11.0): only where its rules let AIs
   * read and write and let its app, or access keys, in, since a new notebook's first commit can't wait
   * for review. Else why not, naming who changes it.
   */
  private aiMayMakeIn(id: string, ai: AiWho & { name: string }): void {
    const org = this.orgs.record(id);
    if (!org) return;
    const out = this.aiOutOf(org, ai);
    if (out) throw new UserError(outText(out, { org: org.name, app: ai.app }));
    if (org.ai.mode === 'read') throw new UserError(`${org.name}’s rule for AIs lets them only read its notebooks, so ${ai.name} can’t make one there. ${org.name}’s Owners and Admins change that, in its Settings → AIs.`);
    if (org.ai.mode === 'review') {
      throw new UserError(`${org.name}’s rule for AIs makes their commits wait for review, and a new notebook’s first commit couldn’t, so ${ai.name} can’t make one there. A person in ${org.name} can make it.`);
    }
  }

  /**
   * Whether an organization's rules keep an AI out (since 0.11.0): its app, by its own name, or as a
   * person's access key; never the organization's own key (since 0.11.2), which its Owners and Admins made.
   */
  private aiOutOf(org: OrgRecord, { app, key, org: own }: AiWho): 'app' | 'key' | undefined {
    if (own === org.id) return undefined;
    if (key) return org.ai.keys ? undefined : 'key';
    return org.ai.apps && !org.ai.apps.includes(app) ? 'app' : undefined;
  }

  /** Whether a connection can use the notebooks now, as People counts them: an app not disconnected and used in the last 90 days, or a key not deleted. */
  private usableNow(connection: Connection): boolean {
    return connection.via === 'key' ? Boolean(connection.live) : connection.out === undefined && this.now() - lastUse(connection) < 90 * DAY_MS;
  }

  /** A notebook whose access the person may change, and its organization: Full access, in an organization; else why not. */
  private manageAccess(person: string, room: string): { card: NotebookCard; org: OrgRecord } {
    const card = this.need(room, person);
    const space = this.spaceOf(card);
    if (space.kind !== 'org') throw new UserError('A notebook of your own is yours alone. To work on it with others, move it into an organization.');
    if (!this.canManage(person, card)) throw new UserError(`Only people with Full access to ${card.title} change who can see it.`);
    return { card, org: this.orgs.record(space.id)! };
  }

  /** The levels given to people of their own in a notebook, by GitHub number. */
  private grantsIn(room: string): Map<string, Level> {
    return new Map(
      this.sql
        .exec('SELECT person, level FROM grants WHERE room = ?', room)
        .toArray()
        .flatMap((row) => (isLevel(row.level) ? [[String(row.person), row.level] as const] : [])),
    );
  }

  /** Everyone who may see a notebook, with their level there: its person, or those of its organization's people who reach it. */
  private levelsIn(card: NotebookCard): Map<string, Level> {
    const space = this.spaceOf(card);
    const people = space.kind === 'person' ? [space.id] : this.orgs.members(space.id);
    const levels = new Map<string, Level>();
    for (const person of people) {
      const level = this.levelOf(person, card);
      if (level) levels.set(person, level);
    }
    return levels;
  }

  /**
   * After a change to who may do what in a notebook, from `before`: Home's connections hear of its card,
   * and those who can't see it any more that it went; and each person whose level changed hears it in
   * the notebook's room at once, where their pages turn read-only, gain editing, or close with `reason`,
   * and has a letter that says who did it (since 0.13.1); `movedFrom` is the space it left, if it moved.
   */
  private async accessChanged(card: NotebookCard, before: ReadonlyMap<string, Level>, reason: string, by: string, movedFrom?: Space): Promise<void> {
    const after = this.levelsIn(card);
    const changes: LevelChange[] = [];
    for (const person of new Set([...before.keys(), ...after.keys()])) {
      if (before.get(person) !== after.get(person)) changes.push({ room: card.id, person, level: after.get(person) });
    }
    this.levelLetters(card, before, changes, by, movedFrom);
    const lost = changes.filter((change) => change.level === undefined).map((change) => change.person);
    this.options.onChange?.({ type: 'card', card, ...(lost.length ? { lost } : {}) });
    await this.tellRooms(changes, reason);
  }

  /** Tells each room the people whose level there changed, each on its own, so one that fails stops none of the others. */
  private async tellRooms(changes: readonly LevelChange[], reason: string): Promise<void> {
    const access = this.options.rooms.access;
    if (!access || !changes.length) return;
    await Promise.all(changes.map(({ room, person, level }) => reach(room, () => access(room, person, level, reason))));
  }

  /** Which notebook tools use when they name none, for one person and their AIs (since 0.9.1; the owner when left out), one they can see. */
  setDefault(id: string, person?: string): void {
    this.need(id, person);
    this.sql.exec('INSERT INTO defaults (person, room) VALUES (?, ?) ON CONFLICT (person) DO UPDATE SET room = excluded.room', person ?? this.ownerId() ?? '', id);
  }

  // Instructions for every notebook ------------------------------------------------------

  /**
   * A person's instructions for every notebook, or "" when there are none: their way of working,
   * which their own AIs get before a notebook's own instructions, and nobody else's (since 0.9.1;
   * before, the owner's went to every AI). The owner's when no one is named.
   */
  instructions(person = this.ownerId() ?? ''): string {
    const row = this.sql.exec('SELECT text FROM instructions WHERE person = ? ORDER BY version DESC LIMIT 1', person).toArray()[0];
    return row ? String(row.text) : '';
  }

  /** Every version of a person's that is kept, newest first, with when each was saved. */
  instructionHistory(person = this.ownerId() ?? ''): { version: number; text: string; at: number }[] {
    return this.sql
      .exec('SELECT version, text, at FROM instructions WHERE person = ? ORDER BY version DESC', person)
      .toArray()
      .map((row) => ({ version: Number(row.version), text: String(row.text), at: Number(row.at) }));
  }

  /**
   * Saves a new version of a person's, if the text changed; or, with `owner` an organization's
   * space key (`org:<id>`, since 0.11.0), of its instructions for every notebook in it, `by` the Owner
   * or Admin who saved them. Only people do this; no agent tool can. Returns whether it changed.
   */
  setInstructions(text: string, owner = this.ownerId() ?? '', by?: string): boolean {
    const clean = text.replace(/\r\n?/g, '\n').trim();
    if (clean.length > MAX_INSTRUCTIONS) throw new UserError(`Instructions can be at most ${MAX_INSTRUCTIONS} characters; these are ${clean.length}.`);
    if (clean === this.instructions(owner)) return false;
    this.sql.exec('INSERT INTO instructions (text, at, person, by) VALUES (?, ?, ?, ?)', clean, this.now(), owner, by ?? null);
    this.sql.exec('DELETE FROM instructions WHERE person = ? AND version NOT IN (SELECT version FROM instructions WHERE person = ? ORDER BY version DESC LIMIT ?)', owner, owner, KEPT_INSTRUCTIONS);
    return true;
  }

  /**
   * The instructions for every notebook an AI working for `person` gets in a notebook (since 0.11.0,
   * TD13, as Karan chose on 2026-12-18): its person's own, then, in an organization's notebook, the
   * organization's for every notebook in it, each with who set them; the notebook's own follow, from
   * its AGENTS.md, in its room.
   */
  hostInstructions(person: string, card: NotebookCard): HostInstructions {
    const org = this.orgOf(card);
    const theirs = org ? this.instructions(spaceKey({ kind: 'org', id: org.id })) : '';
    const space = org ? { org: { name: org.name, ...(theirs ? { text: theirs } : {}) } } : {};
    // An organization's own key works for no person, so it gets no person's part (since 0.11.2).
    if (keyOrg(person) !== undefined) return { address: this.addressOf(card), ...space };
    const mine = this.instructions(person);
    const name = this.personName(person);
    return { address: this.addressOf(card), person: { ...(name ? { name } : {}), ...(mine ? { text: mine } : {}) }, ...space };
  }

  /** The same for the editor's calls in a notebook's room, by its room: its AI instructions' preview shows what an AI of this person gets. */
  hostInstructionsFor(person: string, room: string): HostInstructions | undefined {
    const card = this.card(room);
    return card && this.canSee(person, card) ? this.hostInstructions(person, card) : undefined;
  }

  /**
   * An organization's instructions for every notebook in it (since 0.11.0), for its Settings →
   * Instructions: everyone in it may read them, its Guests too, since their AIs get them; who saved
   * them last, and when.
   */
  orgInstructions(person: string, id: string): OrgInstructions {
    this.orgs.need(person, id);
    const row = this.sql.exec('SELECT text, at, by FROM instructions WHERE person = ? ORDER BY version DESC LIMIT 1', spaceKey({ kind: 'org', id })).toArray()[0];
    if (!row) return { text: '', tokens: 0 };
    const text = String(row.text);
    const by = row.by === null || row.by === undefined ? undefined : this.aboutPerson(String(row.by));
    return { text, tokens: estimateTokens(text), at: Number(row.at), ...(by ? { by: { id: by.id, name: by.name } } : {}) };
  }

  /** Saves an organization's instructions for every notebook in it (since 0.11.0): its Owners and Admins only; the audit log says who changed them. */
  setOrgInstructions(person: string, id: string, text: string): OrgInstructions {
    const org = this.orgs.manage(person, id);
    if (this.setInstructions(text, spaceKey({ kind: 'org', id }), person)) this.orgs.log(id, this.auditWho(person), { what: 'org instructions', name: org.name });
    return this.orgInstructions(person, id);
  }

  // Quillipi's settings ---------------------------------------------------------------------

  /** The settings kept here, secrets included: only for the Worker and the rooms, never shown. */
  settings(): Settings {
    const kept: Settings = {};
    for (const row of this.sql.exec('SELECT key, value FROM settings').toArray()) {
      const name = String(row.key);
      if (isSetting(name)) kept[name] = String(row.value);
    }
    return kept;
  }

  /**
   * Run when the library opens, with the Worker's own variables and secrets. It keeps a copy of
   * each non-secret one that holds a value, so they hold if the Worker's variables go; secrets
   * are never copied. And when neither the Worker nor the library has a secret for the browser's
   * cookie, it makes one, so a new Quillipi never needs one made by hand.
   */
  keepSettings(worker: Settings): void {
    this.worker = { ...worker };
    const kept = this.settings();
    for (const name of SETTINGS) {
      const value = own(worker, name);
      if (value !== undefined && !SECRETS.has(name) && kept[name] !== value) this.putSetting(name, value);
    }
    if (!own(worker, 'SESSION_SECRET') && !kept.SESSION_SECRET) this.putSetting('SESSION_SECRET', newSecret());
    this.keepOwner();
    this.fillSpaces();
    this.claimForOwner();
  }

  /** Each setting as the owner may see it: where its value comes from, whether it is kept here, and no secret's value. */
  settingsView(worker: Settings): SettingView[] {
    const kept = this.settings();
    return SETTINGS.map((name) => {
      const secret = SECRETS.has(name);
      const value = own(worker, name) ?? kept[name];
      return {
        name,
        secret,
        from: own(worker, name) !== undefined ? 'worker' : value !== undefined ? 'quillipi' : 'missing',
        kept: kept[name] !== undefined && (secret || kept[name] === value),
        ...(!secret && value !== undefined ? { value } : {}),
      };
    });
  }

  /** What GitHub last said of the GitHub App's visibility, and when (since 0.9.2); nothing before it was asked. */
  appVisibility(): (AppVisibility & { at: number }) | undefined {
    const row = this.sql.exec('SELECT value FROM settings WHERE key = ?', APP_VISIBILITY_KEY).toArray()[0];
    if (!row) return undefined;
    try {
      const kept = JSON.parse(String(row.value)) as AppVisibility & { at: number };
      const sound = typeof kept.public === 'boolean' && typeof kept.slug === 'string' && typeof kept.owner === 'string' && typeof kept.organization === 'boolean' && typeof kept.at === 'number';
      return sound ? kept : undefined;
    } catch {
      return undefined;
    }
  }

  /** Keeps what GitHub said of the GitHub App's visibility, dated now. */
  keepAppVisibility(seen: AppVisibility): void {
    const { public: open, slug, owner, organization } = seen;
    this.sql.exec('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', APP_VISIBILITY_KEY, JSON.stringify({ public: open, slug, owner, organization, at: this.now() }));
  }

  /** Whether an AI app has connected at least once, for Home's Get started card. */
  aiConnected(): boolean {
    return this.sql.exec('SELECT value FROM settings WHERE key = ?', AI_CONNECTED_KEY).toArray().length > 0;
  }

  /** Whether a stranger may start one more sign-in step (sign-in-limits.ts); if so, it is counted. */
  admitSignIn(visitor: string): Admission {
    return this.signIns.admit(visitor);
  }

  /** The AI that connected first, by the name it was credited with then; unknown when that was before 0.6.4. */
  firstAi(): string | undefined {
    const row = this.sql.exec('SELECT value FROM settings WHERE key = ?', FIRST_AI_KEY).toArray()[0];
    return row ? String(row.value) : undefined;
  }

  /**
   * Notes that an AI app has connected, with its name when it is known; the first time, every open
   * Home is told, so Get started ticks naming it.
   */
  noteAiConnected(name?: string): void {
    if (this.aiConnected()) return;
    this.sql.exec('INSERT INTO settings (key, value) VALUES (?, ?)', AI_CONNECTED_KEY, String(this.now()));
    if (name) this.sql.exec('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', FIRST_AI_KEY, name);
    this.options.onChange?.({ type: 'ai', ...(name ? { name } : {}) });
  }

  private putSetting(name: SettingName, value: string): void {
    this.sql.exec('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', name, value);
  }

  // The first-time setup ----------------------------------------------------------------------

  /** Keeps a new setup in progress and returns its ID, which only the browser that started it holds. */
  startSetup(record: SetupRecord): string {
    const id = newSecret();
    this.sql.exec('DELETE FROM setups WHERE at <= ?', this.now() - SETUP_MS);
    this.sql.exec('INSERT INTO setups (id, record, at) VALUES (?, ?, ?)', id, JSON.stringify(record), this.now());
    this.sql.exec('DELETE FROM setups WHERE id NOT IN (SELECT id FROM setups ORDER BY at DESC, rowid DESC LIMIT ?)', SETUPS_KEPT);
    return id;
  }

  /** A setup in progress, unless it has gone: finished, started again, or an hour without a step. */
  setup(id: string): SetupRecord | undefined {
    const row = this.sql.exec('SELECT record FROM setups WHERE id = ? AND at > ?', id, this.now() - SETUP_MS).toArray()[0];
    return row ? (JSON.parse(String(row.record)) as SetupRecord) : undefined;
  }

  /** Saves a step of a setup in progress, which gives it another hour. False if it has gone. */
  saveSetup(id: string, record: SetupRecord): boolean {
    if (!this.setup(id)) return false;
    this.sql.exec('UPDATE setups SET record = ?, at = ? WHERE id = ?', JSON.stringify(record), this.now(), id);
    return true;
  }

  endSetup(id: string): void {
    this.sql.exec('DELETE FROM setups WHERE id = ?', id);
  }

  /**
   * The last step: keeps the settings the setup found, secrets included, and ends it, together.
   * False if the setup has gone, so nothing is kept from it.
   */
  finishSetup(id: string, settings: Settings): boolean {
    return this.sql.transaction(() => {
      if (!this.setup(id)) return false;
      for (const name of SETTINGS) {
        const value = own(settings, name);
        if (value !== undefined) this.putSetting(name, value);
      }
      this.endSetup(id);
      this.keepOwner();
      this.fillSpaces();
      this.claimForOwner();
      return true;
    });
  }

  // People (since 0.8.0) ---------------------------------------------------------------------

  /** A person, by their GitHub account's number, as commits name them; undefined for someone not here. */
  /** A person's name, by their GitHub number; the owner's by Quillipi's settings where they aren't kept as a person yet (before the setup, under wrangler dev). */
  private personName(id: string): string | undefined {
    return this.person(id)?.name ?? (id === (this.ownerId() ?? '') ? (own(this.worker, 'OWNER_NAME') ?? own(this.settings(), 'OWNER_NAME')) : undefined);
  }

  person(id: string): Person | undefined {
    const row = this.sql.exec('SELECT id, login, name, email FROM people WHERE id = ?', id).toArray()[0];
    if (!row) return undefined;
    return { id: String(row.id), name: String(row.name), email: String(row.email), ...(row.login ? { login: String(row.login) } : {}) };
  }

  /**
   * What a person reaches at an address in the app (`inklog`, `acme/roadmap`, or a notebook's room,
   * as links from before it moved): its room and who they are, as commits name them; undefined when
   * the notebook isn't here or isn't theirs to see, so an unknown name reaches no room and another
   * person's notebook answers as one that doesn't exist. With their level there (since 0.10.0), which
   * the Worker tells the room.
   */
  openFor(person: string, address: string): Opened | undefined {
    const found = this.findFor(person, address);
    const who = this.person(person);
    const level = found && this.levelOf(person, found.card);
    if (!found || found.how === 'title' || !who || !level) return undefined;
    const review = this.reviewIn(found.card);
    return { room: found.card.id, person: who, address: this.addressOf(found.card), level, ...(review ? { review } : {}) };
  }

  /**
   * Keeps the owner as a person, from Quillipi's settings, the Worker's winning (settings.ts): the
   * one GitHub account let in, its username, and the name and email its commits carry. Run when the
   * library opens and when the setup is done; until then the owner isn't known.
   */
  private keepOwner(): void {
    const kept = this.settings();
    const value = (name: SettingName) => own(this.worker, name) ?? own(kept, name);
    const [id, name, email, login] = [value('GITHUB_USER_ID'), value('OWNER_NAME'), value('OWNER_EMAIL'), value('GITHUB_USER_LOGIN')];
    if (!id || !name || !email) return;
    this.sql.exec(
      `INSERT INTO people (id, login, name, email, made) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET login = excluded.login, name = excluded.name, email = excluded.email`,
      id,
      login ?? null,
      name,
      email,
      this.now(),
    );
  }

  /**
   * What was the owner's alone before 0.9.1 becomes theirs by number, once the owner is known: each
   * change to what AIs may do, each version of the instructions for every notebook, the last visit
   * (kept by username until then) and the default notebook. Run when the library opens and when the
   * setup is done; running it again changes nothing.
   */
  private claimForOwner(): void {
    const owner = this.ownerId();
    if (!owner) return;
    this.sql.exec('UPDATE rights SET person = ? WHERE person IS NULL', owner);
    this.sql.exec('UPDATE instructions SET person = ? WHERE person IS NULL', owner);
    const login = this.person(owner)?.login;
    if (login && login !== owner) {
      this.sql.exec('INSERT INTO visits (person, at) SELECT ?, at FROM visits WHERE person = ? ON CONFLICT (person) DO NOTHING', owner, login);
      this.sql.exec('DELETE FROM visits WHERE person = ?', login);
    }
    const chosen = this.sql.exec("SELECT value FROM settings WHERE key = 'default'").toArray()[0]?.value;
    if (chosen !== undefined) {
      this.sql.exec('INSERT INTO defaults (person, room) VALUES (?, ?) ON CONFLICT (person) DO NOTHING', owner, String(chosen));
      this.sql.exec("DELETE FROM settings WHERE key = 'default'");
    }
  }

  // Who may come in, and their sessions (since 0.9.1) -------------------------------------------

  /** Who may come in, and how far (Standing). */
  standing(person: string): Standing {
    const owner = this.ownerId();
    if (!owner || person === owner) return 'owner';
    if (this.orgs.inAny(person)) return 'member';
    // An Owner of an organization waiting in Recently deleted may still come in, to restore it (since 0.10.3).
    if (this.trash.ownsWaitingOrg(person)) return 'member';
    if (this.orgs.invited(person)) return 'invited';
    return 'none';
  }

  /**
   * One request's check of a browser's session, signed in at `issued`: whether it still stands, who
   * it is, and with `address` the notebook there, in one call, so the check costs no extra trip. A
   * session from before its person signed out everywhere has ended. Using Quillipi marks them active.
   */
  session(person: string, issued: number, address?: string): SessionCheck {
    const row = this.sql.exec('SELECT signed_out, active FROM people WHERE id = ?', person).toArray()[0];
    const ended = endedBy(row?.signed_out, issued);
    const standing = this.standing(person);
    const who = this.person(person);
    if (ended || !mayEnter(standing)) {
      const lastOrg = ended ? undefined : this.lastOrgDeleted(person);
      return { standing, ended, ...(who ? { person: who } : {}), ...(lastOrg ? { lastOrg } : {}) };
    }
    this.markActive(person, row?.active);
    const guest = this.guestOnly(person) ? { guest: true } : {};
    if (address === undefined) return { standing, ended, ...(who ? { person: who } : {}), ...guest };
    const opened = this.openFor(person, address);
    const gone = opened ? undefined : this.goneFrom(person, address);
    const deleted = opened || gone ? undefined : this.deletedAt(person, address);
    return { standing, ended, ...(who ? { person: who } : {}), ...guest, ...(opened ? { opened } : {}), ...(gone ? { gone } : {}), ...(deleted ? { deleted } : {}) };
  }

  /**
   * What a person may do in a room now, signed in at `issued`, for a live connection that has just
   * opened there (since 0.14.0): nothing once they can't see its notebook, or signed out everywhere.
   * The Worker asked before it opened, and a change made in between reached no connection of theirs.
   */
  levelNow(person: string, issued: number, room: string): LevelNow {
    if (endedBy(this.sql.exec('SELECT signed_out FROM people WHERE id = ?', person).toArray()[0]?.signed_out, issued)) return { signedOut: true };
    const card = this.card(room);
    const level = card && mayEnter(this.standing(person)) ? this.levelOf(person, card) : undefined;
    return level ? { level } : {};
  }

  /**
   * Whether the person is only a Guest here (since 0.10.2): in organizations only as a Guest, and not
   * the owner. Such a person has no space of their own to make notebooks in, since they came for
   * what was shared with them and everything here runs in the owner's Cloudflare and GitHub.
   */
  guestOnly(person: string): boolean {
    return person !== this.ownerId() && this.orgs.inAny(person) && !this.orgs.inAnyAsMore(person);
  }

  /**
   * Keeps a person who signed in, as GitHub names them now: their username, and for anyone but the
   * owner, whose name and email come from Quillipi's settings, the name their GitHub profile shows
   * (else their username) and the no-reply email that credits their commits on GitHub. Their name
   * follows a rename on GitHub at their next sign-in; their number never changes.
   */
  keepPerson(user: { id: string; login: string; name?: string }): Person | undefined {
    if (!/^\d+$/.test(user.id)) throw new Error('A person is kept by their GitHub account’s number.');
    if (user.id === this.ownerId()) {
      this.sql.exec('UPDATE people SET login = ? WHERE id = ?', user.login, user.id);
      return this.person(user.id);
    }
    const name = aiName(user.name ?? '').slice(0, MAX_PERSON_NAME).trim() || user.login;
    this.sql.exec(
      `INSERT INTO people (id, login, name, email, made) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET login = excluded.login, name = excluded.name, email = excluded.email`,
      user.id,
      user.login,
      name,
      `${user.id}+${user.login}@users.noreply.github.com`,
      this.now(),
    );
    return this.person(user.id);
  }

  /**
   * Signs a person out of every browser at once: every session from before now ends at its next
   * request, and their live connections close now, on Home and in every notebook they can see.
   * Their AIs stay connected; the Agents page disconnects those.
   */
  async signOutEverywhere(person: string): Promise<void> {
    if (!this.person(person)) throw new UserError('Quillipi doesn’t know you yet. Sign out and in again.');
    this.sql.exec('UPDATE people SET signed_out = ? WHERE id = ?', this.now(), person);
    this.options.onChange?.({ type: 'closed', person, code: CLOSE_SIGNED_OUT, reason: SIGNED_OUT_REASON });
    await this.closeRooms(
      this.cardsFor(person).map((card) => card.id),
      person,
      CLOSE_SIGNED_OUT,
      SIGNED_OUT_REASON,
    );
  }

  /** Whether nobody but the owner can come in yet: nobody else in an organization here, and no invite waiting. */
  alone(): boolean {
    return !this.orgs.others(this.ownerId() ?? '');
  }

  /**
   * The names no AI of `whose` may take, a person or an organization's own key: those people go by,
   * their GitHub usernames too (sign-in.ts, nameFor). Only of the people they can see, and the owner,
   * whom the sign-in page names (since 0.14.0): a name refused for someone else's sake would tell that
   * they are in this Quillipi.
   */
  peopleNames(whose: string): string[] {
    const org = keyOrg(whose);
    const people = new Set(org === undefined ? [whose, ...this.peopleSeenBy(whose)] : this.orgs.members(org));
    const owner = this.ownerId();
    if (owner) people.add(owner);
    return [...people].flatMap((id) => {
      const who = this.person(id);
      return who ? [who.name, ...(who.login ? [who.login] : [])] : [];
    });
  }

  /** Everyone in the organizations a person is in as more than a Guest, and in the notebooks they can open. */
  private peopleSeenBy(person: string): string[] {
    const orgs = [...this.orgs.rolesOf(person)].flatMap(([org, role]) => (role === 'guest' ? [] : this.orgs.members(org)));
    const levelOf = this.levelsOf(person);
    const inNotebooks = this.cards().flatMap((card) => (levelOf(card) ? [...this.levelsIn(card).keys()] : []));
    return [...orgs, ...inNotebooks];
  }

  /** How many of a person's AI apps and access keys can use the notebooks now: apps not disconnected and used in the last 90 days, and keys not deleted. */
  aisOf(person: string): number {
    return this.connectionsOf(person).filter((connection) => this.usableNow(connection)).length;
  }

  private markActive(person: string, active: unknown): void {
    const at = active === null || active === undefined ? 0 : Number(active);
    if (this.now() - at >= ACTIVE_EVERY_MS) this.sql.exec('UPDATE people SET active = ? WHERE id = ?', this.now(), person);
  }

  /** Why a person can't reach an address in an organization they were in: its name, and whether they left or were removed, for 90 days. */
  private goneFrom(person: string, address: string): SessionCheck['gone'] {
    const { org } = splitAddress(address.trim());
    const found = org === undefined ? undefined : this.orgs.bySlug(org);
    if (!found || this.orgs.role(person, found.org.id)) return undefined;
    const departure = this.orgs.departure(found.org.id, person);
    return departure ? { org: found.org.name, how: departure.how } : undefined;
  }

  /** Closes one person's live connections in these rooms, each on its own, so one that fails stops none of the others. */
  private async closeRooms(ids: readonly string[], person: string, code: number, reason: string): Promise<void> {
    const close = this.options.rooms.close;
    if (!close) return;
    await Promise.all(ids.map((id) => reach(id, () => close(id, person, code, reason))));
  }

  // Spaces and organizations (since 0.9.0) --------------------------------------------------------

  /** The Quillipi's owner, by their GitHub account's number: the Worker's setting, else the one kept here. */
  ownerId(): string | undefined {
    return own(this.worker, 'GITHUB_USER_ID') ?? own(this.settings(), 'GITHUB_USER_ID');
  }

  /** Where a notebook lives: its card's space, or for a card from before 0.9.0 the owner's own notebooks. */
  spaceOf(card: NotebookCard): Space {
    return card.space ?? { kind: 'person', id: this.ownerId() ?? '' };
  }

  /** A notebook's name in its space: its card's, or for a card from before 0.9.0 its room. */
  nameOf(card: NotebookCard): string {
    return card.name ?? card.id;
  }

  /** How the app and AIs reach a notebook: `inklog`, or `acme/roadmap` in an organization. */
  addressOf(card: NotebookCard): string {
    return notebookAddress({ id: card.id, name: this.nameOf(card), space: this.spaceOf(card) }, (org) => this.orgs.record(org)?.slug);
  }

  /**
   * A card as the app gets it, for someone at `level` there: with its space, its name, its address,
   * what everyone in its organization gets, and their level with how many people have one of their
   * own (since 0.10.0). `people` is that count when the caller already has it.
   */
  present(card: NotebookCard, level: Level, people = this.grantCount(card.id)): NotebookCard {
    const space = this.spaceOf(card);
    return {
      ...card,
      space,
      name: this.nameOf(card),
      address: this.addressOf(card),
      ...(space.kind === 'org' ? { members: card.members ?? 'edit' } : {}),
      access: { level, people },
    };
  }

  /**
   * A person's level in a notebook (since 0.10.0, core's levelIn): Full access in their own space or
   * as its organization's Owner or Admin; as a Member, the higher of what everyone there gets and
   * their own level; as a Guest, their own; else none, and it answers them as a notebook that doesn't
   * exist. Nobody sees another person's own notebooks, the organization's Owners included
   * (Guarantees, Design: Teams).
   */
  levelOf(person: string, card: NotebookCard): Level | undefined {
    return this.levelsOf(person)(card);
  }

  /** Whether a person may see a notebook at all: any level there. */
  canSee(person: string, card: NotebookCard): boolean {
    return this.levelOf(person, card) !== undefined;
  }

  /** Every card the person may see, as the app gets them. */
  cardsFor(person: string): NotebookCard[] {
    const levelOf = this.levelsOf(person);
    const counts = this.grantCounts();
    return this.cards().flatMap((card) => {
      const level = levelOf(card);
      return level ? [this.present(card, level, counts.get(card.id) ?? 0)] : [];
    });
  }

  /**
   * A person's level in any notebook, with their roles and their own levels read once, for answers
   * that hold many cards. An organization's own key (since 0.11.2) reaches every notebook of its
   * organization as Can edit would, and nothing else: an AI never does more than edit, whatever its level.
   */
  private levelsOf(person: string): LevelOf {
    const org = keyOrg(person);
    if (org !== undefined) return (card) => (sameSpace(this.spaceOf(card), { kind: 'org', id: org }) ? 'edit' : undefined);
    const roles = this.orgs.rolesOf(person);
    const grants = new Map(
      this.sql
        .exec('SELECT room, level FROM grants WHERE person = ?', person)
        .toArray()
        .flatMap((row) => (isLevel(row.level) ? [[String(row.room), row.level] as const] : [])),
    );
    return (card) => {
      const space = this.spaceOf(card);
      if (space.kind === 'person') return levelIn({ own: space.id === person });
      return levelIn({ role: roles.get(space.id), members: card.members, grant: grants.get(card.id) });
    };
  }

  /** How many people have a level of their own in a notebook. */
  private grantCount(room: string): number {
    return Number(this.sql.exec('SELECT COUNT(*) AS n FROM grants WHERE room = ?', room).toArray()[0]?.n ?? 0);
  }

  /** How many people have a level of their own in each notebook that has any, by room. */
  private grantCounts(): Map<string, number> {
    return new Map(
      this.sql
        .exec('SELECT room, COUNT(*) AS n FROM grants GROUP BY room')
        .toArray()
        .map((row) => [String(row.room), Number(row.n)] as const),
    );
  }

  /** The organizations the person is in, by name, each with their role. */
  orgsOf(person: string): Org[] {
    return this.orgs.of(person);
  }

  /**
   * Whether an organization's address can be had, as it is typed: for the owner, who makes
   * organizations, and those who run one, who change its address. To anyone else a taken address
   * would only tell that an organization they aren't in is here (since 0.14.0).
   */
  slugCheck(person: string, slug: string): SlugCheck {
    if (person !== this.ownerId() && ![...this.orgs.rolesOf(person).values()].some(runs)) throw new UserError('Only people who run an organization here choose an address.');
    return this.orgs.check(slug);
  }

  /**
   * Makes an organization with the person as its Owner, on the Teams plan's early access. Only the
   * Quillipi's owner makes organizations (since 0.9.1), so who comes into their Quillipi stays theirs
   * to decide: everyone else joins one they are invited to.
   */
  makeOrg(person: string, details: NewOrg): Org {
    const owner = this.ownerId();
    if (owner && person !== owner) throw new UserError(`Only ${this.person(owner)?.name ?? 'the owner of this Quillipi'} makes organizations here. Ask to be invited to one.`);
    const org = this.orgs.make(person, this.auditWho(person), details);
    this.options.onChange?.({ type: 'org', id: org.id });
    return this.orgs.view(org, 'owner');
  }

  // People joining an organization (since 0.9.1) ----------------------------------------------

  /**
   * An organization's People as one of its members sees them, and the invites waiting: all of them,
   * the link first, for its Owners and Admins; their own for a Member who may invite (since 0.10.0).
   */
  orgPeople(person: string, id: string): PeopleView {
    const org = this.orgs.need(person, id);
    const role = this.orgs.role(person, id);
    // A Guest sees only the notebooks shared with them, and the people in their Share (since 0.10.2).
    if (!canInOrg(role, 'see people', org.rules)) throw new UserError(`Guests of ${org.name} see only the notebooks shared with them.`);
    const looking = this.levelsOf(person);
    const visible = this.cardsIn({ kind: 'org', id }).filter((card) => !card.archived && looking(card) !== undefined);
    const orgKeys = runs(role) ? this.orgKeysOf(id) : [];
    const people: OrgPerson[] = this.orgs.memberRecords(id).map((member) => {
      const row = this.sql.exec('SELECT login, name, active FROM people WHERE id = ?', member.person).toArray()[0];
      const keys = orgKeys.filter((key) => key.by.id === member.person).map((key) => key.name);
      return {
        id: member.person,
        ...(row?.login ? { login: String(row.login) } : {}),
        name: row ? String(row.name) : member.person,
        role: member.role,
        joined: member.joined,
        ...(row?.active !== null && row?.active !== undefined ? { active: Number(row.active) } : {}),
        ...(this.options.isHere?.(member.person) ? { here: true as const } : {}),
        ais: this.aisOf(member.person),
        ...(member.role === 'guest' ? { notebooks: this.sharedWith(member.person, visible) } : {}),
        ...(keys.length ? { keys } : {}),
      };
    });
    if (!canInOrg(role, 'invite', org.rules)) return { people };
    const own = (invite: InviteRecord) => ({
      ...invite,
      byName: this.person(invite.by)?.name ?? 'Someone',
      ...(invite.notebooks ? { shared: this.invitedTo(invite.notebooks, visible) } : {}),
    });
    if (role !== 'owner' && role !== 'admin') return { people, invites: this.orgs.invites(person, id).map(own) };
    const link = this.orgs.linkOf(id);
    return { people, invites: [...(link ? [link] : []), ...this.orgs.invites(person, id)].map(own) };
  }

  /** Invites GitHub accounts to an organization, as GitHub names them (orgs.ts). */
  invitePeople(person: string, id: string, invitees: readonly Invitee[], role: InviteRole): InviteRecord[] {
    return this.orgs.invitePeople(person, this.auditWho(person), id, invitees, role);
  }

  /** The organization's invite link, made if it has none (or a new one in place of one that ended), or with `reset` a new one in place of the old. */
  inviteLink(person: string, id: string, reset = false): InviteRecord {
    const who = this.auditWho(person);
    return reset ? this.orgs.resetLink(person, who, id) : this.orgs.makeLink(person, who, id);
  }

  cancelInvite(person: string, id: string, invite: string): void {
    this.orgs.cancel(person, this.auditWho(person), id, invite);
  }

  /** An invite for its page, while it lasts: its organization, who sent it, and a Guest's notebooks still in the organization. */
  inviteView(id: string): InviteView | undefined {
    const invite = this.orgs.invite(id);
    const org = invite && this.orgs.record(invite.org);
    return invite && org ? this.viewOf(invite, org) : undefined;
  }

  /** The invites waiting for a person, with their organizations, for Home and the invite page. */
  waiting(person: string): InviteView[] {
    return this.orgs.waitingFor(person).flatMap((invite) => {
      const org = this.orgs.record(invite.org);
      return org ? [this.viewOf(invite, org)] : [];
    });
  }

  private viewOf(invite: InviteRecord, org: OrgRecord): InviteView {
    const notebooks = invite.notebooks && this.invitedTo(invite.notebooks, this.cardsIn({ kind: 'org', id: org.id }));
    return { invite, org, by: this.person(invite.by)?.name ?? 'Someone', ...(notebooks?.length ? { notebooks } : {}) };
  }

  /** A Guest's notebooks among `visible`, each with their level there (at most Can review), by title (since 0.10.2). */
  private sharedWith(guest: string, visible: readonly NotebookCard[]): SharedNotebook[] {
    const rooms = new Map(
      this.sql
        .exec('SELECT room, level FROM grants WHERE person = ?', guest)
        .toArray()
        .flatMap((row) => (isLevel(row.level) ? [[String(row.room), row.level] as const] : [])),
    );
    return visible
      .flatMap((card) => {
        const level = lower(rooms.get(card.id), GUEST_MOST);
        return level ? [{ room: card.id, address: this.addressOf(card), title: card.title, level }] : [];
      })
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  }

  /** A Guest's invite's notebooks among `cards`, each with the level it gives, in the order they were shared. */
  private invitedTo(notebooks: readonly GuestNotebook[], cards: readonly NotebookCard[]): SharedNotebook[] {
    return notebooks.flatMap(({ room, level }) => {
      const card = cards.find((each) => each.id === room && !each.archived);
      return card ? [{ room, address: this.addressOf(card), title: card.title, level }] : [];
    });
  }

  /**
   * Joins the person to an invite's organization (orgs.ts, accept): they and their AIs reach its
   * notebooks from their next request, and its Owners and Admins see who joined in People, the
   * audit log and the bell. `version` is the link's the person followed, which Reset makes old.
   */
  join(person: string, id: string, version?: number): Org & { opens?: string } {
    const view = this.inviteView(id);
    if (!view || (view.invite.kind === 'link' && version !== view.invite.version)) throw new UserError('This invite has ended. Ask whoever sent it for a new one.');
    // The notebooks shared with them by username come with them (since 0.10.2): a Guest's invite's, or,
    // joining with the link, those of a Guest's invite waiting for them there; each still in the organization.
    const theirs = view.invite.kind === 'link' ? this.orgs.personInvite(view.invite.org, person) : view.invite;
    const shared = theirs?.notebooks ? this.invitedTo(theirs.notebooks, this.cardsIn({ kind: 'org', id: view.org.id })) : [];
    if (view.invite.role === 'guest' && !this.orgs.role(person, view.org.id) && !shared.length) {
      throw new UserError(`The notebook ${view.by} shared with you isn’t in ${view.org.name} any more, so this invite has nothing to open. Ask ${view.by} to share it again.`);
    }
    const { org, role, already } = this.orgs.accept(person, this.auditWho(person), view.invite, view.by, () => {
      for (const notebook of shared) {
        this.sql.exec(
          'INSERT INTO grants (room, person, level, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (room, person) DO UPDATE SET level = excluded.level, by = excluded.by, at = excluded.at',
          notebook.room,
          person,
          notebook.level,
          theirs!.by,
          this.now(),
        );
      }
    });
    if (!already) {
      this.options.onChange?.({ type: 'member', org: org.id, person, how: 'joined' });
      for (const notebook of shared) {
        const card = this.card(notebook.room);
        if (card) this.options.onChange?.({ type: 'card', card });
      }
    }
    // A Guest opens the notebook shared with them first; anyone else the organization's Home.
    const opens = !already && role === 'guest' ? shared[0]?.address : undefined;
    return { ...this.orgs.view(org, role), ...(opens ? { opens } : {}) };
  }

  /** Says no to an invite waiting for the person: nothing else changes. */
  decline(person: string, id: string): void {
    this.orgs.decline(person, this.auditWho(person), id);
  }

  /**
   * Gives someone in an organization another role (orgs.ts, setRole); everyone in it hears of it, and
   * their level in each of its notebooks follows at once (since 0.10.0): an Admin made a Member keeps
   * only what Members get and their own levels, and pages they can't open any more close.
   */
  async setRole(person: string, id: string, target: string, role: Org['role']): Promise<Org> {
    const org = this.orgs.manage(person, id);
    const cards = this.cardsIn({ kind: 'org', id });
    const was = this.levelsOf(target);
    const before = new Map(cards.map((card) => [card.id, was(card)] as const));
    const who = this.auditWho(person);
    const about = this.aboutPerson(target);
    let also: (() => void) | undefined;
    const theirs = this.orgs.role(target, id);
    if (role === 'guest' && theirs && theirs !== 'guest') {
      // As a Guest they keep only the notebooks shared with them by name (since 0.10.2), at most Can review.
      const own = cards.flatMap((card) => {
        const level = this.grantsIn(card.id).get(target);
        return level ? [{ card, level }] : [];
      });
      if (!own.length) throw new UserError(`${about.name} has no notebook in ${org.name} shared with them by name, so as a Guest they’d see nothing. Give them a level of their own in a notebook’s Share first.`);
      also = () => {
        for (const { card, level } of own) {
          if (lower(level, GUEST_MOST) === level) continue;
          this.sql.exec('UPDATE grants SET level = ?, by = ?, at = ? WHERE room = ? AND person = ?', GUEST_MOST, person, this.now(), card.id, target);
          this.orgs.log(id, who, { what: 'notebook shared', name: card.title, about, now: GUEST_MOST, was: level });
        }
      };
    }
    if (this.orgs.setRole(person, who, id, about, role, also)) {
      this.options.onChange?.({ type: 'member', org: id, person: target, how: 'role' });
      const now = this.levelsOf(target);
      const changes = cards.flatMap((card) => (now(card) === before.get(card.id) ? [] : [{ room: card.id, person: target, level: now(card) }]));
      await this.tellRooms(changes, `Your role in ${this.orgs.record(id)?.name ?? 'the organization'} changed, so you can’t open this notebook any more.`);
    }
    return this.orgs.viewFor(person, id)!;
  }

  /**
   * Takes someone out of an organization (orgs.ts, remove): from their next request they and their
   * AIs reach none of its notebooks, and their live connections to them close now, saying why. Their
   * uncommitted work stays, credited to them. If they are in no organization here any more, and own
   * nothing here, they can't come in at all: every connection of theirs closes.
   */
  async removePerson(person: string, id: string, target: string): Promise<void> {
    const org = this.orgs.need(person, id);
    this.orgs.remove(person, this.auditWho(person), id, this.aboutPerson(target));
    await this.afterLeaving(id, target, 'removed', `You’re no longer in ${org.name}: an Owner or Admin removed you.`);
  }

  /** The person leaves an organization (orgs.ts, leave), with the same effects as being removed. */
  async leave(person: string, id: string): Promise<void> {
    const org = this.orgs.need(person, id);
    this.orgs.leave(person, this.auditWho(person), id);
    await this.afterLeaving(id, person, 'left', `You left ${org.name}.`);
  }

  private async afterLeaving(id: string, person: string, how: 'left' | 'removed', reason: string, lastReason?: string): Promise<void> {
    // Their own levels in its notebooks go with them (since 0.10.0), so being invited again starts afresh.
    for (const card of this.cardsIn({ kind: 'org', id })) {
      if (!this.grantsIn(card.id).has(person)) continue;
      this.sql.exec('DELETE FROM grants WHERE room = ? AND person = ?', card.id, person);
      this.options.onChange?.({ type: 'card', card });
    }
    this.options.onChange?.({ type: 'member', org: id, person, how });
    await this.closeRooms(this.cardsIn({ kind: 'org', id }).map((card) => card.id), person, CLOSE_NO_ACCESS, reason);
    if (mayEnter(this.standing(person))) return;
    // Out of every organization, they can't come in at all: Home and their own notebooks close too.
    const name = this.orgs.record(id)?.name ?? 'the organization';
    const everywhere = lastReason ?? (how === 'removed' ? `An Owner or Admin removed you from ${name}, your last organization here.` : `You left ${name}, your last organization here.`);
    this.options.onChange?.({ type: 'closed', person, code: CLOSE_NO_ACCESS, reason: everywhere });
    await this.closeRooms(this.cardsIn({ kind: 'person', id: person }).map((card) => card.id), person, CLOSE_NO_ACCESS, everywhere);
  }

  /**
   * The Guests of an organization left with no notebook shared with them, after `who` took back the
   * last one or moved it out (since 0.10.2), or Quillipi erased it (since 0.10.3): each is no longer
   * in it, as if removed, at once for their pages and their AIs, and the audit log says who left them
   * so. A notebook shared with them that waits in Recently deleted still counts, since it can come
   * back with their level.
   */
  private async dropIdleGuests(id: string, who: AuditWho): Promise<void> {
    const rooms = new Set(this.cardsIn({ kind: 'org', id }).map((card) => card.id));
    const waiting = this.trash.notebooksIn(`org:${id}`);
    const name = this.orgs.record(id)?.name ?? 'the organization';
    for (const member of this.orgs.memberRecords(id)) {
      if (member.role !== 'guest') continue;
      const kept =
        this.sql.exec('SELECT room FROM grants WHERE person = ?', member.person).toArray().some((row) => rooms.has(String(row.room))) ||
        waiting.some((entry) => entry.notebook!.grants.some((grant) => grant.person === member.person));
      if (kept || !this.orgs.guestOut(who, id, this.aboutPerson(member.person))) continue;
      await this.afterLeaving(id, member.person, 'removed', `No notebook in ${name} is shared with you any more.`, `No notebook in ${name} is shared with you any more, and it was your last organization here.`);
    }
  }

  /** A person as the audit log names one an entry is about. */
  private aboutPerson(id: string): { id: string; name: string; login?: string } {
    const who = this.person(id);
    return { id, name: who?.name ?? id, ...(who?.login ? { login: who.login } : {}) };
  }

  /**
   * Changes an organization's name, address or colour (its Owners and Admins). A new address changes
   * every one of its notebooks' addresses, so each card is sent again; the old one still reaches them
   * for 90 days.
   */
  changeOrg(person: string, id: string, change: OrgChange): Org {
    const before = this.orgs.record(id);
    const { changed } = this.orgs.change(person, this.auditWho(person), id, change);
    if (changed) {
      this.options.onChange?.({ type: 'org', id });
      if (before && change.slug !== undefined && this.orgs.record(id)?.slug !== before.slug) {
        for (const card of this.cardsIn({ kind: 'org', id })) this.options.onChange?.({ type: 'card', card });
      }
    }
    return this.orgs.viewFor(person, id)!;
  }


  /**
   * A page of an organization's audit log, newest first, for its Owners and Admins: the entries older
   * than `before`, or the newest. An AI that did something goes with whom it worked for, by the name
   * they are known by now (since 0.11.0), so someone else's AI reads with its person.
   */
  auditLog(person: string, id: string, before?: number): AuditPage {
    const { entries, older } = this.orgs.audit(person, id, before);
    const named = entries.map((entry) => {
      if (entry.who.kind !== 'ai' || !entry.who.person) return entry;
      const name = this.personName(entry.who.person);
      return name ? { ...entry, who: { ...entry.who, personName: name } } : entry;
    });
    return { entries: named, ...(older ? { older } : {}) };
  }

  /**
   * The space an organization's address names, for a notebook a person or their AI makes there
   * (`create_notebook`'s `in`); their own notebooks when left out.
   */
  spaceFor(person: string | undefined, org?: string): Space {
    person ??= this.ownerId() ?? '';
    if (org === undefined || !org.trim()) return { kind: 'person', id: person };
    // trimEnds walks the address once: /^\/+|\/+$/g took time growing with the square of a long run of slashes.
    const found = this.orgs.bySlug(trimEnds(org, '/'));
    if (!found || !this.orgs.role(person, found.org.id)) {
      const yours = this.orgs.of(person).map((each) => each.slug);
      throw new UserError(`No organization "${org}" here. ${yours.length ? `Yours are: ${yours.join(', ')}.` : 'You aren’t in any; people make one in the app.'}`);
    }
    return { kind: 'org', id: found.org.id };
  }

  /**
   * Moves a notebook to another of the person's spaces: from their own notebooks into an
   * organization, or back. Only its card changes, so its room, its history, its GitHub repo and what
   * AIs may do with it stay as they were; its name stays unless the new space has one like it
   * (`pricing-2`). The person must have Full access to it where it is and be able to make notebooks
   * where it goes. Who may see it follows its new space (since 0.10.0): everyone in an organization
   * gets what its rules give new notebooks, a Member moving it in gets Full access, and nobody keeps
   * a level of their own from before. Both organizations' audit logs say so; those who can't see it
   * now are told it went, and their pages there close at once.
   */
  async move(person: string, id: string, to: Space): Promise<NotebookCard> {
    const card = this.need(id, person);
    const from = this.spaceOf(card);
    if (sameSpace(from, to)) throw new UserError(`${card.title} is already there.`);
    if (!this.canManage(person, card)) throw new UserError(`Only people with Full access to ${card.title} can move it.`);
    // Out of an organization, a notebook leaves everyone else's reach: its Owners' and Admins' to decide (since 0.10.2).
    if (from.kind === 'org') {
      const role = this.orgs.role(person, from.id);
      if (role !== 'owner' && role !== 'admin') throw new UserError(`Only Owners and Admins of ${this.spaceName(from)} move its notebooks out of it.`);
    }
    this.mayMakeIn(person, to);
    const before = this.levelsIn(card);
    const names = this.namesIn(to);
    const name = names.has(this.nameOf(card)) ? notebookId(this.nameOf(card), (candidate) => names.has(candidate)) : this.nameOf(card);
    // Whose commits need review goes with who can see it (since 0.13.0): it starts again from the new space.
    const { members: _members, review: _review, ...rest } = card;
    const next: NotebookCard = { ...rest, space: to, name, updatedAt: this.now(), ...(to.kind === 'org' ? { members: this.orgs.record(to.id)?.rules.newNotebooks ?? 'edit', maker: person } : {}) };
    const who = this.auditWho(person);
    this.sql.transaction(() => {
      this.save(next);
      this.sql.exec('DELETE FROM grants WHERE room = ?', card.id);
      this.makerGetsFull(card.id, person, to);
      // Its address from before still reaches it for 90 days (since 0.9.1), and its new name is no old address of another's.
      this.sql.exec('DELETE FROM old_names WHERE until <= ?', this.now());
      this.sql.exec(
        'INSERT INTO old_names (space, name, room, until) VALUES (?, ?, ?, ?) ON CONFLICT (space, name) DO UPDATE SET room = excluded.room, until = excluded.until',
        spaceKey(from),
        this.nameOf(card),
        card.id,
        this.now() + OLD_NAME_MS,
      );
      this.sql.exec('DELETE FROM old_names WHERE space = ? AND name = ?', spaceKey(to), name);
      if (from.kind === 'org') this.orgs.log(from.id, who, { what: 'notebook moved out', name: card.title, now: this.spaceName(to) });
      if (to.kind === 'org') this.orgs.log(to.id, who, { what: 'notebook moved in', name: card.title, was: this.spaceName(from) });
    });
    await this.accessChanged(next, before, `${card.title} moved to ${this.spaceName(to)}, so you can’t open it any more.`, person, from);
    if (from.kind === 'org') await this.dropIdleGuests(from.id, this.auditWho(person));
    return this.present(next, this.levelOf(person, next)!);
  }

  // Deleting (since 0.10.3, step T3c) ---------------------------------------------------------------

  /** What the Delete dialog says of a notebook: everyone who can see it now, its uncommitted work and its backup. For Full access. */
  deletePreview(person: string, room: string): DeletePreview {
    const card = this.mayDeleteNotebook(person, room);
    const backup = card.summary?.backup;
    return { people: this.levelsIn(card).size, uncommitted: card.summary?.uncommitted ?? 0, ...(backup ? { backup } : {}) };
  }

  /**
   * Deletes a notebook (TD6), by someone with Full access to it, with its title typed. Its card and
   * its people's own levels leave the live tables whole, to wait 30 days in Recently deleted.
   * Everyone who could see it loses it at once: Home hears it went, its room closes every page open
   * there saying why, and an AI naming it is told what happened and until when. Its name in its space
   * is free at once; its room is never given to another notebook. A Guest whose only notebook it was
   * stays a Guest while it waits, and has it back with Restore.
   */
  async deleteNotebook(person: string, room: string, typed: string): Promise<DeletedItem> {
    const card = this.mayDeleteNotebook(person, room);
    if (!nameTyped(typed, card.title)) throw new UserError(`Type its name, ${card.title}, to delete it.`);
    const before = this.levelsIn(card);
    const space = this.spaceOf(card);
    const at = this.now();
    const entry: TrashEntry = { id: card.id, kind: 'notebook', space: spaceKey(space), at, by: person, until: at + DELETED_MS, notebook: this.deletedNotebook(card) };
    this.sql.transaction(() => {
      this.trash.put(entry);
      this.sql.exec('DELETE FROM cards WHERE id = ?', card.id);
      this.sql.exec('DELETE FROM grants WHERE room = ?', card.id);
      if (space.kind === 'org') this.orgs.log(space.id, this.auditWho(person), { what: 'notebook deleted', name: card.title });
      this.tell(before.keys(), { what: 'notebook deleted', ...this.letterAbout(card), until: entry.until }, person);
    });
    this.options.onChange?.({ type: 'removed', id: card.id, lost: [...before.keys()] });
    this.options.onChange?.({ type: 'trash', people: this.restorers(entry) });
    const by = this.person(person)?.name ?? 'Someone';
    await this.closeEveryone([card.id], `${by} deleted ${card.title}. People with Full access to it can restore it within ${RECENTLY_DELETED_DAYS} days.`);
    await this.scheduleErase();
    return this.itemFor(person, entry)!;
  }

  /** What the Delete dialog says of an organization: what goes with it, who can't come in until it is restored, and what isn't backed up. For its Owners. */
  orgDeletePreview(person: string, id: string): OrgDeletePreview {
    const org = this.orgs.need(person, id);
    if (this.orgs.role(person, id) !== 'owner') throw new UserError(`Only an Owner of ${org.name} can delete it.`);
    const cards = this.cardsIn({ kind: 'org', id });
    const members = this.orgs.memberRecords(id);
    return {
      notebooks: cards.length,
      people: members.filter((member) => member.role !== 'guest').length,
      guests: members.filter((member) => member.role === 'guest').length,
      // Its Owners may still come in while it waits, to restore it.
      alone: members.filter((member) => member.role !== 'owner' && this.onlyIn(member.person, id)).length,
      uncommitted: cards.reduce((sum, card) => sum + (card.summary?.uncommitted ?? 0), 0),
      notBackedUp: notBackedUpTitles(cards),
    };
  }

  /**
   * Deletes an organization (before 0.10.3, only an empty one), by its Owners, with its name typed,
   * whatever it holds: its rows, its people in their roles, its invites and its notebooks wait
   * together 30 days in Recently deleted, and its address is held for it. Everyone in it loses it at
   * once, their pages and AIs as for a notebook; anyone in no other organization here can't come in
   * until it is restored, save its Owners, who may come in to restore it. Its audit log says who
   * deleted it, and comes back with it.
   */
  async deleteOrg(person: string, id: string, typed: string): Promise<DeletedItem> {
    const org = this.orgs.mayDelete(person, id, typed);
    const cards = this.cardsIn({ kind: 'org', id });
    const members = this.orgs.memberRecords(id);
    const at = this.now();
    const entry = this.sql.transaction(() => {
      this.orgs.log(id, this.auditWho(person), { what: 'org deleted', name: org.name });
      const notebooks = cards.map((card) => this.deletedNotebook(card));
      const deleted: TrashEntry = { id: `org:${id}`, kind: 'org', space: `org:${id}`, at, by: person, until: at + DELETED_MS, org: { rows: this.orgs.takeOut(id), notebooks } };
      this.trash.put(deleted, members);
      for (const card of cards) {
        this.sql.exec('DELETE FROM cards WHERE id = ?', card.id);
        this.sql.exec('DELETE FROM grants WHERE room = ?', card.id);
      }
      return deleted;
    });
    const people = members.map((member) => member.person);
    this.options.onChange?.({ type: 'org-removed', id, members: people });
    this.options.onChange?.({ type: 'trash', people: this.restorers(entry) });
    const by = this.person(person)?.name ?? 'Someone';
    await this.closeEveryone(
      cards.map((card) => card.id),
      `${by} deleted ${org.name}. Its Owners can restore it within ${RECENTLY_DELETED_DAYS} days.`,
    );
    await this.closeOut(people, `${by} deleted ${org.name}, your last organization here. Its Owners can restore it within ${RECENTLY_DELETED_DAYS} days.`);
    await this.scheduleErase();
    return this.itemFor(person, entry)!;
  }

  /** What the person may restore from Recently deleted, in every space, the latest deleted first. */
  deletedFor(person: string): DeletedItem[] {
    return this.trash.all().flatMap((entry) => {
      const item = this.itemFor(person, entry);
      return item ? [item] : [];
    });
  }

  /**
   * Brings something back from Recently deleted, for someone who may: a notebook as it was, with the
   * own levels of its people still in its organization, under another name when a notebook took its
   * own while it waited, which the answer gives; an organization with its people in their roles, its
   * invites that haven't ended, its rules and its notebooks.
   */
  async restore(person: string, id: string): Promise<Restored> {
    const entry = this.trash.get(id);
    if (!entry || !this.mayRestore(person, entry)) throw new UserError('That isn’t in your Recently deleted any more.');
    const restorers = this.restorers(entry);
    const restored = entry.kind === 'notebook' ? this.restoreNotebook(person, entry) : this.restoreOrg(person, entry);
    this.options.onChange?.({ type: 'trash', people: restorers });
    await this.scheduleErase();
    return restored;
  }

  /**
   * Erasing, run by the library's alarm: everything past its 30 days goes, room by room, each once
   * GitHub has every commit on its way there, or ERASE_WAIT_DAYS later whatever its backup, and at
   * most ERASE_PER_RUN rooms a run. Something with every room erased goes for good, its rooms kept
   * as never to be used again. `at` is the time to erase as of: now, or under wrangler dev a later
   * one, to try it without waiting 30 days (index.ts, /dev/erase).
   */
  async eraseDue(at = this.now()): Promise<void> {
    const erase = this.options.rooms.erase;
    let left = ERASE_PER_RUN;
    for (const entry of this.trash.due(at)) {
      if (!erase || left <= 0) break;
      const done = [...(entry.erasing?.done ?? [])];
      const github = { ...(entry.erasing?.onGitHub ?? {}) };
      const force = at - entry.until >= ERASE_WAIT_MS;
      let waiting: string | undefined;
      for (const room of roomsOf(entry)) {
        if (done.includes(room)) continue;
        if (left <= 0) break;
        left--;
        try {
          const result = await erase(room, force);
          if ('waiting' in result) {
            waiting = result.waiting;
          } else {
            done.push(room);
            github[room] = result.onGitHub;
          }
        } catch (error) {
          console.error(`Could not erase the room ${room}:`, error);
          waiting = 'Its room couldn’t be reached. Quillipi tries again in an hour.';
        }
      }
      if (roomsOf(entry).every((room) => done.includes(room))) {
        await this.finishErasing(entry, github);
        continue;
      }
      // Waiting for GitHub, or for a room that couldn't be reached: an hour later. Out of this run's share: soon.
      this.trash.saveErasing(entry.id, { done, onGitHub: github, ...(waiting ? { waiting } : {}), next: this.now() + (waiting ? ERASE_RETRY_MS : ERASE_AGAIN_MS) });
      if (waiting !== entry.erasing?.waiting) this.options.onChange?.({ type: 'trash', people: this.restorers(entry) });
    }
    await this.scheduleErase();
  }

  /** Asks the alarm for erasing's next run, when anything waits in Recently deleted. */
  async scheduleErase(): Promise<void> {
    const next = this.trash.next();
    if (next !== undefined) await this.options.schedule?.(next);
  }

  /** Refuses anyone without Full access to a notebook, before the Worker tries its backup to GitHub again. */
  mayManage(person: string, room: string): void {
    const card = this.need(room, person);
    if (!this.canManage(person, card)) throw new UserError(`Only people with Full access to ${card.title} try its backup again.`);
  }

  /** A notebook the person may delete: Full access to it. */
  private mayDeleteNotebook(person: string, room: string): NotebookCard {
    const card = this.need(room, person);
    if (!this.canManage(person, card)) throw new UserError(`Only people with Full access to ${card.title} can delete it.`);
    return card;
  }

  /** A notebook as Recently deleted keeps it: its card as kept, with its space and name; its people's own levels; its address then. */
  private deletedNotebook(card: NotebookCard): DeletedNotebook {
    const { address: _address, access: _access, ...kept } = card;
    const grants: GrantRow[] = this.sql
      .exec('SELECT person, level, by, at FROM grants WHERE room = ?', card.id)
      .toArray()
      .flatMap((row) => (isLevel(row.level) ? [{ person: String(row.person), level: row.level, by: String(row.by), at: Number(row.at) }] : []));
    return { card: { ...kept, space: this.spaceOf(card), name: this.nameOf(card) }, grants, address: this.addressOf(card) };
  }

  private restoreNotebook(person: string, entry: TrashEntry): Restored {
    const { card, grants } = entry.notebook!;
    const space = this.spaceOf(card);
    const was = this.nameOf(card);
    const names = this.namesIn(space);
    const name = names.has(was) ? notebookId(was, (candidate) => names.has(candidate)) : was;
    const back: NotebookCard = { ...card, name, updatedAt: this.now() };
    this.sql.transaction(() => {
      this.save(back);
      this.putGrantsBack(back.id, space, grants);
      // Its name is a notebook's again, not an old address of another.
      this.sql.exec('DELETE FROM old_names WHERE space = ? AND name = ?', spaceKey(space), name);
      this.trash.take(entry.id);
      if (space.kind === 'org') this.orgs.log(space.id, this.auditWho(person), { what: 'notebook restored', name: card.title, ...(name !== was ? { now: name } : {}) });
      this.tell(this.levelsIn(back).keys(), { what: 'notebook restored', ...this.letterAbout(back) }, person);
    });
    this.options.onChange?.({ type: 'card', card: back });
    return { card: this.present(back, this.levelOf(person, back)!), ...(name !== was ? { renamed: this.addressOf(back) } : {}) };
  }

  private restoreOrg(person: string, entry: TrashEntry): Restored {
    const { rows, notebooks } = entry.org!;
    const id = String(rows.org.id);
    this.sql.transaction(() => {
      this.orgs.putBack(rows);
      for (const notebook of notebooks) {
        this.save(notebook.card);
        this.putGrantsBack(notebook.card.id, { kind: 'org', id }, notebook.grants);
      }
      this.trash.take(entry.id);
      this.orgs.log(id, this.auditWho(person), { what: 'org restored', name: String(rows.org.name) });
    });
    this.options.onChange?.({ type: 'org-restored', id, members: this.orgs.members(id) });
    return { org: this.orgs.viewFor(person, id)! };
  }

  /** A notebook's people's own levels, back for those still in its organization: a Guest's at most Can review. */
  private putGrantsBack(room: string, space: Space, grants: readonly GrantRow[]): void {
    for (const grant of grants) {
      const role = space.kind === 'org' ? this.orgs.role(grant.person, space.id) : undefined;
      if (!role) continue;
      const level = role === 'guest' ? lower(grant.level, GUEST_MOST)! : grant.level;
      this.sql.exec(
        'INSERT INTO grants (room, person, level, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (room, person) DO UPDATE SET level = excluded.level, by = excluded.by, at = excluded.at',
        room,
        grant.person,
        level,
        grant.by,
        grant.at,
      );
    }
  }

  /** Something whose every room is erased goes for good: its rooms are never used again, and what pointed at them goes too. */
  private async finishErasing(entry: TrashEntry, github: Record<string, boolean>): Promise<void> {
    const restorers = this.restorers(entry);
    const space = spaceFromKey(entry.space);
    // A notebook deleted on its own, from an organization still here: its audit log says so, and a Guest left with nothing leaves.
    const org = entry.kind === 'notebook' && space?.kind === 'org' && this.orgs.record(space.id) ? space.id : undefined;
    this.sql.transaction(() => {
      this.trash.erased(entry, this.now());
      for (const room of roomsOf(entry)) {
        this.sql.exec('DELETE FROM defaults WHERE room = ?', room);
        this.sql.exec('DELETE FROM old_names WHERE room = ?', room);
      }
      if (entry.kind === 'org') {
        this.orgs.forget(entry.id.slice('org:'.length));
        // Its own keys stopped when it was deleted, and go with it now (since 0.11.2).
        this.sql.exec('DELETE FROM connections WHERE person = ?', entry.id);
        this.letters.forgetOrg(entry.id.slice('org:'.length));
      }
      if (org) this.orgs.log(org, { kind: 'quillipi' }, { what: 'notebook erased', name: entry.notebook!.card.title, now: github[entry.id] ? 'backed up' : 'not backed up' });
    });
    if (org) await this.dropIdleGuests(org, { kind: 'quillipi' });
    // Its Owners, who could come in to restore it, can't any more unless they are in another organization.
    if (entry.org) {
      const name = String(entry.org.rows.org.name);
      await this.closeOut(
        entry.org.rows.members.map((row) => String(row.person)),
        `${name} was erased after ${RECENTLY_DELETED_DAYS} days in Recently deleted, and it was your last organization here.`,
      );
    }
    this.options.onChange?.({ type: 'trash', people: restorers });
  }

  /** Whether the person may restore something: their own notebook; an organization's as someone with Full access to it; an organization as its Owner. */
  private mayRestore(person: string, entry: TrashEntry): boolean {
    if (entry.kind === 'org') return entry.org!.rows.members.some((row) => String(row.person) === person && row.role === 'owner');
    return this.levelThere(person, entry) === 'full';
  }

  /** Everyone who may restore something, who hear when what they may restore changes. */
  private restorers(entry: TrashEntry): string[] {
    if (entry.kind === 'org') return entry.org!.rows.members.filter((row) => row.role === 'owner').map((row) => String(row.person));
    const space = spaceFromKey(entry.space);
    if (!space) return [];
    if (space.kind === 'person') return [space.id];
    return this.orgs.members(space.id).filter((member) => this.mayRestore(member, entry));
  }

  /** Whether the person could see a deleted notebook there: their own, or one of an organization they are in, at any level. */
  private couldSee(person: string, entry: TrashEntry): boolean {
    return this.levelThere(person, entry) !== undefined;
  }

  /** The level the person would have in a deleted notebook were it back now, in their role in its organization today. */
  private levelThere(person: string, entry: TrashEntry): Level | undefined {
    const space = spaceFromKey(entry.space);
    if (!space || !entry.notebook) return undefined;
    // An organization's own key reaches its organization's notebooks, as it would this one (since 0.11.2).
    const org = keyOrg(person);
    if (org !== undefined) return space.kind === 'org' && space.id === org ? 'edit' : undefined;
    if (space.kind === 'person') return space.id === person ? 'full' : undefined;
    const { card, grants } = entry.notebook;
    return levelIn({ role: this.orgs.role(person, space.id), members: card.members, grant: grants.find((grant) => grant.person === person)?.level });
  }

  /** Something in Recently deleted as one person sees it there, or undefined when they may not restore it. */
  private itemFor(person: string, entry: TrashEntry): DeletedItem | undefined {
    if (!this.mayRestore(person, entry)) return undefined;
    const base = {
      id: entry.id,
      at: entry.at,
      by: { id: entry.by, name: this.person(entry.by)?.name ?? 'Someone' },
      until: entry.until,
      ...(entry.erasing?.waiting ? { waiting: entry.erasing.waiting } : {}),
    };
    if (entry.kind === 'org') {
      const { rows, notebooks } = entry.org!;
      const notBackedUp = notBackedUpTitles(notebooks.map((notebook) => notebook.card));
      return {
        ...base,
        kind: 'org',
        title: String(rows.org.name),
        colour: String(rows.org.colour),
        notebooks: notebooks.length,
        people: rows.members.filter((row) => row.role !== 'guest').length,
        guests: rows.members.filter((row) => row.role === 'guest').length,
        ...(notBackedUp.length ? { notBackedUp } : {}),
      };
    }
    const { card, address } = entry.notebook!;
    const space = this.spaceOf(card);
    const org = space.kind === 'org' ? this.orgs.record(space.id) : undefined;
    const summary = card.summary;
    return {
      ...base,
      kind: 'notebook',
      title: card.title,
      colour: card.colour,
      space,
      ...(org ? { org: { id: org.id, slug: org.slug, name: org.name, colour: org.colour } } : {}),
      address,
      ...(summary ? { sections: summary.sections, commits: summary.commits, uncommitted: summary.uncommitted, backup: summary.backup } : {}),
    };
  }

  /**
   * What was deleted at a name, for someone who could see it there, so the app and AIs say what
   * happened rather than that nothing is there; nobody else learns it existed. A notebook's address,
   * room or title when it was deleted, in their own space or an organization they are in; or one of
   * the notebooks they could see in an organization they were in when it was deleted, or its address.
   */
  private deletedAt(person: string, raw: string): (DeletedNotice & { address: string }) | undefined {
    const text = raw.trim();
    if (!text) return undefined;
    const lowered = text.toLowerCase();
    const named = ({ card, address }: DeletedNotebook) => address.toLowerCase() === lowered || card.id === text || card.title.toLowerCase() === lowered;
    const notice = (entry: TrashEntry, title: string, address: string, restore: boolean, org?: string) => ({
      kind: entry.kind,
      title,
      ...(org ? { org } : {}),
      by: this.person(entry.by)?.name ?? 'Someone',
      at: entry.at,
      until: entry.until,
      restore,
      address,
    });
    // An organization's own key looks only in its organization (since 0.11.2), whose deleted notebooks it is told of.
    const keyOf = keyOrg(person);
    const spaces = keyOf !== undefined ? [person] : [`person:${person}`, ...[...this.orgs.rolesOf(person).keys()].map((org) => `org:${org}`)];
    for (const space of spaces) {
      for (const entry of this.trash.notebooksIn(space)) {
        if (named(entry.notebook!) && this.couldSee(person, entry)) return notice(entry, entry.notebook!.card.title, entry.notebook!.address, this.mayRestore(person, entry));
      }
    }
    const slug = splitAddress(text).org?.toLowerCase();
    for (const { entry, role } of this.trash.orgsOf(person)) {
      const { rows, notebooks } = entry.org!;
      const theirs = notebooks.find((notebook) => named(notebook) && levelIn({ role, members: notebook.card.members, grant: notebook.grants.find((grant) => grant.person === person)?.level }) !== undefined);
      if (theirs || slug === String(rows.org.slug)) return notice(entry, theirs?.card.title ?? String(rows.org.name), theirs?.address ?? String(rows.org.slug), role === 'owner', String(rows.org.name));
    }
    return undefined;
  }

  /** A report from the room of a notebook waiting in Recently deleted: its card there takes it, and those who may restore it hear when its backup changed. */
  private reportDeleted(id: string, summary: NotebookSummary): void {
    const entry = this.trash.holding(id);
    const notebook = entry && (entry.kind === 'notebook' ? entry.notebook : entry.org?.notebooks.find((each) => each.card.id === id));
    if (!entry || !notebook) return; // a room the library no longer lists
    const was = notebook.card.summary?.backup.state;
    this.trash.report(entry, { ...notebook.card, title: summary.title || notebook.card.title, colour: summary.colour ?? notebook.card.colour, summary });
    if (was !== summary.backup.state) this.options.onChange?.({ type: 'trash', people: this.restorers(entry) });
  }

  /**
   * The organization that let the person in here, when it was deleted and waits in Recently deleted
   * (since 0.10.3): the latest deleted they were in, unless they left or were removed from another
   * since, which is then why they can't come in.
   */
  lastOrgDeleted(person: string): LastOrgDeleted | undefined {
    const entry = this.trash.orgsOf(person)[0]?.entry;
    if (!entry?.org || entry.at < this.orgs.lastLeft(person)) return undefined;
    return { org: String(entry.org.rows.org.name), by: this.person(entry.by)?.name ?? 'someone', at: entry.at, until: entry.until };
  }

  /** Whether an organization is all that lets the person come in here: not the owner, in no other organization, owning none that waits in Recently deleted. */
  private onlyIn(person: string, id: string): boolean {
    if (person === this.ownerId()) return false;
    if ([...this.orgs.rolesOf(person).keys()].some((org) => org !== id)) return false;
    return !this.trash.ownsWaitingOrg(person);
  }

  /** Closes every page open in these rooms, saying why, each on its own, so one that fails stops none of the others. */
  private async closeEveryone(rooms: readonly string[], reason: string): Promise<void> {
    const closeAll = this.options.rooms.closeAll;
    if (!closeAll) return;
    await Promise.all(rooms.map((room) => reach(room, () => closeAll(room, CLOSE_NO_ACCESS, reason))));
  }

  /** Of these people, those who can't come in any more: their Home and their own notebooks close, saying why. */
  private async closeOut(people: readonly string[], reason: string): Promise<void> {
    for (const person of people) {
      if (mayEnter(this.standing(person))) continue;
      this.options.onChange?.({ type: 'closed', person, code: CLOSE_NO_ACCESS, reason });
      await this.closeRooms(
        this.cardsIn({ kind: 'person', id: person }).map((card) => card.id),
        person,
        CLOSE_NO_ACCESS,
        reason,
      );
    }
  }

  /**
   * What one person's live connection to Home hears of a change, or undefined when it isn't theirs
   * to see: a card they may see, with its address; a card that moved where they can't see it, as
   * removed; an organization they are in, as they see it.
   */
  messageFor(person: string, change: LibraryChange): LibraryMessage | undefined {
    switch (change.type) {
      case 'card': {
        const level = this.levelOf(person, change.card);
        if (level) return { type: 'card', card: this.present(change.card, level) };
        // Only those who could see it hear that it went, so nobody else learns its name.
        return change.lost?.includes(person) ? { type: 'removed', id: change.card.id } : undefined;
      }
      case 'removed':
        return change.lost.includes(person) ? { type: 'removed', id: change.id } : undefined;
      case 'ai':
        return person === this.ownerId() ? { type: 'ai', ...(change.name ? { name: change.name } : {}) } : undefined;
      case 'org': {
        const org = this.orgs.viewFor(person, change.id);
        return org ? { type: 'org', org } : undefined;
      }
      case 'org-removed':
        return change.members.includes(person) ? { type: 'org-removed', id: change.id } : undefined;
      case 'member': {
        if (person === change.person && (change.how === 'left' || change.how === 'removed')) return { type: 'org-removed', id: change.org };
        const org = this.orgs.viewFor(person, change.org);
        return org ? { type: 'org', org } : undefined;
      }
      case 'closed':
      case 'org-restored':
        return undefined;
      case 'trash':
        return change.people.includes(person) ? { type: 'deleted', items: this.deletedFor(person) } : undefined;
      case 'inbox':
        return change.people.includes(person) ? { type: 'inbox', inbox: this.inbox(person) } : undefined;
      case 'invites':
        return change.people.includes(person) ? this.invitesNews(person) : undefined;
    }
  }

  /**
   * Everything one person's Home connection hears of a change, in order (since 0.9.1): one message,
   * as messageFor, or for someone who just joined an organization, or got another role there, all
   * their organizations and cards again, which now hold its notebooks at their levels.
   */
  messagesFor(person: string, change: LibraryChange): LibraryMessage[] {
    // Someone who just joined an organization, got another role there, or saw it restored (since 0.10.3).
    const refresh = (change.type === 'member' && (change.how === 'joined' || change.how === 'role') && person === change.person) || (change.type === 'org-restored' && change.members.includes(person));
    if (refresh) {
      return [
        { type: 'orgs', orgs: this.orgsOf(person) },
        { type: 'cards', cards: this.cardsFor(person) },
      ];
    }
    const message = this.messageFor(person, change);
    return message ? [message] : [];
  }

  /**
   * A notebook named for a person: by its address, `inklog` among their own or `acme/roadmap` in an
   * organization they are in (`old` when through the address the organization had before); by its
   * room, which links and AIs from before it moved still name (`room` when that isn't its address);
   * or for AIs by its title, or a title that makes its name (`title`). Only notebooks the person may
   * see are found, so another person's answers as one that doesn't exist.
   */
  private findFor(person: string, raw: string): { card: NotebookCard; how: 'address' | 'old' | 'room' | 'title' } | undefined {
    const text = raw.trim();
    if (!text) return undefined;
    const levelOf = this.levelsOf(person);
    const visible = this.cards().filter((card) => levelOf(card) !== undefined);
    const { org, name } = splitAddress(text);
    if (org !== undefined) {
      const found = this.orgs.bySlug(org);
      if (!found) return undefined;
      const space: Space = { kind: 'org', id: found.org.id };
      const wanted = new Set([name.toLowerCase(), slugify(name)]);
      const card = visible.find((each) => sameSpace(this.spaceOf(each), space) && wanted.has(this.nameOf(each)));
      if (card) return { card, how: found.old ? 'old' : 'address' };
      const moved = this.oldName(space, wanted, visible);
      return moved ? { card: moved, how: 'old' } : undefined;
    }
    // A name alone is one of the person's own; for an organization's key, one of its organization's (since 0.11.2).
    const keyOf = keyOrg(person);
    const mine: Space = keyOf !== undefined ? { kind: 'org', id: keyOf } : { kind: 'person', id: person };
    const lower = text.toLowerCase();
    const ownNamed = (wanted: string) => visible.find((card) => sameSpace(this.spaceOf(card), mine) && this.nameOf(card) === wanted);
    const byRoom = (wanted: string) => visible.find((card) => card.id === wanted);
    const named = ownNamed(lower);
    if (named) return { card: named, how: 'address' };
    const room = byRoom(text);
    if (room) return { card: room, how: this.addressOf(room) === text ? 'address' : 'room' };
    // A title, or one that makes a name or room, as "Gym rollup" for gym-rollup: still its title, so no new name to tell.
    const slug = slugify(text);
    const titled = (slug && (ownNamed(slug) ?? byRoom(slug))) || visible.find((card) => card.title.toLowerCase() === lower);
    if (titled) return { card: titled, how: 'title' };
    // Its address before it moved, for 90 days (since 0.9.1).
    const moved = this.oldName(mine, new Set([lower, slug]), visible);
    return moved ? { card: moved, how: 'old' } : undefined;
  }

  /** A notebook the person may see that had one of these names in a space before it moved, in the last 90 days (since 0.9.1). */
  private oldName(space: Space, names: ReadonlySet<string>, visible: readonly NotebookCard[]): NotebookCard | undefined {
    for (const name of names) {
      if (!name) continue;
      const row = this.sql.exec('SELECT room FROM old_names WHERE space = ? AND name = ? AND until > ?', spaceKey(space), name, this.now()).toArray()[0];
      const card = row && visible.find((each) => each.id === String(row.room));
      if (card) return card;
    }
    return undefined;
  }

  /**
   * Whether the person may make notebooks in a space: their own, or an organization's as Owner or
   * Admin, or as a Member while its rules let Members (since 0.10.0); else why not.
   */
  private mayMakeIn(person: string, space: Space): void {
    if (space.kind === 'person') {
      if (space.id !== person) throw new UserError('Notebooks are made in your own space or an organization you are in.');
      if (this.guestOnly(person)) throw new UserError('Guests see only the notebooks shared with them, so they make no notebooks here.');
      return;
    }
    const org = this.orgs.record(space.id);
    const role = org && this.orgs.role(person, org.id);
    if (!org || !role) throw new UserError('No such organization.');
    if (role === 'guest') throw new UserError(`Guests can’t make notebooks in ${org.name}.`);
    if (!canInOrg(role, 'make notebooks', org.rules)) throw new UserError(`Only Owners and Admins make notebooks in ${org.name}. Ask one of them to make it, or to let Members make notebooks, in its Settings.`);
  }

  /** Whether the person may change a notebook's settings, who can see it, move or archive it: Full access (since 0.10.0; before, its organization's Owners and Admins). */
  private canManage(person: string, card: NotebookCard): boolean {
    return this.levelOf(person, card) === 'full';
  }

  /** A Member who makes a notebook in an organization, or moves one in, gets Full access to it (since 0.10.0); its Owners and Admins have it already. */
  private makerGetsFull(room: string, person: string, space: Space): void {
    if (space.kind !== 'org' || this.orgs.role(person, space.id) !== 'member') return;
    this.sql.exec(
      'INSERT INTO grants (room, person, level, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (room, person) DO UPDATE SET level = excluded.level, by = excluded.by, at = excluded.at',
      room,
      person,
      'full',
      person,
      this.now(),
    );
  }

  /** The cards in a space, archived ones included. */
  private cardsIn(space: Space): NotebookCard[] {
    return this.cards().filter((card) => sameSpace(this.spaceOf(card), space));
  }

  /** The names taken in a space. */
  private namesIn(space: Space): Set<string> {
    return new Set(this.cardsIn(space).map((card) => this.nameOf(card)));
  }

  /** What a new notebook's room is made from: its name for the owner's own; the person's or the organization's address and its name for any other. */
  private roomBase(space: Space, name: string): string {
    if (space.kind === 'org') return `${this.orgs.record(space.id)?.slug ?? 'org'} ${name}`;
    if (space.id === this.ownerId()) return name;
    const who = this.person(space.id);
    return `${who?.login ?? space.id} ${name}`;
  }

  /** A space as the audit log names it: an organization's name, or whose own notebooks. */
  private spaceName(space: Space): string {
    if (space.kind === 'org') return this.orgs.record(space.id)?.name ?? 'an organization';
    const who = this.person(space.id);
    return `${who?.name ?? 'someone'}’s notebooks`;
  }

  /** Who did something, for the audit log: the person, or the AI named `ai` working for them. */
  private auditWho(person: string, ai?: string): AuditWho {
    if (ai !== undefined) return { kind: 'ai', name: ai, person };
    return { kind: 'person', id: person, name: this.person(person)?.name ?? person };
  }

  /**
   * Writes each card's space and name into it once the owner is known: a card from before 0.9.0 is
   * the owner's own, named by its room. Run when the library opens and when the setup is done;
   * running it again changes nothing. 0.8.2 reads such a card as before, ignoring both.
   */
  private fillSpaces(): void {
    const owner = this.ownerId();
    if (!owner) return;
    for (const card of this.cards()) {
      if (card.space && card.name) continue;
      this.save({ ...card, space: card.space ?? { kind: 'person', id: owner }, name: card.name ?? card.id });
    }
  }

  // Connections -----------------------------------------------------------------------------

  /**
   * The actor an app's call is made as: its connection, found by the person and the app's client
   * ID, or made on its first call, as for an app that signed in before 0.6.0. An access key's is
   * never made here, and one deleted since the door checked it is refused. The call marks it used.
   */
  actorFor(caller: Caller): AgentActor {
    return this.access(caller).actor;
  }

  /**
   * What the door asks before every request (since 0.10.2): the caller's access, as access gives
   * it, or why it gets none. The refusal is answered, not thrown, because an error thrown across to
   * the Worker arrives there as a plain Error, and the door must tell a refusal from a crash.
   */
  admit(caller: Caller): { access: Access } | { refused: string } {
    try {
      return { access: this.access(caller) };
    } catch (error) {
      if (error instanceof UserError) return { refused: error.message };
      throw error;
    }
  }

  /**
   * The caller's actor, as actorFor, with what it may do (since 0.7.4). The door asks on every
   * request, so a change on the Agents page applies from the AI's very next call.
   */
  access(caller: Caller): Access {
    // An organization's own key works for it, not for a person (since 0.11.2).
    const org = keyOrg(caller.person);
    if (org !== undefined) return this.orgKeyAccess(caller, org);
    // Someone no longer let in here, by leaving or being removed from every organization, gets
    // nothing, whatever token or key their AI still holds (since 0.9.1).
    if (!mayEnter(this.standing(caller.person))) {
      const who = this.person(caller.person)?.name ?? 'The person it works for';
      // Their last organization here was deleted, and waits in Recently deleted (since 0.10.3).
      const deleted = this.lastOrgDeleted(caller.person);
      if (deleted) {
        throw new UserError(
          `${deleted.org}, ${who}’s last organization here, was deleted by ${deleted.by} on ${isoDay(deleted.at)}, so ${caller.app} can’t use its notebooks. Its Owners can restore it from Recently deleted until ${isoDay(deleted.until)} (UTC).`,
        );
      }
      throw new UserError(`${who} isn’t in this Quillipi any more, so ${caller.app} can’t use its notebooks. Someone in it can invite them again.`);
    }
    const connection = caller.client.startsWith(KEY_CLIENT) ? this.liveKey(caller) : this.connect(caller);
    this.markUsed(connection);
    this.markActive(caller.person, this.sql.exec('SELECT active FROM people WHERE id = ?', caller.person).toArray()[0]?.active);
    // The person it works for (since 0.8.0), as commits name them, so the room knows whose its work is.
    const person = this.person(connection.person);
    const key = connection.via === 'key';
    return {
      actor: { kind: 'agent', agent: connection.label, connection: connection.id, ...(person ? { person } : {}) },
      mode: connection.mode,
      ...(connection.notebooks ? { notebooks: connection.notebooks } : {}),
      // What an organization's rules for AIs go by (since 0.11.0): an app's own name, never one its person gave it; a key's name.
      app: key ? connection.label : connection.app,
      ...(key ? { key: true } : {}),
    };
  }

  /**
   * An app has just signed in (sign-in.ts): its connection, found or made, with where it signs in
   * from. `live` are the client IDs that can still sign in, this one's included. An app that
   * registers anew at each sign-in gets a new client ID each time; it takes over its earlier
   * connection of the same name once that one can no longer sign in, so its name and its
   * uncommitted work carry on. A published identity's client ID never changes, so it needs none.
   * Home's Get started card is told that an AI connected.
   *
   * `mode` is what the person chose on the consent page (since 0.7.4). It applies to a connection
   * made now; one that was connected before keeps what was chosen for it on the Agents page, since
   * the consent page can't show that before GitHub says who signed in. A new connection, or one
   * coming back after it was disconnected, is logged, which rings the bell.
   */
  signedIn(caller: Caller, via: Via, live: readonly string[], mode: AiMode = 'edit'): Connection {
    let connection = this.byClient(caller.person, caller.client);
    if (!connection && registered(caller.client)) {
      connection = this.connectionsOf(caller.person)
        .filter((earlier) => earlier.app === caller.app && registered(earlier.client) && !live.includes(earlier.client))
        .sort((a, b) => (b.used ?? b.made) - (a.used ?? a.made))[0];
      if (connection) this.sql.exec('UPDATE connections SET client = ? WHERE id = ?', caller.client, connection.id);
    }
    const isNew = !connection;
    connection ??= this.connect(caller, mode);
    this.sql.exec('UPDATE connections SET app = ?, via = ?, out = NULL WHERE id = ?', caller.app, via, connection.id);
    if (isNew || connection.out !== undefined) {
      this.logRights(caller.person, {
        connection: connection.id,
        ai: connection.label,
        what: 'connected',
        ...(isNew ? {} : { again: true }),
        mode: connection.mode,
        ...(connection.notebooks ? { notebooks: connection.notebooks } : {}),
      });
    }
    // Get started's 'connect an AI' is the owner's step: another person's AI doesn't tick it.
    if (this.isOwner(caller.person)) this.noteAiConnected(connection.label);
    return { ...connection, client: caller.client, app: caller.app, via };
  }

  /** Whether this is the Quillipi's owner, or anyone while the owner isn't known yet. */
  private isOwner(person: string): boolean {
    const owner = this.ownerId();
    return !owner || person === owner;
  }

  /** Notes that the person disconnected an app (app-api.ts), for the log; it is listed as signed out already. */
  disconnected(person: string, id: string): void {
    const connection = this.connection(person, id);
    if (!connection || connection.via === 'key' || connection.out !== undefined) return;
    this.sql.exec('UPDATE connections SET out = ? WHERE id = ?', this.now(), id);
    this.logRights(person, { connection: id, ai: connection.label, what: 'disconnected' });
  }

  /**
   * Changes what a connection may do, an app's or an access key's (since 0.7.4): its mode, its
   * notebooks, or both. Only the Agents page calls this, for the signed-in person; no AI tool can.
   * Each part that changed is logged. A deleted key can't be changed.
   */
  setRights(person: string, id: string, rights: Rights): Connection {
    const connection = this.connection(person, id);
    if (!connection) throw new UserError('That AI isn’t connected any more.');
    if (connection.via === 'key' && !connection.live) throw new UserError('That key was deleted.');
    if (rights.mode !== undefined && !isAiMode(rights.mode)) throw new UserError('Choose Read and write, Commits wait for you, or Read only.');
    const changed: Connection = { ...connection };
    if (rights.mode !== undefined && rights.mode !== connection.mode) {
      this.sql.exec('UPDATE connections SET mode = ? WHERE id = ?', rights.mode, id);
      this.logRights(person, { connection: id, ai: connection.label, ...keyMark(connection), what: 'mode', mode: rights.mode, was: connection.mode });
      changed.mode = rights.mode;
    }
    if (rights.notebooks !== undefined) {
      const notebooks = rights.notebooks === null ? undefined : this.notebookList(rights.notebooks, person);
      if (!sameList(notebooks, connection.notebooks)) {
        this.sql.exec('UPDATE connections SET notebooks = ? WHERE id = ?', notebooks ? JSON.stringify(notebooks) : null, id);
        this.logRights(person, {
          connection: id,
          ai: connection.label,
          ...keyMark(connection),
          what: 'notebooks',
          ...(notebooks ? { notebooks } : {}),
          ...(connection.notebooks ? { wasNotebooks: connection.notebooks } : {}),
        });
        if (notebooks) changed.notebooks = notebooks;
        else delete changed.notebooks;
      }
    }
    return changed;
  }

  /**
   * The latest changes to what AIs may do, newest first, for the Agents page: with `person`, only
   * to that person's AIs (since 0.9.1), the only ones they change.
   */
  rights(limit = 20, person?: string): RightsChange[] {
    const rows = person === undefined ? this.sql.exec('SELECT id, entry FROM rights ORDER BY id DESC LIMIT ?', limit) : this.sql.exec('SELECT id, entry FROM rights WHERE person = ? ORDER BY id DESC LIMIT ?', person, limit);
    return rows.toArray().map((row) => ({ ...(JSON.parse(String(row.entry)) as Omit<RightsChange, 'id'>), id: Number(row.id) }));
  }

  // Workers KV's daily operations (since 0.7.4) ---------------------------------------------------

  /** Adds a request's Workers KV operations to today's, UTC, as the Worker counted them (index.ts). */
  countKv(used: Partial<Omit<KvUsage, 'day'>>): void {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const n = (value: number | undefined) => Math.max(0, Math.floor(value ?? 0));
    this.sql.exec(
      `INSERT INTO kv (day, reads, writes, deletes, lists) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (day) DO UPDATE SET reads = reads + excluded.reads, writes = writes + excluded.writes, deletes = deletes + excluded.deletes, lists = lists + excluded.lists`,
      day,
      n(used.reads),
      n(used.writes),
      n(used.deletes),
      n(used.lists),
    );
    const oldest = new Date(this.now() - (KV_DAYS_KEPT - 1) * DAY_MS).toISOString().slice(0, 10);
    this.sql.exec('DELETE FROM kv WHERE day < ?', oldest);
  }

  /** Today's Workers KV operations, UTC. */
  kvToday(): KvUsage {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const row = this.sql.exec('SELECT * FROM kv WHERE day = ?', day).toArray()[0];
    return { day, reads: Number(row?.reads ?? 0), writes: Number(row?.writes ?? 0), deletes: Number(row?.deletes ?? 0), lists: Number(row?.lists ?? 0) };
  }

  /**
   * The person's AI apps for the Agents page's Connected AIs, the one used most recently first; the
   * access keys have their own list (keys). `grants` are the apps' sign-ins now, each with the name it
   * was credited by: an app that signed in before 0.6.0 and hasn't called since gets its connection
   * here. One that can't sign in any more is left out once unused for 30 days.
   */
  agents(person: string, grants: readonly { client: string; app: string }[]): AgentConnection[] {
    for (const grant of grants) this.connect({ person, ...grant });
    const live = new Set(grants.map((grant) => grant.client));
    return this.connectionsOf(person)
      .filter((connection) => connection.via !== 'key' && (live.has(connection.client) || this.now() - lastUse(connection) < SIGNED_OUT_SHOWN_MS))
      .sort(byLastUse)
      .map((connection) => ({
        id: connection.id,
        app: connection.label,
        ...(connection.label !== connection.app ? { original: connection.app } : {}),
        ...(connection.via === 'web' || connection.via === 'computer' ? { via: connection.via } : {}),
        since: connection.made,
        ...(connection.used !== undefined ? { used: connection.used } : {}),
        signedIn: live.has(connection.client),
        mode: connection.mode,
        ...(connection.notebooks ? { notebooks: this.stillHere(connection.notebooks) } : {}),
      }));
  }

  /** One of the person's connections. */
  connection(person: string, id: string): Connection | undefined {
    return this.connectionsOf(person).find((connection) => connection.id === id);
  }

  /**
   * Gives a connection the name its work is credited by from now on; commits already made keep the
   * name they were made with. Never a person's name, so an AI's work is never taken for theirs, and
   * never another connection's, so credit stays plain.
   */
  renameConnection(person: string, id: string, name: string): Connection {
    const connection = this.connection(person, id);
    if (!connection) throw new UserError('That AI isn’t connected any more.');
    if (connection.via === 'key' && !connection.live) throw new UserError('That key was deleted.');
    const label = this.nameFor(person, name, id);
    this.sql.exec('UPDATE connections SET label = ? WHERE id = ?', label, id);
    return { ...connection, label };
  }

  // Access keys -----------------------------------------------------------------------------

  /** The person's access keys that can be used, the one used most recently first. */
  keys(person: string): AccessKey[] {
    return this.connectionsOf(person)
      .filter((connection) => connection.via === 'key' && connection.live)
      .sort(byLastUse)
      .map((key) => ({
        id: key.id,
        name: key.label,
        mode: key.mode,
        ...(key.notebooks ? { notebooks: this.stillHere(key.notebooks) } : {}),
        made: key.made,
        ...(key.used !== undefined ? { used: key.used } : {}),
      }));
  }

  /**
   * Makes an access key's connection, named by the same rules as Rename, from the key's fingerprint
   * (`secret`: its SHA-256, in hex). The key itself never reaches the library. At most 20 at once.
   * Making one is logged, which rings the bell.
   */
  makeKey(person: string, name: string, mode: AiMode, secret: string): AccessKey {
    if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error('An access key is kept as its SHA-256, in hex.');
    if (!isAiMode(mode)) throw new UserError('Choose Read and write, Commits wait for you, or Read only.');
    if (this.keys(person).length >= MAX_ACCESS_KEYS) throw new UserError(`You can have at most ${MAX_ACCESS_KEYS} access keys. Delete one you no longer use, then make this one.`);
    const label = this.nameFor(person, name);
    const id = newId(this.takenIds());
    const made = this.now();
    this.sql.exec(
      'INSERT INTO connections (id, person, client, app, label, via, made, secret, mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id,
      person,
      `${KEY_CLIENT}${id}`,
      label,
      label,
      'key',
      made,
      secret,
      mode,
    );
    this.logRights(person, { connection: id, ai: label, key: true, what: 'key made', mode });
    return { id, name: label, mode, made };
  }

  /**
   * Deletes an access key: its fingerprint goes, so the very next request with it is refused. Its
   * connection stays, so its uncommitted work keeps its name, and its name is free for a new key.
   */
  deleteKey(person: string, id: string): void {
    const key = this.connection(person, id);
    if (key?.via !== 'key' || !key.live) throw new UserError('That key is already deleted.');
    this.sql.exec('UPDATE connections SET secret = NULL WHERE id = ?', id);
    this.logRights(person, { connection: id, ai: key.label, key: true, what: 'key deleted' });
  }

  /**
   * The access key with this fingerprint, as the door checks it on every request that sends one,
   * or undefined: none was made, or it was deleted. It is marked used at most once a minute, and
   * its first use tells Home's Get started card that an AI connected.
   */
  keyCaller(secret: string): KeyCaller | undefined {
    const row = this.sql.exec("SELECT * FROM connections WHERE secret = ? AND via = 'key'", secret).toArray()[0];
    if (!row) return undefined;
    const key = connectionOf(row);
    if (key.used === undefined && this.isOwner(key.person)) this.noteAiConnected(key.label);
    this.markUsed(key);
    return { person: key.person, client: key.client, app: key.label };
  }

  // An organization's own keys (since 0.11.2, step T4b of Design: Teams) -------------------------------

  /**
   * What an organization's own key may do, as the door asks on every request: it works for the
   * organization, not for a person, so it stops while the organization waits in Recently deleted,
   * saying who deleted it and until when it can come back, and one deleted since the door checked it
   * is refused. Its commits carry the organization's name.
   */
  private orgKeyAccess(caller: Caller, id: string): Access {
    const org = this.orgs.record(id);
    if (!org) {
      const waiting = this.trash.get(spaceKey({ kind: 'org', id }));
      if (waiting?.org) {
        throw new UserError(
          `${String(waiting.org.rows.org.name)} was deleted by ${this.person(waiting.by)?.name ?? 'someone'} on ${isoDay(waiting.at)}, so its key ${caller.app} can’t use its notebooks. Its Owners can restore it from Recently deleted until ${isoDay(waiting.until)} (UTC).`,
        );
      }
      throw new UserError(`${caller.app} is a key of an organization that isn’t here any more.`);
    }
    const key = this.byClient(caller.person, caller.client);
    if (!key?.live) throw new UserError(`This key of ${org.name} was deleted. Its Owners and Admins make keys in its Settings → AIs.`);
    this.markUsed(key);
    return {
      actor: { kind: 'agent', agent: key.label, connection: key.id, org: { id: org.id, name: org.name, email: this.orgEmail(org) } },
      mode: key.mode,
      ...(key.notebooks ? { notebooks: key.notebooks } : {}),
      app: key.label,
      key: true,
      org: org.id,
    };
  }

  /**
   * The email an organization's commits carry: its permanent ID and its address, at this Quillipi's
   * own address, where no mailbox is, so GitHub links them to no account, and two organizations are
   * never taken for one. Before that address is known, under `quillipi.invalid`, which never resolves.
   */
  private orgEmail(org: OrgRecord): string {
    const address = own(this.worker, 'PUBLIC_URL') ?? own(this.settings(), 'PUBLIC_URL');
    let host = 'quillipi.invalid';
    try {
      if (address) host = new URL(address).hostname || host;
    } catch {
      // A setting that isn't an address leaves the one that never resolves.
    }
    return `${org.id}+${org.slug}@${host}`;
  }

  /** An organization's own keys that can be used, the one used most recently first: for its Owners and Admins, in its Settings → AIs. */
  orgKeys(person: string, id: string): OrgKey[] {
    this.orgs.manage(person, id);
    return this.orgKeysOf(id);
  }

  /**
   * Makes one of an organization's own keys, for a bot that works for it: its Owners and Admins, from
   * the key's fingerprint (`secret`; the key itself never reaches the library). It is named by the
   * same rules as a person's key, among the organization's keys, may do what `mode` says, and uses the
   * organization's `notebooks`, by ID, or with null all of them, new ones too. At most 20 at once.
   * The audit log says who made it, and what it may do where.
   */
  makeOrgKey(person: string, id: string, made: { name: string; mode: AiMode; notebooks: readonly string[] | null }, secret: string): OrgKey {
    const org = this.orgs.manage(person, id);
    if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error('An access key is kept as its SHA-256, in hex.');
    if (!isAiMode(made.mode)) throw new UserError('Choose Read and write, Commits wait for review, or Read only.');
    if (this.orgKeysOf(id).length >= MAX_ACCESS_KEYS) throw new UserError(`${org.name} can have at most ${MAX_ACCESS_KEYS} keys. Delete one it no longer uses, then make this one.`);
    const owner = spaceKey({ kind: 'org', id });
    const label = this.nameFor(owner, made.name);
    const rooms = made.notebooks === null ? undefined : this.notebookList(made.notebooks, owner);
    const key = newId(this.takenIds());
    this.sql.transaction(() => {
      this.sql.exec(
        'INSERT INTO connections (id, person, client, app, label, via, made, secret, mode, notebooks, by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        key,
        owner,
        `${KEY_CLIENT}${key}`,
        label,
        label,
        'key',
        this.now(),
        secret,
        made.mode,
        rooms ? JSON.stringify(rooms) : null,
        person,
      );
      this.orgs.log(id, this.auditWho(person), { what: 'org key made', name: label, now: made.mode, ...(rooms ? { notebooks: this.titlesOf(rooms) } : {}) });
    });
    return this.orgKeysOf(id).find((each) => each.id === key)!;
  }

  /**
   * Changes one of an organization's own keys, for its Owners and Admins: its name, its mode, its
   * notebooks (null for all of the organization's, new ones too), or any of them. Each part that
   * changed goes into the audit log; the key is held to it from its next request.
   */
  changeOrgKey(person: string, id: string, keyId: string, change: { name?: string; mode?: AiMode; notebooks?: readonly string[] | null }): OrgKey {
    this.orgs.manage(person, id);
    const owner = spaceKey({ kind: 'org', id });
    const key = this.connection(owner, keyId);
    if (key?.via !== 'key' || !key.live) throw new UserError('That key was deleted.');
    if (change.mode !== undefined && !isAiMode(change.mode)) throw new UserError('Choose Read and write, Commits wait for review, or Read only.');
    // Everything is checked before anything is written, so a refused part changes nothing.
    const label = change.name === undefined ? key.label : this.nameFor(owner, change.name, keyId);
    const mode = change.mode ?? key.mode;
    const rooms = change.notebooks === undefined ? key.notebooks : change.notebooks === null ? undefined : this.notebookList(change.notebooks, owner);
    const who = this.auditWho(person);
    this.sql.transaction(() => {
      if (label !== key.label) {
        this.sql.exec('UPDATE connections SET label = ? WHERE id = ?', label, keyId);
        this.orgs.log(id, who, { what: 'org key renamed', name: label, was: key.label, now: label });
      }
      if (mode !== key.mode) {
        this.sql.exec('UPDATE connections SET mode = ? WHERE id = ?', mode, keyId);
        this.orgs.log(id, who, { what: 'org key mode', name: label, was: key.mode, now: mode });
      }
      if (!sameList(rooms, key.notebooks)) {
        this.sql.exec('UPDATE connections SET notebooks = ? WHERE id = ?', rooms ? JSON.stringify(rooms) : null, keyId);
        this.orgs.log(id, who, { what: 'org key notebooks', name: label, ...(rooms ? { notebooks: this.titlesOf(rooms) } : {}), ...(key.notebooks ? { wasNotebooks: this.titlesOf(key.notebooks) } : {}) });
      }
    });
    return this.orgKeysOf(id).find((each) => each.id === keyId)!;
  }

  /**
   * Deletes one of an organization's own keys, for its Owners and Admins: its fingerprint goes, so its
   * very next request is refused. Its connection stays, so its uncommitted work keeps its name.
   */
  deleteOrgKey(person: string, id: string, keyId: string): void {
    this.orgs.manage(person, id);
    const key = this.connection(spaceKey({ kind: 'org', id }), keyId);
    if (key?.via !== 'key' || !key.live) throw new UserError('That key is already deleted.');
    this.sql.transaction(() => {
      this.sql.exec('UPDATE connections SET secret = NULL WHERE id = ?', keyId);
      this.orgs.log(id, this.auditWho(person), { what: 'org key deleted', name: key.label });
    });
  }

  /** An organization's own keys that can be used, as its Settings list them: only its notebooks, and who made each, by their name now. */
  private orgKeysOf(id: string): OrgKey[] {
    const rooms = new Set(this.cardsIn({ kind: 'org', id }).map((card) => card.id));
    return this.connectionsOf(spaceKey({ kind: 'org', id }))
      .filter((key) => key.via === 'key' && key.live)
      .sort(byLastUse)
      .map((key) => ({
        id: key.id,
        name: key.label,
        mode: key.mode,
        // A notebook moved out of the organization leaves the list; one deleted, until it is restored.
        ...(key.notebooks ? { notebooks: key.notebooks.filter((room) => rooms.has(room)) } : {}),
        made: key.made,
        by: key.by ? this.aboutPerson(key.by) : { id: '', name: 'Someone' },
        ...(key.used !== undefined ? { used: key.used } : {}),
      }));
  }

  /** Notebooks' titles now, by their rooms, for the audit log, which keeps them as they were. */
  private titlesOf(rooms: readonly string[]): string[] {
    return rooms.map((room) => this.card(room)?.title ?? room);
  }

  // Inside the connections --------------------------------------------------------------------

  /**
   * The caller's connection, made the first time with a name no other of the person's connections
   * has. Making one forgets those unused for 100 days, but never a key that can still be used.
   */
  private connect({ person, client, app }: Caller, mode: AiMode = 'edit'): Connection {
    const found = this.byClient(person, client);
    if (found) return found;
    this.sql.exec('DELETE FROM connections WHERE COALESCE(used, made) < ? AND secret IS NULL', this.now() - CONNECTION_KEPT_MS);
    const labels = new Set(this.named(person).map((connection) => connection.label.toLowerCase()));
    let label = app;
    for (let n = 2; labels.has(label.toLowerCase()); n++) label = `${app} (${n})`;
    const connection: Connection = { id: newId(this.takenIds()), person, client, app, label, made: this.now(), mode };
    this.sql.exec(
      'INSERT INTO connections (id, person, client, app, label, made, mode) VALUES (?, ?, ?, ?, ?, ?, ?)',
      connection.id,
      person,
      client,
      app,
      label,
      connection.made,
      mode,
    );
    return connection;
  }

  /** Logs a change to what one person's AI may do, keeping their latest MAX_RIGHTS_KEPT (since 0.14.0; before, everyone's together, so one person's could push out another's). */
  private logRights(person: string, entry: Omit<RightsChange, 'id' | 'at'>): void {
    const at = this.now();
    this.sql.exec('INSERT INTO rights (at, entry, person) VALUES (?, ?, ?)', at, JSON.stringify({ at, ...entry }), person);
    this.sql.exec('DELETE FROM rights WHERE person = ? AND id NOT IN (SELECT id FROM rights WHERE person = ? ORDER BY id DESC LIMIT ?)', person, person, MAX_RIGHTS_KEPT);
    // Whoever did it with their sign-in, they hear of it (since 0.13.1; before, from the bell on their next visit).
    if (entry.what === 'connected' || entry.what === 'key made') this.tell([person], { what: entry.what === 'connected' ? 'ai connected' : 'key made', by: { kind: 'ai', name: entry.ai }, ...(entry.mode ? { mode: entry.mode } : {}) });
  }

  /** The notebooks the person chose, as IDs of notebooks here they can see, each once, in the library's order; at least one. */
  private notebookList(ids: readonly string[], person: string): string[] {
    if (!Array.isArray(ids)) throw new UserError('Send the notebooks as a list of IDs, or null for every notebook.');
    const levelOf = this.levelsOf(person);
    const cards = this.cards().filter((card) => levelOf(card) !== undefined);
    const unknown = ids.find((id) => !cards.some((card) => card.id === id));
    if (unknown !== undefined) throw new UserError(`No notebook "${String(unknown)}".`);
    const chosen = cards.filter((card) => ids.includes(card.id)).map((card) => card.id);
    if (!chosen.length) throw new UserError('Choose at least one notebook, or every notebook.');
    return chosen.sort();
  }

  /** A connection's notebooks that are still here: one deleted (since 0.10.3) leaves the list until it is restored. */
  private stillHere(ids: readonly string[]): string[] {
    return ids.filter((id) => this.card(id) !== undefined);
  }

  /**
   * A connection's name from what the person typed, tidied: never a person's name, so an AI's work is
   * never taken for theirs, and never another connection's, so credit stays plain.
   */
  private nameFor(person: string, name: string, except?: string): string {
    const label = aiName(name);
    if (!label) throw new UserError('Give it a name.');
    if (label.length > MAX_AI_NAME) throw new UserError(`A name can be at most ${MAX_AI_NAME} characters.`);
    if (isPersonName(label, this.peopleNames(person))) throw new UserError(`“${label}” is a person’s name. An AI goes by a name of its own, so its work is never taken for a person’s.`);
    const other = this.named(person).find((candidate) => candidate.id !== except && candidate.label.toLowerCase() === label.toLowerCase());
    if (other) throw new UserError(`Another AI is already called “${other.label}”.`);
    return label;
  }

  /** An access key's connection, for a call the door let in: one deleted since is refused, and none is ever made here. */
  private liveKey({ person, client }: Caller): Connection {
    const key = this.byClient(person, client);
    if (!key?.live) throw new UserError('This access key was deleted. Make a new one on the Agents page.');
    return key;
  }

  /** The person's connections whose names are taken: all but deleted keys, which no list shows. */
  private named(person: string): Connection[] {
    return this.connectionsOf(person).filter((connection) => connection.via !== 'key' || connection.live);
  }

  private markUsed(connection: Connection): void {
    if (connection.used === undefined || this.now() - connection.used >= USED_EVERY_MS) {
      this.sql.exec('UPDATE connections SET used = ? WHERE id = ?', this.now(), connection.id);
    }
  }

  private takenIds(): Set<string> {
    return new Set(this.sql.exec('SELECT id FROM connections').toArray().map((row) => String(row.id)));
  }

  private byClient(person: string, client: string): Connection | undefined {
    return this.sql
      .exec('SELECT * FROM connections WHERE person = ? AND client = ?', person, client)
      .toArray()
      .map(connectionOf)[0];
  }

  private connectionsOf(person: string): Connection[] {
    return this.sql.exec('SELECT * FROM connections WHERE person = ? ORDER BY made', person).toArray().map(connectionOf);
  }

  // The Inbox (since 0.13.1, inbox.ts and core's inbox.ts) ----------------------------------------

  /** A person's Inbox as every page of theirs has it: the newest letters, and how many of all they may read are new. */
  inbox(person: string): InboxNow {
    let unread = 0;
    for (const letter of this.letters.of(person, { unread: true })) if (this.asRead(person, letter)) unread += 1;
    return { ...this.lettersOf(person, {}, INBOX_NEWEST), unread };
  }

  /** A person's letters, newest first, for the Inbox's page: those before letter `before`, in one tab or all. */
  lettersOf(person: string, which: { before?: number; tab?: InboxTab } = {}, most = INBOX_MORE): { letters: Letter[]; older?: true } {
    const letters: Letter[] = [];
    for (const kept of this.letters.of(person, which)) {
      const letter = this.asRead(person, kept);
      if (!letter) continue;
      if (letters.length === most) return { letters, older: true };
      letters.push(letter);
    }
    return { letters };
  }

  /** What a person's pages hear of the invites that wait for them. */
  invitesNews(person: string): LibraryMessage {
    return { type: 'invites', ...(this.orgs.waitingFor(person).length ? {} : { none: true as const }) };
  }

  /** A person read one of their letters, or with none named marks them all read; their pages hear how it stands now, the one that asked too. */
  readLetters(person: string, id?: number): void {
    this.letters.read(person, id);
    this.hear('inbox', [person]);
  }

  /**
   * A letter as its reader may read it now, or undefined: one about an organization they are out of, or
   * a notebook they can't open, stays unseen while that is so, unless it tells them of that very loss.
   */
  private asRead(person: string, { org, notebook, ...letter }: KeptLetter): Letter | undefined {
    const loss = ABOUT_LOSS.has(letter.what);
    const role = org && this.orgs.role(person, org.id);
    if (org && !loss && !(FOR_RUNNERS.has(letter.what) ? runs(role) : role)) return undefined;
    const card = notebook && this.card(notebook.id);
    const opens = card !== undefined && this.canSee(person, card);
    if (notebook && !loss && !opens) return undefined;
    const now = role ? this.orgs.record(org!.id) : undefined;
    const waits = letter.until === undefined ? undefined : this.trash.get(notebook?.id ?? `org:${org!.id}`);
    return {
      ...letter,
      ...(org ? { org: now ? { id: now.id, name: now.name, slug: now.slug, colour: now.colour } : org } : {}),
      ...(notebook ? { notebook: opens ? { id: card.id, title: card.title, address: this.addressOf(card), ...(card.colour ? { colour: card.colour } : {}) } : notebook } : {}),
      ...(waits && this.mayRestore(person, waits) ? { restore: true as const } : {}),
    };
  }

  /**
   * Writes a letter to these people, each once, but never to `by`, whose doing it tells of. Their own
   * pages read their Inbox again too, since what they did may change what they may read of it, as after
   * deleting a notebook that some of their letters are about.
   */
  private tell(people: Iterable<string>, letter: LetterText, by?: string): void {
    const readers = [...new Set(people)].filter((person) => person !== by);
    this.letters.write(readers, { ...letter, ...(by === undefined ? {} : { by: this.letterWho(by) }) });
    this.hear('inbox', by === undefined ? readers : [...readers, by]);
  }

  /** Whose pages are to hear of their letters or invites, once the change under way is done and its transaction written. */
  private readonly toHear = { inbox: new Set<string>(), invites: new Set<string>() };

  private hear(type: 'inbox' | 'invites', people: Iterable<string>): void {
    const waiting = this.toHear[type];
    if (!waiting.size) {
      queueMicrotask(() => {
        const hearing = [...waiting];
        waiting.clear();
        this.options.onChange?.({ type, people: hearing });
      });
    }
    for (const person of people) waiting.add(person);
  }

  private letterWho(person: string): LetterWho {
    return { kind: 'person', id: person, name: this.person(person)?.name ?? 'Someone' };
  }

  /** A notebook, and the organization it is in, as a letter names them. */
  private letterAbout(card: NotebookCard): Pick<LetterText, 'org' | 'notebook'> {
    const org = this.orgOf(card);
    return { notebook: { id: card.id, title: card.title }, ...(org ? { org: { id: org.id, name: org.name } } : {}) };
  }

  /**
   * The letters an entry of an organization's audit log makes, as it is written: to its Owners and
   * Admins, who came and went; to someone, their new role, or that they were removed; to everyone in
   * it, that it was deleted or came back. And whose invites it changes.
   */
  private lettersAbout(id: string, { who, what, name, about, was, now }: NewEntry): void {
    const by = who.kind === 'person' ? who.id : undefined;
    const org = { id, name: this.orgs.record(id)?.name ?? name ?? '' };
    const roles = isRole(now) ? { role: { now, ...(isRole(was) ? { was } : {}) } } : undefined;
    const members = () => this.orgs.memberRecords(id);
    const runners = () => members().flatMap(({ person, role }) => (runs(role) ? [person] : []));
    const everyone = () => members().map(({ person }) => person);
    switch (what) {
      case 'joined':
        this.tell(runners(), { what: 'person joined', org, ...roles }, by);
        break;
      case 'left':
        this.tell(runners(), { what: 'person left', org }, by);
        break;
      case 'invite declined':
        this.tell(runners(), { what: 'invite declined', org }, by);
        break;
      case 'removed':
        if (!about) break;
        this.tell([about.id], { what: 'you were removed', org }, by);
        this.tell(runners(), { what: 'person removed', org, about: { kind: 'person', id: about.id, name: about.name } }, by);
        break;
      case 'role changed':
        if (about && roles) this.tell([about.id], { what: 'role changed', org, ...roles }, by);
        break;
      case 'org deleted':
        this.tell(everyone(), { what: 'org deleted', org, until: this.now() + DELETED_MS }, by);
        break;
      case 'org restored':
        this.tell(everyone(), { what: 'org restored', org }, by);
        break;
      case 'org key made':
        this.tell(runners(), { what: 'org key made', org, about: { kind: 'ai', name: name ?? '' }, ...(isAiMode(now) ? { mode: now } : {}) }, by);
        break;
      default:
    }
    const invited = what === 'joined' || what === 'invite declined' ? by : INVITE_ENTRIES.has(what) ? about?.id : undefined;
    if (invited !== undefined) this.hear('invites', [invited]);
  }

  /**
   * To each person whose level in a notebook changed: it was shared with them, or what they may do
   * there changed, or it is out of their reach. Of one that moved, only those who lost it have a letter:
   * to the others it is a new notebook in their organization.
   */
  private levelLetters(card: NotebookCard, before: ReadonlyMap<string, Level>, changes: readonly LevelChange[], by: string, movedFrom?: Space): void {
    const left = movedFrom?.kind === 'org' ? this.orgs.record(movedFrom.id) : undefined;
    const about = { ...this.letterAbout(card), ...(left ? { org: { id: left.id, name: left.name } } : {}) };
    for (const { person, level: now } of changes) {
      const was = before.get(person);
      if (!movedFrom) this.tell([person], { ...levelLetter(now, was), ...about }, by);
      else if (!now) this.tell([person], { what: 'notebook moved out', ...about }, by);
    }
  }

  /** An AI is let in to an organization's notebook: the first time, its Owners and Admins hear of it, but its own person. */
  private aiCameIn(org: OrgRecord, person: string, { actor, org: ownKey }: Access, mode: AiMode): void {
    const known = `${org.id} ${actor.connection}`;
    // Asked of the database once for each AI and organization while the library stays awake, since every call comes by here.
    if (ownKey !== undefined || this.knownAis.has(known)) return;
    this.knownAis.add(known);
    if (!this.letters.cameIn(org.id, actor.connection)) return;
    const runners = this.orgs.memberRecords(org.id).flatMap((member) => (runs(member.role) && member.person !== person ? [member.person] : []));
    const { name } = this.letterWho(person);
    this.tell(runners, { what: 'org ai', org: { id: org.id, name: org.name }, by: { kind: 'ai', name: actor.agent, id: person, of: name }, mode });
  }

  private readonly knownAis = new Set<string>();

  /** The first time this Quillipi keeps letters, the AIs at work in its organizations already are no news. */
  private startLetters(): void {
    if (this.sql.exec('SELECT value FROM settings WHERE key = ?', LETTERS_KEY).toArray().length) return;
    this.sql.transaction(() => {
      this.sql.exec('INSERT OR IGNORE INTO org_ais (org, connection) SELECT members.org, connections.id FROM connections JOIN members ON members.person = connections.person WHERE connections.used IS NOT NULL');
      this.sql.exec('INSERT INTO settings (key, value) VALUES (?, ?)', LETTERS_KEY, String(this.now()));
    });
  }

  // Visits ----------------------------------------------------------------------------------

  /** Records that a person opened Home now, and returns when they did before, for "Since your last visit". */
  visit(person: string): number | undefined {
    const before = this.sql.exec('SELECT at FROM visits WHERE person = ?', person).toArray()[0]?.at;
    this.sql.exec('INSERT INTO visits (person, at) VALUES (?, ?) ON CONFLICT (person) DO UPDATE SET at = excluded.at', person, this.now());
    return before === undefined ? undefined : Number(before);
  }

  // Inside ----------------------------------------------------------------------------------

  /**
   * The notebook tools use when a call names none: the person's own default (since 0.9.1; before,
   * one for the owner), when they may see it and, for an AI limited to some notebooks (`only`), use
   * it; else, limited, the first of its own by title (since 0.7.4); else the first the person can see
   * that was made (since 0.9.0). An organization's own key (since 0.11.2) has no person to choose a
   * default, so it always gets one of the latter two.
   */
  private defaultFor(person: string, only?: readonly string[], ai?: AiWho): string | undefined {
    const levelOf = this.levelsOf(person);
    // Never one whose organization keeps the AI out (since 0.11.0).
    const usable = (card: NotebookCard) => levelOf(card) !== undefined && (!only || only.includes(card.id)) && !(ai && this.aiOut(card, ai));
    const chosen = this.sql.exec('SELECT room FROM defaults WHERE person = ?', person).toArray()[0]?.room;
    const picked = chosen === undefined ? undefined : this.card(String(chosen));
    if (picked && usable(picked)) return picked.id;
    const cards = this.cards().filter(usable);
    if (only) return cards.sort((a, b) => Number(a.archived) - Number(b.archived) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))[0]?.id;
    return cards.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0]?.id;
  }

  /** A notebook by its room; with `person`, only one they can see, another person's answering as one that doesn't exist. */
  private need(id: string, person?: string): NotebookCard {
    const card = this.card(id);
    if (!card || (person !== undefined && !this.canSee(person, card))) throw new UserError(`No notebook "${id}".`);
    return card;
  }

  private save(card: NotebookCard): void {
    this.sql.exec('INSERT INTO cards (id, card) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET card = excluded.card', card.id, JSON.stringify(card));
  }

  /** Takes back a card whose room didn't start; Home may have seen it from the room's first report, and those who could are told. */
  private remove(id: string): void {
    const card = this.card(id);
    const lost = card ? [...this.levelsIn(card).keys()] : [];
    this.sql.exec('DELETE FROM cards WHERE id = ?', id);
    this.sql.exec('DELETE FROM grants WHERE room = ?', id);
    this.options.onChange?.({ type: 'removed', id, lost });
  }
}

function connectionOf(row: Record<string, unknown>): Connection {
  const via = row.via === 'web' || row.via === 'computer' || row.via === 'key' ? row.via : undefined;
  return {
    id: String(row.id),
    person: String(row.person),
    client: String(row.client),
    app: String(row.app),
    label: String(row.label),
    ...(via ? { via } : {}),
    made: Number(row.made),
    ...(row.used === null || row.used === undefined ? {} : { used: Number(row.used) }),
    ...(via === 'key' ? { live: row.secret !== null && row.secret !== undefined } : {}),
    // A connection made before 0.7.4, with no mode, may read and write, as it could then.
    mode: isAiMode(row.mode) ? row.mode : 'edit',
    ...(typeof row.notebooks === 'string' ? { notebooks: notebooksOf(row.notebooks) } : {}),
    ...(row.out === null || row.out === undefined ? {} : { out: Number(row.out) }),
    ...(row.by === null || row.by === undefined ? {} : { by: String(row.by) }),
  };
}

/**
 * The organization whose own key this is, by its permanent ID, when `person` names one (`org:<id>`,
 * since 0.11.2): the one kind of caller that isn't a person. A person is a GitHub number, never this.
 */
export function keyOrg(person: string): string | undefined {
  const space = spaceFromKey(person);
  return space?.kind === 'org' ? space.id : undefined;
}

/** A connection's notebooks as kept, a JSON list of IDs. Anything else would be a bug, and gives no notebook rather than every one. */
function notebooksOf(text: string): string[] {
  try {
    const list: unknown = JSON.parse(text);
    return Array.isArray(list) && list.every((id) => typeof id === 'string') ? (list as string[]) : [];
  } catch {
    return [];
  }
}

function keyMark(connection: Connection): { key?: true } {
  return connection.via === 'key' ? { key: true } : {};
}

function sameList(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (!a || !b) return a === b;
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

function lastUse(connection: Connection): number {
  return connection.used ?? connection.made;
}

/** The one used most recently first, then by name. */
function byLastUse(a: Connection, b: Connection): number {
  return lastUse(b) - lastUse(a) || a.label.localeCompare(b.label);
}

/** A client ID an app registered with (dynamic registration): not a published identity, which is an https address, nor an access key's. */
function registered(client: string): boolean {
  return !/^https:\/\//i.test(client) && !client.startsWith(KEY_CLIENT);
}


/** Whether a session that began at `issued` is over: its person signed out everywhere since, at `signedOut`. */
function endedBy(signedOut: unknown, issued: number): boolean {
  return signedOut !== null && signedOut !== undefined && issued <= Number(signedOut);
}

/**
 * Tells a room that someone's access changed, and again if it didn't answer (since 0.14.0), as when it
 * was just starting anew: a page of theirs would else keep what they no longer have until it closes.
 */
async function reach(room: string, tell: () => Promise<unknown>): Promise<void> {
  try {
    await tell().catch(tell);
  } catch (error) {
    console.error(`Could not tell ${room} that someone’s access changed:`, error);
  }
}

/** A name for an AI as people read it: on one line, with its spaces tidied. */
export function aiName(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whether a name is one of `people`'s, as their GitHub account or profile names them, ignoring case. */
export function isPersonName(name: string, people: readonly (string | undefined)[]): boolean {
  const wanted = name.trim().toLowerCase();
  return people.some((person) => person !== undefined && person.trim() !== '' && person.trim().toLowerCase() === wanted);
}

/** Whether someone with this role runs an organization: its Owners and Admins. */
function runs(role: OrgRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

/** The entries of an organization's audit log that are about someone's invite to it. */
const INVITE_ENTRIES: ReadonlySet<AuditEntry['what']> = new Set(['person invited', 'guest invited', 'invite cancelled', 'notebook unshared']);

/** A person on a card's who-is-here: their GitHub number and username where known, and their name, kept short; never more (since 0.12.0). */
function herePerson(person: NotebookHere['people'][number]): NotebookHere['people'][number] {
  const name = String(person.name ?? '').slice(0, MAX_PERSON_NAME) || 'Someone';
  return { ...(typeof person.id === 'string' && person.id ? { id: person.id } : {}), name, ...(typeof person.login === 'string' && person.login ? { login: person.login } : {}) };
}
