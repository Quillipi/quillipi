/**
 * What the Quillipi program and the editor send each other. Both sides import these types,
 * so a change here is checked in both places.
 */
import type { Level, MembersGet } from './access.js';
import type { AiHere } from './ai-here.js';
import type { NotebookAiRule } from './ai-rules.js';
import type { Block } from './blocks.js';
import type { DeletedItem } from './deleting.js';
import type { Change } from './diff.js';
import type { TreeItem } from './layout.js';
import type { LiveServerMessage, NotebookHere } from './live.js';
import type { ReviewRule, SentBack, WaitingBrief, WaitingCommit } from './review.js';
import type { InboxNow } from './inbox.js';
import type { Org, Space, WaitingInvite } from './spaces.js';

export type Author = 'person' | 'agent';

/**
 * A person, as commits name them: a Git author's name and email. Where Quillipi knows people by their
 * GitHub account (the cloud, since 0.8.0), also that account's number, which stays the same when the
 * account is renamed, and its username. A laptop's one person is known only by the folder's Git
 * settings, so there is no number.
 */
export interface Person {
  name: string;
  email: string;
  id?: string;
  login?: string;
}

/**
 * A person at work (since 0.8.0, before which there was only "the person"): who, as the host knows
 * them. With nobody named it is the notebook's own person: on a laptop its one person, and in the
 * cloud the Quillipi's owner.
 */
export interface PersonActor {
  kind: 'person';
  person?: Person;
}

/**
 * An AI app at work: the name its work is credited by, and the connection it works through. In the
 * cloud a connection is one app's sign-in, kept in the library (apps/cloud/src/library.ts); on the
 * laptop an app is known by the name it gives, so there its connection is that name.
 *
 * A visit is one chat of that app (since 0.6.1): a short ID such as `v7k2`, which map hands out and
 * the AI passes back with every call, so two chats of one app are told apart. Without one, the call
 * is the connection's shared visit, `v0`, as every call was before.
 *
 * An AI works for a person (since 0.8.0): `person`, the one whose sign-in or access key it is. Without
 * one, as on the laptop, it works for the notebook's own person.
 *
 * Or for an organization (since 0.11.2, step T4b of Design: Teams): `org`, for a key its Owners and
 * Admins made for a bot, such as n8n or CI. It then has no person: its work is the organization's,
 * and so are its commits.
 */
export interface AgentActor {
  kind: 'agent';
  agent: string;
  connection: string;
  visit?: string;
  person?: Person;
  org?: AiOrg;
}

/** An organization an AI works for (since 0.11.2): its permanent ID, its name, and the email its commits carry. */
export interface AiOrg {
  id: string;
  name: string;
  email: string;
}

export type Actor = PersonActor | AgentActor;

/** An AI by its actor, or by its name alone: an app whose name is its connection, as on the laptop. */
export type AgentRef = string | AgentActor;

export function agentActor(agent: AgentRef): AgentActor {
  return typeof agent === 'string' ? { kind: 'agent', agent, connection: agent } : agent;
}

/**
 * Someone who changed a block since the last commit: a person, or an AI by the name its work is
 * credited by. A person known by their GitHub account has its number as `id` (since 0.8.0), so two
 * people with one name are still two.
 */
export interface Maker {
  kind: Author;
  name: string;
  id?: string;
  /**
   * For an AI: the person it works for, where known (since 0.11.0). In a notebook's info its `name`
   * is as the person looking reads it: their own AI's alone, anyone else's with its person's name,
   * such as "Codex (Ravi Rao)", so two people's AIs of one name are never one.
   */
  of?: AiPerson;
}

/**
 * The person an AI works for, by their GitHub number and their name (since 0.11.0); or the
 * organization an organization key works for (since 0.11.2), with `org:` and its permanent ID as
 * `id`, which no GitHub number can be, so nobody takes its AI for their own.
 */
export interface AiPerson {
  id: string;
  name: string;
}

/** The `id` of AiPerson for an organization, `org:<id>` (since 0.11.2). */
export function orgWhose(org: string): string {
  return `org:${org}`;
}

/**
 * An AI by the name its work is credited by, with the person it works for (since 0.11.0), where a
 * name is sent to everyone alike, as on Home's cards: the app names it for the person looking
 * (aiCalled in apps/web/src/makers.ts).
 */
export interface AiName {
  name: string;
  of?: AiPerson;
}

/** The pending change that stands for the notebook's arrangement: its folders, their names, and the order. */
export const LAYOUT_CHANGE = { section: '', key: 'layout' } as const;

/** The pending change that stands for the notebook's AI instructions, its AGENTS.md. Only people make it, never an AI. */
export const INSTRUCTIONS_CHANGE = { section: '', key: 'instructions' } as const;

/**
 * An AI that changed something this recently may still be at work on it, so the change starts
 * unticked for the person's commit: half-done work isn't committed by accident (since 0.6.2).
 */
export const WORKING_MS = 2 * 60_000;

export interface PendingChange {
  /** A section's ID, or "" for the arrangement (LAYOUT_CHANGE) and the AI instructions (INSTRUCTIONS_CHANGE). */
  section: string;
  /** A block ID, `removed:<id>` for a removed block, `layout` for the arrangement, or `instructions`. */
  key: string;
  change: Change | 'removed';
  /** Who made it since the last commit, oldest first: the last one changed it last. */
  makers: Maker[];
  /** Whether the person, an AI or both made it: the kinds among its makers, also read by apps from before 0.6.0. */
  by: Author[];
  /** Whether the person's next commit takes it: not left out by them, not in a commit that waits for review, and not still being worked on by an AI. */
  included: boolean;
  /** Its block is in a commit that waits for review, and goes in, or comes back, with that commit's answer. */
  held: boolean;
  /** For a held one (since 0.13.0): the waiting commit, by its ID (review.ts), and whether its block changed again since that was asked, which it doesn't hold. */
  waits?: string;
  newer?: true;
  /**
   * An AI changed it last, less than 2 minutes ago, so it may still be at work on it: how many more
   * milliseconds that lasts. Until then it starts unticked for the person's commit (since 0.6.2).
   */
  working?: number;
  /**
   * The AI chat that changed it last hasn't called for 30 minutes or more: for how many
   * milliseconds, so the app can say "chat idle" in place of "still working here" (since 0.7.3).
   */
  idle?: number;
  /**
   * Made only by other people and their AIs, none of it by the person it is for (since 0.10.0):
   * someone who can't review the notebook can't tick it, since committing other people's work needs
   * Can review (Design: Teams, T3a).
   */
  others?: true;
  /**
   * It was in a commit that was sent back, and hasn't been asked for again (since 0.13.1): for whoever
   * refused it, and for those whose commits never wait, it starts unticked until it is.
   */
  sentBack?: true;
}

/**
 * A block held for AIs after an edit war (since 0.7.3): two AIs kept putting it back to what it
 * was before the other's change, so no AI may change it until `until`. The person still can.
 */
export interface Hold {
  section: string;
  block: string;
  /** Until when, in milliseconds since 1970. */
  until: number;
  /** The two AIs that kept undoing each other, by name: the same name twice for two chats of one app. */
  ais: [string, string];
}

/**
 * What undoing one AI's uncommitted changes does to one block (since 0.7.3), or to the folders
 * and order (`block` ""), for the History panel's card and its answer.
 *
 * - `back`: only this AI changed it, so it goes back to how it was committed. `change` says how
 *   it had changed it: an edited block goes back, an added one goes (`section`: the whole section
 *   it made), a deleted one comes back, a moved one goes back to its place.
 * - `own`: others changed it too, so only this AI's own words come out (`others`, and `after`
 *   when one of them changed it after this AI).
 * - `restored`: a block someone else wrote, not committed yet, which this AI deleted: it comes back.
 * - `left`: it stays as it is, and `why` says why.
 */
export interface UndoLine {
  section: string;
  block: string;
  how: 'back' | 'own' | 'restored' | 'left';
  change?: 'edited' | 'added' | 'deleted' | 'moved' | 'section';
  /** Its first words, for people; for the folders and order, nothing. */
  words: string;
  /** Who else changed it, by name; the person by theirs. */
  others?: string[];
  /** One of the others changed it after this AI. */
  after?: boolean;
  /**
   * For `left`: others changed the same words (`same-words`); this AI made the block and others wrote
   * in it after (`made-by-it`); someone else deleted it after (`deleted-by-other`); this AI only moved
   * it (`moved`); the version from before its change is no longer kept (`not-kept`); or, for the
   * folders and order, others changed them too (`others`).
   */
  why?: 'same-words' | 'made-by-it' | 'deleted-by-other' | 'moved' | 'not-kept' | 'others';
}

/** Undoing one AI's uncommitted changes: what it does, or did, block by block. */
export interface UndoPlan {
  /** The AI, by name. */
  name: string;
  lines: UndoLine[];
}

export interface CommitSummary {
  oid: string;
  /** Position in history, starting at 1. */
  number: number;
  message: string;
  author: string;
  /** Set when an agent made the change, such as "Claude via Claude Desktop". */
  agent?: string;
  /** Other AIs whose changes the commit holds, credited by name, the first to change first (since 0.6.2). */
  coAgents?: string[];
  /** Other people whose work the commit holds, their own or their AIs', by name, from its Co-authored-by lines (since 0.8.0). */
  coAuthors?: string[];
  /** Who approved it, by name, when it waited for review, from its Reviewed-by line (since 0.13.0). */
  reviewedBy?: string;
  at: number;
}

export interface Activity {
  at: number;
  agent: string;
  text: string;
}

/** Remote access, when Quillipi was started with a public address. See apps/inklog/src/remote.ts. */
export interface RemoteStatus {
  /** The address to add as a connector in Claude. */
  url: string;
  /** An app waiting for the person to type this code on the approval page. */
  pending?: { app: string; code: string; expiresAt: number };
  /** Apps that were approved and can use the notebook. */
  connections: { id: string; app: string; since: number; lastUsed: number }[];
}

export interface RepoInfo {
  name: string;
  /** The notebook's line about what it is for, and its colour, from inklog.json. */
  about?: string;
  colour?: string;
  /**
   * Who this info is for (since 0.8.0; before, the person commits were made as): each person gets the
   * notebook as they see it, their own ticks in `pending` and their own kept versions in `conflicts`.
   */
  person: Person;
  /** Every section in tree order, with the folder it is in ("" for the top) and how deep that is. */
  sections: { id: string; title: string; folder: string; depth: number }[];
  /** The folders and sections, as inklog.json keeps them (layout.ts). */
  tree: TreeItem[];
  /** Newest first. */
  commits: CommitSummary[];
  pending: PendingChange[];
  /** The commits that wait for review, oldest first, each as this person sees it (since 0.13.0, review.ts). Missing from a room that hasn't updated yet. */
  waiting?: WaitingCommit[];
  /** Commits of theirs, or their AIs', that were sent back, until they have seen to them, newest last (since 0.13.0). */
  sentBack?: SentBack[];
  /** Always empty since 0.13.0, when `waiting` took its place: a page opened before that update still reads it. */
  held: never[];
  activity: Activity[];
  /** Agents that used the tools in the last 15 minutes. Read by apps from before 0.12.1, which show `ais`. */
  agents: string[];
  /** The AI chats at work here now, and where, in the order they came (since 0.12.1, ai-here.ts). */
  ais?: AiHere[];
  /** Versions kept for the person, newest last (since 0.7.1). */
  conflicts?: Conflict[];
  /** Blocks held for AIs after an edit war, until a time not yet past when the info was made (since 0.7.3). */
  holds?: Hold[];
  remote?: RemoteStatus;
  /** How the notebook's backup to GitHub stands, where it has one (the cloud). */
  backup?: BackupState;
  /**
   * What this person may do here (since 0.10.0), as the cloud's room was told for them: the app shows
   * only what they may use. Missing on a laptop, where its one person may do everything.
   */
  level?: Level;
  /**
   * Whose commits need review here, as the call that asked for this info was told (since 0.13.0). Only
   * the answer to a page's own call has it, so its first look offers the right thing before the
   * library's cards are in, which keep the rule live from then on. Missing when nobody's do.
   */
  review?: ReviewRule;
  /**
   * For someone who can't review (since 0.10.0): the AIs with uncommitted changes here that work
   * only for them, by name, whose changes they may undo. Missing for anyone who can review, who may
   * undo any AI's.
   */
  yourAis?: string[];
}

/** A section a commit touched: how many blocks it added, edited, moved and removed there. */
export interface CommitSection {
  id: string;
  title: string;
  /** Its folder's path after the commit (before it, for a deleted section); "" for the top. */
  folder: string;
  added: number;
  edited: number;
  moved: number;
  removed: number;
  /** Set when the commit made the section, deleted it, or moved it to another folder. */
  what?: 'made' | 'deleted' | 'moved';
}

/** What one commit changed, for the History panel. A commit never changes, so this is worked out once. */
export interface CommitDetails {
  oid: string;
  sections: CommitSection[];
  /** It changed the folders, their names or the order. */
  layout: boolean;
  /** It changed the notebook's AI instructions. */
  instructions: boolean;
  /** It renamed the notebook, or changed its line or colour. */
  details: boolean;
}

/** The notebook's overview: the last commit that changed each section, by section ID. */
export interface NotebookOverview {
  last: Record<string, CommitSummary>;
}

export interface SectionData {
  /** Names this state of the section's text. Opaque: only equality matters (see engine.ts). */
  version: string;
  blocks: Block[];
  /** The section as of the last commit. */
  head: Block[];
}

export interface SaveMessage {
  type: 'save';
  request: number;
  section: string;
  /** The version the editor's blocks are based on. */
  base: string;
  blocks: Block[];
  /**
   * Blocks whose edit started from an older version than `base` has (since 0.7.1): that version,
   * as the editor last had it from Quillipi. The editor kept the person's words in them over a
   * change from elsewhere it couldn't merge (after-save.ts), so Quillipi merges them against this
   * version, and keeps the other change for the person instead of losing it.
   */
  from?: Block[];
}

/**
 * The person is typing in these blocks now (since 0.7.1). The editor says so at most every
 * TYPING_SIGNAL_MS while they type, and AIs leave those blocks alone until a few seconds after.
 */
export interface TypingMessage {
  type: 'typing';
  section: string;
  blocks: string[];
}

/** How often, at most, the editor says which blocks the person is typing in. */
export const TYPING_SIGNAL_MS = 2000;

/**
 * A version kept for a person (since 0.7.1). When their edit and someone else's met in one block
 * and couldn't both stay, the saving person's words stay in the page, since they are looking at them,
 * and the other version is kept until it is used, merged or dismissed, or for 30 days. An AI's
 * version is kept for the person whose save replaced it; a person's, for that person (since 0.8.0:
 * another person's later save replaced their words, so they choose what to do with them).
 */
export interface Conflict {
  id: string;
  section: string;
  /** The block it is about. */
  block: string;
  /** Where its mark goes when the block isn't in the page: after this block, or at the top for null. */
  after?: string | null;
  /**
   * What happened. `replaced`: the person's edit replaced the other's change to the same words.
   * `kept`: the person was editing a block the other deleted, so it stayed. `deleted`: the person
   * deleted a block the other had changed.
   */
  how: 'replaced' | 'kept' | 'deleted';
  /**
   * Whose version is kept: an AI by name, or a person, from another window of theirs or (since 0.8.0)
   * the person whose words another person's later save replaced, for whom it is then kept.
   */
  by: Maker;
  /** Whose save stayed (since 0.8.0): the person whose save met this version; missing in versions kept before. */
  savedBy?: Maker;
  at: number;
}

/**
 * Whose save met the person's words, when it was another person's (since 0.12.0): their name. A
 * person's version kept for them is always their own; the one who saved is themselves in another
 * window, or, since 0.8.0, someone else, whom the card then names. Versions kept before 0.8.0 don't
 * say, and were always two windows of one person.
 */
export function otherSaver(conflict: Conflict): string | undefined {
  const { by, savedBy } = conflict;
  if (by.kind !== 'person' || savedBy?.kind !== 'person') return undefined;
  const same = by.id || savedBy.id ? by.id === savedBy.id : by.name === savedBy.name;
  return same ? undefined : savedBy.name;
}

/** A kept version in full, for its card. */
export interface ConflictDetails extends Conflict {
  /** The other version, kept; none when they deleted the block. */
  theirs?: Block;
  /** The version both edits started from, for Merge. */
  base: Block;
}

/** The engine's answer to a save. after-save.ts says what the editor does with it. */
export interface SaveReply {
  /** The section's version now: the base for the editor's next save. */
  version: string;
  /** The section's text, when it differs from what the editor sent. */
  blocks?: Block[];
  /**
   * The engine didn't know the save's base version (it restarted since, or the version is too old),
   * so it changed nothing and sent its current text instead.
   */
  stale?: true;
}

export type ServerMessage =
  | ({ type: 'saved'; request: number; section: string } & SaveReply)
  /** A save that failed; `denied` when the person may no longer write here (since 0.10.0), so the editor stops trying and keeps the words on the device. */
  | { type: 'error'; request: number; error: string; denied?: true }
  | { type: 'section'; section: string; version: string; blocks: Block[]; actor: Actor }
  | { type: 'repo'; info: RepoInfo }
  /** Who is where, their cursors and their live words, passed on by the room and never stored (since 0.12.0, live.ts). */
  | LiveServerMessage;

// ---------------------------------------------------------------------------
// The library: the cloud's list of notebooks, one card each (step 3.3)

/** How a notebook's backup to its GitHub repo stands, in words a person can read. */
export interface BackupState {
  state: 'off' | 'making' | 'importing' | 'pushing' | 'backed-up' | 'retrying' | 'stopped';
  /** One plain sentence, such as "Backed up to octo-notebooks/gym-rollup." or why it stopped. */
  text: string;
  /** The newest commit GitHub has confirmed, so the history can show which commits are safe. */
  pushed?: string;
  /** When GitHub last confirmed a commit, in milliseconds since 1970. */
  at?: number;
}

/** A section with uncommitted changes, or with changes held for the person's review, for Home's tables. */
export interface SectionMark {
  id: string;
  title: string;
  folder: string;
  /** How many changes. */
  count: number;
  /** Whether an agent made any of them. */
  agent: boolean;
  /** The AIs that made them, by name, and whether the person did too; reports from before 0.6.0 have neither. */
  agents?: string[];
  person?: boolean;
  /** The same AIs with the person each works for (since 0.11.0), so Home names someone else's with theirs. */
  ais?: AiName[];
}

/** A section someone edited lately, for Home's "Pick up where you left off". */
export interface RecentEdit {
  id: string;
  title: string;
  /** Its folder's path, "" for the top. */
  folder: string;
  /** Who edited it: the owner's name, or an agent such as "Claude via claude.ai". */
  by: string;
  agent: boolean;
  at: number;
  /** For an AI's edit, the person it works for (since 0.11.0). */
  of?: AiPerson;
  /** The section has changes in a commit that waits for review (since 0.13.1). */
  waits?: true;
}

/**
 * What a notebook's room tells the library about itself after a change, so Home can draw every
 * notebook from one request without waking them.
 */
export interface NotebookSummary {
  title: string;
  about?: string;
  colour?: string;
  sections: number;
  folders: number;
  commits: number;
  /** The latest commit. */
  last?: { number: number; message: string; agent?: string; at: number };
  /** Uncommitted changes, those an agent made, and the commits that wait for review (before 0.13.0, the sections with one). */
  uncommitted: number;
  agentUncommitted: number;
  held: number;
  /** The commits that wait for review, oldest first, at most 20, so Home can say which wait for whom (since 0.13.0). */
  waiting?: WaitingBrief[];
  /** Versions kept for the person, when their edit and another's met in one block (since 0.7.1). */
  kept?: number;
  /** Blocks held for AIs after an edit war, with their section's title, while the hold lasts (since 0.7.3); since 0.11.0 with whom each AI works for. */
  holds?: { section: string; title: string; ais: string[]; until: number; of?: (AiPerson | null)[] }[];
  /** The four sections edited most recently, newest first. */
  recent: RecentEdit[];
  /** Recent commits made by agents, newest first, for "since your last visit"; since 0.11.0 with their Git author, the person the AI works for. */
  agentCommits: { number: number; agent: string; message: string; at: number; author?: string }[];
  /** The sections with uncommitted changes, at most 20; those with changes held for review were beside them until 0.13.0, when `waiting` took their place. */
  pendingSections?: SectionMark[];
  /** The agent that used the notebook's tools last, and when. */
  /** The last AI at work here, and whom it works for (`of`, since 0.11.0), so Home names someone else's with its person. */
  lastAgent?: { agent: string; at: number; of?: AiPerson };
  backup: BackupState;
}

/** A notebook in the library. Its ID is permanent: its address, its room's name and its repo's name. */
export interface NotebookCard {
  id: string;
  title: string;
  about?: string;
  colour: string;
  /** Who made or added it: the owner's name, or an agent such as "Claude via claude.ai". */
  createdBy: string;
  /**
   * Whether an AI made or added it, from a chat. Cards from before 0.5.0 don't say; for them,
   * `createdBy` is the owner's name when the owner did (madeByAgent in apps/web/src/news.ts).
   */
  byAgent?: boolean;
  createdAt: number;
  /** Made here, or added from a repo already on GitHub. */
  from: 'new' | 'github';
  archived: boolean;
  /** The room's latest report; missing until the room has reported once. */
  summary?: NotebookSummary;
  updatedAt: number;
  /**
   * Where it lives (since 0.9.0, spaces.ts): its person's own notebooks or an organization's. Cards
   * from before are the owner's own, which the library writes into them when it opens.
   */
  space?: Space;
  /** Its name in its space, unique there; missing for a card from before 0.9.0, named by its ID (its room). */
  name?: string;
  /** How the app and AIs reach it, `inklog` or `acme/roadmap`: added by the library each time it sends a card, never kept. */
  address?: string;
  /**
   * For an organization's notebook (since 0.10.0): what everyone in the organization gets there,
   * unless given more; Can edit for a card from before, as it was then.
   */
  members?: MembersGet;
  /** Who made it, or moved it into its organization, by GitHub number (since 0.10.0): Share says so. */
  maker?: string;
  /** What the person it is sent to may do with it, added each time, never kept (since 0.10.0). */
  access?: CardAccess;
  /**
   * Its own rule for AIs (since 0.11.0, ai-rules.ts): every AI commit here waits for review, or AIs
   * only read it. Missing: AIs follow its organization's rule, or in a person's own notebook their
   * own modes.
   */
  ai?: NotebookAiRule;
  /**
   * Whose commits need review here (since 0.13.0, review.ts), in an organization's notebook. Missing:
   * nobody's, as in every notebook from before.
   */
  review?: ReviewRule;
  /**
   * Who has it open now, as its room last said (since 0.12.0, live.ts): people, not where they are,
   * and only until `until`, so a room that stopped without saying goodbye leaves no faces behind.
   */
  here?: NotebookHere;
}

/** What one person may do with a notebook, on its card as the library sends it to them (since 0.10.0). */
export interface CardAccess {
  level: Level;
  /** How many people have a level of their own there, for Share's button. */
  people: number;
}

// ---------------------------------------------------------------------------
// The app in the cloud (step 3.4a)

/** Who is signed in to the app, and where the notebooks' repos are. */
export interface Me {
  login: string;
  name: string;
  /** Their GitHub account's number (since 0.9.0), by which Quillipi knows them. */
  id?: string;
  /** The GitHub organization that holds the notebooks' repos. */
  github: string;
  /**
   * Whether they own this Quillipi (since 0.9.1): its settings, its updates, its Workers KV and
   * adding notebooks from GitHub are theirs. Missing from a Quillipi before 0.9.1, where only the
   * owner could sign in.
   */
  owner?: boolean;
  /** The owner's name, for the people they invited ("Karan Bhutak's Quillipi"). */
  ownerName?: string;
  /**
   * They are only a Guest here (since 0.10.2): in an organization only as a Guest, and not the owner.
   * A Guest makes no notebooks of their own, so opening Quillipi takes them to what is shared with them.
   */
  guest?: boolean;
}

/** Everything Home draws, in one request. */
export interface HomeData {
  me: Me;
  cards: NotebookCard[];
  /** When the person last opened Home before now; missing on the first visit. */
  lastVisit?: number;
  /** The notebook tools use when they name none. */
  default?: string;
  /** Whether an AI app has connected to this Quillipi at least once, for Home's Get started card. */
  aiConnected: boolean;
  /** The AI that connected first, by the name it was credited with then; missing when that was before 0.6.4. */
  firstAi?: string;
  /** A copy's weekly update check, for Get started's Turn on updates; missing where there is no copy's repository to add it to. */
  updates?: Updates;
  /** The organizations the person is in (since 0.9.0); `cards` holds their notebooks too, each with its space. */
  orgs?: Org[];
  /** Invites waiting for this person, to organizations they aren't in yet (since 0.9.1). */
  invites?: WaitingInvite[];
  /** Their Inbox's newest letters (since 0.13.1, inbox.ts). */
  inbox: InboxNow;
  /** How many of this person's AI apps and access keys can use the notebooks now, for an organization's Connect your AI card (since 0.9.1). */
  ais?: number;
  /** What this person may restore from Recently deleted, in every space, the newest first (since 0.10.3). */
  deleted?: DeletedItem[];
}

/** A copy's update check: its GitHub repository, and whether its last build found the workflow there. */
export interface Updates {
  /** "owner/name". */
  repository: string;
  on: boolean;
}

/** An AI app connected to Quillipi's door, for the Agents page: one connection, an app's sign-in (library.ts). */
export interface AgentConnection {
  /** The connection's permanent ID. */
  id: string;
  /** How its work is credited, such as "ChatGPT" or "Claude Code (2)"; the owner can rename it. */
  app: string;
  /** The app's own name, when the owner gave the connection another. */
  original?: string;
  /** Where it signs in from: a website, or an app on a computer. Unknown until it signs in from 0.6.0 on. */
  via?: 'web' | 'computer';
  /** When it first connected, and when it last used the notebooks, in milliseconds since 1970. */
  since: number;
  used?: number;
  /** Whether it can use the notebooks now: not once it is disconnected or its sign-in has lapsed. */
  signedIn: boolean;
  /** What it may do (since 0.7.4). */
  mode: AiMode;
  /** The notebooks it may use, by ID; missing for every notebook, new ones too (since 0.7.4). */
  notebooks?: string[];
}

/**
 * An access key (0.6.3), for the Agents page: a connection for a script or an agent that can't sign
 * in, such as n8n or an agent on an AI's API, which sends the key in a header. The key itself is
 * shown once, when it is made, and never kept; only its fingerprint is.
 */
export interface AccessKey {
  /** Its connection's permanent ID. */
  id: string;
  /** The name its work is credited by, which the owner gave it and can change. */
  name: string;
  /** What it may do: with Read only it sees only the tools that read (a mode since 0.7.4; before, only read or edit). */
  mode: AiMode;
  /** The notebooks it may use, by ID; missing for every notebook, new ones too (since 0.7.4). */
  notebooks?: string[];
  /** When it was made, and when it was last used, in milliseconds since 1970. */
  made: number;
  used?: number;
}

/** Access keys one person may have at once, and since 0.11.2 one organization; deleting one makes room. */
export const MAX_ACCESS_KEYS = 20;

/**
 * An organization's own access key (since 0.11.2, step T4b of Design: Teams), for a bot that works
 * for the organization rather than for a person, such as n8n or CI. Its Owners and Admins make,
 * change and delete it, in its Settings → AIs; it works on when whoever made it leaves, and its work
 * goes as "n8n (Acme)". Like any key it is shown once, and only its fingerprint is kept.
 */
export interface OrgKey {
  id: string;
  name: string;
  mode: AiMode;
  /** The organization's notebooks it may use, by ID; missing for all of them, new ones too. */
  notebooks?: string[];
  made: number;
  /** Who made it, by GitHub number, with their name as it is now. */
  by: { id: string; name: string; login?: string };
  used?: number;
}

/** What an organization key may do, as its dialog names each mode: with no person of its own, its commits wait for anyone who can review them. */
export const ORG_KEY_MODE_WORDS: Record<AiMode, { name: string; text: string }> = {
  edit: { name: 'Read and write', text: 'Reads, edits and commits.' },
  review: { name: 'Commits wait for review', text: 'Edits; every commit waits in History for someone who can review it.' },
  read: { name: 'Read only', text: 'Only reads. Can’t edit or commit.' },
};

/** The Agents page's data: the AI apps' connections, and the access keys. */
export interface AgentsData {
  connections: AgentConnection[];
  keys: AccessKey[];
  /** The latest changes to what AIs may do, newest first (since 0.7.4). */
  rights: RightsChange[];
  /** This Quillipi's Workers KV operations today, UTC (since 0.7.4): for its owner only (since 0.9.1), whose Cloudflare plan it is. */
  kv?: KvUsage;
}

// ---------------------------------------------------------------------------
// What each AI may do (0.7.4)

/**
 * What a connection, an AI app's sign-in or an access key, may do: `edit` reads, edits and commits
 * (Read and write); `review` edits, and every commit it makes waits for the person's review
 * (Commits wait for you); `read` only reads (Read only). Only people choose, on the consent page
 * when an app first connects and on the Agents page; no AI tool can change any.
 */
export type AiMode = 'edit' | 'review' | 'read';

export const AI_MODES: readonly AiMode[] = ['edit', 'review', 'read'];

export function isAiMode(value: unknown): value is AiMode {
  return value === 'edit' || value === 'review' || value === 'read';
}

/** Each mode as the app and the consent page name it, and what it lets an AI do. */
export const MODE_WORDS: Record<AiMode, { name: string; text: string }> = {
  edit: { name: 'Read and write', text: 'Reads, edits and commits.' },
  review: { name: 'Commits wait for you', text: 'Edits; every commit waits for your review in History.' },
  read: { name: 'Read only', text: 'Only reads. Can’t edit or commit.' },
};

/** At most this many changes to what AIs may do are kept, the oldest going first. */
export const MAX_RIGHTS_KEPT = 200;

/** One change to what an AI may do, as the library logs it: who changed is always the owner, here or on the consent page. */
export interface RightsChange {
  id: number;
  at: number;
  /** The connection's ID, and its name when it changed. */
  connection: string;
  ai: string;
  /** An access key's, rather than an app's. */
  key?: boolean;
  /**
   * `connected`: an app connected for the first time, or again after it was disconnected (`again`);
   * `mode` and `notebooks`: the owner changed them; `disconnected`; `key made` and `key deleted`.
   */
  what: 'connected' | 'mode' | 'notebooks' | 'disconnected' | 'key made' | 'key deleted';
  again?: boolean;
  /** The mode after the change, and before it for `mode`. */
  mode?: AiMode;
  was?: AiMode;
  /** The notebooks after the change, and before it for `notebooks`: IDs, or missing for every notebook. */
  notebooks?: string[];
  wasNotebooks?: string[];
}

/** Workers KV operations on one day (UTC), as this Quillipi counted them, against the free plan's daily limits. */
export interface KvUsage {
  day: string;
  reads: number;
  writes: number;
  deletes: number;
  lists: number;
}

/** Workers KV's free plan, a day: Cloudflare stops operations of a kind past its limit until 00:00 UTC. */
export const KV_FREE_A_DAY: Readonly<Record<Exclude<keyof KvUsage, 'day'>, number>> = { reads: 100_000, writes: 1_000, deletes: 1_000, lists: 1_000 };

/**
 * Why Quillipi closed a live connection, as its close code (since 0.9.1): the person signed out
 * everywhere, or lost access, by leaving, being removed or being let in no more. The app then stops
 * reconnecting and says why, keeping unsaved words on the device, rather than trying again forever.
 */
export const CLOSE_SIGNED_OUT = 4401;
export const CLOSE_NO_ACCESS = 4403;

/**
 * What the library tells Home's live connection: every card the person may see when it connects,
 * then each change, and `ai` the first time an AI app connects; and since 0.9.0 the person's
 * organizations. Each person hears only what they may see.
 */
export type LibraryMessage =
  | { type: 'cards'; cards: NotebookCard[] }
  | { type: 'card'; card: NotebookCard }
  | { type: 'removed'; id: string }
  | { type: 'ai'; name?: string }
  /** The person's organizations when the connection opens, then each change (since 0.9.0). */
  | { type: 'orgs'; orgs: Org[] }
  | { type: 'org'; org: Org }
  | { type: 'org-removed'; id: string }
  /** What the person may restore from Recently deleted, all of it, after any change there (since 0.10.3). */
  | { type: 'deleted'; items: DeletedItem[] }
  /** The person's Inbox when the connection opens, and after any change to its letters (since 0.13.1). */
  | { type: 'inbox'; inbox: InboxNow }
  /** Their invites, likewise: the app asks for them, since the Worker signs their links; or there are none (since 0.13.1). */
  | { type: 'invites'; none?: true };
