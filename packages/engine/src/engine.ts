/**
 * The engine owns one notebook. It keeps every section in memory and is the only writer, so the
 * editor, AI agents and the disk never race. Read "How a change flows" in docs/ARCHITECTURE.md first.
 *
 * Sections are known by permanent IDs, kept in their files' front matter, so a section can move
 * between folders without breaking anything that names it. Folders are directories under
 * `sections/`; inklog.json adds their names and the order (core/layout.ts).
 */
import {
  type Answer,
  type AnsweredCommit,
  AI_HERE_MS,
  AI_QUIET_MS,
  type Activity,
  type Actor,
  type AgentActor,
  type AiHere,
  type AiOrg,
  type AiPerson,
  type AgentRef,
  type Block,
  type CanvasElement,
  type CommitDetails,
  type CommitSection,
  type CommitSummary,
  type Conflict,
  type ConflictDetails,
  type Credit,
  type Doers,
  type Hold,
  type HostInstructions,
  MAX_NOTEBOOK_TITLE,
  aboutLine,
  isNotebookColour,
  isNotebookPath,
  notebookTitle,
  type Maker,
  type NotebookMeta,
  type PatchOp,
  type PatchPast,
  type PendingChange,
  type Person,
  type PersonActor,
  type RepoInfo,
  type ReviewPage,
  type ReviewRule,
  type ReviewSection,
  type SaveReply,
  type Section,
  type SectionData,
  type SentBack,
  type WaitingCommit,
  type TreeItem,
  type UndoLine,
  type UndoPlan,
  DEFAULT_ASPECT,
  WORKING_MS,
  INSTRUCTIONS_CHANGE,
  LAYOUT_CHANGE,
  MAX_INSTRUCTIONS,
  addFrontMatterId,
  agentActor,
  aiChatId,
  applyPatch,
  blockHash,
  byId,
  canvasElements,
  cloneTree,
  countChanges,
  diffBlocks,
  firstLine,
  folderItems,
  formatAgo,
  folderNames,
  frontMatterId,
  isReservedName,
  joinMessages,
  joinPath,
  mergeBlock,
  mergeBlocks,
  mergeEdits,
  type EditClash,
  metaFile,
  needsReview,
  newId,
  outline,
  parseMeta,
  detailsOf,
  type NotebookDetails,
  parseSection,
  plainOf,
  readInstructions,
  renderInstructions,
  renderLayers,
  placeTree,
  plainInline,
  plainText,
  pruneTree,
  readCredit,
  relatedBlocks,
  removalKey,
  renderCanvasSvg,
  renderHits,
  restoreIds,
  reviewChanges,
  reviewReasons,
  sameBlocks,
  sameContent,
  sameTree,
  sectionPlaces,
  sectionTitle,
  serializeSection,
  slugify,
  stagedBlocks,
  stillAt,
  stoppedAt,
  textFingerprint,
  titleCase,
  trimEnds,
  uniqueName,
  upgradeIds,
  upgradeTree,
  withCredit,
  withFrontMatterId,
  writeInstructions,
} from '@inklog/core';
import { ChangeLog, type LogEntry } from './change-log.js';
import { digestHex } from './digest.js';
import { Emitter } from './emitter.js';
import { type FileChanges, LAYOUT, type NotebookStore } from './store.js';
import {
  ANSWERED_KEPT_MS,
  type AnsweredRecord,
  type HeldBefore,
  MAX_ANSWERED,
  MAX_SENT_BACK,
  MAX_WAITING,
  type Sealed,
  type SealedSection,
  type SentBackRecord,
  WAITING_DIR,
  type WaitingPart,
  type WaitingRecord,
  joinHeld,
  readSealed,
  reasonBlock,
  waitingFile,
} from './waiting.js';

/** Versions kept per section, so an editor save based on a recent one can still be merged. */
const KEPT_VERSIONS = 50;
/** Delay after the last change before a section is written to disk. */
const WRITE_DELAY_MS = 300;
/** How long after a person types in a block, or saves it, agents must leave it alone. */
const TYPING_GUARD_MS = 4000;
/** The most blocks one typing signal can name: a person types in one or two at a time. */
const MAX_TYPING_BLOCKS = 100;
/**
 * The longest path Quillipi makes for a section file. With a notebook folder such as
 * `C:\Users\<you>\Documents\<notebook>\` in front, it stays inside Windows' 260-character limit.
 */
const MAX_PATH = 180;
const STATE_FILE = `${LAYOUT.local}/state.json`;
const UPGRADE_MESSAGE = 'Upgrade to folders: a permanent ID in every section, and the folders in inklog.json';
/** The arrangement's pending change, as `section key`. */
const LAYOUT_KEY = `${LAYOUT_CHANGE.section} ${LAYOUT_CHANGE.key}`;
/** The AI instructions' pending change, as `section key`. */
const INSTRUCTIONS_KEY = `${INSTRUCTIONS_CHANGE.section} ${INSTRUCTIONS_CHANGE.key}`;
/** An agent that hasn't had the owner's instructions for this long gets them again with its next call. */
const INSTRUCTIONS_EVERY_MS = 30 * 60_000;
/**
 * An image no section has used for this long, and that no commit holds, is removed from the
 * working files. Not at once: a person who deletes an image can still undo that in the editor.
 */
const UNUSED_ASSET_MS = 24 * 60 * 60_000;

const DAY_MS = 24 * 60 * 60_000;
/** A visit's ID, as Quillipi makes them: 'v' and 4 letters or digits. */
const VISIT_ID = /^v[0-9a-z]{4}$/;
/** What a visit's ID is called in a maker key, after the connection: `ai:<connection>#v7k2`. */
const VISIT_IN_KEY = /#(v[0-9a-z]{4})$/;
/** A visit's record stays this long after its last call, and while it has uncommitted work. */
const VISIT_KEPT_MS = 30 * DAY_MS;
/** A visit map handed out that no call has passed back yet is forgotten after this long. */
const OFFER_KEPT_MS = 2 * 60 * 60_000;
/** The most visits one notebook keeps; past it, those unused longest without uncommitted work go first. */
const MAX_VISITS = 500;
/** The most sections a visit's read marks keep, the latest read. */
const MAX_READ_MARKS = 50;
/** A chat idle this long can have its uncommitted work adopted by another chat of the same app. */
export const IDLE_VISIT_MS = 30 * 60_000;
/**
 * The same call made again this soon by the same chat, as an app retrying after a timeout, is
 * answered with the first one's reply instead of being applied twice; and so is the same commit.
 */
const REPEAT_MS = 5 * 60_000;
/** The most replies a notebook keeps for calls that may come again: a retry comes within moments. */
const MAX_REPLIES = 20;
/** The most notes a chat keeps of commits by others that took its changes, until it is told. */
const MAX_WENT = 10;
/** The most notes a chat keeps of what the person did to its work, until it is told (since 0.7.1). */
const MAX_HEARD = 20;
/** The commits a chat made that it is told of when the person undoes one: its latest. */
const MAX_COMMITS_KEPT = 20;
/** Versions kept for the person: the most at once, the oldest going first, and how long each stays (since 0.7.1). */
const MAX_CONFLICTS = 100;
const CONFLICT_KEPT_MS = 30 * DAY_MS;
/** An AI chat that called, or the person who typed, this recently is 'here now' (since 0.7.3), as AIs are told and pages show. */
const HERE_MS = AI_HERE_MS;
/** The most people and chats one 'here now' line names, the latest first. */
const MAX_HERE = 6;
/**
 * The edit-war guard (since 0.7.3): the second revert between the same two AIs on one block within
 * EDIT_WAR_MS of the first holds the block for AIs for HOLD_MS. Wikipedia's three-revert rule, made
 * stricter for machines.
 */
const EDIT_WAR_MS = 10 * 60_000;
const HOLD_MS = 10 * 60_000;
const MAX_REVERTS = 100;
const MAX_HOLDS = 50;
/** The most writing calls one AI app may make in a notebook in a minute, and blocks it may change in an hour (since 0.7.3). */
export const MAX_CALLS_A_MINUTE = 60;
export const MAX_BLOCKS_AN_HOUR = 2000;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** A section's moves are remembered this long at most, for telling the one who moved it before. */
const MOVE_KEPT_MS = 7 * DAY_MS;
const MAX_MOVES = 200;
/** The most commits `who` on read looks back through for a section's blocks, and `changes` for the changes since a commit. */
const MAX_BLAME_COMMITS = 500;
const MAX_CHANGES_COMMITS = 50;

/**
 * Who made a change, as local state keeps it (a maker key): a person, or an AI by its connection,
 * `ai:<connection>`. A person known by their GitHub account is `person:<its number>` (since 0.8.0);
 * plain `person` is a laptop's one person, known only by the folder's Git settings, and was every
 * person's key before 0.8.0, which a cloud room renames to its owner's when it opens (upgradeState).
 *
 * Whose an AI's work is goes by the same keys: its person's, or since 0.11.2 an organization's,
 * `org:<its ID>`, for an organization key, which works for the organization and never makes a
 * change of its own as a person would.
 */
const PERSON_KEY = 'person';
const PERSON_PREFIX = 'person:';
const ORG_PREFIX = 'org:';
/** Why an AI's commit waits when its commits wait for the person (since 0.7.4), as its review page says it: "It is set to …". */
const REVIEW_REASON = 'is set to Commits wait for you';
/** Why a commit waits under the notebook's own review rule (since 0.13.0, core's review.ts): an AI's, anyone's who can't review, and a person's that takes in an AI's work. */
const RULE_REASONS = { ai: 'waits since AI commits need review here', person: 'waits since commits need review here', takesAi: 'waits since it takes in an AI’s work, which needs review here' } as const;
/**
 * An AI from before 0.6.0, when local state kept only 'person' or 'agent' for each block: which AI
 * isn't known, so any AI may commit its changes, as then.
 */
const EARLIER_AI = 'agent';
const EARLIER_AI_NAME = 'AI (before the update)';

/**
 * A section's version names one state of its text, as `<run>.<n>`: `run` is made each time the
 * engine opens, and `n` counts the section's changes. Versions live only in memory, so when the
 * engine starts again (a restart on the laptop, or a Durable Object waking from hibernation while
 * the editor stayed connected), a version from before can never pass for one after; a save based
 * on it is answered as stale instead of being merged against the wrong text.
 */
interface SectionState {
  blocks: Block[];
  /** The file's front matter, which always holds the section's ID. */
  frontMatter: string;
  changes: number;
  version: string;
  /** Recent versions and their blocks, so a save based on one of them can be merged. */
  versions: Map<string, Block[]>;
}

/** Local, uncommitted bookkeeping, kept in .inklog/state.json. */
interface LocalState {
  /**
   * Who changed each block since the last commit, as maker keys, the one who changed it last at the
   * end: section → block ID → makers. Called `touches` before 0.6.0 (readState).
   */
  makers: Record<string, Record<string, string[]>>;
  /** Who changed the arrangement (folders, their names, the order) since the last commit, the last at the end. */
  layout?: string[];
  /** Who changed the AI instructions since the last commit, the last at the end: always people (since 0.8.0). */
  instructions?: string[];
  /** The name each AI maker last worked under, by its key, so its changes are named in the app. */
  names?: Record<string, string>;
  /**
   * Each person's name, email and GitHub username as last seen, by their maker key, so commits and
   * replies name them (since 0.8.0); and each organization an organization key works for, by
   * `org:<id>`, with the name and email its commits carry (since 0.11.2).
   */
  people?: Record<string, Person>;
  /**
   * The person each AI app works for, by the app's maker key (its connection's), as that person's
   * maker key (since 0.8.0); or the organization, as `org:<id>`, for an organization key (since 0.11.2).
   */
  aiPeople?: Record<string, string>;
  /** Changes each person left out of their next commit, by their maker key, as `section key` (since 0.8.0). */
  leftOut?: Record<string, string[]>;
  /**
   * Changes each person ticked for their next commit that weren't theirs to take by default: someone
   * else's, or an AI's still at work (since 0.6.2), by their maker key, as `section key` (since 0.8.0).
   */
  tickedBy?: Record<string, string[]>;
  /** Before 0.8.0, the one person's `leftOut`, `tickedBy` and `visitedBy`; moved there when the notebook opens. */
  excluded?: string[];
  ticked?: string[];
  visited?: number;
  /** Commits that wait for review, oldest first (since 0.13.0, waiting.ts); what each holds is in a file of its own. */
  waiting?: WaitingRecord[];
  /** How the last of them were answered, for a page still open on one, and the ones sent back, for the people they came back to (since 0.13.0). */
  answered?: AnsweredRecord[];
  sentBack?: SentBackRecord[];
  /**
   * Changes that were sent back and not asked for again, by `section block`, with who sent each back
   * (since 0.13.1): one starts unticked for them, and for everyone else whose commits never wait, so
   * their next press of Commit doesn't put in the very words that were refused.
   */
  refused?: Record<string, string>;
  /** Before 0.13.0, the changes held for review, by section; sealed as waiting commits when the notebook opens. */
  held?: HeldBefore[];
  /** The commit each agent saw on its last visit, by its maker key (by its name before 0.6.0). */
  seen: Record<string, string>;
  /** When each agent last got the owner's instructions, and which version of them, by its maker key (by its name before 0.6.0). */
  instructed?: Record<string, { at: number; version: string }>;
  /** Images in assets/ that no section uses and no commit holds, with when that was first seen. */
  unusedAssets?: Record<string, number>;
  /** When each person last opened the notebook, by their maker key, for the bell's "since your last visit" (since 0.8.0). */
  visitedBy?: Record<string, number>;
  /** The agent that used the tools last, and when, for Home's status card. */
  /** The last AI at work, and whom it works for (since 0.11.0). */
  lastAgent?: { agent: string; at: number; of?: AiPerson };
  /** Each AI chat at work here, by its maker key: its visit, or its connection's shared visit v0 (since 0.6.1). */
  visits?: Record<string, VisitRecord>;
  /**
   * Before 0.7.0, who last changed each block, and when: section → block ID → its last change. The
   * change log keeps that now, and takes these in when the notebook opens.
   */
  stamps?: Record<string, Record<string, LogEntry>>;
  /** Counts the changes to blocks and to the arrangement; the change log's entries and read marks are numbers on it. */
  changeCount?: number;
  /** Replies to writing calls of the last 5 minutes, so the same call sent again is answered once (since 0.7.0). */
  replies?: Reply[];
  /** Versions kept for the person, oldest first (since 0.7.1). */
  conflicts?: ConflictRecord[];
  /** Reverts between AIs of the last 10 minutes, for the edit-war guard (since 0.7.3). */
  reverts?: Revert[];
  /** Blocks held for AIs after an edit war, oldest first; each goes once its time is past (since 0.7.3). */
  holds?: HoldRecord[];
  /** What each AI app wrote here lately, by its connection's maker key, for the limits per app (since 0.7.3). */
  usage?: Record<string, Usage>;
  /** Who last moved each section, and when, until the arrangement is committed, so the one before is told (since 0.7.3). */
  moves?: Record<string, { by: string; at: number }>;
  /**
   * The change count when the last commit was asked for (since 0.7.3). A change numbered after it
   * isn't in any commit, such as an AI deleting a block someone else added since, which undoing that
   * AI brings back.
   */
  committedN?: number;
}

/** An AI put a block back to its version from before another AI's change (since 0.7.3): by and of are maker keys. */
interface Revert {
  section: string;
  block: string;
  by: string;
  of: string;
  at: number;
}

/** A block held for AIs after an edit war between two AIs, by maker key (since 0.7.3). */
interface HoldRecord {
  section: string;
  block: string;
  between: [string, string];
  at: number;
  until: number;
}

/**
 * One AI app's writing in a notebook (since 0.7.3): when it made its writing calls of the last
 * minute, the latest last, and how many blocks it changed in each minute of the last hour, as
 * [minute since 1970, blocks].
 */
interface Usage {
  calls: number[];
  blocks: [number, number][];
}

/**
 * A version kept for the person (since 0.7.1): their edit and someone else's met in one block and
 * couldn't both stay, so theirs stayed in the page and the other is kept here. Conflict, in core's
 * protocol, says what each field means; here the maker is a key, and the versions have no IDs.
 */
interface ConflictRecord {
  id: string;
  section: string;
  block: string;
  after?: string | null;
  how: Conflict['how'];
  /** Whose version is kept, by maker key. */
  by: string;
  /**
   * For whom, by a person's maker key (since 0.8.0): an AI's version is kept for the person whose save
   * replaced it, and a person's for that person. Missing in versions kept before: the own person's.
   */
  for?: string;
  /** Whose save met it, by a person's maker key (since 0.8.0). */
  savedBy?: string;
  at: number;
  theirs?: Omit<Block, 'id'>;
  base: Omit<Block, 'id'>;
}

/**
 * What happened to an AI chat's work, which the chat is told once, in its next reply: what the
 * person did to it (since 0.7.1), a block held after an edit war, and a section someone else moved
 * after it did (since 0.7.3).
 */
interface Heard {
  what: Conflict['how'] | 'undone' | 'rejected' | 'reverted' | 'held' | 'moved' | Answer;
  /** For its commit that waited for review and was answered (since 0.13.0): which, its message, the note it was sent back with, and whether its changes were taken out of the text. */
  review?: string;
  message?: string;
  note?: string;
  out?: true;
  section?: string;
  blocks?: string[];
  /** For `reverted`: the commit the person is undoing. */
  commit?: string;
  /**
   * Who, by maker key: for `held` the other AI, for `moved` who moved the section, and for the rest the
   * person who did it (since 0.8.0; missing in notes from before: the own person).
   */
  by?: string;
  /** For `held`: until when AIs can't change the block. */
  until?: number;
  /** For `moved`: the folder the section is in now. */
  to?: string;
}

/** A writing call's reply, kept for a call that comes again: which chat made it, a fingerprint of the call, and when. */
interface Reply {
  by: string;
  call: string;
  at: number;
  reply: string;
}

/** One AI chat: when it called first and last, and which sections it read when. */
interface VisitRecord {
  first: number;
  last: number;
  /** A call passed this visit back, so the app passes visits; one map only handed out isn't yet. */
  passed?: boolean;
  /** The sections it read, by the change count when it read them, the latest last. */
  read?: Record<string, number>;
  /** The change count when it was last told what others changed in a section, so it is told once. */
  told?: Record<string, number>;
  /** Its last commit, so the same commit asked for again is answered with it (since 0.6.2). */
  committed?: { oid: string; message: string; at: number };
  /** Commits by others that took its changes, until it is told (since 0.6.2). */
  went?: Went[];
  /** What the person did to its work, until it is told (since 0.7.1). */
  heard?: Heard[];
  /** Its latest commits, so it is told when the person undoes one (since 0.7.1). */
  commits?: string[];
  /** The section its last call named, and the name its app went by then, for 'here now' (since 0.7.3). */
  where?: string;
  name?: string;
  /** What that call did: every section it named, whether it wrote in them, and when, for its face in the app (since 0.12.1). */
  at?: { sections: string[]; writing: boolean; time: number };
  /** The block it last wrote in, for its cursor in the page (since 0.12.1), and how far into its words it stopped (since 0.13.1). */
  wrote?: { section: string; block: string; at?: number };
  /**
   * For an app's shared visit v0: its last call was a map that handed a new chat a visit. That call
   * was the new chat's, so v0 isn't at work here now for it (since 0.7.3).
   */
  handed?: boolean;
  /**
   * The change count at its last map or changes, so map's 'since your last visit' tells each change
   * once (since 0.9.1). Before, it counted from the last commit the chat saw, so uncommitted work
   * was told again on every map until someone committed it.
   */
  seenN?: number;
}

/** A commit by someone else that took a chat's changes: which, whose (a maker key), and the blocks, as [section, block]. */
interface Went {
  oid: string;
  by: string;
  blocks: [string, string][];
}

/** One change to a block, or to the arrangement, since its last commit: who made it, and its number on the change count. */
interface Change {
  by: string;
  n: number;
}

/**
 * A commit as it was asked for (since 0.6.2): which changes it takes, and the notebook at that
 * moment, before it waits for any commit asked for earlier. Whatever anyone changes after that
 * stays uncommitted, credited to them. Blocks are never changed in place, so keeping the
 * sections' lists costs nothing.
 */
interface Staged {
  /** The changes it takes, as `section key`. */
  keys: Set<string>;
  /** Every section as it was, by ID; a section deleted by then isn't here. */
  sections: Map<string, { blocks: Block[]; frontMatter: string }>;
  /** Where each section's file was, and the tree. */
  files: Map<string, string>;
  tree: TreeItem[];
  /** The AI instructions as they were, when it takes them. */
  agents?: { text: string | undefined };
  /** The change count when it was asked for: every change it takes has a number up to this. */
  n: number;
  /** For a commit that waited for review (since 0.13.0): the change count when each of its changes was asked, by `section key`, where that was before `n`. */
  upTo?: Map<string, number>;
}

/**
 * Who makes a commit: by maker key, the AI it is credited to when an AI made it, and, by a person's
 * maker key, its Git author (since 0.8.0): the person who committed, or the one an AI works for.
 */
interface Committer {
  key: string;
  agent?: string;
  author: string;
  /** For a commit that waited for review (since 0.13.0): whom it credits, as it was asked, its reviewer included; and who had asked, whom the answer tells itself. */
  credit?: Credit;
  asker?: string;
}

/** A commit that waited for review was answered (since 0.13.0), for the host: an organization's audit log keeps it, and whoever asked hears of it in their Inbox (since 0.13.1). */
export interface AnsweredEvent {
  /** The commit's name, which its page goes by. */
  id: string;
  how: Answer;
  message: string;
  /** Who asked, as everyone reads it: a person, or an AI by name, with whom it works for. */
  by: Maker;
  /** The person who answered. */
  answeredBy: Person;
  number?: number;
  note?: string;
}

/** A person's words are kept for them, since someone else saved over them (since 0.13.1), for the host: they hear of it in their Inbox. */
export interface KeptEvent {
  /** Whose words they are, and whose save it was, by GitHub number. */
  person: string;
  by: string;
  section: { id: string; title: string; block: string };
}

/** Every section of one commit: their blocks and their files, by section ID. */
interface Snapshot {
  sections: Map<string, Block[]>;
  files: Map<string, string>;
}

/** An agent's ops for one section. */
export interface SectionEdit {
  path: string;
  ops: PatchOp[];
}

export interface SectionEvent {
  id: string;
  version: string;
  blocks: Block[];
  actor: Actor;
}

/**
 * One change to the arrangement. A folder is named by its path, such as `product/research`, and
 * `""` is the top. `after` is a section ID or folder path in the target folder to go after: null
 * for first, left out for last. In `move`, a path ending in `/` names a folder.
 */
export type OrganizeOp =
  | { op: 'section'; title: string; in?: string; after?: string | null }
  | { op: 'folder'; name: string; in?: string; after?: string | null }
  | { op: 'move'; id: string; to?: string; after?: string | null }
  | { op: 'rename'; folder: string; name: string };

export interface Organized {
  /** What each op did, one line each. */
  lines: string[];
  /** The sections it made, by ID, in order. */
  created: string[];
}

export class Engine extends Emitter<{ section: [SectionEvent]; repo: []; answered: [AnsweredEvent]; kept: [KeptEvent] }> {
  private sections = new Map<string, SectionState>();
  /** Where each section's file is now, such as `sections/research/pricing.md`. */
  private files = new Map<string, string>();
  /** Section blocks as last read from or written to disk: the base for merging outside edits. */
  private onDisk = new Map<string, Block[]>();
  private tree: TreeItem[] = [];
  private head?: string;
  private headSections = new Map<string, Block[]>();
  private headFiles = new Map<string, string>();
  private headTree: TreeItem[] = [];
  private headMeta?: string;
  /** AGENTS.md now and at HEAD: Quillipi's guide, then the owner's instructions for this notebook. */
  private agents?: string;
  private headAgents?: string;
  private commits: CommitSummary[] = [];
  /** Each commit's first parent, for following a section back through history. */
  private parents = new Map<string, string | undefined>();
  private snapshots = new Map<string, Snapshot>();
  /** What each commit changed, once it has been asked for (commitDetails). */
  private commitDetailsKept = new Map<string, CommitDetails>();
  private state: LocalState = { makers: {}, seen: {} };
  /** What each waiting commit holds, by its ID (since 0.13.0), and those whose files must be written, or removed once they are answered. */
  private sealed = new Map<string, Sealed>();
  private sealedDirty = new Set<string>();
  /** Waiting commits being answered at this moment, so a second answer is refused. */
  private answering = new Set<string>();
  /**
   * The notebook's own person: on a laptop its one person, from the folder's Git settings, and in the
   * cloud the Quillipi's owner, whom the host names. A change nobody is recorded for, such as an edit
   * another program made to the files, is theirs, and so is a person's act that names nobody.
   */
  private own: Person = { name: 'You', email: 'you@localhost' };
  /** Their maker key: `person:<number>` where the host knows their GitHub number, else plain `person`. */
  private ownKey = PERSON_KEY;

  /** The notebook's own person, as hosts pass them for the editor's calls on a laptop. */
  get owner(): Person {
    return { ...this.own };
  }

  /** The own person's name, as replies to AIs give it for what only they do until Teams (T3): reviews. */
  get personName(): string {
    return this.own.name;
  }
  /** Every block ID in use, now or at HEAD, so new IDs never collide. */
  private taken = new Set<string>();
  /** Content Quillipi last wrote to each file, to tell its own writes from outside edits. */
  private written = new Map<string, string>();
  /** When someone last typed in each block, or saved it, and who, by block ID: AIs leave it alone for a while after. */
  private typing = new Map<string, { at: number; by: string }>();
  /** The section each person last typed in or saved, and when, by their maker key, for 'here now' (since 0.7.3; per person since 0.8.0). */
  private peopleHere = new Map<string, { section: string; at: number }>();
  /** Edit wars that held a block since the engine started: the call log counts them per call (since 0.7.3). */
  private freezes = 0;
  /** Each section's blocks with the commit that last changed them, while the last commit is the same (since 0.7.3). */
  private blamed = new Map<string, { head: string; found: Map<string, CommitSummary> }>();
  private writeTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Sections whose last write failed, which every flush tries again (since 0.14.0). */
  private readonly unwritten = new Set<string>();
  private repoTimer?: ReturnType<typeof setTimeout>;
  /** Each AI's latest call, by its connection's maker key, for who is working here now. */
  private agentsSeen = new Map<string, { name: string; at: number }>();
  /** Every change to blocks and to the arrangement in the last week, with earlier versions of blocks (since 0.7.0). */
  private changeLog = new ChangeLog();
  private activity: Activity[] = [];
  /** Commits run one at a time. */
  private committing: Promise<unknown> = Promise.resolve();
  /** So do saves of local state, so a flush waits for one under way; and the state as last written (since 0.12.1). */
  private savingState: Promise<void> = Promise.resolve();
  private savedState?: string;
  /**
   * Each block's changes since its last commit, oldest first, by `section blockId`, and the
   * arrangement's by LAYOUT_KEY: who made each and its number on the change count. Local state
   * keeps only the makers; these numbers let a commit credit and clear exactly the changes up to
   * the moment it was asked for. Kept in memory: a block's
   * list starts from its makers, each numbered by their latest change in the change log, the first
   * time it is needed (since 0.13.0; before, 0), since a commit that waits for review can be approved
   * after a restart, and whoever changed its blocks after it was asked keeps those changes.
   */
  private numbered = new Map<string, Change[]>();
  /** This run of the engine; the first part of every section version. */
  private readonly run = newId();

  private constructor(
    readonly repo: NotebookStore,
    /** What inklog.json says about the notebook: its name, and its line and colour if it has them. */
    private notebook: NotebookDetails,
  ) {
    super();
  }

  get name(): string {
    return this.notebook.name;
  }

  /** The notebook's name, its line about what it is for, and its colour. */
  details(): NotebookDetails {
    return { ...this.notebook };
  }

  /**
   * Opens the notebook in a store. On a laptop, openFolder (setup.ts) does this for a folder. `owner`
   * is the notebook's own person, as the cloud names them (with their GitHub number); without one,
   * the store's person, as a laptop's Git settings give them.
   */
  static async fromStore(store: NotebookStore, fallbackName = 'notebook', { owner }: { owner?: Person } = {}): Promise<Engine> {
    const metaText = await store.read(LAYOUT.meta);
    if (metaText === undefined) throw new Error('This is not a Quillipi notebook: it has no inklog.json.');
    const meta = parseMeta(metaText);
    const engine = new Engine(store, detailsOf(meta, fallbackName));
    await engine.load(meta, owner);
    return engine;
  }

  private async load(meta: NotebookMeta, owner?: Person): Promise<void> {
    this.own = { ...(owner ?? (await this.repo.person())) };
    this.ownKey = this.own.id ? `${PERSON_PREFIX}${this.own.id}` : PERSON_KEY;
    this.state = { ...this.state, ...readState(await this.repo.read(STATE_FILE)) };
    await this.loadHead();
    if (meta.tree === undefined || (this.head && parseMeta(this.headMeta).tree === undefined)) await this.upgrade(meta);
    await this.loadFiles();
    const metaText = (await this.repo.read(LAYOUT.meta)) ?? '';
    this.tree = placeTree(parseMeta(metaText).tree ?? [], this.places());
    this.written.set(LAYOUT.meta, metaText);
    await this.writeMeta();
    this.agents = await this.repo.read(LAYOUT.agents);
    if (this.agents !== undefined) this.written.set(LAYOUT.agents, this.agents);
    await this.loadChangeLog();
    await this.loadWaiting();
    this.upgradeState();
    await this.tidyAssets();
    if (this.state.conflicts && this.keptNow().length < this.state.conflicts.length) this.keepConflicts(this.keptNow());
    // A notebook from before 0.7.3 doesn't know when its last commit was asked for: counting from
    // now, no change made before is taken for one after the last commit. It is saved with the next change.
    this.state.committedN ??= this.state.changeCount ?? 0;
  }

  /** Reads the change log, taking in the last change to each block that local state kept before 0.7.0. */
  private async loadChangeLog(): Promise<void> {
    this.changeLog = await ChangeLog.load(this.repo);
    if (this.state.stamps) {
      for (const [section, blocks] of Object.entries(this.state.stamps)) for (const [block, entry] of Object.entries(blocks)) this.changeLog.takeIn(section, block, entry);
      delete this.state.stamps;
      this.repoChanged();
    }
    this.changeLog.tidy(Date.now(), (section, block) => this.committedVersion(section, block), true);
  }

  /**
   * Reads what each waiting commit holds (since 0.13.0). One whose file can't be read waits no longer:
   * its changes are still in the text, uncommitted, as they always were.
   */
  private async loadWaiting(): Promise<void> {
    const waiting = Array.isArray(this.state.waiting) ? this.state.waiting : [];
    const files = new Set(await this.repo.list(WAITING_DIR, '.json'));
    const kept: WaitingRecord[] = [];
    for (const record of waiting) {
      const sealed = files.has(waitingFile(record.id)) ? readSealed(await this.repo.read(waitingFile(record.id))) : undefined;
      if (!sealed) continue;
      this.sealed.set(record.id, sealed);
      kept.push(record);
      files.delete(waitingFile(record.id));
    }
    // A file nothing names is one whose commit was answered just before the notebook closed.
    for (const file of files) await this.repo.remove(file);
    if (kept.length) this.state.waiting = kept;
    else delete this.state.waiting;
    if (kept.length !== waiting.length) this.repoChanged();
  }

  /**
   * Moves local state from before 0.8.0 forward as the notebook opens, and keeps the own person's
   * name and email as the host gives them now. What the one person left out, ticked and last visited
   * becomes theirs by their maker key. Where the host knows their GitHub number (the cloud, whose
   * rooms are storage 3 from then on), every plain `person` key, which stood for them, becomes
   * `person:<number>`, in local state and in the change log. And changes held for review before 0.13.0
   * become waiting commits, sealed as they are now. Running it again changes nothing.
   */
  private upgradeState(): void {
    const state = this.state;
    const own = this.ownKey;
    const before = JSON.stringify(state);
    if (state.excluded) {
      if (state.excluded.length) state.leftOut = { ...state.leftOut, [own]: [...new Set([...(state.leftOut?.[own] ?? []), ...state.excluded])] };
      delete state.excluded;
    }
    if (state.ticked) {
      if (state.ticked.length) state.tickedBy = { ...state.tickedBy, [own]: [...new Set([...(state.tickedBy?.[own] ?? []), ...state.ticked])] };
      delete state.ticked;
    }
    if (state.visited !== undefined) {
      state.visitedBy = { ...state.visitedBy, [own]: Math.max(state.visited, state.visitedBy?.[own] ?? 0) };
      delete state.visited;
    }
    const logged = own !== PERSON_KEY && this.changeLog.renameMaker(PERSON_KEY, own);
    if (own !== PERSON_KEY) renameMaker(state, PERSON_KEY, own);
    state.people = { ...state.people, [own]: { ...this.own } };
    if (state.held?.length) {
      const pending = new Set(this.pending().map((change) => `${change.section} ${change.key}`));
      for (const items of joinHeld(state.held)) {
        const keys = new Set(items.flatMap((item) => item.keys.map((key) => `${item.section} ${key}`)).filter((full) => pending.has(full)));
        const { by = own, agent, message, at } = items[0]!;
        if (keys.size) this.ask(keys, message, by, { agent, at, reasons: [...new Set(items.flatMap((item) => item.reasons))] });
      }
    }
    delete state.held;
    if (logged || JSON.stringify(state) !== before) this.repoChanged();
  }

  /**
   * Reads every section file. Its ID comes from its front matter; a file without one, or with an
   * ID another file already has (a copy), gets one from its file name, written into it once, the
   * way blocks without IDs get theirs.
   */
  private async loadFiles(): Promise<void> {
    const sources = new Map<string, { text: string; section: Section }>();
    for (const rel of await this.repo.list(LAYOUT.sections, '.md')) {
      const text = (await this.repo.read(rel)) ?? '';
      sources.set(rel, { text, section: parseSection(text) });
    }
    const ids = assignIds([...sources].map(([rel, { section }]) => [rel, frontMatterId(section.frontMatter)]), this.headFiles);
    for (const [rel, id] of ids) {
      const { text, section } = sources.get(rel)!;
      const read = await this.readSection(section, id, this.headSections.get(id) ?? [], (src) => this.repo.read(src));
      this.sections.set(id, this.newState(read.blocks, read.frontMatter));
      this.files.set(id, rel);
      this.onDisk.set(id, read.blocks);
      this.written.set(rel, text);
      // Files written by other tools are rewritten once in Quillipi's format, which adds IDs.
      if (serializeSection(read) !== text) this.scheduleWrite(id);
    }
  }

  private async loadHead(): Promise<void> {
    await this.loadHistory();
    const head = this.head ? await this.snapshotOf(this.head) : undefined;
    // Copies: commits change these in place, and the snapshot of this commit must not change with them.
    this.headSections = new Map(head?.sections);
    this.headFiles = new Map(head?.files);
    this.headTree = placeTree(parseMeta(this.headMeta).tree ?? [], placesOf(this.headFiles));
  }

  /** The latest commit and the list of commits. */
  private async loadHistory(): Promise<void> {
    this.head = await this.repo.head();
    this.headMeta = this.head ? await this.repo.readAt(this.head, LAYOUT.meta) : undefined;
    this.headAgents = this.head ? await this.repo.readAt(this.head, LAYOUT.agents) : undefined;
    const records = await this.repo.log();
    this.parents = new Map(records.map((record) => [record.oid, record.parent]));
    this.commits = records.map((record, index) => {
      const { message, agent, coAgents, coAuthors, reviewedBy } = readCredit(record.message);
      return {
        oid: record.oid,
        number: records.length - index,
        message,
        author: record.author,
        at: record.at,
        ...(agent ? { agent } : {}),
        ...(coAgents.length ? { coAgents } : {}),
        ...(coAuthors?.length ? { coAuthors: coAuthors.map((person) => person.name) } : {}),
        ...(reviewedBy ? { reviewedBy: reviewedBy.name } : {}),
      };
    });
  }

  /**
   * Notebooks from before folders named a section by its path and listed the order as `sections`
   * in inklog.json. This gives every section its permanent ID and turns directories into folders
   * (upgradeIds in core/layout.ts): first in one commit made from the last commit's files, so
   * uncommitted work stays uncommitted, then in the working files; local state follows the new IDs.
   * Both sides use the same old IDs, so they get the same new ones.
   */
  private async upgrade(meta: NotebookMeta): Promise<void> {
    const headMeta = parseMeta(this.headMeta);
    const headRels = this.head && headMeta.tree === undefined ? [...this.headFiles.values()] : [];
    const texts = new Map<string, string>();
    for (const rel of meta.tree === undefined ? await this.repo.list(LAYOUT.sections, '.md') : []) texts.set(rel, (await this.repo.read(rel)) ?? '');
    // Working files that already have an ID keep it and stay put, so running this again (say an
    // older Quillipi still running wrote the old inklog.json back) changes nothing it did before.
    const hasId = new Map([...texts].map(([rel, text]) => [rel, frontMatterId(parseSection(text).frontMatter)]));
    const workRels = [...texts.keys()].filter((rel) => !hasId.get(rel));
    const upgraded = upgradeIds([...headRels, ...workRels].map(oldIdOf), new Set([...hasId.values()].filter((id) => id !== undefined)));
    const headTexts = new Map<string, string>();
    for (const rel of headRels) headTexts.set(rel, (await this.repo.readAt(this.head!, rel)) ?? '');
    const titles = new Map<string, string>();
    for (const [rel, text] of [...texts, ...headTexts]) titles.set(oldIdOf(rel), sectionTitle(parseSection(text).blocks));

    // Files keep their names and places, so old names, which were paths, still find them. Only a
    // section with sections under it moves, into the folder they make, keeping its name if it is free there.
    const taken = new Set([...headRels, ...texts.keys()]);
    const targets = new Map<string, string>();
    for (const [old, { id, folder }] of upgraded) {
      const rel = sectionFile('', old);
      if (folder !== old) {
        targets.set(old, rel);
        continue;
      }
      const name = uniqueName(old.slice(old.lastIndexOf('/') + 1), (candidate) => taken.has(sectionFile(folder, candidate)));
      taken.add(sectionFile(folder, name));
      targets.set(old, sectionFile(folder, name));
    }
    const moved = (rels: readonly string[], text: (rel: string) => string) => {
      const writes = new Map<string, string>();
      for (const rel of rels) writes.set(targets.get(oldIdOf(rel))!, addFrontMatterId(text(rel), upgraded.get(oldIdOf(rel))!.id));
      // Paths that one file leaves and another takes are written, not removed.
      return { writes, removals: rels.filter((rel) => !writes.has(rel)) };
    };
    const only = (rels: readonly string[]) => new Map(rels.map((rel) => [oldIdOf(rel), upgraded.get(oldIdOf(rel))!]));

    if (headRels.length || (this.head && headMeta.tree === undefined)) {
      const { writes, removals } = moved(headRels, (rel) => headTexts.get(rel)!);
      const changes: FileChanges = new Map(writes);
      for (const rel of removals) changes.set(rel, null);
      changes.set(LAYOUT.meta, metaFile(detailsOf(headMeta, this.name), upgradeTree(headMeta.sections ?? [], only(headRels), titles)));
      await this.repo.commit(changes, UPGRADE_MESSAGE, this.own);
      await this.loadHead();
    }
    if (meta.tree === undefined) {
      const { writes, removals } = moved(workRels, (rel) => texts.get(rel)!);
      // New files first and the old ones last, so a stop halfway loses nothing.
      for (const [rel, text] of writes) await this.repo.write(rel, text);
      // With no file left to upgrade, the old order names paths that are gone; the upgraded last commit has the order.
      const tree = workRels.length ? upgradeTree(meta.sections ?? [], only(workRels), titles) : this.headTree;
      await this.repo.write(LAYOUT.meta, metaFile(detailsOf(meta, this.name), tree));
      for (const rel of removals) await this.repo.remove(rel);
    }
    const renamed = (old: string) => upgraded.get(old)?.id ?? old;
    this.state.makers = Object.fromEntries(Object.entries(this.state.makers).map(([old, makers]) => [renamed(old), makers]));
    // A notebook this old keeps what its one person left out as before 0.8.0, which upgradeState moves on.
    this.state.excluded = this.state.excluded?.map((full) => {
      const space = full.indexOf(' ');
      return space < 0 ? full : `${renamed(full.slice(0, space))}${full.slice(space)}`;
    });
    if (this.state.held) this.state.held = this.state.held.map((held) => ({ ...held, section: renamed(held.section) }));
    this.repoChanged();
  }

  /** Reads a parsed section file: restores missing block IDs from `previous`, loads canvases, and puts its ID in its front matter. */
  private async readSection(section: Section, id: string, previous: readonly Block[], read: (rel: string) => Promise<string | undefined>): Promise<Section & { frontMatter: string }> {
    const blocks = restoreIds(section.blocks, previous, this.taken);
    for (const block of blocks) {
      this.taken.add(block.id);
      if (block.type !== 'canvas') continue;
      const { src, ...attrs } = block.attrs ?? {};
      const json = src ? await read(src.replace(/\.svg$/, '.json')) : undefined;
      block.attrs = { ...attrs, elements: parseCanvasFile(json) };
    }
    return { blocks, frontMatter: withFrontMatterId(section.frontMatter, id) };
  }

  private newState(blocks: Block[], frontMatter: string): SectionState {
    const version = `${this.run}.1`;
    return { blocks, frontMatter, changes: 1, version, versions: new Map([[version, blocks]]) };
  }

  // ---------------------------------------------------------------------------
  // Reading

  /**
   * The notebook as one person sees it (since 0.8.0): their own ticks and kept versions; by default the
   * own person. `review` says whether they may take others' changes into their commits (since 0.10.0,
   * T3a); without it only changes they made, alone or with others, can be ticked.
   */
  info(viewer: Person = this.own, review = true, plain = false): RepoInfo {
    const me = this.personKey(viewer);
    const cutoff = Date.now() - 15 * 60_000;
    const pending = this.pending(viewer, review, plain);
    // Without Can review, the AIs whose changes they may undo: their own, which go by their names alone (since 0.11.0).
    const ais = [...new Set(pending.flatMap((change) => change.makers.filter((maker) => maker.kind === 'agent').map((maker) => maker.name)))];
    return {
      name: this.name,
      ...(this.notebook.about ? { about: this.notebook.about } : {}),
      ...(this.notebook.colour ? { colour: this.notebook.colour } : {}),
      person: { ...viewer },
      sections: outline(this.tree).flatMap((entry) =>
        entry.kind === 'section' ? [{ id: entry.key, title: sectionTitle(this.sections.get(entry.key)?.blocks ?? []) || entry.key, folder: entry.in, depth: entry.depth }] : [],
      ),
      tree: cloneTree(this.tree),
      commits: this.commits,
      pending,
      waiting: (this.state.waiting ?? []).map((record) => this.waitingAs(record, plain ? undefined : me, pending)),
      ...(plain ? {} : this.sentBackTo(me)),
      held: [],
      activity: this.activity.slice(-50),
      // Each AI as this person reads it: their own alone, anyone else's with its person's name (since 0.11.0).
      agents: [...new Set([...this.agentsSeen].filter(([, { at }]) => at > cutoff).map(([app, { name }]) => (plain ? name : this.aiCalled(name, app, me))))],
      ais: this.aisHere(plain ? undefined : me),
      conflicts: this.conflicts(viewer),
      ...(this.holdsNow().length ? { holds: this.holds(plain ? undefined : viewer) } : {}),
      ...(review ? {} : { yourAis: ais.filter((name) => this.aiIsTheirs(name, viewer)) }),
    };
  }

  /**
   * The AI chats at work here now, and where, for their faces in the app (since 0.12.1), in the order
   * they came, so a face keeps its place; each as the person looking reads it, or by its name alone.
   */
  private aisHere(me: string | undefined): AiHere[] {
    const now = Date.now();
    return Object.entries(this.state.visits ?? {})
      .filter(([key, record]) => this.atWork(key, record, now))
      .sort(([, a], [, b]) => a.first - b.first)
      .map(([key, record]) => {
        // An AI that only read here has no name kept with its changes, so its chat's own is used.
        const name = record.name ?? this.nameOf(key);
        const of = this.aiPerson(key);
        const sections = record.at?.sections.filter((id) => this.sections.has(id)) ?? [];
        const { wrote } = record;
        return {
          id: aiChatId({ connection: connectionKey(key).slice('ai:'.length), visit: visitOf(key) }),
          name: me === undefined ? name : this.aiCalled(name, key, me),
          ...(of ? { of } : {}),
          quiet: Math.max(0, now - record.last),
          ...(sections.length ? { at: { sections, writing: record.at!.writing, ago: Math.max(0, now - record.at!.time) } } : {}),
          ...(wrote && this.sections.get(wrote.section)?.blocks.some((block) => block.id === wrote.block) ? { wrote } : {}),
        };
      });
  }

  /**
   * Whether an AI chat is at work here: it called in the last 5 minutes. A visit map handed out counts
   * for its first minute, as that map was its chat's own call, and then only once a call passed it
   * back, since some apps never do; a shared visit whose last call was such a map doesn't.
   */
  private atWork(key: string, record: VisitRecord, now: number): boolean {
    const quiet = now - record.last;
    if (quiet >= HERE_MS) return false;
    return visitOf(key) ? record.passed === true || quiet < AI_QUIET_MS : !record.handed;
  }

  /**
   * Blocks held for AIs after an edit war, while the hold lasts (since 0.7.3), each AI as `viewer`
   * reads it (since 0.11.0); with no viewer, by its name alone, as Home's cards are sent to everyone.
   */
  holds(viewer?: Person): Hold[] {
    const me = viewer && this.personKey(viewer);
    return this.holdsNow().map(({ section, block, until, between }) => ({ section, block, until, ais: [this.nameFor(between[0], me), this.nameFor(between[1], me)] }));
  }

  /** The two AIs of each hold with the person each works for, for Home's cards, which everyone reads alike (since 0.11.0). */
  holdPeople(): (AiPerson | null)[][] {
    return this.holdsNow().map(({ between }) => between.map((key) => this.aiPerson(key) ?? null));
  }

  /** Every section, in tree order. */
  sectionIds(): string[] {
    return [...sectionPlaces(this.tree).keys()];
  }

  section(id: string): SectionData | undefined {
    const section = this.sections.get(id);
    return section && { version: section.version, blocks: section.blocks, head: this.headSections.get(id) ?? [] };
  }

  /**
   * The section a name points to: its ID, or its file's path, such as `research/pricing` (with or
   * without `sections/` and `.md`), which is what IDs looked like before folders, so old names in
   * notes and chats keep working while the file is where it was. Sections only in the last commit
   * count too, so their history can be asked for.
   */
  resolveSection(ref: string): string | undefined {
    const name = ref.trim().replace(/^\^/, '');
    const known = (id: string) => this.sections.has(id) || this.headFiles.has(id);
    if (known(name)) return name;
    if (known(name.toLowerCase())) return name.toLowerCase();
    const rel = `${LAYOUT.sections}/${name.replace(/^\/+/, '').replace(/^sections\//, '').replace(/\.md$/, '')}.md`;
    return idAt(this.files, rel) ?? idAt(this.headFiles, rel);
  }

  commitList(): CommitSummary[] {
    return this.commits;
  }

  /** Every section as it was at a commit, by ID. */
  async snapshot(commit: string): Promise<Map<string, Block[]>> {
    return (await this.snapshotOf(commit)).sections;
  }

  /** The folder each section is in, now or at a commit. */
  async sectionFolders(commit?: string): Promise<Map<string, string>> {
    return placesOf(commit ? (await this.snapshotOf(commit)).files : this.files);
  }

  private async snapshotOf(commit: string): Promise<Snapshot> {
    const cached = this.snapshots.get(commit);
    if (cached) return cached;
    const rels = [...(await this.repo.filesAt(commit)).keys()].filter(isSectionFile).sort();
    const sources = new Map<string, Section>();
    for (const rel of rels) sources.set(rel, parseSection((await this.repo.readAt(commit, rel)) ?? ''));
    // Commits from before folders have no IDs in their files; they get the IDs the upgrade gives them.
    const legacy = parseMeta(await this.repo.readAt(commit, LAYOUT.meta)).tree === undefined;
    const upgraded = legacy ? upgradeIds(rels.map(oldIdOf)) : undefined;
    const ids = upgraded
      ? new Map(rels.map((rel) => [rel, upgraded.get(oldIdOf(rel))!.id]))
      : assignIds(rels.map((rel) => [rel, frontMatterId(sources.get(rel)!.frontMatter)]));
    const snapshot: Snapshot = { sections: new Map(), files: new Map() };
    for (const [rel, id] of ids) {
      const read = await this.readSection(sources.get(rel)!, id, [], (src) => this.repo.readAt(commit, src));
      snapshot.sections.set(id, read.blocks);
      snapshot.files.set(id, rel);
    }
    this.snapshots.set(commit, snapshot);
    return snapshot;
  }

  /**
   * Changes since HEAD, with who made them and whether `viewer`'s next commit includes them (by
   * default the own person's): not in a commit that waits for review, not left out by them, and either theirs, made
   * only by them and their own AIs and not an AI's work of the last 2 minutes, or ticked by them
   * (TD10, since 0.8.0). With one person every change is theirs, as before. Someone who can't review
   * the notebook (`review` false, since 0.10.0) takes in only the changes they ticked that they had a
   * hand in, alone or with others, whatever they ticked while they could review; a change made only by
   * others says so (`others`). One that was sent back starts unticked for whoever refused it and for
   * those who can review it, until it is asked for again (`sentBack`, since 0.13.1); to its writer,
   * whose commit waits for a reviewer again, it is a change like any other.
   */
  pending(viewer: Person = this.own, review = true, plain = false): PendingChange[] {
    const me = this.personKey(viewer);
    const waits = this.waitingSlots();
    const leftOut = new Set(this.state.leftOut?.[me]);
    const ticked = new Set(this.state.tickedBy?.[me]);
    const now = Date.now();
    const changes: PendingChange[] = [];
    const add = (section: string, key: string, change: PendingChange['change']) => {
      const full = `${section} ${key}`;
      const makers = this.makerKeys(section, key);
      const working = this.workingFor(section, key, makers, now);
      const idle = working === undefined ? this.idleFor(section, key, makers, now) : undefined;
      const waiting = this.waitsIn(waits, section, key);
      const refusedBy = waiting ? undefined : this.state.refused?.[slotOf(section, key)];
      const sentBack = refusedBy !== undefined && (review || refusedBy === me);
      const theirs = this.theirsAlone(makers, me) && working === undefined && !sentBack;
      const yours = makers.some((maker) => this.personOf(maker) === me);
      const included = !waiting && !leftOut.has(full) && (theirs || (ticked.has(full) && (review || yours)));
      const held = waiting ? { held: true, waits: waiting.id, ...(this.newerThan(waiting, slotOf(section, key)) ? { newer: true as const } : {}) } : { held: false };
      changes.push({ section, key, change, ...this.made(makers, plain ? undefined : me), ...held, included, ...(working === undefined ? {} : { working }), ...(idle === undefined ? {} : { idle }), ...(yours ? {} : { others: true as const }), ...(sentBack ? { sentBack: true as const } : {}) });
    };
    for (const id of this.allSectionIds()) {
      const diff = diffBlocks(this.headSections.get(id) ?? [], this.sections.get(id)?.blocks ?? []);
      for (const [blockId, change] of diff.changes) add(id, blockId, change);
      for (const removal of diff.removed) for (const block of removal.blocks) add(id, removalKey(block.id), 'removed');
    }
    if (this.layoutChanged()) add(LAYOUT_CHANGE.section, LAYOUT_CHANGE.key, 'moved');
    if (this.agents !== this.headAgents) {
      add(INSTRUCTIONS_CHANGE.section, INSTRUCTIONS_CHANGE.key, this.headAgents === undefined ? 'added' : this.agents === undefined ? 'removed' : 'modified');
    }
    return changes;
  }

  /**
   * How much longer a change counts as an AI's work in progress, in milliseconds: its last maker is
   * an AI that changed it less than 2 minutes ago. Undefined when it doesn't.
   */
  private workingFor(section: string, key: string, makers: readonly string[], now: number): number | undefined {
    const last = makers.at(-1);
    if (!last || !isAi(last)) return undefined;
    const change = this.changeLog.last(section, blockIdOf(key));
    if (!change || change.by !== last) return undefined;
    const left = WORKING_MS - (now - change.at);
    return left > 0 ? left : undefined;
  }

  /**
   * How long the AI chat that changed a block last has been quiet, in milliseconds, once that is
   * 30 minutes or more (since 0.7.3): by its last call, or by its last change here when its record is
   * gone. Undefined while it may still be at work, and for the person.
   */
  private idleFor(section: string, key: string, makers: readonly string[], now: number): number | undefined {
    const last = makers.at(-1);
    if (!last || !isAi(last)) return undefined;
    const at = this.state.visits?.[last]?.last ?? this.changeLog.last(section, blockIdOf(key))?.at;
    return at !== undefined && now - at >= IDLE_VISIT_MS ? now - at : undefined;
  }

  /** Whether every maker is this person or one of their AIs, so the change is theirs to commit by default. */
  private theirsAlone(makers: readonly string[], me: string): boolean {
    return makers.every((key) => this.personOf(key) === me);
  }

  /**
   * Who made a pending change, as maker keys, the last at the end. A change nobody is recorded for,
   * such as an edit another program made to the files, is the own person's.
   */
  private makerKeys(section: string, key: string): string[] {
    if (section === LAYOUT_CHANGE.section && key === LAYOUT_CHANGE.key) return this.state.layout ?? [this.ownKey];
    if (section === INSTRUCTIONS_CHANGE.section && key === INSTRUCTIONS_CHANGE.key) return this.state.instructions ?? [this.ownKey];
    return this.state.makers[section]?.[blockIdOf(key)] ?? [this.ownKey];
  }

  /**
   * Makers as one person reads them, by a person's maker key, by name, and the kinds among them; with
   * no viewer, each AI by its name alone, as it is sent on Home's cards.
   */
  private made(keys: readonly string[], viewer?: string): Pick<PendingChange, 'makers' | 'by'> {
    const named = keys.map((key) => this.makerOf(key, viewer));
    // Two chats of one app are one name to people, placed where the later of them is.
    const makers = named.filter((maker, index) => !named.slice(index + 1).some((other) => other.kind === maker.kind && other.name === maker.name && other.id === maker.id));
    return { makers, by: [...new Set(makers.map((maker) => maker.kind))] };
  }

  /**
   * Whether the arrangement, now or as a commit took it, differs from the last commit for the
   * sections in both: where their files are, their order, and the folders with their names. A
   * section that is new or deleted isn't an arrangement change; it comes and goes with its text.
   */
  private layoutChanged(files: ReadonlyMap<string, string> = this.files, tree: readonly TreeItem[] = this.tree): boolean {
    const both = new Set([...files.keys()].filter((id) => this.headFiles.has(id)));
    for (const id of both) if (files.get(id) !== this.headFiles.get(id)) return true;
    return !sameTree(pruneTree(tree, both), pruneTree(this.headTree, both));
  }

  /**
   * Commits that changed a section, newest first. It follows the section's ID back through moves,
   * where a path-based history (like Git without --follow) would stop.
   */
  async sectionHistory(id: string, limit: number): Promise<CommitSummary[]> {
    const listed = new Map<string, Map<string, string>>();
    const filesAt = async (oid: string) => {
      if (!listed.has(oid)) listed.set(oid, await this.repo.filesAt(oid));
      return listed.get(oid)!;
    };
    const found: CommitSummary[] = [];
    let rel = this.headFiles.get(id);
    for (let oid = this.head; oid && rel && found.length < limit; ) {
      const parent = this.parents.get(oid);
      const blob = (await filesAt(oid)).get(rel);
      if (blob === undefined) break;
      const before = parent ? await filesAt(parent) : new Map<string, string>();
      if (before.get(rel) !== blob) {
        const commit = this.commits.find((candidate) => candidate.oid === oid);
        if (commit) found.push(commit);
        // It arrived at this path here: moved from where the parent had it, or new.
        if (!before.has(rel)) rel = parent ? (await this.snapshotOf(parent)).files.get(id) : undefined;
      }
      oid = parent;
    }
    return found;
  }

  /**
   * The last commit that changed each section, by ID, for the notebook's overview, like the
   * commit beside each file on a repository's page on GitHub. A move counts as a change. One walk
   * back through history, stopping as soon as every section has its commit, so it costs little
   * in a notebook whose sections were all edited lately.
   */
  async lastCommits(): Promise<Map<string, CommitSummary>> {
    const found = new Map<string, CommitSummary>();
    // Each section's file at the commit being looked at; a section new since the last commit has none.
    let rels = new Map([...this.headFiles].filter(([id]) => this.sections.has(id)));
    for (let oid = this.head; oid && rels.size; ) {
      const parent = this.parents.get(oid);
      const files = await this.repo.filesAt(oid);
      const before = parent ? await this.repo.filesAt(parent) : new Map<string, string>();
      const commit = this.commits.find((candidate) => candidate.oid === oid);
      const next = new Map<string, string>();
      for (const [id, rel] of rels) {
        // Unchanged here; a section that arrived at this path (new or moved) has none in the parent.
        if (before.get(rel) === files.get(rel)) next.set(id, rel);
        else if (commit) found.set(id, commit);
      }
      rels = next;
      oid = parent;
    }
    return found;
  }

  /**
   * What a commit changed, section by section, for the History panel: each section it touched with
   * how many blocks it added, edited, moved and removed, and whether it changed the arrangement,
   * the AI instructions or the notebook's own details. A commit never changes, so the answer is
   * kept for as long as the engine runs.
   */
  async commitDetails(ref: string): Promise<CommitDetails> {
    const oid = this.resolveCommit(ref);
    if (!oid || !this.parents.has(oid)) throw new UserError(`No commit "${ref}". Use a number from history, such as #3.`);
    const kept = this.commitDetailsKept.get(oid);
    if (kept) return kept;

    const parent = this.parents.get(oid);
    const after = await this.snapshotOf(oid);
    const before: Snapshot = parent ? await this.snapshotOf(parent) : { sections: new Map(), files: new Map() };
    const [foldersAfter, foldersBefore] = [placesOf(after.files), placesOf(before.files)];
    const sections: CommitSection[] = [];
    // In the order the commit left them, then the sections it deleted.
    for (const id of new Set([...after.sections.keys(), ...before.sections.keys()])) {
      const was = before.sections.get(id);
      const made = after.sections.get(id);
      const moved = was !== undefined && made !== undefined && foldersBefore.get(id) !== foldersAfter.get(id);
      const counts = countChanges(diffBlocks(was ?? [], made ?? []));
      if (was && made && !moved && !counts.added && !counts.modified && !counts.moved && !counts.removed) continue;
      const what = !was ? 'made' : !made ? 'deleted' : moved ? 'moved' : undefined;
      sections.push({
        id,
        title: sectionTitle(made ?? was ?? []) || id,
        folder: (made ? foldersAfter.get(id) : foldersBefore.get(id)) ?? '',
        added: counts.added,
        edited: counts.modified,
        moved: counts.moved,
        removed: counts.removed,
        ...(what ? { what } : {}),
      });
    }

    const read = (commit: string | undefined, rel: string) => (commit ? this.repo.readAt(commit, rel) : Promise.resolve(undefined));
    const [metaAfter, metaBefore] = [parseMeta(await read(oid, LAYOUT.meta)), parseMeta(await read(parent, LAYOUT.meta))];
    const [treeAfter, treeBefore] = [await this.treeAt(oid, after), parent ? await this.treeAt(parent, before) : undefined];
    // Compared for the sections in both, as the arrangement's own pending change is: a new or deleted section isn't a rearrangement.
    const both = new Set([...after.files.keys()].filter((id) => before.files.has(id)));
    const layout =
      treeAfter !== undefined &&
      treeBefore !== undefined &&
      (!sameTree(pruneTree(treeAfter, both), pruneTree(treeBefore, both)) || !sameNames(folderNames(treeAfter), folderNames(treeBefore)));
    const details: CommitDetails = {
      oid,
      sections,
      layout,
      instructions: parent !== undefined && readInstructions(await read(oid, LAYOUT.agents)) !== readInstructions(await read(parent, LAYOUT.agents)),
      details: parent !== undefined && (metaAfter.name !== metaBefore.name || metaAfter.about !== metaBefore.about || metaAfter.colour !== metaBefore.colour),
    };
    this.commitDetailsKept.set(oid, details);
    return details;
  }

  /** Commit hash for `#12`, `head` or a hash prefix. */
  resolveCommit(ref: string): string | undefined {
    const trimmed = ref.trim();
    if (trimmed === 'head') return this.head;
    const number = /^#?(\d+)$/.exec(trimmed)?.[1];
    if (number) return this.commits.find((commit) => commit.number === Number(number))?.oid;
    return trimmed.length >= 4 ? this.commits.find((commit) => commit.oid.startsWith(trimmed))?.oid : undefined;
  }

  // ---------------------------------------------------------------------------
  // Changes from people (the editor) and from outside tools

  /**
   * A save from the editor, based on `baseVersion` of the section. Anything that changed since
   * (an AI's edit, another window's, an outside edit) is merged in: block by block, and word by
   * word in a block both changed (since 0.7.1). Where both changed the same words, or one deleted
   * a block the other changed, the person's version stays, since they are looking at it, and the
   * other is kept for them as a conflict, its maker told. `from` gives, for blocks the editor
   * pinned (core/after-save.ts), the older version the person's edit started from. Returns the
   * merged blocks when they differ from the save.
   *
   * A base this engine doesn't know (from before it started, or older than the kept versions)
   * can't be merged safely, so nothing changes and the reply is stale, with the current text; the
   * editor then merges its words into that text and saves again.
   *
   * `by` is the person whose save it is (since 0.8.0); by default the own person. Where their save
   * met another person's words, those are kept for that person; where it met an AI's, for them.
   */
  save(id: string, baseVersion: string, incoming: Block[], from: readonly Block[] = [], by?: Person): SaveReply {
    const section = this.sections.get(id);
    if (!section) throw new UserError(`No section "${id}".`);
    const base = section.versions.get(baseVersion);
    if (!base) return { version: section.version, blocks: section.blocks, stale: true };
    const actor = personActor(by);
    const me = this.noteActor(actor);
    const saved = restoreIds(incoming, section.blocks, this.taken);
    const before = section.blocks;
    const { blocks, clashes } = mergeEdits(base, before, saved, new Map(from.map((block) => [block.id, block])));
    // Who made the other versions is read before this save is logged on top of them.
    const now = Date.now();
    const kept = clashes.map((clash) => this.conflictOf(id, clash, before, blocks, now, me));
    const changed = this.update(id, blocks, actor, { told: new Set(clashes.map((clash) => clash.id)) });
    for (const blockId of changed) this.typing.set(blockId, { at: now, by: me });
    if (changed.length) this.peopleHere.set(me, { section: id, at: now });
    for (const record of kept) this.keepConflict(record);
    return { version: section.version, blocks: sameBlocks(blocks, saved) ? undefined : blocks };
  }

  /**
   * A person is typing in these blocks of a section now (by default the own person): the editor says
   * so every few seconds while they type, and AIs leave those blocks alone until TYPING_GUARD_MS
   * after (since 0.7.1). Blocks the section doesn't have, such as new ones not saved yet, need no guard.
   */
  typingIn(id: string, blocks: readonly string[], by?: Person): void {
    const section = this.sections.get(id);
    if (!section) return;
    const me = this.noteActor(personActor(by));
    const now = Date.now();
    for (const [block, typing] of this.typing) if (now - typing.at >= TYPING_GUARD_MS) this.typing.delete(block);
    const here = new Set(section.blocks.map((block) => block.id));
    for (const block of blocks.slice(0, MAX_TYPING_BLOCKS)) if (here.has(block)) this.typing.set(block, { at: now, by: me });
    this.peopleHere.set(me, { section: id, at: now });
  }

  /** Who typed in a block, or saved it, too recently for an AI to change it, by maker key; undefined when nobody did. */
  private typingNow(block: string, now: number): string | undefined {
    const typing = this.typing.get(block);
    return typing && now - typing.at < TYPING_GUARD_MS ? typing.by : undefined;
  }

  // ---------------------------------------------------------------------------
  // Versions kept for the person (since 0.7.1)

  /** The versions kept for one person, by default the own person, oldest first, without their text. */
  conflicts(viewer: Person = this.own): Conflict[] {
    const me = this.personKey(viewer);
    return this.keptFor(me).map(({ theirs: _theirs, base: _base, by, for: _for, savedBy, ...record }) => ({
      ...record,
      by: this.makerOf(by, me),
      ...(savedBy ? { savedBy: this.makerOf(savedBy, me) } : {}),
    }));
  }

  /** A version kept for this person, in full, for its card; another person's isn't theirs to see. */
  conflict(id: string, viewer: Person = this.own): ConflictDetails | undefined {
    const me = this.personKey(viewer);
    const record = this.keptFor(me).find((candidate) => candidate.id === id);
    if (!record) return undefined;
    const { theirs, base, by, for: _for, savedBy, ...rest } = record;
    return {
      ...rest,
      by: this.makerOf(by, me),
      ...(savedBy ? { savedBy: this.makerOf(savedBy, me) } : {}),
      base: { id: record.block, ...base },
      ...(theirs ? { theirs: { id: record.block, ...theirs } } : {}),
    };
  }

  /** A person is done with a version kept for them: they used it, merged it, or don't want it. */
  dismissConflict(id: string, by?: Person): void {
    const me = this.personKey(by);
    if (!this.keptFor(me).some((record) => record.id === id)) throw new UserError('That version is no longer kept.');
    this.keepConflicts((this.state.conflicts ?? []).filter((record) => record.id !== id));
  }

  /** The kept versions not yet 30 days old that are for this person, by maker key. */
  private keptFor(key: string): ConflictRecord[] {
    return this.keptNow().filter((record) => (record.for ?? this.ownKey) === key);
  }

  /**
   * What a clash in a person's save keeps: the other version and who made it, from the change log
   * (`other` is the section before the save, `merged` after it), and the block before it, where its
   * mark goes when the block isn't in the page. `savedBy` is the person saving: an AI's version is
   * kept for them, and a person's for that person, whose words the later save replaced (TD10).
   */
  private conflictOf(section: string, clash: EditClash, other: readonly Block[], merged: readonly Block[], now: number, savedBy: string): ConflictRecord {
    const by = this.changeLog.last(section, clash.id)?.by ?? this.storedMakers(`${section} ${clash.id}`)?.at(-1) ?? this.ownKey;
    const at = merged.findIndex((block) => block.id === clash.id);
    // Where it is, or for a block the person deleted, the nearest block before it that is still there.
    const left = new Set(merged.map((block) => block.id));
    const before = at >= 0 ? merged[at - 1] : other.slice(0, Math.max(0, other.findIndex((block) => block.id === clash.id))).findLast((block) => left.has(block.id));
    return {
      id: newId(),
      section,
      block: clash.id,
      after: before?.id ?? null,
      how: clash.how,
      by,
      for: isPerson(by) ? by : savedBy,
      savedBy,
      at: now,
      ...(clash.other ? { theirs: withoutId(clash.other) } : {}),
      base: withoutId(clash.base),
    };
  }

  /**
   * Keeps a version, and tells the AI's chat whose save replaced its words. A newer one from the same
   * maker for the same block and the same person takes the older one's place: it is that maker's
   * latest word there, and the chat was told of the older one.
   */
  private keepConflict(record: ConflictRecord): void {
    const same = (kept: ConflictRecord) => kept.section === record.section && kept.block === record.block && kept.by === record.by && (kept.for ?? this.ownKey) === record.for;
    this.keepConflicts([...(this.state.conflicts ?? []).filter((kept) => !same(kept)), record]);
    if (isAi(record.by)) this.tell(record.by, { what: record.how, section: record.section, blocks: [record.block], ...(record.savedBy ? { by: record.savedBy } : {}) });
    const [person, by] = [personIdOf(record.by), record.savedBy && personIdOf(record.savedBy)];
    if (person && by && person !== by) {
      const title = sectionTitle(this.sections.get(record.section)?.blocks ?? []) || record.section;
      this.emit('kept', { person, by, section: { id: record.section, title, block: record.block } });
    }
  }

  /** The kept versions not yet 30 days old. */
  private keptNow(): ConflictRecord[] {
    const now = Date.now();
    return (this.state.conflicts ?? []).filter((record) => now - record.at <= CONFLICT_KEPT_MS);
  }

  /** Keeps these, without those older than 30 days, and at most 100, the oldest going first. */
  private keepConflicts(records: ConflictRecord[]): void {
    const now = Date.now();
    const kept = records.filter((record) => now - record.at <= CONFLICT_KEPT_MS).slice(-MAX_CONFLICTS);
    if (kept.length) this.state.conflicts = kept;
    else delete this.state.conflicts;
    this.repoChanged();
  }

  /**
   * A section file changed on disk without Quillipi: another editor, `git pull`, a script. A new file
   * carrying the ID of a section whose own file is gone is that section, moved (as with `git mv`);
   * one carrying the ID of a section whose file is still there is a copy, and gets an ID of its own.
   * A file without an ID in its front matter is taken to carry the one its name gives.
   */
  async fileChanged(rel: string): Promise<void> {
    if (rel === LAYOUT.agents) return this.agentsChanged();
    if (!isSectionFile(rel)) return;
    const text = await this.repo.read(rel);
    if (text === this.written.get(rel)) return; // Quillipi's own write
    const known = idAt(this.files, rel);
    if (text === undefined) {
      this.written.delete(rel);
      if (known) {
        this.dropSection(known, this.ownKey);
        await this.arrangeFromFiles();
      }
      return;
    }
    this.written.set(rel, text);
    const source = parseSection(text);
    let id = known;
    let moved = false;
    if (!id) {
      // The ID in its front matter, or else the one its name gives, as when a tool dropped the front matter.
      const claimed = frontMatterId(source.frontMatter) ?? (slugify(stemOf(rel)) || undefined);
      const elsewhere = claimed === undefined ? undefined : this.files.get(claimed);
      if (claimed && elsewhere && (await this.repo.read(elsewhere)) === undefined) {
        id = claimed;
        moved = true;
        this.written.delete(elsewhere);
        this.files.set(id, rel);
        this.touchLayout({ kind: 'person' });
      } else if (claimed && !this.files.has(claimed)) {
        id = claimed;
      } else {
        id = uniqueName(slugify(stemOf(rel)) || 'untitled', (name) => this.files.has(name) || this.sections.has(name));
      }
    }
    const existing = this.sections.get(id);
    const read = await this.readSection(source, id, existing?.blocks ?? this.headSections.get(id) ?? [], (src) => this.repo.read(src));
    if (!existing) {
      this.sections.set(id, this.newState(read.blocks, read.frontMatter));
      this.files.set(id, rel);
      this.onDisk.set(id, read.blocks);
      await this.arrangeFromFiles();
    } else {
      const { blocks } = mergeBlocks(this.onDisk.get(id) ?? existing.blocks, existing.blocks, read.blocks);
      this.onDisk.set(id, read.blocks);
      existing.frontMatter = read.frontMatter;
      this.update(id, blocks, { kind: 'person' });
      if (moved) await this.arrangeFromFiles();
    }
    // A file without its ID, or with another section's, gets the right one written back.
    if (serializeSection(read) !== text) this.scheduleWrite(id);
  }

  /** Adds a section with its title as a heading, credited to whoever made it, so an agent's commit includes it. */
  async createSection(title: string, folder = '', actor: Actor = { kind: 'person' }): Promise<string> {
    return (await this.organize([{ op: 'section', title, in: folder }], actor)).created[0]!;
  }

  /**
   * Makes sections and folders, moves them, and renames folders, all or nothing: every op is tried
   * on a copy of the arrangement, and nothing changes unless they all work. Deleting is for the
   * person only, through deleteSection and deleteFolder.
   */
  async organize(ops: readonly OrganizeOp[], actor: Actor): Promise<Organized> {
    if (!ops.length) throw new UserError('Say what to organize.');
    // Two AIs asked for the same section at once make one, not "pricing" and "pricing-2" (since 0.7.0).
    const me = actor.kind === 'agent' ? aiKey(actor) : undefined;
    const twin = me === undefined ? undefined : (folder: string, title: string) => this.sectionTitled(folder, title, me);
    const plan = new Arrangement(this.tree, this.files, (id) => this.sections.has(id) || this.headFiles.has(id), twin);
    const lines = ops.map((op, index) => {
      try {
        return plan.apply(op);
      } catch (error) {
        if (error instanceof UserError && ops.length > 1) throw new UserError(`Op ${index + 1}: ${error.message} Nothing changed.`);
        throw error;
      }
    });

    // Every change in memory happens at once, before any file is written, so a call that comes in
    // while the files are being written sees the whole arrangement or none of it.
    const moves = [...new Set(plan.moved)].filter((id) => this.files.has(id) && this.files.get(id) !== plan.files.get(id)).map((id) => [id, plan.files.get(id)!] as const);
    const left = moves.map(([id]) => this.files.get(id)!);
    for (const [id, rel] of moves) this.files.set(id, rel);
    for (const { id } of plan.created) {
      this.sections.set(id, this.newState([], withFrontMatterId(undefined, id)));
      this.files.set(id, plan.files.get(id)!);
    }
    this.tree = plan.tree;
    if (plan.arranged) this.touchLayout(actor);
    this.noteMoves(plan.sectionMoves, this.keyOf(actor));
    for (const { id, title } of plan.created) {
      // The title is plain text, written as the editor would write it, so it shows exactly as typed.
      const heading: Block = { id: newId(this.taken), type: 'h1', text: plainInline(title) };
      this.taken.add(heading.id);
      this.update(id, [heading], actor);
    }
    await this.writeMoves(moves.map(([id]) => id), left);
    await this.writeMeta();
    this.repoChanged();
    return { lines, created: plan.created.map(({ id }) => id) };
  }

  /**
   * Notes who moved these sections (since 0.7.3). When someone else moved one after an AI did, that
   * AI's chat is told in its next reply where the section is now, so it doesn't keep moving it back
   * unaware. Forgotten once the arrangement is committed, and after a week.
   */
  private noteMoves(ids: readonly string[], by: string): void {
    if (!ids.length) return;
    const now = Date.now();
    const moves = Object.fromEntries(Object.entries(this.state.moves ?? {}).filter(([, move]) => now - move.at < MOVE_KEPT_MS));
    for (const id of new Set(ids)) {
      const before = moves[id];
      if (before && before.by !== by && isAi(before.by)) this.tell(before.by, { what: 'moved', section: id, by, to: folderOf(this.files.get(id) ?? '') });
      // Deleted first, so the latest move is last and the oldest go first past the limit.
      delete moves[id];
      moves[id] = { by, at: now };
    }
    const kept = Object.entries(moves).slice(-MAX_MOVES);
    if (kept.length) this.state.moves = Object.fromEntries(kept);
    else delete this.state.moves;
    this.repoChanged();
  }

  /**
   * A section in a folder with a title, as an AI would ask for a new one: its ID, and who made it
   * and when, as `me` reads it, while it is new since the last commit.
   */
  private sectionTitled(folder: string, title: string, me: string): { id: string; made?: string } | undefined {
    const wanted = comparableTitle(title);
    for (const [id, rel] of this.files) {
      if (folderOf(rel) !== folder || comparableTitle(sectionTitle(this.sections.get(id)?.blocks ?? [])) !== wanted) continue;
      const first = this.headFiles.has(id) ? undefined : this.changeLog.firstAdded(id);
      return first ? { id, made: `made by ${this.whoFor(first.by, me)} ${formatAgo(first.at, Date.now())}` } : { id };
    }
    return undefined;
  }

  /** Deletes a section, as a person (by default the own person). Its removal is an uncommitted change like any other. */
  async deleteSection(id: string, by?: Person): Promise<void> {
    if (!this.files.has(id)) throw new UserError(`No section "${id}".`);
    const rel = this.dropSection(id, this.noteActor(personActor(by)));
    this.tree = placeTree(this.tree, this.places());
    await this.removeFiles([rel]);
    await this.arrangeFromFiles();
  }

  /** Deletes a folder and everything in it, as a person (by default the own person). Returns how many sections went with it. */
  async deleteFolder(ref: string, by?: Person): Promise<number> {
    const path = folderPathOf(ref);
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    const items = folderItems(this.tree, parent);
    const at = items?.findIndex((item) => typeof item !== 'string' && joinPath(parent, item.folder) === path) ?? -1;
    if (!path || !items || at < 0) throw new UserError(`No folder "${ref}".`);
    const actor = personActor(by);
    const me = this.noteActor(actor);
    const inside = [...this.files].filter(([, rel]) => rel.startsWith(`${LAYOUT.sections}/${path}/`)).map(([id]) => id);
    const removed = inside.map((id) => this.dropSection(id, me));
    items.splice(at, 1);
    this.tree = placeTree(this.tree, this.places());
    this.touchLayout(actor);
    await this.removeFiles(removed);
    await this.arrangeFromFiles();
    return inside.length;
  }

  /**
   * Includes or leaves out one change from a person's next commit (by default the own person's).
   * Ticking a change that isn't theirs to take by default, someone else's, an AI's still at work or
   * one that was sent back, is remembered until someone else changes it again (since 0.8.0 for others'
   * changes). Someone who
   * can't review the notebook (`review` false, since 0.10.0) can tick only a change they made, alone
   * or with others: committing other people's work is for those who can review.
   */
  setIncluded(section: string, key: string, included: boolean, by?: Person, review = true): void {
    const change = this.pending(by, review).find((candidate) => candidate.section === section && candidate.key === key);
    if (included && !review && change?.others) throw new UserError('Only people who can review this notebook commit other people’s changes. Ask one of them, or whoever made it.');
    const me = this.noteActor(personActor(by));
    const full = `${section} ${key}`;
    const leftOut = new Set(this.state.leftOut?.[me]);
    const ticked = new Set(this.state.tickedBy?.[me]);
    if (included) {
      leftOut.delete(full);
      // A change that isn't theirs to take by default is taken only while they keep it ticked.
      if (change && (change.working !== undefined || change.sentBack || !this.theirsAlone(this.makerKeys(section, key), me))) ticked.add(full);
    } else {
      leftOut.add(full);
      ticked.delete(full);
    }
    this.state.leftOut = keepFor(this.state.leftOut, me, [...leftOut]);
    this.state.tickedBy = keepFor(this.state.tickedBy, me, [...ticked]);
    this.repoChanged();
  }

  /** Stores an image under a name made from its content, so the same image is stored once. */
  async addAsset(bytes: Uint8Array, extension: string): Promise<string> {
    const rel = `${LAYOUT.assets}/${(await digestHex('SHA-256', bytes)).slice(0, 16)}.${extension}`;
    if ((await this.repo.readBytes(rel)) === undefined) await this.repo.write(rel, bytes);
    return rel;
  }

  // ---------------------------------------------------------------------------
  // Changes from agents

  /** Applies an agent's patch to one section and returns the text reply for the agent. */
  agentPatch(id: string, ops: PatchOp[], agent: AgentRef): string {
    return this.agentPatchSections([{ path: id, ops }], agent).text;
  }

  /**
   * Applies an agent's edits to one or more sections, all or nothing: if any op anywhere can't be
   * applied, no section changes, and the reply lists the ops that couldn't, by number, saying why,
   * and that the others were fine. An op based on an older version of a block is merged with what
   * changed since (since 0.7.0); `merged` and `clashed` count those that were, and those refused
   * because someone else changed the same words.
   */
  agentPatchSections(edits: readonly SectionEdit[], agent: AgentRef): { ok: boolean; text: string; merged: number; clashed: number } {
    const actor = agentActor(agent);
    const me = this.seeAgent(actor);
    // Each section's ops in the order given, with their numbers in the call, so a reply can name them.
    const joined = new Map<string, { ops: PatchOp[]; numbers: number[] }>();
    let count = 0;
    for (const { path, ops } of edits) {
      const entry = joined.get(path) ?? { ops: [], numbers: [] };
      for (const op of ops) {
        entry.ops.push(op);
        entry.numbers.push(++count);
      }
      joined.set(path, entry);
    }
    const several = joined.size > 1;
    const none = { merged: 0, clashed: 0 };

    const missing = [...joined.keys()].filter((path) => !this.sections.has(path));
    if (missing.length) {
      const named = missing.map((path) => {
        const gone = this.changeLog.deletedSection(path);
        return gone ? `"${path}" (${this.whoFor(gone.by, me)} deleted it ${formatAgo(gone.at, Date.now())})` : `"${path}"`;
      });
      return { ok: false, text: `✗ no section ${named.join(', ')}. Call map to see the sections.${several ? ' Nothing changed.' : ''}`, ...none };
    }
    // A block someone is typing in (since 0.7.1, named since 0.8.0), or one held for AIs after an edit
    // war (since 0.7.3), is left alone, said op by op as other failures are.
    const now = Date.now();
    const blocked: { number: number; line: string; held: boolean }[] = [];
    for (const [path, { ops, numbers }] of joined) {
      ops.forEach((op, index) => {
        if (!('id' in op)) return;
        const label = count > 1 ? `op ${numbers[index]}${several ? ` in ${path}` : ''} · ` : '';
        const typist = this.typingNow(op.id, now);
        if (typist) {
          blocked.push({ number: numbers[index]!, held: false, line: `✗ ${label}^${op.id}: ${this.nameOf(typist)} is typing in it now${count > 1 ? '.' : ', so nothing changed. Try again in a few seconds, or edit other blocks.'}` });
          return;
        }
        const hold = this.holdsNow(now).find((candidate) => candidate.section === path && candidate.block === op.id);
        if (!hold) return;
        const why = `held for AIs for ${minutesLeft(hold.until, now)}, since ${this.pair(hold.between, me)} kept undoing each other in it`;
        // An organization key has no person of its own: anyone in its organization can still edit it (since 0.11.2).
        const org = this.orgNameOf(me);
        const person = this.personNameOf(me);
        const ask = org ? `People in ${org} can still edit it: edit other blocks, or ask one of them.` : `${person} can still edit it: edit other blocks, or ask ${person}.`;
        blocked.push({ number: numbers[index]!, held: true, line: `✗ ${label}^${op.id}: ${why}${count > 1 ? '.' : `, so nothing changed. ${ask}`}` });
      });
    }
    if (blocked.length) {
      const lines = blocked.map((entry) => entry.line);
      if (count > 1) {
        const numbers = blocked.map((entry) => entry.number);
        const which = numbers.length === 1 ? `op ${numbers[0]}` : `ops ${numbers.slice(0, -1).join(', ')} and ${numbers.at(-1)}`;
        // Typing stops in a few seconds; a hold lasts minutes.
        const soon = blocked.every((entry) => !entry.held);
        if (numbers.length === count) lines.push(soon ? 'Nothing was applied. Try again in a few seconds.' : 'Nothing was applied.');
        else lines.push(soon ? `Nothing was applied. Send the call again in a few seconds, or now without ${which}.` : `Nothing was applied. Send the call again without ${which}.`);
      }
      return { ok: false, text: lines.join('\n'), ...none };
    }

    // Try every section on a copy of the IDs in use, so new IDs stay unique across sections and a
    // failed call reserves none of them.
    const taken = new Set(this.taken);
    const results = [...joined].map(([path, { ops, numbers }]) => ({ path, numbers, result: applyPatch(this.sections.get(path)!.blocks, ops, taken, this.pastOf(path, me)) }));
    const ok = results.every(({ result }) => result.ok);
    const all = results.flatMap(({ result }) => result.ops);
    const merged = all.filter((op) => op.merged).length;
    const clashed = all.filter((op) => op.clashed).length;
    for (const { path } of results) this.logActivity(actor.agent, `edited ${path}${ok ? '' : ' (failed)'}`);

    if (!ok) {
      // Only the ops that failed, each by its number when there are several, then what to do.
      const lines: string[] = [];
      const failed: number[] = [];
      for (const { path, numbers, result } of results) {
        result.ops.forEach((op, index) => {
          if (op.ok) return;
          failed.push(numbers[index]);
          const label = count > 1 ? `op ${numbers[index]}${several ? ` in ${path}` : ''} · ` : '';
          lines.push(op.lines[0]!.replace(/^✗ /, `✗ ${label}`), ...op.lines.slice(1));
        });
      }
      if (count > 1) {
        const fine = count - failed.length;
        const which = failed.length === 1 ? `op ${failed[0]}` : `ops ${failed.slice(0, -1).join(', ')} and ${failed.at(-1)}`;
        lines.push(fine ? `Nothing was applied. The other ${fine === 1 ? 'op was' : `${fine} ops were`} fine: send the call again with ${which} redone.` : 'Nothing was applied.');
      }
      return { ok, text: lines.join('\n'), merged, clashed };
    }

    const lines: string[] = [];
    for (const { path, result } of results) {
      if (several) lines.push(`${path}:`);
      lines.push(...(several ? result.lines.map((line) => `  ${line}`) : result.lines));
    }
    for (const id of taken) this.taken.add(id);
    for (const { path, result } of results) this.update(path, result.blocks, actor);

    const changed = results.flatMap(({ result }) => result.blocks.filter((block) => result.touched.includes(block.id)));
    const others = this.sectionIds()
      .filter((other) => !joined.has(other))
      .map((other) => ({ id: other, blocks: this.sections.get(other)?.blocks ?? [] }));
    const related = relatedBlocks(changed, others);
    if (related.length) lines.push('', renderHits('These blocks in other sections mention the same things. Check whether they need the same change:', related));
    return { ok, text: lines.join('\n'), merged, clashed };
  }

  /**
   * What a patch of one section may ask about its past, from the change log: earlier versions of its
   * blocks (and the last commit's), who changed them since, and who deleted or added them, named as
   * the AI that patches (`me`) reads them.
   */
  private pastOf(section: string, me: string): PatchPast {
    const doers = (changes: readonly LogEntry[]): Doers | undefined =>
      changes.length ? { names: [...new Set(changes.map((change) => this.whoFor(change.by, me)))], when: formatAgo(changes.at(-1)!.at, Date.now()) } : undefined;
    const committed = (id: string) => this.blocksAtHead(section).find((block) => block.id === id);
    return {
      version: (id, hash) => {
        const head = committed(id);
        return this.changeLog.version(section, id, hash) ?? (head && blockHash(head) === hash ? head : undefined);
      },
      changedSince: (id, hash) => {
        const since = this.changeLog.since(section, id, hash);
        return since && doers(since);
      },
      deleted: (id) => {
        const last = this.changeLog.last(section, id);
        return last?.how === 'deleted' ? { ...doers([last])!, after: last.after ?? null } : undefined;
      },
      addedByOther: (id) => {
        const added = committed(id) ? undefined : this.changeLog.added(section, id);
        return added && added.by !== me ? doers([added]) : undefined;
      },
      addedWith: (id, hash) => {
        const changes = new Set((this.changeLog.since(section, id, hash) ?? []).map((change) => change.n));
        const blocks = this.sections.get(section)?.blocks ?? [];
        const at = blocks.findIndex((candidate) => candidate.id === id);
        const after: string[] = [];
        for (const block of at < 0 ? [] : blocks.slice(at + 1)) {
          const added = this.changeLog.added(section, block.id);
          if (!added || !changes.has(added.n)) break;
          after.push(block.id);
        }
        return after;
      },
    };
  }

  /**
   * Commits the agent's own changes: those its chat (its visit) made last, where no person also
   * made changes, as they are when it asks (since 0.6.2): whatever anyone changes while the commit
   * waits its turn stays theirs. A change another AI, or another chat of the same app, made after
   * it is left for that one to commit, crediting it, and one a person also made is left for the
   * person. `adopt` names other visits of the same app whose changes go in too: v0, the app's
   * shared visit, at any time, and an earlier chat once it has been idle for 30 minutes. `sections`
   * narrows the commit to some sections, like committing some files; the arrangement goes in only
   * without it. Risky changes (long deletions, big cuts) wait until the person approves them, a
   * whole section with one at a time. Changes from before 0.6.0, whose AI isn't known, go with any
   * AI's commit, as they did then. The reply says what went in, what waits, and what was left for whom.
   *
   * `review` is for an AI whose commits wait for the person (Commits wait for you, since 0.7.4):
   * every change it would commit waits for review, the folders and order included, so nothing it
   * does reaches the history until someone approves it. Since 0.11.0 `rule` names the rule that
   * holds them when it isn't the AI's own mode, such as "Acme’s rule for AIs", which its reasons say;
   * and its commit waits for the person the AI works for, not always the own person. Since 0.13.0
   * `reviewers` says the notebook's own review rule does: only someone who can review it answers.
   *
   * What waits is one commit, whatever sections it changes, sealed as it is now (since 0.13.0,
   * waiting.ts). An AI that changed the same blocks again and commits again joins what already waited:
   * one commit, with the newest words; and what it took back out of the text itself leaves it.
   */
  async agentCommit(message: string, agent: AgentRef, options: { adopt?: readonly string[]; sections?: readonly string[]; review?: boolean; rule?: string; reviewers?: boolean } = {}): Promise<string> {
    const actor = agentActor(agent);
    const me = this.seeAgent(actor);
    const notes: string[] = [];
    const takes = new Set([me, EARLIER_AI, ...this.adopted(actor, options.adopt ?? [], notes)]);
    const only = options.sections?.length ? this.namedSections(options.sections, notes) : undefined;
    const last = (keys: readonly string[]) => keys.at(-1)!;
    const madeLast = (keys: readonly string[]) => takes.has(last(keys));
    const madeAny = (keys: readonly string[]) => keys.some((key) => takes.has(key));
    // No AI commits a person's words: a block anyone changed besides AIs waits for a person.
    const byPeople = (keys: readonly string[]) => keys.some(isPerson);
    const ours = (keys: readonly string[]) => madeLast(keys) && !byPeople(keys);
    // A commit of its own that waited for a cut it has put back since has no reason to wait any more: its changes go in now.
    const theirs = () => (this.state.waiting ?? []).filter((record) => takes.has(record.by) && !this.answering.has(record.id));
    if (!options.review) for (const record of theirs()) if (this.risksNothing(record)) this.leaveWaiting(record, 'taken-back', me);
    const all = this.pending().map((change) => ({ change, keys: this.makerKeys(change.section, change.key) }));
    const pending = only ? all.filter(({ change }) => only.has(change.section)) : all;
    // What it asked for that waits: words of its own on top of those join them, everything else there waits for the answer.
    const own = theirs();
    const asked = new Set(own.map((record) => record.id));
    const free = (change: PendingChange) => !change.held || (change.newer === true && asked.has(change.waits!));
    const mine = pending.filter(({ change, keys }) => ours(keys) && free(change)).map(({ change }) => change);
    const outside = only ? all.filter(({ change, keys }) => !only.has(change.section) && ours(keys) && free(change)).map(({ change }) => change) : [];
    const forPeople = pending.filter(({ change, keys }) => !change.held && madeAny(keys) && byPeople(keys));
    const waiting = pending.filter(({ change, keys }) => madeAny(keys) && change.held && !(ours(keys) && free(change))).map(({ change }) => change);
    // Blocks of a commit of its own that waits, which it has taken back out of the text since: they leave that commit.
    const undone = new Set(only ? [] : own.flatMap((record) => this.undoneIn(record, all.map(({ change }) => change), (key) => takes.has(key))));
    const forOthers = pending.filter(({ change, keys }) => !change.held && madeAny(keys) && !madeLast(keys) && !byPeople(keys));
    // Work of this app's other chats that this one never touched, which it may adopt.
    const app = connectionKey(me);
    const adoptable = pending.filter(({ keys }) => !madeAny(keys) && !byPeople(keys) && connectionKey(last(keys)) === app);
    const reviewer = this.personNameOf(me);
    // An organization key's work waits for anyone who can review it, since it has no person (since 0.11.2).
    const org = this.orgNameOf(me);
    const lines: string[] = [];
    const included = new Set<string>();
    const wait = new Set<string>();
    const risky: string[] = [];

    for (const section of new Set(mine.map((change) => change.section))) {
      const items = mine.filter((change) => change.section === section);
      const found = section === LAYOUT_CHANGE.section ? [] : reviewReasons(this.blocksAtHead(section), this.sections.get(section)?.blocks ?? [], new Set(items.map((change) => blockIdOf(change.key))));
      risky.push(...found);
      // More words for a commit that waits wait with it.
      const waits = options.review || found.length > 0 || items.some((change) => change.held);
      for (const change of items) (waits ? wait : included).add(`${section} ${change.key}`);
    }

    if (wait.size || undone.size) {
      const why = !options.review ? [] : [options.reviewers ? RULE_REASONS.ai : options.rule ? `waits for review under ${options.rule}` : REVIEW_REASON];
      const about = new Set([...undone, ...[...wait].map((full) => slotOf(...splitKey(full)))]);
      const { record, joined } = this.ask(wait, message, me, { agent: actor.agent, reasons: [...why, ...risky], undone, join: own.filter((other) => slotsOf(other).some((slot) => about.has(slot))) });
      const places = andList([...new Set([...wait].map((full) => splitKey(full)[0]))].map((section) => section || 'the folders and order'));
      const also = risky.length ? `, and it ${risky.join('; ')}` : '';
      if (wait.size && record) {
        lines.push(
          options.reviewers
            ? `⏸ held the changes to ${places} for review: every AI commit here waits until someone who can review it approves${also}`
            : !options.review
              ? `⏸ held the changes to ${places} for ${org ? `someone in ${org} who can review it` : `${reviewer} to review`}: ${risky.join('; ') || 'they belong to a commit that waits'}`
              : options.rule
                ? `⏸ held the changes to ${places} for review: every AI commit here waits under ${options.rule}, until ${org ? '' : `${reviewer} or `}someone who can review it approves${also}`
                : `⏸ held the changes to ${places} for ${org ? 'review' : `${reviewer} to review`}: every commit of yours here waits for ${org ? `someone in ${org} who can review it` : `${reviewer}'s review`}${also}`,
        );
      }
      // One commit waits, not two, when it is about the same blocks.
      for (const other of joined) {
        lines.push(
          record
            ? `${wait.size ? 'They join' : 'Took what you undid out of'} your commit that already waited, "${firstLine(other.message)}", which holds ${changeCount(Object.keys(record.parts).length)} now.`
            : `Took back your commit that waited, "${firstLine(other.message)}": nothing of it is in the text any more.`,
        );
      }
    }

    if (included.size) {
      // Its Git author is the person it works for (since 0.8.0), and the trailers name the AI.
      const commit = await this.commitKeys(included, message, { key: me, agent: actor.agent, author: this.personOf(me) });
      if (commit) {
        lines.unshift(`✓ committed #${commit.number}: ${message}`);
        const credited = [...(commit.coAgents ?? []), ...(commit.coAuthors ?? [])];
        if (credited.length) lines.splice(1, 0, `Also credited: ${credited.join(', ')}, whose changes it holds.`);
        const record = this.state.visits?.[me];
        if (record) {
          record.committed = { oid: commit.oid, message: message.trim(), at: Date.now() };
          record.commits = [...(record.commits ?? []), commit.oid].slice(-MAX_COMMITS_KEPT);
        }
      }
    }
    if (!lines.length) lines.push(this.nothingToCommit(me, message, only));
    lines.push(...notes);
    // Grouped by the people who also changed them, who commit them.
    for (const [people, items] of groupBy(forPeople, ({ keys }) => andList([...new Set(keys.filter(isPerson).map((key) => this.nameOf(key)))]))) {
      const changes = items.map(({ change }) => change);
      lines.push(`Left ${changeCount(changes.length)} uncommitted for ${people}, who also changed ${them(changes.length)}: ${changeList(changes)}.`);
    }
    for (const [key, items] of groupBy(forOthers, ({ keys }) => last(keys))) {
      const changes = items.map(({ change }) => change);
      lines.push(`Left ${changeCount(changes.length)} uncommitted for ${this.whoFor(key, me)}, who changed ${them(changes.length)} after you and will credit you: ${changeList(changes)}.`);
    }
    if (waiting.length) {
      lines.push(`${changeCount(waiting.length)} you worked on ${waiting.length === 1 ? 'waits' : 'wait'} for review: ${changeList(waiting)}. You're told here how it is answered.`);
    }
    if (outside.length) {
      lines.push(`${changeCount(outside.length)} of yours ${outside.length === 1 ? 'is' : 'are'} outside the sections you named: ${changeList(outside)}.`);
    }
    for (const [key, items] of groupBy(adoptable, ({ keys }) => last(keys))) {
      const visit = visitOf(key);
      const record = this.state.visits?.[key];
      if (!visit && actor.visit) {
        lines.push(`${items.length} change(s) are under your app's shared visit v0, made without passing a visit; pass adopt: ["v0"] to commit them if they are yours.`);
      } else if (visit && record && Date.now() - record.last >= IDLE_VISIT_MS) {
        lines.push(`${items.length} change(s) are from your earlier chat ${visit}, idle ${formatAgo(record.last, Date.now()).replace(/ ago$/, '')}; pass adopt: ["${visit}"] to commit them.`);
      }
    }
    this.logActivity(actor.agent, lines[0]!);
    this.repoChanged();
    return lines.join('\n');
  }

  /** The sections an AI named for its commit, by ID. Says which names match none. */
  private namedSections(names: readonly string[], notes: string[]): Set<string> {
    const found = new Set<string>();
    for (const name of names) {
      const id = this.resolveSection(name);
      if (id) found.add(id);
      else notes.push(`No section "${name.trim().slice(0, 60)}".`);
    }
    return found;
  }

  /** What an AI with nothing of its own to commit is told: its last commit, when it asked for the same commit again just now. */
  private nothingToCommit(me: string, message: string, only?: ReadonlySet<string>): string {
    const previous = this.state.visits?.[me]?.committed;
    const repeat = previous && previous.message === message.trim() && Date.now() - previous.at < REPEAT_MS;
    const commit = repeat ? this.commits.find((candidate) => candidate.oid === previous.oid) : undefined;
    if (commit) return `Already committed as #${commit.number}.`;
    return only ? `Nothing of yours to commit in ${[...only].join(', ') || 'those sections'}.` : 'Nothing of yours to commit.';
  }

  /** The maker keys of the visits an AI asked to adopt that it may: its app's, and idle unless v0. Says why of any it may not. */
  private adopted(actor: AgentActor, asked: readonly string[], notes: string[]): string[] {
    const keys: string[] = [];
    for (const raw of new Set(asked.map(cleanVisit))) {
      const visit = raw === 'v0' ? undefined : raw;
      if (visit === actor.visit) continue;
      if (visit !== undefined && !VISIT_ID.test(visit)) {
        notes.push(`Can't adopt "${raw.slice(0, 20)}": a visit is v0 or v and 4 letters or digits, such as v7k2.`);
        continue;
      }
      const key = aiKey({ ...actor, visit });
      const record = this.state.visits?.[key];
      if (visit && !record) notes.push(`Can't adopt ${visit}: your app has no chat ${visit} in this notebook.`);
      else if (visit && record && Date.now() - record.last < IDLE_VISIT_MS) {
        notes.push(`Can't adopt ${visit} yet: it called ${formatAgo(record.last, Date.now())}, so it may still be at work. A chat can be adopted after 30 idle minutes.`);
      } else keys.push(key);
    }
    return keys;
  }

  // ---------------------------------------------------------------------------
  // Calls that come twice (since 0.7.0)

  /** The reply to the same writing call made by the same chat in the last 5 minutes, when it was applied, and when. */
  repeatedCall(agent: AgentRef, call: string): { reply: string; at: number } | undefined {
    const by = aiKey(agentActor(agent));
    const now = Date.now();
    return this.state.replies?.find((kept) => kept.by === by && kept.call === call && now - kept.at < REPEAT_MS);
  }

  /** Keeps a writing call's reply for 5 minutes, so the same call made again, as by an app retrying after a timeout, is answered with it instead of being applied twice. */
  rememberCall(agent: AgentRef, call: string, reply: string): void {
    const by = aiKey(agentActor(agent));
    const now = Date.now();
    const kept = (this.state.replies ?? []).filter((entry) => now - entry.at < REPEAT_MS && !(entry.by === by && entry.call === call));
    this.state.replies = [...kept, { by, call, at: now, reply }].slice(-MAX_REPLIES);
    this.repoChanged();
  }

  /** A person took these makers' changes out again (since 0.13.0): the same call from one of them is one to carry out, not a retry of what was applied. */
  private forgetCalls(makers: Iterable<string>): void {
    const gone = new Set(makers);
    if (this.state.replies) this.state.replies = this.state.replies.filter((entry) => !gone.has(entry.by));
  }

  // ---------------------------------------------------------------------------
  // Who is here, and who wrote what (since 0.7.3)

  /**
   * Who else is at work here now, as one line for an AI's reply, the latest first: other AI chats
   * that called in the last 5 minutes, with the section their last call named, and the person while
   * they typed in the last 5 minutes. With `sections`, only those in them, for a patch's reply. ''
   * when nobody is.
   */
  hereNow(agent: AgentRef, sections?: ReadonlySet<string>): string {
    const me = aiKey(agentActor(agent));
    const now = Date.now();
    const found: { who: string; where?: string; at: number; typing?: boolean }[] = [];
    for (const [key, record] of Object.entries(this.state.visits ?? {})) {
      if (key === me || now - record.last >= HERE_MS) continue;
      // A visit map handed out that nobody passed back, and a shared visit whose last call was the
      // map that handed a new chat its visit, are nobody at work.
      if (visitOf(key) ? !record.passed : record.handed) continue;
      // An AI that only read here has no name kept with its changes, so its chat's own is used.
      const who = connectionKey(key) === connectionKey(me) ? this.whoFor(key, me) : this.aiAs(record.name ?? this.nameOf(key), key, me);
      found.push({ who, where: record.where, at: record.last });
    }
    for (const [key, here] of this.peopleHere) if (now - here.at < HERE_MS) found.push({ who: this.nameOf(key), where: here.section, at: here.at, typing: true });
    const shown = found
      .filter((entry) => !sections || (entry.where !== undefined && sections.has(entry.where)))
      .sort((a, b) => b.at - a.at)
      .filter((entry, index, all) => all.findIndex((other) => other.who === entry.who && other.where === entry.where) === index);
    if (!shown.length) return '';
    const parts = shown.slice(0, MAX_HERE).map(({ who, where, at, typing }) => `${who}${typing ? ' typing' : ''}${where ? ` in ${where}` : ''} (${formatAgo(at, now)})`);
    return `here now: ${parts.join(' · ')}${shown.length > MAX_HERE ? ` and ${shown.length - MAX_HERE} more` : ''}`;
  }

  /** A chat's latest commits, by ID, so replies can call them its own: "you" (since 0.7.3). */
  commitsOf(agent: AgentRef): Set<string> {
    return new Set(this.state.visits?.[aiKey(agentActor(agent))]?.commits ?? []);
  }

  /** A maker, by its key, as an AI reads it in a reply: "you", "your other chat v9pq", or by name. */
  whoIs(key: string, agent: AgentRef): string {
    return this.whoFor(key, aiKey(agentActor(agent)));
  }

  /**
   * An AI chat changed a section: it is writing there now, and its cursor is in the last block it
   * changed (since 0.12.1). Said as its change goes out, since its call may go on for a while, as with
   * a commit, before noteWhere hears of it.
   */
  private noteWriting(key: string, section: string, last: { block: string; at?: number | undefined } | undefined, now: number): void {
    const record = this.state.visits?.[key];
    if (!record) return;
    record.where = section;
    record.at = { sections: [section], writing: true, time: now };
    if (last) record.wrote = { section, block: last.block, ...(last.at === undefined ? {} : { at: last.at }) };
  }

  /** The other AI chats' cursors stay where each stopped, though `by` changed the words around them (since 0.13.1). */
  private keepPlaces(section: string, before: readonly Block[], after: readonly Block[], changes: ReadonlyMap<string, unknown>, by: string): void {
    for (const [key, record] of Object.entries(this.state.visits ?? {})) {
      const { wrote } = record;
      if (key === by || wrote?.section !== section || wrote.at === undefined || !changes.has(wrote.block)) continue;
      const [was, now] = [before, after].map((blocks) => blocks.find((block) => block.id === wrote.block)).map((block) => block && plainOf(block));
      if (was !== undefined && now !== undefined) record.wrote = { ...wrote, at: stillAt(was, now, wrote.at) };
    }
  }

  /** Notes the sections an AI chat's call named: the last for 'here now', and all, with whether it wrote in them, for its face in the app (since 0.12.1). */
  noteWhere(agent: AgentRef, sections: readonly string[], writing = false): void {
    const record = this.state.visits?.[aiKey(agentActor(agent))];
    const named = [...new Set(sections)].filter((id) => this.sections.has(id));
    if (!record || !named.length) return;
    record.where = named.at(-1)!;
    record.at = { sections: named, writing, time: Date.now() };
    this.repoChanged();
  }

  /**
   * A section's uncommitted blocks with who made them, as one line after its text in read:
   * `uncommitted: ^p1 edited by ChatGPT 1m ago, you before · ^p9 new by Karan 3m ago`, in the
   * section's order, the deleted last. `ids` keeps only some blocks. '' when there are none.
   */
  uncommittedLine(section: string, agent: AgentRef, ids?: readonly string[], pending: readonly PendingChange[] = this.pending()): string {
    const me = aiKey(agentActor(agent));
    const only = ids?.length ? new Set(ids) : undefined;
    const now = Date.now();
    const order = new Map((this.sections.get(section)?.blocks ?? []).map((block, index) => [block.id, index]));
    const place = (change: PendingChange) => order.get(blockIdOf(change.key)) ?? Number.MAX_SAFE_INTEGER;
    const changes = pending.filter((change) => change.section === section && (!only || only.has(blockIdOf(change.key)))).sort((a, b) => place(a) - place(b));
    const parts = changes.map((change) => {
      const keys = this.makerKeys(section, change.key);
      const last = this.whoFor(keys.at(-1)!, me);
      // A move isn't in the change log, so its time isn't known.
      const entry = change.change === 'moved' ? undefined : this.changeLog.last(section, blockIdOf(change.key));
      const when = entry && entry.by === keys.at(-1) ? ` ${formatAgo(entry.at, now)}` : '';
      const before = [...new Set(keys.slice(0, -1).map((key) => this.whoFor(key, me)))].filter((who) => who !== last);
      return `^${blockIdOf(change.key)} ${CHANGE_WORDS[change.change]} by ${last}${when}${before.length ? `, ${andList(before)} before` : ''}${change.held ? ', waits for review' : ''}`;
    });
    if (!parts.length) return '';
    const shown = parts.slice(0, MAX_LISTED);
    return `uncommitted: ${shown.join(' · ')}${parts.length > shown.length ? ` and ${parts.length - shown.length} more` : ''}`;
  }

  /**
   * Who last committed each of a section's blocks that are in it now and in the last commit, as one
   * line for read's `who`, newest commit first: `committed: #158 by ChatGPT 2h ago: ^p1 ^p4 · #120 by
   * Karan 3d ago: ^p2`. Blocks whose last change is further back than Quillipi looks are 'earlier'.
   */
  async blameLine(section: string, agent: AgentRef, ids?: readonly string[]): Promise<string> {
    const me = aiKey(agentActor(agent));
    const mine = new Set(this.state.visits?.[me]?.commits ?? []);
    const found = await this.blame(section);
    const committed = new Set((this.headSections.get(section) ?? []).map((block) => block.id));
    const blocks = (this.sections.get(section)?.blocks ?? []).filter((block) => committed.has(block.id) && (!ids?.length || ids.includes(block.id)));
    const groups = groupBy(
      blocks.filter((block) => found.has(block.id)),
      (block) => found.get(block.id)!.oid,
    );
    const now = Date.now();
    const parts = [...groups.values()]
      .map((items) => ({ commit: found.get(items[0]!.id)!, items }))
      .sort((a, b) => b.commit.number - a.commit.number)
      .map(({ commit, items }) => {
        const who = mine.has(commit.oid) ? 'you' : (commit.agent ?? commit.author);
        const others = commit.coAgents?.length ? `, with ${andList(commit.coAgents)},` : '';
        return `#${commit.number} by ${who}${others} ${formatAgo(commit.at, now)}: ${items.map((block) => `^${block.id}`).join(' ')}`;
      });
    const earlier = blocks.filter((block) => !found.has(block.id));
    if (earlier.length) parts.push(`earlier: ${earlier.map((block) => `^${block.id}`).join(' ')}`);
    return parts.length ? `committed: ${parts.join(' · ')}` : '';
  }

  /**
   * The commit that last changed each of a section's committed blocks, like `git blame` for blocks.
   * It follows the section's file back through history, and through moves, reading only the commits
   * that changed it (or one of its drawings), at most MAX_BLAME_COMMITS back. A block not found in
   * them isn't in the answer. Kept until the next commit.
   */
  async blame(id: string): Promise<Map<string, CommitSummary>> {
    const head = this.head;
    if (!head) return new Map();
    const kept = this.blamed.get(id);
    if (kept?.head === head) return kept.found;
    // A drawing's shapes live in a file of their own, so a drawing can change while its section's file doesn't.
    const wanted = new Map((this.headSections.get(id) ?? []).map((block) => [block.id, block.type]));
    const found = new Map<string, CommitSummary>();
    let rel = this.headFiles.get(id);
    let oid: string | undefined = head;
    let files = await this.repo.filesAt(head);
    for (let steps = 0; oid && rel && wanted.size && steps < MAX_BLAME_COMMITS; steps++) {
      const blob = files.get(rel);
      if (blob === undefined) break;
      const parent = this.parents.get(oid);
      const before = parent ? await this.repo.filesAt(parent) : new Map<string, string>();
      const was = before.has(rel) ? rel : await this.fileAt(parent, id, before, files);
      const drawings = new Set([...wanted].filter(([block, type]) => type === 'canvas' && files.get(drawingFile(block)) !== before.get(drawingFile(block))).map(([block]) => block));
      const commit = this.commits.find((candidate) => candidate.oid === oid);
      if (commit && (was === undefined || before.get(was) !== blob || drawings.size)) {
        const old = was === undefined ? new Map<string, Block>() : byId(blocksOf(await this.repo.readAt(parent!, was)));
        for (const block of blocksOf(await this.repo.readAt(oid, rel))) {
          if (!wanted.has(block.id)) continue;
          const earlier = old.get(block.id);
          if (earlier && sameContent(earlier, block) && !drawings.has(block.id)) continue;
          found.set(block.id, commit);
          wanted.delete(block.id);
        }
      }
      rel = was;
      oid = parent;
      files = before;
    }
    this.blamed.delete(id);
    this.blamed.set(id, { head, found });
    if (this.blamed.size > MAX_BLAMED) this.blamed.delete(this.blamed.keys().next().value!);
    return found;
  }

  /**
   * Where a section's file was at a commit when it isn't at the path it has in the next one (it
   * moved, or arrived there new): the file whose front matter has its ID, among those the next
   * commit doesn't have at the same content.
   */
  private async fileAt(commit: string | undefined, id: string, files: ReadonlyMap<string, string>, next: ReadonlyMap<string, string>): Promise<string | undefined> {
    if (!commit) return undefined;
    for (const [rel, blob] of files) {
      if (!isSectionFile(rel) || next.get(rel) === blob) continue;
      if (frontMatterId(parseSection((await this.repo.readAt(commit, rel)) ?? '').frontMatter) === id) return rel;
    }
    return undefined;
  }

  /**
   * Who made each change since a commit, for `changes` grouped by who. By `section key`, as pending
   * changes name them (a block's ID, or `removed:<id>`), and by the section's ID alone for a section
   * moved to another folder: the last maker of an uncommitted change, by maker key, else the newest
   * commit after `from` that changed it, looking back through at most MAX_CHANGES_COMMITS commits.
   * `older` is the first commit not looked at, when there were more.
   */
  async changedBy(from: string | undefined): Promise<{ who: Map<string, { key: string } | { commit: CommitSummary }>; older?: CommitSummary }> {
    const who = new Map<string, { key: string } | { commit: CommitSummary }>();
    for (const change of this.pending()) {
      const keys = this.makerKeys(change.section, change.key);
      if (change.section) who.set(`${change.section} ${change.key}`, { key: keys.at(-1)! });
    }
    if (this.layoutChanged()) {
      const mover = this.makerKeys(LAYOUT_CHANGE.section, LAYOUT_CHANGE.key).at(-1)!;
      for (const [id, rel] of this.files) if (this.headFiles.has(id) && folderOf(rel) !== folderOf(this.headFiles.get(id)!)) who.set(id, { key: mover });
    }
    let oid = this.head;
    for (let steps = 0; oid && oid !== from; steps++) {
      const commit = this.commits.find((candidate) => candidate.oid === oid);
      if (!commit) break;
      if (steps === MAX_CHANGES_COMMITS) return { who, older: commit };
      const { sections, moved } = await this.commitChanges(oid);
      for (const [id, { before, after, drawings }] of sections) {
        const diff = diffBlocks(before, after);
        const keys = [...diff.changes.keys(), ...diff.removed.flatMap((removal) => removal.blocks.map((block) => removalKey(block.id))), ...drawings];
        for (const key of keys) if (!who.has(`${id} ${key}`)) who.set(`${id} ${key}`, { commit });
      }
      for (const id of moved) if (!who.has(id)) who.set(id, { commit });
      oid = this.parents.get(oid);
    }
    return { who };
  }

  /**
   * What one commit changed, read from its files and its parent's: for each section it changed, the
   * blocks before and after it (a section it made has none before, one it deleted none after), and
   * the drawings it changed whose sections' files didn't change; and the sections it moved to
   * another folder. Only the files that differ are read.
   */
  private async commitChanges(oid: string): Promise<{ sections: Map<string, { before: Block[]; after: Block[]; drawings: string[] }>; moved: string[] }> {
    const parent = this.parents.get(oid);
    const files = await this.repo.filesAt(oid);
    const before = parent ? await this.repo.filesAt(parent) : new Map<string, string>();
    const read = async (commit: string, rel: string) => {
      const section = parseSection((await this.repo.readAt(commit, rel)) ?? '');
      return { id: frontMatterId(section.frontMatter) ?? (slugify(stemOf(rel)) || rel), rel, blocks: section.blocks };
    };
    const after = new Map<string, { rel: string; blocks: Block[] }>();
    const was = new Map<string, { rel: string; blocks: Block[] }>();
    for (const rel of new Set([...files.keys(), ...before.keys()])) {
      if (!isSectionFile(rel) || files.get(rel) === before.get(rel)) continue;
      if (files.has(rel)) {
        const found = await read(oid, rel);
        after.set(found.id, found);
      }
      if (parent && before.has(rel)) {
        const found = await read(parent, rel);
        was.set(found.id, found);
      }
    }
    // A drawing whose shapes changed, in a section whose file didn't: found by the section that holds it now.
    const drawings = new Map<string, string[]>();
    for (const rel of new Set([...files.keys(), ...before.keys()])) {
      if (!rel.startsWith(`${LAYOUT.canvas}/`) || !rel.endsWith('.json') || files.get(rel) === before.get(rel)) continue;
      const block = fileName(rel).slice(0, -'.json'.length);
      const owner = [...this.sections].find(([, section]) => section.blocks.some((candidate) => candidate.id === block))?.[0];
      if (owner !== undefined) drawings.set(owner, [...(drawings.get(owner) ?? []), block]);
    }
    for (const id of drawings.keys()) {
      const rel = [this.files.get(id), this.headFiles.get(id)].find((candidate) => candidate !== undefined && files.has(candidate));
      if (rel === undefined || after.has(id)) continue;
      after.set(id, await read(oid, rel));
      if (parent && before.has(rel)) was.set(id, await read(parent, rel));
    }
    const sections = new Map<string, { before: Block[]; after: Block[]; drawings: string[] }>();
    const moved: string[] = [];
    for (const id of new Set([...after.keys(), ...was.keys()])) {
      const now = after.get(id);
      const then = was.get(id);
      if (now && then && folderOf(now.rel) !== folderOf(then.rel)) moved.push(id);
      const blocks = new Set((now?.blocks ?? []).map((block) => block.id));
      sections.set(id, { before: then?.blocks ?? [], after: now?.blocks ?? [], drawings: (drawings.get(id) ?? []).filter((block) => blocks.has(block)) });
    }
    return { sections, moved };
  }

  // ---------------------------------------------------------------------------
  // The edit-war guard (since 0.7.3)

  /**
   * Whether an AI's change to a block put it back as it was before another AI's change, the one
   * just before it: a revert. The second revert between the same two AIs on one block within 10
   * minutes of the first holds the block for every AI for 10 minutes; the person can still edit it.
   */
  private watchReverts(section: string, block: string, by: string, n: number, now: number): void {
    const entries = this.changeLog.entries(section, block);
    const mine = entries.at(-1);
    const previous = entries.at(-2);
    if (!mine || mine.n !== n || mine.by !== by || !previous || previous.by === by || !isAi(previous.by) || mine.now !== previous.was) return;
    const between = (revert: Revert) =>
      revert.section === section && revert.block === block && ((revert.by === by && revert.of === previous.by) || (revert.by === previous.by && revert.of === by));
    const recent = (this.state.reverts ?? []).filter((revert) => now - revert.at < EDIT_WAR_MS);
    if (recent.some(between)) {
      this.keepReverts(recent.filter((revert) => !between(revert)));
      this.hold(section, block, [previous.by, by], now);
    } else {
      this.keepReverts([...recent, { section, block, by, of: previous.by, at: now }]);
    }
  }

  private keepReverts(reverts: Revert[]): void {
    const kept = reverts.slice(-MAX_REVERTS);
    if (kept.length) this.state.reverts = kept;
    else delete this.state.reverts;
    this.repoChanged();
  }

  /** Holds a block for AIs after an edit war: both chats are told, and the person sees it in the bell and the margin. */
  private hold(section: string, block: string, between: [string, string], now: number): void {
    const until = now + HOLD_MS;
    const others = this.holdsNow(now).filter((hold) => !(hold.section === section && hold.block === block));
    this.state.holds = [...others, { section, block, between, at: now, until }].slice(-MAX_HOLDS);
    this.freezes++;
    this.tell(between[0], { what: 'held', section, blocks: [block], by: between[1], until });
    this.tell(between[1], { what: 'held', section, blocks: [block], by: between[0], until });
    this.logActivity(this.nameOf(between[1]), `kept undoing ${this.nameOf(between[0])} in ${section}: ^${block} held for AIs for 10 minutes`);
    this.repoChanged();
  }

  /** The holds whose time isn't past. */
  private holdsNow(now = Date.now()): HoldRecord[] {
    return (this.state.holds ?? []).filter((hold) => hold.until > now);
  }

  /** How many edit wars held a block since the engine started, so a call can count its own for the call log. */
  freezeCount(): number {
    return this.freezes;
  }

  /** Two AIs as an AI reads them: "you and ChatGPT", "Claude via claude.ai and ChatGPT", "two chats of Codex". */
  private pair([a, b]: readonly [string, string], me: string): string {
    const [first, second] = b === me ? [b, a] : [a, b];
    const one = this.whoFor(first, me);
    const two = this.whoFor(second, me);
    return one === two ? `two chats of ${one}` : `${one} and ${two}`;
  }

  // ---------------------------------------------------------------------------
  // Limits per AI app (since 0.7.3)

  /**
   * Counts a writing call by an AI app here, or refuses it, saying when to try again, once the app
   * made 60 in the last minute or changed 2,000 blocks in the last hour, all its chats together, so
   * a runaway agent can't flood a notebook. Kept in local state, so a cloud room's nap doesn't reset it.
   */
  useWriting(agent: AgentRef): void {
    const actor = agentActor(agent);
    const app = connectionKey(aiKey(actor));
    const now = Date.now();
    const usage = this.usageOf(app, now);
    if (usage.calls.length >= MAX_CALLS_A_MINUTE) {
      throw new UserError(
        `${actor.agent} has made ${MAX_CALLS_A_MINUTE} writing calls in this notebook in the last minute, all its chats together, the most one AI app may make. Nothing changed. Try again in ${waitText(usage.calls[0]! + MINUTE_MS - now)}.`,
      );
    }
    const blocks = usage.blocks.reduce((sum, [, count]) => sum + count, 0);
    if (blocks >= MAX_BLOCKS_AN_HOUR) {
      // Until enough of its oldest minutes have left the hour.
      let left = blocks;
      let free = now;
      for (const [minute, count] of usage.blocks) {
        left -= count;
        free = (minute + 60) * MINUTE_MS;
        if (left < MAX_BLOCKS_AN_HOUR) break;
      }
      throw new UserError(
        `${actor.agent} has changed ${blocks.toLocaleString('en-US')} blocks in this notebook in the last hour, all its chats together, the most one AI app may change. Nothing changed. Try again in ${waitText(free - now)}.`,
      );
    }
    usage.calls.push(now);
    this.keepUsage(app, usage, now);
  }

  /** Counts the blocks an AI app changed. */
  private useBlocks(app: string, count: number, now: number): void {
    if (!count) return;
    const usage = this.usageOf(app, now);
    const minute = Math.floor(now / MINUTE_MS);
    const last = usage.blocks.at(-1);
    if (last && last[0] === minute) last[1] += count;
    else usage.blocks.push([minute, count]);
    this.keepUsage(app, usage, now);
  }

  /** An app's writing calls of the last minute and blocks of the last hour, as a copy to change. */
  private usageOf(app: string, now: number): Usage {
    const kept = this.state.usage?.[app];
    const minute = Math.floor(now / MINUTE_MS);
    return {
      calls: (kept?.calls ?? []).filter((at) => now - at < MINUTE_MS),
      blocks: (kept?.blocks ?? []).filter(([at]) => minute - at < HOUR_MS / MINUTE_MS).map(([at, count]): [number, number] => [at, count]),
    };
  }

  /** Keeps an app's usage, and lets go of other apps' that is all past, so it stays as small as the apps at work. */
  private keepUsage(app: string, usage: Usage, now: number): void {
    const others = Object.entries(this.state.usage ?? {}).filter(([key, other]) => key !== app && (other.calls.some((at) => now - at < MINUTE_MS) || other.blocks.some(([at]) => Math.floor(now / MINUTE_MS) - at < 60)));
    this.state.usage = Object.fromEntries([...others, [app, usage]]);
    this.repoChanged();
  }

  // ---------------------------------------------------------------------------
  // Undo one AI (since 0.7.3), or one person (since 0.8.0)

  /**
   * What undoing one AI's uncommitted changes would do, block by block, without changing anything:
   * the History panel's card. The AI is named as the app shows it, each chat of its app together.
   */
  undoAiPlan(name: string, viewer: Person = this.own, of?: string): UndoPlan {
    const me = this.personKey(viewer);
    return { name, lines: this.planUndo(this.keysNamed(name, me, of), me).lines };
  }

  /**
   * Undoes one AI's uncommitted changes that aren't in a commit that waits for review, as a person's change (by
   * default the own person's), and tells its chats in their next replies, naming that person. A
   * block only it changed goes back as committed. Where others changed it too, only its own changes
   * come out, each merged out word by word against its versions before and after (M4's three-way
   * merge), newest first; where someone changed the same words after it, or its earlier version isn't
   * kept any more, the block stays as it is, and the answer says why. A block someone else added
   * since the last commit and it deleted comes back. The folders and order go back to the last
   * commit's when it alone changed them.
   */
  async undoAi(name: string, by?: Person, of?: string): Promise<UndoPlan> {
    const me = this.personKey(by);
    return this.applyUndo(this.planUndo(this.keysNamed(name, me, of), me), name, by);
  }

  /** What undoing one person's uncommitted changes would do, as undoAiPlan says for an AI; the person by their GitHub number. */
  undoPersonPlan(id: string, viewer: Person = this.own): UndoPlan {
    const key = `${PERSON_PREFIX}${id}`;
    return { name: this.nameOf(key), lines: this.planUndo(new Set([key]), this.personKey(viewer)).lines };
  }

  /**
   * Undoes one person's uncommitted changes, as undoAi does an AI's: their own words come out where
   * others wrote in a block too. Done as another person's change (by default the own person's), who
   * then commits what is left. Their AIs' changes are their AIs', undone by name.
   */
  async undoPerson(id: string, by?: Person): Promise<UndoPlan> {
    const key = `${PERSON_PREFIX}${id}`;
    return this.applyUndo(this.planUndo(new Set([key]), this.personKey(by)), this.nameOf(key), by);
  }

  /** Carries out an undo plan as a person's change, and tells the AI chats whose work it took out who did it. */
  private async applyUndo(plan: ReturnType<Engine['planUndo']>, name: string, by?: Person): Promise<UndoPlan> {
    const actor = personActor(by);
    const me = this.noteActor(actor);
    for (const [section, blocks] of plan.sections) this.update(section, blocks, actor);
    // Its changes are gone from those blocks, so it isn't among their makers any more; a block that
    // came back has its other makers back, so their work is credited and they are told.
    for (const [slot, makers] of plan.makers) {
      const kept = this.changesOf(slot).filter((change) => !plan.keys.has(change.by));
      const others = makers.filter((key) => !kept.some((change) => change.by === key)).map((who) => ({ by: who, n: 0 }));
      this.setChanges(slot, [...others, ...kept]);
    }
    for (const id of plan.drop) if (this.sections.has(id)) await this.deleteSection(id, by);
    if (plan.layout) await this.undoLayout(plan.keys, actor);
    for (const [key, sections] of plan.told) {
      for (const [section, blocks] of sections) this.tell(key, { what: 'undone', section, blocks: [...blocks], by: me });
    }
    this.forgetCalls(plan.keys);
    this.logActivity(this.nameOf(me), `undid ${name}'s uncommitted changes`);
    this.repoChanged();
    return { name, lines: plan.lines };
  }

  /**
   * The folders and order back as the last commit has them, for the sections in both, as `actor`'s
   * change; sections new since stay where they are. The AI whose moves these were is told it was
   * undone, not that the person moved its sections.
   */
  private async undoLayout(keys: ReadonlySet<string>, actor: PersonActor): Promise<void> {
    if (this.state.moves) for (const [id, move] of Object.entries(this.state.moves)) if (keys.has(move.by)) delete this.state.moves[id];
    const head: Snapshot = { sections: this.headSections, files: this.headFiles };
    const now: Snapshot = { sections: new Map(), files: new Map(this.files) };
    await this.undoArrangement(head, now, this.headTree, cloneTree(this.tree), true, 'the last commit', actor);
    if (!this.layoutChanged()) this.forgetChanges(LAYOUT_KEY);
  }

  /** Works out what undoing one AI or one person does, by their maker keys: the lines for the card, each section's blocks after, and whom to tell. */
  private planUndo(keys: Set<string>, viewer: string = this.ownKey): {
    lines: UndoLine[];
    keys: Set<string>;
    sections: Map<string, Block[]>;
    makers: Map<string, string[]>;
    drop: Set<string>;
    layout: boolean;
    told: Map<string, Map<string, Set<string>>>;
  } {
    const ours = (makers: readonly string[]) => makers.some((key) => keys.has(key));
    const pending = this.pending().filter((change) => !change.held && ours(this.makerKeys(change.section, change.key)));
    const lines: UndoLine[] = [];
    const sections = new Map<string, Block[]>();
    const makers = new Map<string, string[]>();
    const drop = new Set<string>();
    const told = new Map<string, Map<string, Set<string>>>();
    const tell = (section: string, block: string, by: readonly string[]) => {
      for (const key of by) {
        if (!keys.has(key) || !isAi(key)) continue;
        const where = told.get(key) ?? new Map<string, Set<string>>();
        where.set(section, (where.get(section) ?? new Set()).add(block));
        told.set(key, where);
      }
    };
    let layout = false;
    const groups = groupBy(pending, (change) => change.section);
    // Blocks someone else added since the last commit, which this AI deleted: no change is pending
    // for them, so they are found in the change log, in every section.
    const deleted = new Map<string, ReturnType<Engine['deletedByOf']>>();
    for (const [id, state] of this.sections) {
      const found = this.deletedByOf(id, keys, state.blocks, new Set(this.blocksAtHead(id).map((block) => block.id)));
      if (found.length) deleted.set(id, found);
    }

    for (const section of new Set([...groups.keys(), ...deleted.keys()])) {
      const changes = groups.get(section) ?? [];
      if (section === LAYOUT_CHANGE.section) {
        // The AI instructions are left as they are (only people change them); the arrangement is the folders and order.
        const layoutChange = changes.find((change) => change.key === LAYOUT_CHANGE.key);
        if (!layoutChange) continue;
        const by = this.makerKeys(section, layoutChange.key);
        if (by.every((key) => keys.has(key))) {
          layout = true;
          lines.push({ section: '', block: '', how: 'back', change: 'moved', words: '' });
          tell('', '', by);
        } else {
          lines.push({ section: '', block: '', how: 'left', words: '', why: 'others', others: this.othersThan(by, keys) });
        }
        continue;
      }
      const state = this.sections.get(section);
      const current = state?.blocks ?? [];
      const head = this.blocksAtHead(section);
      const inHead = new Set(head.map((block) => block.id));
      const alone = changes.filter((change) => this.makerKeys(section, change.key).every((key) => keys.has(key)));
      // Reverting is a partial commit in the other direction, from the blocks now to the last commit's.
      const reverse = new Set(alone.map((change) => (change.key.startsWith('removed:') ? blockIdOf(change.key) : inHead.has(change.key) ? change.key : removalKey(change.key))));
      let next = stagedBlocks(current, head, (key) => reverse.has(key));
      const sectionLines: UndoLine[] = [];
      for (const change of alone) {
        const id = blockIdOf(change.key);
        const block = current.find((candidate) => candidate.id === id) ?? head.find((candidate) => candidate.id === id);
        sectionLines.push({ section, block: id, how: 'back', change: UNDO_CHANGE[change.change], words: wordsOf(block) });
        tell(section, id, this.makerKeys(section, change.key));
      }
      for (const change of changes.filter((candidate) => !alone.includes(candidate))) {
        const id = blockIdOf(change.key);
        const by = this.makerKeys(section, change.key);
        const now = current.find((candidate) => candidate.id === id);
        const others = this.othersThan(by, keys, viewer);
        const after = by.findLastIndex((key) => keys.has(key)) < by.length - 1;
        const result = this.withoutChangesOf(section, id, keys, now, change.change);
        const words = wordsOf(now ?? head.find((candidate) => candidate.id === id) ?? ('block' in result ? (result.block ?? undefined) : undefined));
        if ('why' in result) {
          sectionLines.push({ section, block: id, how: 'left', words, why: result.why, others, ...(after ? { after } : {}) });
          continue;
        }
        if (result.block && now && sameContent(result.block, now)) continue;
        next = placeBlock(next, id, result.block, result.after, head);
        // A block it deleted comes back with the others' changes; one only its own changes made goes.
        const how = !now && result.block ? 'restored' : result.block ? 'own' : 'back';
        sectionLines.push({ section, block: id, how, ...(how === 'back' ? { change: 'added' as const } : {}), words, others, ...(after && how === 'own' ? { after } : {}) });
        makers.set(`${section} ${id}`, by.filter((key) => !keys.has(key)));
        tell(section, id, by);
      }
      for (const { block, after, others: by } of deleted.get(section) ?? []) {
        next = placeBlock(next, block.id, block, after, head);
        sectionLines.push({ section, block: block.id, how: 'restored', words: wordsOf(block), others: [...new Set(by.map((key) => this.nameFor(key, viewer)))] });
        makers.set(`${section} ${block.id}`, by);
        tell(section, block.id, this.changeLog.entries(section, block.id).map((entry) => entry.by));
      }
      // A section this AI made, with nothing in it after: it goes, as one line, and its chats are told of the section.
      if (state && !this.headFiles.has(section) && !next.length && sectionLines.every((line) => line.how === 'back')) {
        drop.add(section);
        lines.push({ section, block: '', how: 'back', change: 'section', words: sectionTitle(current) || section });
        for (const where of told.values()) if (where.has(section)) where.set(section, new Set());
        continue;
      }
      lines.push(...sectionLines);
      if (state && !sameBlocks(next, current)) sections.set(section, next);
    }
    return { lines, keys, sections, makers, drop, layout, told };
  }

  /**
   * The maker keys an AI goes by, from its name as the app shows it to `viewer` (a person's maker key):
   * every chat of its app, and 'AI (before the update)' by that name. Since 0.11.0 someone else's AI
   * goes by its name with its person's, so the same name never reaches two people's AIs; `of`, the
   * GitHub number of the person it works for, picks it out even where two people share a name, as
   * `org:<id>` picks out an organization's key (since 0.11.2).
   */
  private keysNamed(name: string, viewer: string = this.ownKey, of?: string): Set<string> {
    const known = new Set([...Object.values(this.state.makers).flatMap((blocks) => Object.values(blocks).flat()), ...(this.state.layout ?? []), ...this.changeLog.makers()]);
    return new Set(
      [...known].filter((key) => (isAi(key) || key === EARLIER_AI) && this.nameFor(key, viewer) === name && (of === undefined || whoseIdOf(this.personOf(key)) === of)),
    );
  }

  /** The others among makers, by name as `viewer` reads them, each once. */
  private othersThan(makers: readonly string[], keys: ReadonlySet<string>, viewer: string = this.ownKey): string[] {
    return [...new Set(makers.filter((key) => !keys.has(key)).map((key) => this.nameFor(key, viewer)))];
  }

  /**
   * A block with one AI's own changes taken out, where others changed it too: its changes since the
   * last commit, newest first, each merged out against its versions before and after; a deletion
   * by it is put back. The block (null: it goes), and for a block put back the block before it then;
   * or why it stays as it is.
   */
  private withoutChangesOf(
    section: string,
    id: string,
    keys: ReadonlySet<string>,
    now: Block | undefined,
    change: PendingChange['change'],
  ): { block: Block | null; after?: string | null } | { why: NonNullable<UndoLine['why']> } {
    const head = this.blocksAtHead(section).find((block) => block.id === id);
    const entries = this.changeLog.uncommitted(section, id, head ? blockHash(head) : null);
    if (!entries) return { why: 'not-kept' };
    const theirs = entries.filter((entry) => keys.has(entry.by));
    if (!theirs.length) return { why: change === 'moved' ? 'moved' : 'not-kept' };
    let working: Block | undefined = now;
    let after: string | null | undefined;
    const version = (hash: string | undefined) => (hash === undefined ? undefined : (this.changeLog.version(section, id, hash) ?? (now && blockHash(now) === hash ? now : undefined)));
    for (const entry of [...theirs].reverse()) {
      if (entry.how === 'added') {
        // It made the block and others wrote in it after: taking it out would take their words too.
        if (entries.some((other) => other.n > entry.n && !keys.has(other.by))) return { why: 'made-by-it' };
        working = undefined;
        continue;
      }
      if (entry.how === 'deleted') {
        if (working) continue; // someone put it back since
        working = version(entry.was);
        if (!working) return { why: 'not-kept' };
        after = entry.after ?? null;
        continue;
      }
      if (!working) return { why: 'deleted-by-other' };
      const before = version(entry.was);
      const made = version(entry.now);
      if (!before || !made) return { why: 'not-kept' };
      const merged = mergeBlock(made, working, before);
      if ('clash' in merged) return { why: 'same-words' };
      working = merged.block;
    }
    return { block: working ?? null, ...(after !== undefined ? { after } : {}) };
  }

  /**
   * Blocks added since the last commit by someone else, which one AI deleted: each with the version
   * it deleted, the block before it then, and who else wrote it, oldest first.
   */
  private deletedByOf(section: string, keys: ReadonlySet<string>, current: readonly Block[], inHead: ReadonlySet<string>): { block: Block; after: string | null; others: string[] }[] {
    const here = new Set(current.map((block) => block.id));
    const found: { block: Block; after: string | null; others: string[] }[] = [];
    for (const id of this.changeLog.blocks(section)) {
      if (here.has(id) || inHead.has(id)) continue;
      const entries = this.changeLog.uncommitted(section, id, null);
      const last = entries?.at(-1);
      if (!entries || !last || last.how !== 'deleted' || !keys.has(last.by) || last.n <= (this.state.committedN ?? 0) || last.was === undefined) continue;
      const others: string[] = [];
      for (const entry of entries) if (!keys.has(entry.by) && !others.includes(entry.by)) others.push(entry.by);
      const block = this.changeLog.version(section, id, last.was);
      if (others.length && block) found.push({ block, after: last.after ?? null, others });
    }
    return found;
  }

  /** Every tool call: who called, for the presence line in the editor and Home's status card. */
  noteAgentCall(agent: AgentRef): void {
    const actor = agentActor(agent);
    const key = this.seeAgent(actor);
    const whose = this.aiPerson(key);
    this.state.lastAgent = { agent: actor.agent, at: Date.now(), ...(whose ? { of: whose } : {}) };
    this.repoChanged();
  }

  /**
   * Notes that an agent is at work, for who is working here now, and keeps the name its
   * uncommitted changes show under up to date, as when the person renamed its connection, and the
   * person it works for (since 0.8.0). Returns its maker key.
   */
  private seeAgent(actor: AgentActor): string {
    const key = this.noteActor(actor);
    const app = connectionKey(key);
    // Who is here is told by app: two chats of one app are one name to people.
    this.agentsSeen.set(app, { name: actor.agent, at: Date.now() });
    for (const [other, name] of Object.entries(this.state.names ?? {})) {
      if (connectionKey(other) !== app || name === actor.agent) continue;
      this.state.names![other] = actor.agent;
      this.repoChanged();
    }
    return key;
  }

  /**
   * A maker as the app shows it to `viewer`, a person's maker key: a person, with their GitHub number
   * when known, or an AI by name, with the person it works for (since 0.11.0), its name then as
   * `viewer` reads it (nameFor), or with no viewer its name alone.
   */
  private makerOf(key: string, viewer?: string): Maker {
    if (!isPerson(key)) {
      const of = this.aiPerson(key);
      return { kind: 'agent', name: this.nameFor(key, viewer), ...(of ? { of } : {}) };
    }
    const id = personIdOf(key);
    return { kind: 'person', name: this.nameOf(key), ...(id ? { id } : {}) };
  }

  /**
   * A maker's name as one person reads it (since 0.11.0, step T4a of Design: Teams): an AI that works
   * for them, or whose person isn't known, by its name alone; anyone else's with its person's name,
   * "Codex (Ravi Rao)", so two people's AIs of one name are never taken for one. A person by name.
   */
  private nameFor(key: string, viewer: string | undefined): string {
    return isAi(key) && viewer !== undefined ? this.aiCalled(this.nameOf(key), key, viewer) : this.nameOf(key);
  }

  /** An AI's `name` as `viewer` reads it, by its maker key (or its app's): alone for its own person, else with its person's name. */
  private aiCalled(name: string, key: string, viewer: string): string {
    const person = this.personOf(key);
    if (person === viewer) return name;
    const details = this.personDetails(person);
    return details ? `${name} (${details.name})` : name;
  }

  /** The person an AI works for, by GitHub number and name, where that is known (since 0.11.0), or its organization, as `org:<id>` (since 0.11.2). */
  private aiPerson(key: string): AiPerson | undefined {
    if (!isAi(key)) return undefined;
    const person = this.personOf(key);
    const id = whoseIdOf(person);
    const details = this.personDetails(person);
    return id && details ? { id, name: details.name } : undefined;
  }

  /** The person an AI works for, as they are named, for its own replies: who answers its commits that wait and whom to ask. */
  private personNameOf(agentKey: string): string {
    return this.personDetails(this.personOf(agentKey))?.name ?? this.own.name;
  }

  /**
   * The organization an AI works for, by name, when it is an organization key (since 0.11.2): it has no
   * person to review its work or to ask, so its replies name the organization's people instead.
   */
  private orgNameOf(agentKey: string): string | undefined {
    const whose = this.personOf(agentKey);
    return isOrg(whose) ? (this.personDetails(whose)?.name ?? 'its organization') : undefined;
  }

  /** A maker's name as people read it. */
  private nameOf(key: string): string {
    if (isPerson(key)) return this.personDetails(key)?.name ?? (key === PERSON_KEY ? this.own.name : 'Someone');
    if (key === EARLIER_AI) return EARLIER_AI_NAME;
    return this.state.names?.[key] ?? this.state.names?.[connectionKey(key)] ?? connectionKey(key).replace(/^ai:/, '');
  }

  /**
   * A maker as an AI reads it in its replies: you, another chat of your app, or by name; another
   * person's AI with its person's name, "Ravi Rao's Codex" (since 0.11.0).
   */
  private whoFor(key: string, me: string): string {
    if (key === me) return 'you';
    if (isPerson(key) || key === EARLIER_AI) return this.nameOf(key);
    if (connectionKey(key) !== connectionKey(me)) return this.aiAs(this.nameOf(key), key, me);
    const visit = visitOf(key);
    return visit ? `your other chat ${visit}` : "your app's shared visit v0";
  }

  /** Another AI as an AI reads it (since 0.11.0): by `name`, with its person's when that isn't the reader's: "Ravi Rao's Codex". */
  private aiAs(name: string, key: string, reader: string): string {
    const person = this.personOf(key);
    if (person === this.personOf(reader)) return name;
    const details = this.personDetails(person);
    return details ? `${details.name}'s ${name}` : name;
  }

  /** The agent that used the tools last, and when, kept across restarts. */
  lastAgent(): { agent: string; at: number; of?: AiPerson } | undefined {
    return this.state.lastAgent;
  }

  /** A person opened the notebook (by default the own person): returns when they did before, for the bell's "since your last visit". */
  personVisit(by?: Person): number | undefined {
    const me = this.noteActor(personActor(by));
    const before = this.state.visitedBy?.[me];
    this.state.visitedBy = { ...this.state.visitedBy, [me]: Date.now() };
    this.repoChanged();
    return before;
  }

  /**
   * An agent's visit: returns the commit it saw on its last one, and how far it had seen then on the
   * change count (`seen`, since 0.9.1), and keeps this one's.
   */
  noteAgentVisit(agent: AgentRef): { commit?: string; seen?: number } {
    const actor = agentActor(agent);
    const key = this.seeAgent(actor);
    // Before 0.6.0 a visit was kept under the agent's name; its first visit since moves it to its key.
    const previous = this.state.seen[key] ?? (actor.visit ? undefined : this.state.seen[actor.agent]);
    if (!actor.visit) delete this.state.seen[actor.agent];
    if (this.head) this.state.seen[key] = this.head;
    const record = this.state.visits?.[key];
    const seen = record?.seenN;
    if (record) record.seenN = this.state.changeCount ?? 0;
    this.repoChanged();
    return { ...(previous ? { commit: previous } : {}), ...(seen !== undefined ? { seen } : {}) };
  }

  /**
   * Where a block's latest change stands on the change count, while the change log keeps it: for
   * telling a chat only what changed after it last looked. The arrangement is the section "" and
   * the block `layout`.
   */
  changedAt(section: string, block: string): number | undefined {
    return this.changeLog.last(section, block)?.n;
  }

  // ---------------------------------------------------------------------------
  // Visits: one chat, one ID (since 0.6.1)

  /**
   * Starts an AI's call: which of its app's chats it is, from the visit it passed, and when that
   * chat called. A call without one, or with `v0`, is the app's shared visit, as every call was
   * before visits. A visit that isn't Quillipi's shape counts as v0, and `problem` says so. A visit
   * this notebook hasn't seen, such as one map handed out in another notebook, starts here.
   */
  visitCall(agent: AgentRef, given?: unknown): { actor: AgentActor; problem?: string } {
    const app = sharedVisit(agent);
    let visit: string | undefined;
    let problem: string | undefined;
    if (typeof given === 'string' && given.trim()) {
      const id = cleanVisit(given);
      if (VISIT_ID.test(id)) visit = id;
      else if (id !== 'v0') problem = `visit "${given.trim().slice(0, 20)}" isn't one Quillipi gave (v and 4 letters or digits), so this call counts as your app's shared visit v0.`;
    }
    const actor: AgentActor = visit ? { ...app, visit } : app;
    const now = Date.now();
    const visits = (this.state.visits ??= {});
    const key = aiKey(actor);
    if (!visits[key]) {
      visits[key] = { first: now, last: now };
      this.tidyVisits(now);
    }
    visits[key]!.last = now;
    visits[key]!.name = actor.agent;
    delete visits[key]!.handed;
    if (visit) visits[key]!.passed = true;
    this.repoChanged();
    return problem ? { actor, problem } : { actor };
  }

  /** A new visit's ID for one of an app's chats, unlike any the app has here. */
  newVisitId(agent: AgentRef): string {
    const app = connectionKey(aiKey(agentActor(agent)));
    for (;;) {
      const visit = `v${newId().slice(0, 4)}`;
      if (!this.state.visits?.[`${app}#${visit}`]) return visit;
    }
  }

  /**
   * Starts the visit map handed out in a call without one: it begins where that call left the
   * app's shared visit, with the same 'since your last visit', the owner's instructions as just
   * given, and the sections that call read, so passing it back costs nothing twice.
   */
  startVisit(from: AgentRef, visit: string, read: readonly string[]): void {
    const shared = sharedVisit(from);
    const fromKey = aiKey(shared);
    const key = aiKey({ ...shared, visit });
    const now = Date.now();
    const record = this.state.visits?.[fromKey];
    const marks = record?.read ?? {};
    const copied = Object.fromEntries(read.flatMap((section) => (marks[section] === undefined ? [] : [[section, marks[section]!]])));
    (this.state.visits ??= {})[key] = { first: now, last: now, name: shared.agent, ...(Object.keys(copied).length ? { read: copied } : {}) };
    // That call was the new chat's, not the shared visit's at work, for 'here now'.
    if (record) record.handed = true;
    const seen = this.state.seen[fromKey];
    if (seen) this.state.seen[key] = seen;
    const instructed = this.state.instructed?.[fromKey];
    if (instructed) this.state.instructed = { ...this.state.instructed, [key]: { ...instructed } };
    this.tidyVisits(now);
    this.repoChanged();
  }

  /** Whether this is the first call of a visit here: one passed back, with no record of what it saw. */
  isNewVisit(agent: AgentRef): boolean {
    const actor = agentActor(agent);
    return actor.visit !== undefined && this.state.seen[aiKey(actor)] === undefined;
  }

  /** Whether the AI's app passes visits back, so a call without one is worth a reminder. */
  passesVisits(agent: AgentRef): boolean {
    const app = connectionKey(aiKey(agentActor(agent)));
    return Object.entries(this.state.visits ?? {}).some(([key, record]) => record.passed && connectionKey(key) === app);
  }

  /** Notes that an AI read whole sections now, so it is told what others change in them after. */
  markRead(agent: AgentRef, sections: readonly string[]): void {
    const record = this.state.visits?.[aiKey(agentActor(agent))];
    if (!record) return;
    const read = { ...record.read };
    for (const section of sections) {
      if (!this.sections.has(section)) continue;
      // Deleted first, so the latest read is last and the oldest go first past the limit.
      delete read[section];
      read[section] = this.state.changeCount ?? 0;
      if (record.told) delete record.told[section];
    }
    const kept = Object.entries(read).slice(-MAX_READ_MARKS);
    record.read = Object.fromEntries(kept);
    this.repoChanged();
  }

  /**
   * What others changed in the sections this AI's chat read, since it read them and since it was
   * last told, as one line for its reply; '' when nothing. Each change is told once. `except`
   * names blocks, as `section block`, that the same reply tells of another way (heardBy).
   */
  sinceRead(agent: AgentRef, except: ReadonlySet<string> = new Set()): string {
    const me = aiKey(agentActor(agent));
    const record = this.state.visits?.[me];
    if (!record?.read) return '';
    const now = this.state.changeCount ?? 0;
    const parts: string[] = [];
    for (const [section, mark] of Object.entries(record.read)) {
      if (!this.sections.has(section)) {
        parts.push(`${section} deleted`);
        delete record.read[section];
        if (record.told) delete record.told[section];
        continue;
      }
      const from = Math.max(mark, record.told?.[section] ?? 0);
      const byWho = new Map<string, Record<LogEntry['how'], string[]>>();
      for (const [block, change] of this.changeLog.lastOfEach(section)) {
        if (change.n <= from || change.by === me || except.has(`${section} ${block}`)) continue;
        const who = this.whoFor(change.by, me);
        const found = byWho.get(who) ?? { edited: [], added: [], deleted: [] };
        found[change.how].push(`^${block}`);
        byWho.set(who, found);
      }
      if (!byWho.size) continue;
      for (const [who, { edited, added, deleted }] of byWho) {
        const what = [listed(edited, 'changed'), listed(added, 'new'), listed(deleted, 'deleted')].filter(Boolean).join(', ');
        parts.push(`${section} ${what} by ${who}`);
      }
      record.told = { ...record.told, [section]: now };
    }
    if (!parts.length) return '';
    this.repoChanged();
    return `since you read: ${parts.join(' · ')}`;
  }

  /**
   * Where this AI chat's changes went when someone else committed them, as one line for its reply;
   * '' when there is nothing new. Each commit is told once.
   */
  wentIn(agent: AgentRef): string {
    const me = aiKey(agentActor(agent));
    const record = this.state.visits?.[me];
    if (!record?.went) return '';
    const parts = record.went.flatMap(({ oid, by, blocks }) => {
      const commit = this.commits.find((candidate) => candidate.oid === oid);
      return commit ? [`#${commit.number} by ${this.whoFor(by, me)} (${blocksText(blocks)})`] : [];
    });
    delete record.went;
    this.repoChanged();
    return parts.length ? `your changes went in ${parts.join(' · ')}, crediting you` : '';
  }

  /**
   * Notes for an AI chat, by its maker key, of something the person did to its work, told once in
   * its next reply (since 0.7.1). Notes of the same kind in one section become one.
   */
  private tell(key: string, heard: Heard): void {
    const record = this.state.visits?.[key];
    if (!record) return;
    const notes = record.heard ?? [];
    // A hold and a move are told each with its own details, the latest replacing an earlier one of the same block or section; and each answer to a commit that waited on its own.
    const own = heard.what === 'held' || heard.what === 'moved';
    const same = notes.find(
      (note) => note.what === heard.what && note.section === heard.section && note.commit === heard.commit && note.review === heard.review && (!own || (note.blocks ?? []).join() === (heard.blocks ?? []).join()),
    );
    if (!same) notes.push(heard);
    else if (own) Object.assign(same, heard);
    else if (heard.blocks) same.blocks = [...new Set([...(same.blocks ?? []), ...heard.blocks])];
    record.heard = notes.slice(-MAX_HEARD);
    this.repoChanged();
  }

  /**
   * What the person did to this AI chat's work since it was last told, as one line for its reply,
   * and the blocks it names, so 'since you read' doesn't name them again; '' when nothing. How its
   * commits that waited for review were answered (since 0.13.0) is apart, as `answers`, a line each,
   * since a note that sends one back is for the chat to act on before anything else.
   */
  heardBy(agent: AgentRef): { answers: string; line: string; blocks: Set<string> } {
    const me = aiKey(agentActor(agent));
    const record = this.state.visits?.[me];
    const blocks = new Set<string>();
    if (!record?.heard) return { answers: '', line: '', blocks };
    const now = Date.now();
    const sentence = ({ what, section = '', blocks: ids = [], commit, by, until, to, message = '', note = '', out }: Heard): string[] => {
      for (const id of ids) blocks.add(`${section} ${id}`);
      // The person who did it (since 0.8.0); a note from before names the own person. A hold's
      // note names the other AI, and it is the own person who can still edit the block until T3.
      // Who can still edit a held block is told as the AI's own person (since 0.11.0; before, the own person),
      // or for an organization key the organization's people (since 0.11.2).
      const person = what === 'held' || what === 'moved' ? this.personNameOf(me) : this.nameOf(by ?? this.ownKey);
      const org = this.orgNameOf(me);
      // The folders and order have no section: undoing an AI's changes to them is told as such.
      const place = !section ? 'the folders and order' : ids.length ? `${section} ${ids.map((id) => `^${id}`).join(', ')}` : section;
      const one = ids.length === 1;
      switch (what) {
        case 'held':
          // Told only while the hold lasts.
          return until !== undefined && until > now && by
            ? [`${place} is held for AIs for ${minutesLeft(until, now)}: ${this.pair([me, by], me)} kept undoing each other there. ${org ? `People in ${org} can still edit it.` : `${person} can still edit it, and is told.`}`]
            : [];
        case 'moved':
          return by ? [`${this.whoFor(by, me)} moved ${section} after you moved it; it is ${to ? `in ${to}/` : 'at the top'} now.`] : [];
        case 'replaced':
          return [`${person}'s edit replaced yours in ${place}; your version is kept for ${person}.`];
        case 'kept':
          return [`${person} was editing ${place}, which you deleted, so ${one ? 'it stays' : 'they stay'}.`];
        case 'deleted':
          return [`${person} deleted ${place}, which you had changed; your version is kept for ${person}.`];
        case 'undone':
          return [`${person} undid your uncommitted changes to ${place}.`];
        case 'rejected':
          return [`${person} sent back a commit with your changes to ${place} in it, and took them out of the text.`];
        case 'reverted': {
          const number = this.commits.find((candidate) => candidate.oid === commit)?.number;
          return number ? [`${person} undid your commit #${number}; the undo isn't committed yet.`] : [];
        }
        // How its commits that waited for review were answered (since 0.13.0).
        case 'approved': {
          const number = this.commits.find((candidate) => candidate.oid === commit)?.number;
          return [`${person} approved your commit "${firstLine(message)}"${number ? `: it went in as #${number}` : ''}.`];
        }
        case 'sent-back': {
          const said = note.split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
          return [`${person} sent back your commit "${firstLine(message)}"${said ? `: "${said}"` : ' without a note.'} ${out ? 'Its changes are out of the text again.' : 'Its changes are uncommitted again; fix them and commit again.'}`];
        }
        case 'taken-back':
          return [`${person} took back your commit "${firstLine(message)}", which waited for review. Its changes are uncommitted again.`];
        case 'gone':
          return [`Your commit "${firstLine(message)}" waits for review no more: ${person} deleted what it changed.`];
      }
    };
    const answers = record.heard.filter((heard) => heard.review !== undefined).flatMap(sentence);
    const others = record.heard.filter((heard) => heard.review === undefined).flatMap(sentence);
    delete record.heard;
    this.repoChanged();
    return { answers: answers.join('\n'), line: others.join(' '), blocks };
  }

  /**
   * For a chat's first map here, in place of 'since your last visit': the last three commits, and
   * what others haven't committed yet, by section.
   */
  recently(agent: AgentRef): string[] {
    const me = aiKey(agentActor(agent));
    const now = Date.now();
    const lines: string[] = [];
    // Another person's AI's commit with its person's name (since 0.11.0): its Git author is the person it works for.
    const mine = this.personNameOf(me);
    const by = (commit: CommitSummary) => (commit.agent ? (commit.author === mine ? commit.agent : `${commit.author}'s ${commit.agent}`) : commit.author);
    const commits = this.commits.slice(0, 3).map((commit) => `#${commit.number} ${by(commit)} ${formatAgo(commit.at, now)}: ${oneLine(commit.message).slice(0, 80)}`);
    if (commits.length) lines.push(`recently: ${commits.join(' · ')}`);
    const bySection = new Map<string, { count: number; names: Set<string> }>();
    for (const change of this.pending()) {
      const keys = this.makerKeys(change.section, change.key);
      if (keys.includes(me)) continue;
      const entry = bySection.get(change.section || 'folders') ?? { count: 0, names: new Set<string>() };
      entry.count++;
      // Another person's AI with its person's name (since 0.11.0).
      for (const key of keys) entry.names.add(isAi(key) && connectionKey(key) !== connectionKey(me) ? this.aiAs(this.nameOf(key), key, me) : this.nameOf(key));
      bySection.set(change.section || 'folders', entry);
    }
    const uncommitted = [...bySection].map(([section, { count, names }]) => `${section} ${count} (${[...names].join(', ')})`);
    if (uncommitted.length) lines.push(`uncommitted by others: ${uncommitted.join(' · ')}`);
    return lines;
  }

  /**
   * Keeps visits few and fresh: a visit goes 30 days after its last call, and one map handed out
   * but never passed back after 2 hours, unless it has uncommitted work; past 500, those unused
   * longest go first. What was kept for it goes with it.
   */
  private tidyVisits(now: number): void {
    const visits = this.state.visits;
    if (!visits) return;
    const busy = new Set([...Object.values(this.state.makers).flatMap((blocks) => Object.values(blocks).flat()), ...(this.state.layout ?? []), ...(this.state.waiting ?? []).map((record) => record.by)]);
    const drop = (key: string) => {
      delete visits[key];
      delete this.state.seen[key];
      if (this.state.instructed) delete this.state.instructed[key];
    };
    for (const [key, record] of Object.entries(visits)) {
      if (busy.has(key)) continue;
      const unclaimed = visitOf(key) !== undefined && !record.passed && now - record.last > OFFER_KEPT_MS;
      if (unclaimed || now - record.last > VISIT_KEPT_MS) drop(key);
    }
    const idle = Object.entries(visits)
      .filter(([key]) => !busy.has(key))
      .sort(([, a], [, b]) => a.last - b.last);
    let count = Object.keys(visits).length;
    for (const [key] of idle) {
      if (count <= MAX_VISITS) break;
      drop(key);
      count--;
    }
  }

  logActivity(agent: string, text: string): void {
    this.activity.push({ at: Date.now(), agent, text });
    if (this.activity.length > 200) this.activity.splice(0, this.activity.length - 200);
    this.repoChanged();
  }

  // ---------------------------------------------------------------------------
  // AI instructions (core/instructions.ts)

  /** The notebook's own AI instructions, from its AGENTS.md. */
  instructions(): string {
    return readInstructions(this.agents);
  }

  /** The owner's instructions as an agent gets them, those for every notebook first; '' when there are none. */
  /**
   * The instructions an AI gets here: on the laptop the one owner's form, with what a host passes for
   * every notebook; in the cloud (since 0.11.0) in layers, each signed by who set it (core's
   * renderLayers), as the host passes them for the AI's person and the notebook's organization.
   */
  instructionsText(shared?: string | HostInstructions): string {
    if (shared !== undefined && typeof shared !== 'string') return renderLayers({ ...shared, notebook: this.instructions() });
    return renderInstructions({ owner: this.own.name, shared, notebook: this.instructions() });
  }

  /**
   * The owner's instructions for an agent's reply, or '' when it already has them: always with map,
   * the first call of every chat, and with any other call when the agent hasn't had them for 30
   * minutes or they changed since. Kept in local state, so a cloud room waking from a nap
   * doesn't send them again.
   */
  instructionsFor(agent: AgentRef, shared: string | HostInstructions | undefined, always: boolean): string {
    const text = this.instructionsText(shared);
    if (!text) return '';
    const actor = agentActor(agent);
    const key = aiKey(actor);
    const version = textFingerprint(text);
    // Kept under the agent's name before 0.6.0, and moved to its key the next time it gets them.
    const last = this.state.instructed?.[key] ?? (actor.visit ? undefined : this.state.instructed?.[actor.agent]);
    if (!always && last?.version === version && Date.now() - last.at < INSTRUCTIONS_EVERY_MS) return '';
    const instructed = { ...this.state.instructed };
    if (!actor.visit) delete instructed[actor.agent];
    instructed[key] = { at: Date.now(), version };
    this.state.instructed = instructed;
    this.repoChanged();
    return text;
  }

  /**
   * A person sets the notebook's AI instructions (by default the own person); a change is
   * uncommitted, like any other, credited to them (since 0.8.0). No agent tool can do this, so an AI
   * can never rewrite its own rules.
   */
  async setInstructions(text: string, by?: Person): Promise<void> {
    if (text.length > MAX_INSTRUCTIONS) throw new UserError(`AI instructions can be at most ${MAX_INSTRUCTIONS} characters: they are sent with every map.`);
    const next = writeInstructions(this.agents, text);
    if (next !== this.agents) await this.writeAgents(next, this.noteActor(personActor(by)));
  }

  /** Writes AGENTS.md as `by` changed it, noting them as a maker of the instructions' change, or forgetting its makers once it is as committed. */
  private async writeAgents(text: string | undefined, by: string): Promise<void> {
    this.agents = text;
    if (text === undefined) {
      this.written.delete(LAYOUT.agents);
      await this.repo.remove(LAYOUT.agents);
    } else {
      this.written.set(LAYOUT.agents, text);
      await this.repo.write(LAYOUT.agents, text);
    }
    this.instructionsChanged(by);
  }

  /** AGENTS.md changed on disk without Quillipi, such as edited by hand: the own person's change. */
  private async agentsChanged(): Promise<void> {
    const text = await this.repo.read(LAYOUT.agents);
    if (text === this.agents) return;
    this.agents = text;
    if (text === undefined) this.written.delete(LAYOUT.agents);
    else this.written.set(LAYOUT.agents, text);
    this.instructionsChanged(this.ownKey);
  }

  /** Notes who changed the AI instructions, as for a block: the last maker, or nobody once they read as committed. */
  private instructionsChanged(by: string): void {
    if (this.agents === this.headAgents) this.forgetChanges(INSTRUCTIONS_KEY);
    else this.noteChange(INSTRUCTIONS_KEY, by, this.nextChange());
    this.repoChanged();
  }

  // ---------------------------------------------------------------------------
  // The notebook's own details

  /**
   * A person renames the notebook, or changes its line or colour (by default the own person, whose
   * commit it is). These live in inklog.json, so they travel with the notebook, and the change is
   * committed at once, on its own, like renaming a repository: the history says when the notebook
   * was called what. Anything uncommitted, including a change to the folders, stays uncommitted.
   * Returns the commit, or nothing when nothing changed.
   */
  async setDetails(changes: { name?: string; about?: string; colour?: string }, by?: Person): Promise<CommitSummary | undefined> {
    const author = this.personDetails(this.noteActor(personActor(by))) ?? this.own;
    const next: NotebookDetails = { ...this.notebook };
    const said: string[] = [];
    if (changes.name !== undefined) {
      const name = notebookTitle(changes.name);
      if (!name) throw new UserError('A notebook needs a title.');
      if (name.length > MAX_NOTEBOOK_TITLE) throw new UserError(`A title can be at most ${MAX_NOTEBOOK_TITLE} characters.`);
      if (name !== next.name) said.push(`Rename the notebook to “${name}”`);
      next.name = name;
    }
    if (changes.about !== undefined) {
      const about = aboutLine(changes.about);
      if (about !== (next.about ?? '')) said.push(about ? 'Change what the notebook is for' : 'Remove the line about what the notebook is for');
      if (about) next.about = about;
      else delete next.about;
    }
    if (changes.colour !== undefined) {
      if (!isNotebookColour(changes.colour)) throw new UserError(`"${changes.colour}" is not a colour; give one as #rrggbb.`);
      if (changes.colour !== next.colour) said.push('Change the notebook’s colour');
      next.colour = changes.colour;
    }
    if (!said.length) return undefined;
    const run = this.committing.then(async () => {
      this.notebook = next;
      await this.writeMeta();
      // The last commit's tree, so a change to the folders that isn't committed stays uncommitted.
      const meta = metaFile(next, this.headTree);
      const oid = await this.repo.commit(new Map([[LAYOUT.meta, meta]]), said.join('; '), gitAuthor(author));
      this.snapshots.set(oid, { sections: new Map(this.headSections), files: new Map(this.headFiles) });
      await this.loadHistory();
      this.repoChanged();
      return this.commits[0];
    });
    this.committing = run.catch(() => undefined);
    return run;
  }

  // ---------------------------------------------------------------------------
  // Commits

  /**
   * Commits what a person included (by default the own person), as it is when they ask, except
   * changes in a commit that waits for review: by default the changes made only by them and their own AIs, and any
   * they ticked (since 0.8.0); without `review` (since 0.10.0), only ticked changes they had a hand
   * in. The app passes `shown`, the changes it showed ticked, and only those go in: a change an AI
   * made after the person looked starts unticked, so it never slips in. They are its Git author; the
   * AIs whose changes it holds, and the other people whose work it holds, are credited.
   */
  async commit(message: string, shown?: readonly string[], by?: Person, review = true): Promise<CommitSummary | undefined> {
    const me = this.noteActor(personActor(by));
    const keys = this.tickedBy(by, review, shown);
    return this.commitKeys(keys, message.trim() || this.draftMessage(keys), { key: me, author: me });
  }

  /** The changes a person's next commit takes, as `section key`: included, and where the app says what it showed ticked, among those. */
  private tickedBy(by: Person | undefined, review: boolean, shown?: readonly string[]): Set<string> {
    const ticked = shown && new Set(shown);
    return new Set(
      this.pending(by, review)
        .filter((change) => change.included && (!ticked || ticked.has(`${change.section} ${change.key}`)))
        .map((change) => `${change.section} ${change.key}`),
    );
  }

  /**
   * Whether every AI that goes by this name, as this person reads it, works for them (since 0.10.0):
   * they undo their own AIs' changes with Can edit. Since 0.11.0 someone else's AI goes by its name
   * with its person's, so the name alone is theirs only for their own AIs; this stays the check.
   */
  aiIsTheirs(name: string, viewer: Person = this.own, of?: string): boolean {
    const me = this.personKey(viewer);
    const keys = this.keysNamed(name, me, of);
    return keys.size > 0 && [...keys].every((key) => this.personOf(key) === me);
  }

  // ---------------------------------------------------------------------------
  // Commits that wait for review (since 0.13.0, waiting.ts and core's review.ts)

  /**
   * A person's commit where a review rule may have it wait (since 0.13.0): commits what they ticked, as
   * commit does, or, where the rule asks for a reviewer, keeps it waiting, sealed as it is now.
   */
  async commitOrAsk(message: string, shown?: readonly string[], by?: Person, { review = true, rule }: { review?: boolean; rule?: ReviewRule } = {}): Promise<{ commit?: CommitSummary; asked?: string }> {
    const me = this.noteActor(personActor(by));
    const keys = this.tickedBy(by, review, shown);
    const holdsAi = [...keys].some((full) => this.makerKeys(...splitKey(full)).some((key) => !isPerson(key)));
    if (!needsReview({ ...(rule ? { rule } : {}), reviews: review, byAi: false, holdsAi })) {
      const commit = await this.commitKeys(keys, message.trim() || this.draftMessage(keys), { key: me, author: me });
      return commit ? { commit } : {};
    }
    if (!keys.size) return {};
    const { record } = this.ask(keys, message.trim() || this.draftMessage(keys), me, { reasons: [rule === 'everyone' ? RULE_REASONS.person : RULE_REASONS.takesAi] });
    this.logActivity(this.nameOf(me), `asked for a review of "${firstLine(record!.message)}"`);
    return { asked: record!.id };
  }

  /**
   * Keeps changes waiting for review in place of committing them: sealed as they are now, with who made
   * them. `join` are waiting commits of the same asker about the same blocks: the oldest takes the new
   * words and the others' changes in, under its own name, and `undone` are blocks that leave it since
   * they are no longer in the text. Returns the commit that waits, or none when nothing is left of it.
   */
  private ask(
    keys: ReadonlySet<string>,
    message: string,
    by: string,
    { agent, reasons, at = Date.now(), join = [], undone = new Set() }: { agent?: string; reasons: readonly string[]; at?: number; join?: readonly WaitingRecord[]; undone?: ReadonlySet<string> },
  ): { record?: WaitingRecord; joined: readonly WaitingRecord[] } {
    const waiting = this.state.waiting ?? [];
    if (!join.length && waiting.length >= MAX_WAITING) throw new UserError(`${MAX_WAITING} commits already wait for review here. Someone who can review them answers some first.`);
    const staged = this.stage(new Set(keys));
    const kinds = new Map(this.pending().map((change) => [`${change.section} ${change.key}`, change.change]));
    const slots = new Set([...keys].map((full) => slotOf(...splitKey(full))));
    // What it holds: the changes asked now, and those of the commits it joins that nobody touched again.
    const parts: Record<string, WaitingPart> = {};
    const kept = (record: WaitingRecord) => Object.entries(record.parts).filter(([full]) => !slots.has(slotOf(...splitKey(full))) && !undone.has(slotOf(...splitKey(full))));
    for (const record of join) for (const [full, part] of kept(record)) parts[full] = part;
    for (const full of keys) parts[full] = { change: kinds.get(full) ?? 'modified', by: [...this.makerKeys(...splitKey(full))], n: staged.n };
    if (!Object.keys(parts).length) {
      for (const record of join) this.leaveWaiting(record, 'taken-back', by);
      return { joined: join };
    }

    const sealed: Sealed = { sections: {} };
    for (const section of new Set(Object.keys(parts).map((full) => splitKey(full)[0]))) {
      if (!section) continue;
      const now = staged.sections.get(section);
      const asked = [...keys].some((full) => splitKey(full)[0] === section);
      const older = join
        .map((record) => ({ as: this.sealed.get(record.id)?.sections[section], keys: new Set(kept(record).flatMap(([full]) => (splitKey(full)[0] === section ? [splitKey(full)[1]] : []))) }))
        .filter((entry) => entry.keys.size);
      const base = asked || !older.length ? now && { file: staged.files.get(section)!, frontMatter: now.frontMatter, blocks: now.blocks } : older[0]!.as;
      // The earlier asks' blocks as those had them: words someone else wrote there since aren't asked for.
      const blocks = older.reduce((text, { as, keys: theirs }) => stagedBlocks(text, as?.blocks ?? [], (key) => theirs.has(key)), base?.blocks ?? []);
      const from: SealedSection | undefined = base ?? older.find((entry) => entry.as)?.as;
      if (from && (base || blocks.length)) sealed.sections[section] = { file: from.file, frontMatter: from.frontMatter, blocks };
    }
    if (keys.has(LAYOUT_KEY)) sealed.arrangement = { files: Object.fromEntries(staged.files), tree: staged.tree };
    else if (parts[LAYOUT_KEY]) sealed.arrangement = join.map((record) => this.sealed.get(record.id)?.arrangement).find(Boolean)!;
    if (keys.has(INSTRUCTIONS_KEY)) sealed.agents = { text: this.agents ?? null };
    else if (parts[INSTRUCTIONS_KEY]) sealed.agents = join.map((record) => this.sealed.get(record.id)?.agents).find(Boolean)!;

    // A reason about a block asked again is the new ask's to give.
    const about = new Set([...slots, ...undone].map((slot) => splitKey(slot)[1]));
    const before = join.flatMap((record) => record.reasons).filter((reason) => !about.has(reasonBlock(reason) ?? ''));
    const makers = new Set(Object.values(parts).flatMap((part) => part.by));
    const first = join[0];
    const record: WaitingRecord = {
      id: first?.id ?? this.newReviewId(),
      version: Math.max(0, ...join.map((other) => other.version)) + 1,
      by,
      ...(agent === undefined ? {} : { agent }),
      message: join.length ? [...join.slice(1).map((other) => other.message), keys.size ? message : ''].reduce(joinMessages, first!.message) : message.trim(),
      at,
      reasons: [...new Set([...before, ...reasons])],
      parts,
      makers: [...new Set([...join.flatMap((other) => other.makers), ...this.firstMakers([...slots])])].filter((key) => makers.has(key)),
    };
    for (const other of join.slice(1)) this.leaveWaiting(other, 'taken-back', by);
    this.state.waiting = first ? (this.state.waiting ?? []).map((other) => (other === first ? record : other)) : [...waiting, record];
    this.sealed.set(record.id, sealed);
    this.sealedDirty.add(record.id);
    this.seenTo(slots);
    this.repoChanged();
    return { record, joined: join };
  }

  /** A waiting commit's name, unlike any that waits or was answered lately. */
  private newReviewId(): string {
    const used = new Set([...(this.state.waiting ?? []), ...(this.state.answered ?? [])].map((record) => record.id));
    for (;;) {
      const id = `r${newId().slice(0, 5)}`;
      if (!used.has(id)) return id;
    }
  }

  /**
   * Approves a waiting commit (by default the own person does): it goes in exactly as it was asked,
   * under its message, on top of the last commit as it is now, with the asker, or the person their AI
   * works for, as its Git author, and whoever approved it as its reviewer. Words anyone wrote in the
   * same blocks since stay uncommitted, theirs. `version` is the one they read: where it was asked
   * again since, or answered, nothing happens and they are told.
   */
  async approve(id: string, version?: number, by?: Person): Promise<CommitSummary | undefined> {
    const me = this.noteActor(personActor(by));
    const record = this.waitingNow(id, version);
    const author = this.personOf(record.by);
    // Someone who approves their own words, once no rule needs a reviewer, commits them; approving an AI's work is a review of it.
    const reviewedBy = me === author && !record.makers.some((key) => !isPerson(key)) ? undefined : this.personDetails(me);
    this.answering.add(id);
    try {
      const credit: Credit = { ...this.creditOf(record), ...(reviewedBy ? { reviewedBy: gitAuthor(reviewedBy) } : {}) };
      const commit = await this.queueCommit(this.unsealed(record), record.message, { key: me, author, ...(record.agent === undefined ? {} : { agent: record.agent }), credit, asker: record.by });
      // A commit forgets people with nothing of theirs left here, and a reviewer may have written nothing: kept again, for the answer to name.
      this.noteActor(personActor(by));
      this.leaveWaiting(record, 'approved', me, commit ? { oid: commit.oid } : {});
      this.seenTo(new Set(slotsOf(record)));
      const chat = isAi(record.by) ? this.state.visits?.[record.by] : undefined;
      if (chat && commit) chat.commits = [...(chat.commits ?? []), commit.oid].slice(-MAX_COMMITS_KEPT);
      this.logActivity(this.nameOf(me), `approved "${firstLine(record.message)}"${commit ? `, #${commit.number}` : ''}`);
      return commit;
    } finally {
      this.answering.delete(id);
    }
  }

  /**
   * Sends a waiting commit back with a note (by default the own person does). Its changes stay in the
   * text, uncommitted, for whoever asked to fix and ask again; with `takeOut` they go back to the last
   * commit, but for blocks someone changed again since, which stay as they are: how many is returned.
   * The person it comes back to reads the note in History, and an AI in its next reply. What stays in
   * the text starts unticked for whoever refused it (since 0.13.1), but for blocks a person wrote in
   * since it was asked: those words are theirs, and nobody refused them.
   */
  async sendBack(id: string, version?: number, { note = '', takeOut = false }: { note?: string; takeOut?: boolean } = {}, by?: Person): Promise<{ kept: number }> {
    const actor = personActor(by);
    const me = this.noteActor(actor);
    const record = this.waitingNow(id, version);
    const staged = this.unsealed(record);
    // The folders, the order and the instructions go back whole, so only while nobody changed them since.
    const whole = new Set([LAYOUT_KEY, INSTRUCTIONS_KEY].filter((slot) => record.parts[slot] && !this.newerThan(record, slot)));
    const refused = slotsOf(record).filter((slot) => !(this.newerThan(record, slot) && isPerson(this.makerKeys(...splitKey(slot)).at(-1)!)));
    this.leaveWaiting(record, 'sent-back', me, { ...(note ? { note } : {}), ...(takeOut ? { out: true } : {}) });
    const kept = takeOut ? await this.takeOut(staged, whole, actor, record.by) : 0;
    if (takeOut) this.forgetCalls([record.by, ...record.makers]);
    const left = new Set(this.pending(by).map((change) => slotOf(change.section, change.key)));
    for (const slot of refused) if (left.has(slot)) this.state.refused = { ...this.state.refused, [slot]: me };
    const person = this.personOf(record.by);
    if (isPerson(person) && person !== me) {
      const { message, by: asker, agent } = record;
      const back: SentBackRecord = { id, message, by: asker, ...(agent === undefined ? {} : { agent }), from: me, for: person, note, at: Date.now(), ...(takeOut ? { out: true } : {}), slots: slotsOf(record) };
      this.state.sentBack = [...(this.state.sentBack ?? []), back].slice(-MAX_SENT_BACK);
    }
    this.logActivity(this.nameOf(me), `sent back "${firstLine(record.message)}"`);
    return { kept };
  }

  /** Whoever asked, or whose AI did, takes a waiting commit back: its changes are uncommitted like any others again. */
  takeBack(id: string, by?: Person): void {
    const me = this.noteActor(personActor(by));
    const record = this.waitingNow(id);
    this.leaveWaiting(record, 'taken-back', me);
    this.logActivity(this.nameOf(me), `took back "${firstLine(record.message)}"`);
  }

  /**
   * Asks a waiting commit again with its blocks as they are in the text now, for whoever asked it: the
   * words changed since go in, and a block with nothing left to commit leaves it. Returns its ID, or
   * nothing when nothing of it is left.
   */
  askAgain(id: string, by?: Person): string | undefined {
    const me = this.noteActor(personActor(by));
    const record = this.waitingNow(id);
    const pending = this.pending(by);
    const newer = pending.filter((change) => change.waits === id && change.newer).map((change) => `${change.section} ${change.key}`);
    const undone = new Set(this.undoneIn(record, pending, () => true));
    if (!newer.length && !undone.size) return id;
    // It stays whoever's it was: a person asks again for their AI as it asked.
    const { record: asked } = this.ask(new Set(newer), '', record.by, { ...(record.agent === undefined ? {} : { agent: record.agent }), reasons: [], join: [record], undone });
    this.logActivity(this.nameOf(me), `asked again for a review of "${firstLine(record.message)}"`);
    return asked?.id;
  }

  /** Whether a waiting commit is this person's to take back (by default the own person's): they asked for it, or their AI did. */
  isTheirsWaiting(id: string, viewer: Person = this.own): boolean {
    const record = (this.state.waiting ?? []).find((candidate) => candidate.id === id);
    return record !== undefined && this.personOf(record.by) === this.personKey(viewer);
  }

  /** What a waiting commit is, for the rule that says who answers it: whether an AI asked for it, and whether it holds an AI's work. Undefined once it is answered. */
  waitingCase(id: string): { byAi: boolean; holdsAi: boolean } | undefined {
    const record = (this.state.waiting ?? []).find((candidate) => candidate.id === id);
    return record && { byAi: isAi(record.by), holdsAi: record.makers.some((key) => !isPerson(key)) };
  }

  /** A person has seen to a commit that was sent back to them: its note goes. */
  dismissSentBack(id: string, by?: Person): void {
    const me = this.personKey(by);
    this.keepSentBack((back) => back.id !== id || back.for !== me);
  }

  /**
   * A waiting commit as its page shows it to `viewer`: what it would change against the last commit now,
   * section by section, which is just what approving it does; or, once it is answered, how. Undefined
   * for a name nothing here has, or had lately.
   */
  reviewPage(id: string, viewer: Person = this.own): ReviewPage | undefined {
    const me = this.personKey(viewer);
    const record = (this.state.waiting ?? []).find((candidate) => candidate.id === id);
    if (!record) {
      const answered = this.state.answered?.findLast((candidate) => candidate.id === id);
      return answered && { answered: this.answeredAs(answered, me) };
    }
    const pending = this.pending(viewer);
    const staged = this.unsealed(record);
    const order = [...new Set([...this.sectionIds(), ...staged.sections.keys(), ...this.headFiles.keys()])];
    const sections: ReviewSection[] = [];
    const changed = new Set(Object.keys(record.parts).map((full) => splitKey(full)[0]));
    const newer = new Set(slotsOf(record).filter((slot) => this.newerThan(record, slot, pending)));
    for (const section of order) {
      if (!section || !changed.has(section)) continue;
      const before = this.blocksAtHead(section);
      const after = this.stagedIn(staged, section);
      const file = staged.sections.has(section) ? staged.files.get(section) : this.headFiles.get(section);
      sections.push({
        id: section,
        title: sectionTitle(after) || sectionTitle(before) || section,
        folder: folderOf(file ?? ''),
        ...(!this.headFiles.has(section) ? { what: 'made' as const } : !staged.sections.has(section) ? { what: 'deleted' as const } : {}),
        changes: reviewChanges(before, after).map((change) => ({ ...change, ...(newer.has(`${section} ${change.id}`) ? { newer: true as const } : {}) })),
        open: this.sections.has(section),
      });
    }
    if (record.parts[INSTRUCTIONS_KEY]) {
      const text = (instructions: string | undefined): Block => ({ id: INSTRUCTIONS_CHANGE.key, type: 'code', text: readInstructions(instructions) });
      const [before, after] = [text(this.headAgents), text(staged.agents?.text)];
      sections.push({ id: '', title: 'AI instructions', folder: '', changes: [{ kind: 'edited', id: INSTRUCTIONS_CHANGE.key, before, after }], open: false });
    }
    return { waiting: this.waitingAs(record, me, pending), sections, layout: record.parts[LAYOUT_KEY] ? this.arrangementLines(staged) : [] };
  }

  // Inside ----------------------------------------------------------------------

  /** The waiting commit with this ID, as it was at `version`, for an answer; or says why it can't be answered now. */
  private waitingNow(id: string, version?: number): WaitingRecord {
    const record = (this.state.waiting ?? []).find((candidate) => candidate.id === id);
    if (!record) {
      const answered = this.state.answered?.findLast((candidate) => candidate.id === id);
      throw new UserError(answered ? this.answeredText(answered) : 'That commit isn’t waiting any more.');
    }
    if (this.answering.has(id)) throw new UserError('Someone is approving it at this moment.');
    if (version !== undefined && version !== record.version) throw new UserError('It was asked again since you looked, with newer words. Read it again before you answer.');
    return record;
  }

  /** How a commit that waited was answered, in a sentence, for someone who came to answer it too. */
  private answeredText({ how, answeredBy, oid }: AnsweredRecord): string {
    const who = this.nameOf(answeredBy);
    const number = this.commits.find((commit) => commit.oid === oid)?.number;
    if (how === 'approved') return `${who} approved it already${number ? `: it went in as #${number}` : ''}.`;
    if (how === 'sent-back') return `${who} sent it back already.`;
    if (how === 'taken-back') return `${who} took it back, so it doesn’t wait any more.`;
    return `${who} deleted what it changed, so it doesn’t wait any more.`;
  }

  /** A waiting commit is answered: it waits no more, what it held goes, and whoever asked, and the host, hear of it. */
  private leaveWaiting(record: WaitingRecord, how: Answer, by: string, { oid, note, out }: { oid?: string; note?: string; out?: true | boolean } = {}): void {
    const left = (this.state.waiting ?? []).filter((candidate) => candidate !== record);
    if (left.length) this.state.waiting = left;
    else delete this.state.waiting;
    this.sealed.delete(record.id);
    this.sealedDirty.add(record.id);
    const now = Date.now();
    const { id, message, by: asker, agent } = record;
    const answered: AnsweredRecord = { id, how, message, by: asker, ...(agent === undefined ? {} : { agent }), answeredBy: by, at: now, ...(oid ? { oid } : {}), ...(note ? { note } : {}), ...(out ? { out: true } : {}) };
    this.state.answered = [...(this.state.answered ?? []).filter((each) => now - each.at < ANSWERED_KEPT_MS), answered].slice(-MAX_ANSWERED);
    // An AI hears how its own commit was answered, but not what it did itself.
    if (isAi(asker) && by !== asker) this.tell(asker, { what: how, review: id, message, by, ...(oid ? { commit: oid } : {}), ...(note ? { note } : {}), ...(out ? { out: true } : {}) });
    const person = this.personDetails(by);
    if (isPerson(by) && person) {
      const number = this.commits.find((commit) => commit.oid === oid)?.number;
      this.emit('answered', { id, how, message, by: this.askerOf(record, undefined), answeredBy: { ...person }, ...(number ? { number } : {}), ...(note ? { note } : {}) });
    }
    this.repoChanged();
  }

  /** Every block a waiting commit is about, to the commit that waits, by `section block`. */
  private waitingSlots(): Map<string, WaitingRecord> {
    return new Map((this.state.waiting ?? []).flatMap((record) => slotsOf(record).map((slot) => [slot, record] as const)));
  }

  /**
   * The waiting commit a change belongs to, if any. A section deleted whole goes, whatever waits in it:
   * its blocks can only go together, so a commit takes the deletion, and what waited there waits no more.
   */
  private waitsIn(waits: ReadonlyMap<string, WaitingRecord>, section: string, key: string): WaitingRecord | undefined {
    const record = waits.get(slotOf(section, key));
    if (!record || !section || this.sections.has(section)) return record;
    return this.sealed.get(record.id)?.sections[section] ? undefined : record;
  }

  /** Whether a block of a waiting commit changed again since it was asked: the text now isn't what it holds. `pending` tells a move put back. */
  private newerThan(record: WaitingRecord, slot: string, pending?: readonly PendingChange[]): boolean {
    const sealed = this.sealed.get(record.id);
    if (!sealed) return false;
    if (slot === INSTRUCTIONS_KEY) return (sealed.agents?.text ?? undefined) !== this.agents;
    if (slot === LAYOUT_KEY) {
      const { files, tree } = sealed.arrangement ?? { files: {}, tree: [] };
      const both = new Set([...this.files.keys()].filter((id) => files[id] !== undefined));
      return [...both].some((id) => files[id] !== this.files.get(id)) || !sameTree(pruneTree(tree, both), pruneTree(this.tree, both));
    }
    const [section, block] = splitKey(slot);
    const asked = sealed.sections[section]?.blocks.find((candidate) => candidate.id === block);
    const now = this.sections.get(section)?.blocks.find((candidate) => candidate.id === block);
    if (!asked || !now) return asked !== now;
    if (!sameContent(asked, now)) return true;
    return record.parts[slot]?.change === 'moved' && pending !== undefined && !pending.some((change) => slotOf(change.section, change.key) === slot);
  }

  /** The blocks of a waiting commit that have nothing left to commit in the text, taken back there by someone `byThem` says. */
  private undoneIn(record: WaitingRecord, pending: readonly PendingChange[], byThem: (key: string) => boolean): string[] {
    const left = new Set(pending.map((change) => slotOf(change.section, change.key)));
    return slotsOf(record).filter((slot) => !left.has(slot) && this.newerThan(record, slot, pending) && byThem(this.changeLog.last(...splitKey(slot))?.by ?? record.by));
  }

  /** Whether a commit that waited only for a cut, not under any rule, cuts nothing any more as the text is now. */
  private risksNothing(record: WaitingRecord): boolean {
    if (!record.reasons.every((reason) => reasonBlock(reason) !== undefined)) return false;
    const blocks = groupBy(slotsOf(record).map(splitKey), ([section]) => section);
    return [...blocks].every(([section, items]) => !section || !reviewReasons(this.blocksAtHead(section), this.sections.get(section)?.blocks ?? [], new Set(items.map(([, block]) => block))).length);
  }

  /** A waiting commit as writeCommit takes one: what it holds as it was asked, in the notebook as it is now. */
  private unsealed(record: WaitingRecord): Staged {
    const sealed = this.sealed.get(record.id)!;
    const staged = this.stage(new Set(Object.keys(record.parts)));
    for (const section of new Set(Object.keys(record.parts).map((full) => splitKey(full)[0]))) {
      if (!section) continue;
      const asked = sealed.sections[section];
      if (asked) {
        staged.sections.set(section, { blocks: asked.blocks, frontMatter: asked.frontMatter });
        // Its file where it is now; one gone from the text since goes where it was.
        if (!staged.files.has(section)) staged.files.set(section, asked.file);
      } else {
        staged.sections.delete(section);
        staged.files.delete(section);
      }
    }
    if (sealed.arrangement) {
      for (const [section, file] of Object.entries(sealed.arrangement.files)) if (staged.files.has(section)) staged.files.set(section, file);
      staged.tree = placeTree(sealed.arrangement.tree, placesOf(staged.files), folderNames(this.tree));
    }
    if (sealed.agents) staged.agents = { text: sealed.agents.text ?? undefined };
    else delete staged.agents;
    const upTo = new Map(Object.entries(record.parts).map(([full, part]) => [full, part.n]));
    return { ...staged, n: Math.max(...upTo.values()), upTo };
  }

  /** A section's blocks as a commit would leave them, on top of the last commit now. */
  private stagedIn(staged: Staged, section: string): Block[] {
    return stagedBlocks(this.blocksAtHead(section), staged.sections.get(section)?.blocks ?? [], (key) => staged.keys.has(`${section} ${key}`));
  }

  /**
   * Takes a commit that was sent back out of the text, as `actor`'s change: each block goes back as the
   * last commit has it, unless someone changed it again since, and a section the commit deleted comes
   * back. AIs whose changes were in it are told, but for the one that asked, which hears the answer
   * itself. `whole` says which of the folders and order, and the AI instructions, go back. Returns how
   * many changes stay as they are.
   */
  private async takeOut(staged: Staged, whole: ReadonlySet<string>, actor: PersonActor, asker: string): Promise<number> {
    let kept = 0;
    for (const section of new Set([...staged.keys].map((full) => splitKey(full)[0]))) {
      if (!section) continue;
      const was = this.blocksAtHead(section);
      const made = this.stagedIn(staged, section);
      const now = this.sections.get(section);
      if (!now) {
        if (!staged.sections.has(section) && was.length) await this.restoreSection(section, was, this.head!, this.headFiles.get(section)!, 'the commit', actor);
        continue;
      }
      const { blocks } = mergeBlocks(made, was, now.blocks);
      kept += changesKept(was, made, blocks);
      if (!was.length && !blocks.length && !this.headFiles.has(section)) await this.deleteSection(section, actor.person);
      else this.update(section, blocks, actor, { undone: 'rejected', except: asker });
    }
    const me = this.keyOf(actor);
    if (staged.keys.has(LAYOUT_KEY) && this.layoutChanged()) {
      if (whole.has(LAYOUT_KEY)) {
        const makers = new Set(this.makerKeys(LAYOUT_CHANGE.section, LAYOUT_CHANGE.key));
        for (const key of makers) if (isAi(key) && key !== asker) this.tell(key, { what: 'rejected', section: LAYOUT_CHANGE.section, blocks: [], by: me });
        await this.undoLayout(makers, actor);
      } else kept++;
    }
    if (staged.keys.has(INSTRUCTIONS_KEY) && this.agents !== this.headAgents) {
      if (whole.has(INSTRUCTIONS_KEY)) await this.writeAgents(this.headAgents, me);
      else kept++;
    }
    return kept;
  }

  /**
   * A section is gone, from the last commit or, never committed, from the text: what waited in it waits
   * no more, and a commit that only changed it is over. `by` deleted it.
   */
  private dropFromWaiting(section: string, by: string): void {
    for (const record of [...(this.state.waiting ?? [])]) {
      const left = Object.entries(record.parts).filter(([full]) => splitKey(full)[0] !== section);
      // One being approved at this moment may be what deleted it.
      if (left.length === Object.keys(record.parts).length || this.answering.has(record.id)) continue;
      if (!left.length) {
        this.leaveWaiting(record, 'gone', by);
        continue;
      }
      const gone = new Set(Object.keys(record.parts).flatMap((full) => (splitKey(full)[0] === section ? [blockIdOf(splitKey(full)[1])] : [])));
      record.parts = Object.fromEntries(left);
      const makers = new Set(left.flatMap(([, part]) => part.by));
      record.makers = record.makers.filter((key) => makers.has(key));
      record.reasons = record.reasons.filter((reason) => !gone.has(reasonBlock(reason) ?? ''));
      record.version++;
      const sealed = this.sealed.get(record.id);
      if (sealed) {
        const { [section]: _gone, ...sections } = sealed.sections;
        this.sealed.set(record.id, { ...sealed, sections });
        this.sealedDirty.add(record.id);
      }
      this.repoChanged();
    }
  }

  /** Whom a waiting commit credits besides who asked and their person: every other AI and person whose changes it holds, the first to change first. */
  private creditOf(record: WaitingRecord): Credit {
    const author = this.personOf(record.by);
    const agents = new Set(record.makers.filter(isAi).map((key) => this.nameOf(key)).filter((name) => name !== record.agent));
    const people = new Set(record.makers.map((key) => this.personOf(key)).filter((key) => key !== author));
    const coAuthors = [...people].flatMap((key) => {
      const person = this.personDetails(key);
      return person ? [gitAuthor(person)] : [];
    });
    return { ...(record.agent === undefined ? {} : { agent: record.agent }), coAgents: [...agents], ...(coAuthors.length ? { coAuthors } : {}) };
  }

  /** Who asked for a commit that waits, or did, as `me`, a person's maker key, reads it; with nobody named, an AI by its name alone. */
  private askerOf({ by, agent }: Pick<WaitingRecord, 'by' | 'agent'>, me: string | undefined): Maker {
    if (isPerson(by) || agent === undefined) return this.makerOf(by, me);
    const of = this.aiPerson(by);
    return { kind: 'agent', name: me === undefined ? agent : this.aiCalled(agent, by, me), ...(of ? { of } : {}) };
  }

  /** A waiting commit as one person sees it, by their maker key; with nobody named, as Home's cards carry it. */
  private waitingAs(record: WaitingRecord, me: string | undefined, pending: readonly PendingChange[]): WaitingCommit {
    const { id, version, message, at, reasons } = record;
    const sealed = this.sealed.get(id);
    const bySection = groupBy(Object.keys(record.parts), (full) => splitKey(full)[0]);
    const order = new Map(this.sectionIds().map((section, index) => [section, index]));
    const sections = [...bySection]
      .filter(([section]) => section)
      .map(([section, keys]) => ({ id: section, title: sectionTitle(this.sections.get(section)?.blocks ?? sealed?.sections[section]?.blocks ?? this.blocksAtHead(section)) || section, count: keys.length }))
      .sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
    const others = this.made(
      record.makers.filter((key) => key !== record.by && !(isAi(key) && connectionKey(key) === connectionKey(record.by))),
      me,
    ).makers;
    const newer = slotsOf(record).filter((slot) => this.newerThan(record, slot, pending)).length;
    return {
      id,
      version,
      message,
      by: this.askerOf(record, me),
      ...(me !== undefined && this.personOf(record.by) === me ? { yours: true } : {}),
      ...(record.makers.some((key) => !isPerson(key)) ? { ai: true } : {}),
      at,
      reasons,
      count: Object.keys(record.parts).length,
      sections,
      ...(record.parts[LAYOUT_KEY] ? { layout: true } : {}),
      ...(others.length ? { with: others } : {}),
      ...(newer ? { newer } : {}),
    };
  }

  private answeredAs({ id, how, message, by, agent, answeredBy, at, oid, note, out }: AnsweredRecord, me: string): AnsweredCommit {
    const number = this.commits.find((commit) => commit.oid === oid)?.number;
    return { id, how, message, by: this.askerOf({ by, ...(agent === undefined ? {} : { agent }) }, me), answeredBy: this.makerOf(answeredBy, me), at, ...(number ? { number } : {}), ...(note ? { note } : {}), ...(out ? { out: true } : {}) };
  }

  /** The commits sent back to one person, for their info; nothing when there are none. */
  private sentBackTo(me: string): { sentBack?: SentBack[] } {
    const now = Date.now();
    const back = (this.state.sentBack ?? []).filter((record) => record.for === me && now - record.at < ANSWERED_KEPT_MS);
    if (!back.length) return {};
    return { sentBack: back.map((record) => ({ id: record.id, message: record.message, by: this.askerOf(record, me), from: this.makerOf(record.from, me), note: record.note, at: record.at, ...(record.out ? { out: true } : {}) })) };
  }

  private keepSentBack(keep: (back: SentBackRecord) => boolean): void {
    const all = this.state.sentBack ?? [];
    const kept = all.filter(keep);
    if (kept.length === all.length) return;
    if (kept.length) this.state.sentBack = kept;
    else delete this.state.sentBack;
    this.repoChanged();
  }

  /** Blocks were asked for again, or committed: a commit sent back that changed any of them has been seen to, and they are refused no more. */
  private seenTo(slots: ReadonlySet<string>): void {
    this.keepSentBack((back) => !back.slots.some((slot) => slots.has(slot)));
    this.keepRefused((slot) => !slots.has(slot));
  }

  /** Which changes that were sent back still count as refused, by `section block` (since 0.13.1). */
  private keepRefused(keep: (slot: string) => boolean): void {
    if (!this.state.refused) return;
    const kept = Object.entries(this.state.refused).filter(([slot]) => keep(slot));
    if (kept.length) this.state.refused = Object.fromEntries(kept);
    else delete this.state.refused;
  }

  /** What a commit does to the folders and order, a line for each thing, for its review page. */
  private arrangementLines(staged: Staged): string[] {
    const both = [...staged.files.keys()].filter((id) => this.headFiles.has(id));
    const [before, after] = [folderNames(this.headTree), folderNames(staged.tree)];
    const called = (names: ReadonlyMap<string, string>, path: string) => (path ? `“${names.get(path) ?? path}”` : 'the top');
    const title = (id: string) => sectionTitle(staged.sections.get(id)?.blocks ?? this.blocksAtHead(id)) || id;
    const lines = [
      ...[...after].flatMap(([path, name]) => (!before.has(path) ? [`New folder “${name}”`] : before.get(path) !== name ? [`Folder “${before.get(path)}” is called “${name}”`] : [])),
      ...both.flatMap((id) => {
        const [from, to] = [folderOf(this.headFiles.get(id)!), folderOf(staged.files.get(id)!)];
        return from === to ? [] : [`${title(id)} moves from ${called(before, from)} to ${called(after, to)}`];
      }),
      ...[...before].flatMap(([path, name]) => (after.has(path) ? [] : [`Folder “${name}” goes`])),
    ];
    return lines.length ? lines : ['The order of the sections changes'];
  }

  /**
   * Undo this commit: turns a commit's changes back into uncommitted changes, credited to the
   * person who asked (by default the own person), to review and commit. Each section is merged three ways, with the commit as the base,
   * its parent as one side and the text now as the other, so the commit's changes are reversed
   * while anything written since stays as it is. A section the commit made goes, unless someone
   * wrote in it since; one it deleted comes back. A section it moved goes back unless something
   * moved it since, and when nothing changed the arrangement since, the order and folder names go
   * back too. Returns what was done, one line each.
   */
  async undoCommit(ref: string, by?: Person): Promise<string[]> {
    const actor = personActor(by);
    const me = this.noteActor(actor);
    const oid = this.resolveCommit(ref);
    const commit = oid ? this.commits.find((candidate) => candidate.oid === oid) : undefined;
    if (!oid || !commit) throw new UserError(`No commit "${ref}". Use a number from history, such as #3.`);
    const parent = this.parents.get(oid);
    const name = `#${commit.number}`;
    if (!parent) throw new UserError(`${name} started the notebook, so there is nothing before it to go back to.`);
    if (commit.message === UPGRADE_MESSAGE) throw new UserError(`${name} upgraded the notebook to folders, which can't be undone.`);

    const before = await this.snapshotOf(parent);
    const after = await this.snapshotOf(oid);
    const trees = { before: await this.treeAt(parent, before), after: await this.treeAt(oid, after) };
    // Asked before anything changes: the order and folder names go back only if nothing changed them since.
    const arrangedSince = !trees.after || this.arrangedSince(after, trees.after);
    const lines: string[] = [];
    let notUndone = 0;

    for (const id of new Set([...after.sections.keys(), ...before.sections.keys()])) {
      const was = before.sections.get(id);
      const made = after.sections.get(id);
      if (was && made && sameBlocks(was, made)) continue;
      const now = this.sections.get(id);
      if (!now) {
        if (was && !made) lines.push(await this.restoreSection(id, was, parent, before.files.get(id)!, name, actor));
        else if (was) lines.push(`${id} was deleted since ${name}, so it stays deleted.`);
        continue;
      }
      const { blocks } = mergeBlocks(made ?? [], was ?? [], now.blocks);
      notUndone += changesKept(was ?? [], made ?? [], blocks);
      if (!was && !blocks.length) {
        await this.deleteSection(id, by);
        lines.push(`Removed ${id}, which ${name} made.`);
      } else if (this.update(id, blocks, actor).length) {
        lines.push(`Undid ${name}'s changes to ${id}.`);
      }
    }
    if (trees.before && trees.after) lines.push(...(await this.undoArrangement(before, after, trees.before, trees.after, !arrangedSince, name, actor)));

    const agentsBefore = await this.repo.readAt(parent, LAYOUT.agents);
    const agentsAfter = await this.repo.readAt(oid, LAYOUT.agents);
    if (agentsBefore !== agentsAfter) {
      if (this.agents !== agentsAfter) lines.push(`The AI instructions changed since ${name}, so they stay as they are.`);
      else {
        await this.writeAgents(agentsBefore, me);
        lines.push(`Put the AI instructions back as they were before ${name}.`);
      }
    }
    if (notUndone) lines.push(`Kept ${notUndone} block(s) that ${name} changed and that were changed again since.`);
    if (!lines.length) lines.push(`Nothing to undo: everything ${name} changed is already as it was before it.`);
    else for (const [key, record] of Object.entries(this.state.visits ?? {})) if (record.commits?.includes(oid)) this.tell(key, { what: 'reverted', commit: oid, by: me });
    this.repoChanged();
    return lines;
  }

  /** A section a commit deleted, back where its parent had it, or beside that if the place is taken, as `actor`'s change. */
  private async restoreSection(id: string, blocks: Block[], commit: string, rel: string, name: string, actor: PersonActor): Promise<string> {
    const source = parseSection((await this.repo.readAt(commit, rel)) ?? '');
    const used = new Set(this.files.values());
    const folder = folderOf(rel);
    const target = used.has(rel) ? sectionFile(folder, uniqueName(stemOf(rel), (stem) => used.has(sectionFile(folder, stem)))) : rel;
    this.sections.set(id, this.newState([], withFrontMatterId(source.frontMatter, id)));
    this.files.set(id, target);
    this.update(id, blocks, actor);
    await this.arrangeFromFiles();
    return `Brought back ${id}, which ${name} deleted.`;
  }

  /** The tree as a commit has it, or undefined for a commit from before folders. */
  private async treeAt(commit: string, snapshot: Snapshot): Promise<TreeItem[] | undefined> {
    const tree = parseMeta(await this.repo.readAt(commit, LAYOUT.meta)).tree;
    return tree && placeTree(tree, placesOf(snapshot.files));
  }

  /** Whether the arrangement changed since a commit, for the sections in both, as layoutChanged asks of the last commit. */
  private arrangedSince(commit: Snapshot, tree: readonly TreeItem[]): boolean {
    const both = new Set([...this.files.keys()].filter((id) => commit.files.has(id)));
    for (const id of both) if (this.files.get(id) !== commit.files.get(id)) return true;
    return !sameTree(pruneTree(this.tree, both), pruneTree(tree, both)) || !sameNames(folderNames(this.tree), folderNames(tree));
  }

  /**
   * Moves sections back to the folders a commit took them from, and puts the order and folder
   * names back too when `whole`: when nothing changed them since. All of it is `actor`'s change.
   */
  private async undoArrangement(before: Snapshot, after: Snapshot, beforeTree: TreeItem[], afterTree: TreeItem[], whole: boolean, name: string, actor: PersonActor): Promise<string[]> {
    const lines: string[] = [];
    const ops: OrganizeOp[] = [];
    const folders = new Set(outline(this.tree).flatMap((entry) => (entry.kind === 'folder' ? [entry.key] : [])));
    const names = folderNames(beforeTree);
    const ensure = (path: string): void => {
      if (!path || folders.has(path)) return;
      ensure(parentOf(path));
      ops.push({ op: 'folder', name: names.get(path) ?? titleCase(path.slice(path.lastIndexOf('/') + 1)), in: parentOf(path) });
      folders.add(path);
    };
    const moved: string[] = [];
    for (const [id, rel] of before.files) {
      const to = after.files.get(id);
      const now = this.files.get(id);
      if (!to || !now || folderOf(rel) === folderOf(to)) continue;
      if (folderOf(now) !== folderOf(to)) {
        lines.push(`${id} was moved again since ${name}, so it stays where it is.`);
        continue;
      }
      ensure(folderOf(rel));
      ops.push({ op: 'move', id, to: folderOf(rel) });
      moved.push(`${id} to ${where(folderOf(rel))}`);
    }
    if (ops.length) {
      try {
        await this.organize(ops, actor);
        lines.push(`Moved ${moved.join(', ')}.`);
      } catch (error) {
        if (!(error instanceof UserError)) throw error;
        lines.push(`Couldn't move sections back: ${error.message}`);
        return lines;
      }
    }
    const target = placeTree(beforeTree, this.places(), names);
    if (!whole) {
      if (!sameTree(beforeTree, afterTree)) lines.push(`The folders and order changed again since ${name}, so ${moved.length ? 'only the moves were undone' : 'they stay as they are'}.`);
    } else if (!sameTree(target, this.tree)) {
      this.tree = target;
      this.touchLayout(actor);
      await this.writeMeta();
      lines.push(`Put the folders and their order back as they were before ${name}.`);
    }
    return lines;
  }

  /**
   * Queues a commit of `keys`, taking them now: commits are written one after another, each on top
   * of the last, but each holds its changes as they were when it was asked for.
   */
  private commitKeys(keys: Set<string>, message: string, by: Committer): Promise<CommitSummary | undefined> {
    this.seenTo(new Set([...keys].map((full) => slotOf(...splitKey(full)))));
    return this.queueCommit(this.stage(keys), message, by);
  }

  /** Queues a commit of what it already took: by commitKeys just now, or when it was asked for a review. */
  private queueCommit(staged: Staged, message: string, by: Committer): Promise<CommitSummary | undefined> {
    const run = this.committing.then(() => this.writeCommit(staged, message, by));
    this.committing = run.catch(() => undefined);
    return run;
  }

  /** The notebook as a commit of `keys` takes it, at this moment. */
  private stage(keys: Set<string>): Staged {
    // Only when they are changed now: a commit that waits doesn't take a later change to them.
    const agents = keys.has(INSTRUCTIONS_KEY) && this.agents !== this.headAgents ? { text: this.agents } : undefined;
    return {
      keys,
      sections: new Map([...this.sections].map(([id, section]) => [id, { blocks: section.blocks, frontMatter: section.frontMatter }])),
      files: new Map(this.files),
      tree: cloneTree(this.tree),
      ...(agents ? { agents } : {}),
      n: this.state.changeCount ?? 0,
    };
  }

  /**
   * Builds a commit from what it took when asked, on top of the last commit as it is now, writing
   * its files directly so the working files keep everything left out. Each section in the commit
   * goes where the arrangement being committed puts it: where its file was when the arrangement
   * goes in (or was unchanged), else where the last commit has it; a moved section's old file goes.
   * inklog.json gets the matching tree.
   */
  private async writeCommit(staged: Staged, message: string, by: Committer): Promise<CommitSummary | undefined> {
    const { keys } = staged;
    const changes: FileChanges = new Map();
    const removed = new Set<string>();
    const committed = new Map<string, Block[]>();
    const after = new Map<string, string>();
    const layoutPending = this.layoutChanged(staged.files, staged.tree);
    const withLayout = !layoutPending || keys.has(LAYOUT_KEY);
    const headAssets = new Set([...this.headSections.values()].flat().flatMap(assetsOf));

    for (const id of new Set([...sectionPlaces(staged.tree).keys(), ...staged.files.keys(), ...this.headFiles.keys()])) {
      const base = this.blocksAtHead(id);
      const section = staged.sections.get(id);
      const atHead = this.headFiles.get(id);
      const blocks = stagedBlocks(base, section?.blocks ?? [], (key) => keys.has(`${id} ${key}`));
      for (const block of base) {
        if (block.type === 'canvas' && !blocks.some((other) => other.id === block.id)) {
          removed.add(`${LAYOUT.canvas}/${block.id}.json`);
          removed.add(`${LAYOUT.canvas}/${block.id}.svg`);
        }
      }
      // In the commit: a section from the last commit whose removal isn't committed, or one with committed text.
      if (!blocks.length && !(section && atHead)) {
        if (atHead) removed.add(atHead);
        continue;
      }
      let target = withLayout ? (staged.files.get(id) ?? atHead!) : (atHead ?? staged.files.get(id)!);
      // A new section whose place another one still has in the last commit goes beside it, never over it.
      if (!atHead && !withLayout && [...this.headFiles].some(([other, rel]) => other !== id && rel === target)) {
        const used = new Set([...this.headFiles.values(), ...after.values()]);
        target = sectionFile(folderOf(target), uniqueName(stemOf(target), (stem) => used.has(sectionFile(folderOf(target), stem))));
      }
      after.set(id, target);
      const changed = !sameBlocks(blocks, base);
      if (!changed && target === atHead) continue;
      if (changed) committed.set(id, blocks);
      if (atHead && atHead !== target) removed.add(atHead);
      for (const [file, content] of sectionFiles(target, blocks, section?.frontMatter ?? withFrontMatterId(undefined, id))) changes.set(file, content);
      for (const src of blocks.flatMap(assetsOf)) {
        const bytes = headAssets.has(src) ? undefined : await this.repo.readBytes(src);
        if (bytes) changes.set(src, bytes);
      }
    }
    // A path one section leaves and another takes is written, not removed.
    for (const rel of removed) if (!changes.has(rel)) changes.set(rel, null);
    const agents = staged.agents && staged.agents.text !== this.headAgents ? staged.agents : undefined;
    if (agents) changes.set(LAYOUT.agents, agents.text ?? null);
    const tree = placeTree(withLayout ? staged.tree : this.headTree, placesOf(after), folderNames(staged.tree));
    const meta = metaFile(this.notebook, tree);
    if ((changes.size || (withLayout && layoutPending)) && meta !== this.headMeta) changes.set(LAYOUT.meta, meta);
    if (!changes.size) return undefined;

    // Its Git author is the person who committed, or the person an AI works for (since 0.8.0).
    const oid = await this.repo.commit(changes, withCredit(message, by.credit ?? this.creditFor(staged, by)), gitAuthor(this.personDetails(by.author) ?? this.own));
    this.state.committedN = Math.max(this.state.committedN ?? 0, staged.n);
    for (const [id, blocks] of committed) this.headSections.set(id, blocks);
    const deleted = [...this.headSections.keys()].filter((id) => !after.has(id));
    for (const id of deleted) this.headSections.delete(id);
    this.headFiles = after;
    this.headTree = tree;
    if (agents) this.headAgents = agents.text;
    this.snapshots.set(oid, { sections: new Map(this.headSections), files: new Map(after) });
    await this.loadHistory();
    const summary = this.commits[0];
    this.settle(staged, oid, by);
    for (const id of deleted) this.dropFromWaiting(id, by.key);
    this.forgetCommitted();
    this.repoChanged();
    await this.tidyAssets();
    return summary;
  }

  /**
   * Who a commit credits: the AI that made it, and every other AI with a change in what it took,
   * up to the moment it was asked for, the first to change first. Two chats of one app are one
   * name; an AI from before 0.6.0, whose name isn't known, isn't named. And every person other than
   * its Git author whose work it took, their own or their AIs', as co-authors (since 0.8.0).
   */
  private creditFor(staged: Staged, by: Committer): Credit {
    const agents = new Map<string, number>();
    const people = new Map<string, number>();
    const first = (firsts: Map<string, number>, key: string, n: number) => {
      const earlier = firsts.get(key);
      if (earlier === undefined || n < earlier) firsts.set(key, n);
    };
    for (const full of staged.keys) {
      for (const change of this.changesOf(slotOf(...splitKey(full)))) {
        if (change.n > staged.n) continue;
        const person = this.personOf(change.by);
        if (person !== by.author) first(people, person, change.n);
        if (!isAi(change.by)) continue;
        const name = this.nameOf(change.by);
        if (name !== by.agent) first(agents, name, change.n);
      }
    }
    const inOrder = (firsts: Map<string, number>) => [...firsts].sort((a, b) => a[1] - b[1]).map(([key]) => key);
    const coAuthors = inOrder(people).flatMap((key) => {
      const person = this.personDetails(key);
      return person ? [gitAuthor(person)] : [];
    });
    return { ...(by.agent ? { agent: by.agent } : {}), coAgents: inOrder(agents), ...(coAuthors.length ? { coAuthors } : {}) };
  }

  /**
   * After a commit: the changes it took are nobody's to commit any more, but a change made to the
   * same block while it waited, for its turn or for a review, stays its maker's. Each AI chat whose
   * changes it took, other than the one that made it or asked for it, is told once where they went.
   */
  private settle(staged: Staged, oid: string, by: Committer): void {
    const pending = new Set(this.pending().map((change) => slotOf(change.section, change.key)));
    const went = new Map<string, [string, string][]>();
    for (const full of staged.keys) {
      const [section, key] = splitKey(full);
      const slot = slotOf(section, key);
      const changes = this.changesOf(slot);
      const upTo = staged.upTo?.get(full) ?? staged.n;
      for (const maker of new Set(changes.filter((change) => change.n <= upTo && change.by !== by.key && change.by !== by.asker && isAi(change.by)).map((change) => change.by))) {
        went.set(maker, [...(went.get(maker) ?? []), [section, blockIdOf(key)]]);
      }
      const later = changes.filter((change) => change.n > upTo);
      if (!pending.has(slot)) this.forgetChanges(slot);
      else if (later.length) this.setChanges(slot, later);
    }
    for (const [maker, blocks] of went) {
      const record = this.state.visits?.[maker];
      if (record) record.went = [...(record.went ?? []), { oid, by: by.key, blocks }].slice(-MAX_WENT);
    }
  }

  /** Drops bookkeeping for changes that are no longer pending. */
  private forgetCommitted(): void {
    const pending = new Set(this.pending().map((change) => `${change.section} ${change.key}`));
    this.state.leftOut = keepEach(this.state.leftOut, (keys) => keys.filter((key) => pending.has(key)));
    this.state.tickedBy = keepEach(this.state.tickedBy, (keys) => keys.filter((key) => pending.has(key)));
    const slots = new Set([...pending].map((full) => slotOf(...splitKey(full))));
    this.keepRefused((slot) => slots.has(slot));
    for (const [section, makers] of Object.entries(this.state.makers)) {
      for (const blockId of Object.keys(makers)) {
        if (!pending.has(`${section} ${blockId}`) && !pending.has(`${section} ${removalKey(blockId)}`)) this.forgetChanges(`${section} ${blockId}`);
      }
    }
    if (!pending.has(LAYOUT_KEY)) {
      this.forgetChanges(LAYOUT_KEY);
      delete this.state.moves;
    }
    if (!pending.has(INSTRUCTIONS_KEY)) this.forgetChanges(INSTRUCTIONS_KEY);
    for (const slot of [...this.numbered.keys()]) if (!this.storedMakers(slot)) this.numbered.delete(slot);
    // Names are kept only for AIs that still have uncommitted changes, whose recent changes a chat may be told of, whose version is kept for a person, or whose commit waits or was just answered.
    const named = new Set([
      ...(this.state.waiting ?? []).flatMap((record) => [record.by, ...record.makers]),
      ...(this.state.answered ?? []).flatMap((record) => [record.by, record.answeredBy]),
      ...(this.state.sentBack ?? []).flatMap((record) => [record.by, record.from, record.for]),
      ...Object.values(this.state.makers).flatMap((blocks) => Object.values(blocks).flat()),
      ...(this.state.layout ?? []),
      ...(this.state.instructions ?? []),
      ...this.changeLog.makers(),
      ...(this.state.conflicts ?? []).flatMap((record) => [record.by, record.for, record.savedBy].filter((key): key is string => key !== undefined)),
      ...Object.values(this.state.moves ?? {}).map((move) => move.by),
      ...Object.values(this.state.visits ?? {}).flatMap((visit) => [...(visit.heard ?? []).map((note) => note.by), ...(visit.went ?? []).map((went) => went.by)].filter((key): key is string => key !== undefined)),
    ]);
    const names = Object.entries(this.state.names ?? {}).filter(([key]) => named.has(key));
    if (names.length) this.state.names = Object.fromEntries(names);
    else delete this.state.names;
    // People and the person each AI works for, likewise (since 0.8.0); the own person always.
    const apps = new Set([...named].filter(isAi).map(connectionKey));
    const aiPeople = Object.entries(this.state.aiPeople ?? {}).filter(([app]) => apps.has(app));
    if (aiPeople.length) this.state.aiPeople = Object.fromEntries(aiPeople);
    else delete this.state.aiPeople;
    const people = new Set([this.ownKey, ...[...named].filter(isPerson), ...aiPeople.map(([, person]) => person)]);
    this.state.people = Object.fromEntries(Object.entries(this.state.people ?? {}).filter(([key]) => people.has(key)));
  }

  private draftMessage(keys: Set<string>): string {
    // The arrangement and the instructions have no section; each is named by its own key.
    const parts = [...new Set([...keys].map((key) => (key.startsWith(' ') ? key : key.slice(0, key.indexOf(' ')))))];
    if (parts.length === 1 && parts[0] === LAYOUT_KEY) return 'Organize folders';
    const titles = parts.map((part) =>
      part === LAYOUT_KEY ? 'folders' : part === INSTRUCTIONS_KEY ? 'AI instructions' : sectionTitle(this.sections.get(part)?.blocks ?? []) || part,
    );
    return `Update ${titles.slice(0, 3).join(', ')}${titles.length > 3 ? ` and ${titles.length - 3} more` : ''}`;
  }

  // ---------------------------------------------------------------------------
  // State changes and disk writes

  /**
   * Replaces a section's blocks. Returns the IDs of the blocks that changed. When the person takes
   * an AI's uncommitted change back out, that AI's chat is told (since 0.7.1): `undone` says how, and
   * `told` names blocks it is told of another way, and `except` a chat that is.
   */
  private update(id: string, blocks: Block[], actor: Actor, { undone = 'undone', told, except }: { undone?: 'undone' | 'rejected'; told?: ReadonlySet<string>; except?: string } = {}): string[] {
    const section = this.sections.get(id)!;
    const diff = diffBlocks(section.blocks, blocks);
    const changed = [...diff.changes.keys(), ...diff.removed.flatMap((removal) => removal.blocks.map((block) => block.id))];
    if (!changed.length) return [];
    const earlier = actor.kind === 'person' ? new Map(changed.map((blockId) => [blockId, this.storedMakers(`${id} ${blockId}`) ?? []])) : undefined;

    const before = section.blocks;
    section.blocks = blocks;
    section.version = `${this.run}.${++section.changes}`;
    section.versions.set(section.version, blocks);
    if (section.versions.size > KEPT_VERSIONS) section.versions.delete(section.versions.keys().next().value!);
    for (const block of blocks) this.taken.add(block.id);

    // The actor is now the block's last maker. A block back as the last commit has it has no
    // uncommitted change, so nobody made one: its makers go, and whoever changes it next starts afresh.
    const key = this.noteMaker(actor);
    const n = this.nextChange();
    const now = Date.now();
    this.changeLog.record(id, before, blocks, diff, key, n, now);
    this.changeLog.tidy(now, (section, block) => this.committedVersion(section, block));
    const head = this.blocksAtHead(id);
    const differed = differentFrom(head, before);
    const differs = differentFrom(head, blocks);
    // A move counts against the last commit on whichever blocks are out of their order there, which
    // can be others than the block that moved now: the actor made those moves too. A block that
    // isn't out of order any more, after a move or a deletion around it, has no change left.
    const credited = new Set([...changed, ...[...differs].filter((blockId) => !differed.has(blockId))]);
    for (const blockId of credited) {
      if (differs.has(blockId)) this.noteChange(`${id} ${blockId}`, key, n);
      else this.forgetChanges(`${id} ${blockId}`);
    }
    for (const blockId of differed) if (!differs.has(blockId) && !credited.has(blockId)) this.forgetChanges(`${id} ${blockId}`);
    // A tick someone gave this change was for the version they saw: anyone else's change ends it.
    this.untick(
      [...credited].flatMap((blockId) => [`${id} ${blockId}`, `${id} ${removalKey(blockId)}`]),
      key,
    );
    if (actor.kind === 'agent') {
      this.useBlocks(connectionKey(key), changed.length, now);
      for (const blockId of changed) this.watchReverts(id, blockId, key, n, now);
      const last = blocks.findLast((block) => diff.changes.has(block.id));
      this.noteWriting(key, id, last && { block: last.id, at: stoppedAt(before.find((block) => block.id === last.id), last) }, now);
    }
    this.keepPlaces(id, before, blocks, diff.changes, key);
    // A person put blocks back as the last commit has them: the AIs whose changes those were are told who.
    for (const [blockId, makers] of earlier ?? []) {
      if (differs.has(blockId) || told?.has(blockId)) continue;
      for (const maker of new Set(makers)) if (isAi(maker) && maker !== except) this.tell(maker, { what: undone, section: id, blocks: [blockId], by: key });
    }

    this.scheduleWrite(id);
    this.emit('section', { id, version: section.version, blocks, actor });
    this.repoChanged();
    return changed;
  }

  /**
   * For the change log, which keeps a block's uncommitted changes however old: undefined when the
   * block has none, else its version at the last commit, or null when it is new since.
   */
  private committedVersion(section: string, block: string): string | null | undefined {
    if (this.storedMakers(`${section} ${block}`) === undefined) return undefined;
    const head = this.blocksAtHead(section).find((candidate) => candidate.id === block);
    return head ? blockHash(head) : null;
  }

  /** Notes a change to the arrangement: its maker, and when, in the change log as the section "" (no section is ever called that). */
  private touchLayout(actor: Actor): void {
    const key = this.noteMaker(actor);
    const n = this.nextChange();
    this.noteChange(LAYOUT_KEY, key, n);
    this.changeLog.recordArrangement(key, n, Date.now());
    this.untick([LAYOUT_KEY], key);
  }

  /** The next number on the change count, which orders every change to blocks and to the arrangement. */
  private nextChange(): number {
    return (this.state.changeCount = (this.state.changeCount ?? 0) + 1);
  }

  /**
   * Forgets the ticks people gave these changes, `by` having changed them: every person's when an AI
   * did (each tick was for an AI's work as it was then), everyone else's when a person did.
   */
  private untick(keys: readonly string[], by: string): void {
    if (!this.state.tickedBy) return;
    const gone = new Set(keys);
    this.state.tickedBy = keepEach(this.state.tickedBy, (ticked, person) => (person === by ? ticked : ticked.filter((key) => !gone.has(key))));
  }

  // ---------------------------------------------------------------------------
  // Who changed what since the last commit: makers in local state, numbered changes in memory

  /** A slot's makers as local state keeps them: a block's, by `section blockId`, the arrangement's, or the AI instructions' (since 0.8.0). */
  private storedMakers(slot: string): string[] | undefined {
    if (slot === LAYOUT_KEY) return this.state.layout;
    if (slot === INSTRUCTIONS_KEY) return this.state.instructions;
    const [section, block] = splitKey(slot);
    return this.state.makers[section]?.[block];
  }

  /** Keeps a slot's makers in local state, or forgets them when there are none. */
  private storeMakers(slot: string, makers: string[] | undefined): void {
    if (slot === LAYOUT_KEY || slot === INSTRUCTIONS_KEY) {
      const field = slot === LAYOUT_KEY ? 'layout' : 'instructions';
      if (makers?.length) this.state[field] = makers;
      else delete this.state[field];
      return;
    }
    const [section, block] = splitKey(slot);
    if (makers?.length) {
      (this.state.makers[section] ??= {})[block] = makers;
    } else if (this.state.makers[section]) {
      delete this.state.makers[section][block];
      if (!Object.keys(this.state.makers[section]).length) delete this.state.makers[section];
    }
  }

  /** A slot's changes since its last commit, oldest first; from its makers, each by their latest in the change log, the first time. */
  private changesOf(slot: string): Change[] {
    let changes = this.numbered.get(slot);
    if (!changes) {
      const logged = this.changeLog.entries(...splitKey(slot));
      changes = (this.storedMakers(slot) ?? []).map((by) => ({ by, n: logged.findLast((entry) => entry.by === by)?.n ?? 0 }));
      this.numbered.set(slot, changes);
    }
    return changes;
  }

  /** A change by a maker: numbered, and the maker last among the slot's makers. A person's own words there aren't the ones that were refused. */
  private noteChange(slot: string, by: string, n: number): void {
    this.changesOf(slot).push({ by, n });
    this.storeMakers(slot, lastMaker(this.storedMakers(slot), by));
    if (isPerson(by)) this.keepRefused((refused) => refused !== slot);
  }

  /** The changes left to a slot once a commit took the ones before them. */
  private setChanges(slot: string, changes: Change[]): void {
    this.numbered.set(slot, changes);
    this.storeMakers(
      slot,
      changes.reduce<string[]>((makers, change) => lastMaker(makers, change.by), []),
    );
  }

  /** Nobody has an uncommitted change in a slot any more. */
  private forgetChanges(slot: string): void {
    this.numbered.delete(slot);
    this.storeMakers(slot, undefined);
    this.keepRefused((refused) => refused !== slot);
  }

  /** Everyone with a change in these slots, by maker key, the first to change first. */
  private firstMakers(slots: readonly string[]): string[] {
    const firsts = new Map<string, number>();
    for (const slot of slots) {
      for (const change of this.changesOf(slot)) {
        const first = firsts.get(change.by);
        if (first === undefined || change.n < first) firsts.set(change.by, change.n);
      }
    }
    return [...firsts].sort((a, b) => a[1] - b[1]).map(([key]) => key);
  }

  /** An actor's maker key; an AI's name is kept with it, so its changes can be named, and whoever it is, as noteActor. */
  private noteMaker(actor: Actor): string {
    const key = this.noteActor(actor);
    if (actor.kind === 'agent') this.state.names = { ...this.state.names, [key]: actor.agent };
    return key;
  }

  // ---------------------------------------------------------------------------
  // People (since 0.8.0)

  /** An actor's maker key: a person's, or the own person's when nobody is named; an AI's by its connection and visit. */
  private keyOf(actor: Actor): string {
    return actor.kind === 'agent' ? aiKey(actor) : this.personKey(actor.person);
  }

  /** A person's maker key: by their GitHub number, or the own person's for one without (a laptop's) or nobody named. */
  private personKey(person?: Person): string {
    return person?.id ? `${PERSON_PREFIX}${person.id}` : this.ownKey;
  }

  /**
   * An actor's maker key, keeping what the host says of them: a person's name, email and username,
   * so commits and replies name them; and for an AI, whom it works for: its person, or since 0.11.2
   * the organization an organization key works for, with the name and email its commits carry.
   */
  private noteActor(actor: Actor): string {
    const key = this.keyOf(actor);
    const org = actor.kind === 'agent' ? actor.org : undefined;
    const person = org ? undefined : actor.person;
    const whose = org ? orgKeyOf(org) : actor.kind === 'agent' ? (person ? this.personKey(person) : undefined) : key;
    const fresh: Person | undefined = org
      ? { name: org.name, email: org.email }
      : person && { name: person.name, email: person.email, ...(person.id ? { id: person.id } : {}), ...(person.login ? { login: person.login } : {}) };
    // The own person's details are the host's, kept as the notebook opens (upgradeState).
    if (fresh && whose && whose !== this.ownKey) {
      const kept = this.state.people?.[whose];
      if (!kept || JSON.stringify(kept) !== JSON.stringify(fresh)) {
        this.state.people = { ...this.state.people, [whose]: fresh };
        this.repoChanged();
      }
    }
    if (actor.kind === 'agent' && whose) {
      const app = connectionKey(key);
      if (this.state.aiPeople?.[app] !== whose) {
        this.state.aiPeople = { ...this.state.aiPeople, [app]: whose };
        this.repoChanged();
      }
    }
    return key;
  }

  /** Whose a maker's work is, by a person's maker key: the person's own, or for an AI the person it works for, the own person where that isn't known. */
  private personOf(key: string): string {
    if (isPerson(key)) return key;
    if (isAi(key)) return this.state.aiPeople?.[connectionKey(key)] ?? this.ownKey;
    return this.ownKey; // an AI from before 0.6.0, when there was one person
  }

  /** A person as commits name them, by their maker key, when they are known here. */
  private personDetails(key: string): Person | undefined {
    if (key === this.ownKey) return this.own;
    return this.state.people?.[key];
  }

  /**
   * Writes moved sections at their new paths, then removes the paths they `left`. Every new file
   * is written before any old one goes, and a path another section uses by then is kept, so two
   * sections can swap places and a move that comes in meanwhile is safe.
   */
  private async writeMoves(ids: readonly string[], left: readonly string[]): Promise<void> {
    for (const id of ids) {
      clearTimeout(this.writeTimers.get(id));
      await this.writeSection(id);
    }
    await this.removeFiles(left);
  }

  /** Removes files no section uses any more. */
  private async removeFiles(rels: readonly string[]): Promise<void> {
    for (const rel of rels) {
      if ([...this.files.values()].includes(rel)) continue;
      // Forgotten first, so the watcher's word that it is gone is taken as Quillipi's own doing.
      this.written.delete(rel);
      await this.repo.remove(rel);
    }
  }

  /**
   * Takes a section out of the working state and returns where its file was. Its removal is the
   * person's who deleted it, `by`, even where an agent edited its blocks, so an agent's commit never
   * commits a deletion the agent didn't make.
   */
  private dropSection(id: string, by: string): string {
    const rel = this.files.get(id)!;
    clearTimeout(this.writeTimers.get(id));
    this.writeTimers.delete(id);
    const n = this.nextChange();
    for (const block of this.blocksAtHead(id)) this.noteChange(`${id} ${block.id}`, by, n);
    this.changeLog.recordDeletedSection(id, by, Date.now());
    this.sections.delete(id);
    this.files.delete(id);
    this.onDisk.delete(id);
    // Never committed, so nothing of it is left anywhere for a waiting commit to change.
    if (!this.headFiles.has(id)) this.dropFromWaiting(id, by);
    return rel;
  }

  /** Brings the tree in line with the files, after sections came, went or moved. */
  private async arrangeFromFiles(): Promise<void> {
    this.tree = placeTree(this.tree, this.places());
    await this.writeMeta();
    this.repoChanged();
  }

  private scheduleWrite(id: string): void {
    clearTimeout(this.writeTimers.get(id));
    this.writeTimers.set(
      id,
      setTimeout(() => void this.writeSection(id).catch((error) => console.error(`Could not save ${id}:`, error)), WRITE_DELAY_MS),
    );
  }

  private async writeSection(id: string): Promise<void> {
    this.writeTimers.delete(id);
    this.unwritten.delete(id);
    const section = this.sections.get(id);
    const rel = this.files.get(id);
    if (!section || !rel) return;
    try {
      for (const [file, content] of sectionFiles(rel, section.blocks, section.frontMatter)) await this.writeFile(file, content);
    } catch (error) {
      this.unwritten.add(id);
      throw error;
    }
    this.onDisk.set(id, section.blocks);
    await this.removeUnusedCanvasFiles();
  }

  /**
   * Writes a file unless it is as it was last written. It is noted first, so the watcher's word of it
   * is taken as Quillipi's own doing, and the note is taken back when the file couldn't be written.
   */
  private async writeFile(file: string, content: string): Promise<void> {
    const before = this.written.get(file);
    if (before === content) return;
    this.written.set(file, content);
    try {
      await this.repo.write(file, content);
    } catch (error) {
      if (before === undefined) this.written.delete(file);
      else this.written.set(file, before);
      throw error;
    }
  }

  private async removeUnusedCanvasFiles(): Promise<void> {
    const used = new Set([...this.sections.values()].flatMap((section) => section.blocks.filter((block) => block.type === 'canvas').map((block) => block.id)));
    for (const rel of [...(await this.repo.list(LAYOUT.canvas, '.json')), ...(await this.repo.list(LAYOUT.canvas, '.svg'))]) {
      if (!used.has(fileName(rel).replace(/\.(json|svg)$/, ''))) await this.repo.remove(rel);
    }
  }

  /**
   * Removes images nobody needs: in assets/, used by no section and in no commit, for a day. An image
   * a commit holds stays, so every version can be shown and undo this commit can bring it back.
   */
  private async tidyAssets(): Promise<void> {
    const files = await this.repo.list(LAYOUT.assets, '');
    const unused = this.state.unusedAssets ?? {};
    if (!files.length && !Object.keys(unused).length) return;
    // A waiting commit's images too, though they may be gone from the text by now.
    const waiting = [...this.sealed.values()].flatMap((sealed) => Object.values(sealed.sections));
    const used = new Set([...this.sections.values(), ...waiting].flatMap((section) => section.blocks.flatMap(assetsOf)));
    const committed = this.head ? await this.repo.filesAt(this.head) : new Map<string, string>();
    const now = Date.now();
    const still: Record<string, number> = {};
    for (const rel of files) {
      if (used.has(rel) || committed.has(rel)) continue;
      const since = unused[rel] ?? now;
      if (now - since < UNUSED_ASSET_MS) still[rel] = since;
      else await this.repo.remove(rel);
    }
    if (JSON.stringify(still) === JSON.stringify(unused)) return;
    if (Object.keys(still).length) this.state.unusedAssets = still;
    else delete this.state.unusedAssets;
    this.repoChanged();
  }

  /** Writes inklog.json when the tree differs from what is on disk. */
  private async writeMeta(): Promise<void> {
    await this.writeFile(LAYOUT.meta, metaFile(this.notebook, this.tree));
  }

  /** Saves local state and tells listeners once things settle, at most every 200 ms. */
  private repoChanged(): void {
    if (this.repoTimer) return;
    this.repoTimer = setTimeout(() => {
      this.repoTimer = undefined;
      void this.saveState().catch((error) => console.error('Could not save state:', error));
      this.emit('repo');
    }, 200);
  }

  /**
   * Local state, and the change log's sections that changed since it was last saved. State that is as
   * it was last written isn't written again (since 0.12.1), as after a call that only read.
   */
  private saveState(): Promise<void> {
    const saved = this.savingState.then(async () => {
      // What a waiting commit holds is written before the state that names it, and goes after the state that doesn't.
      for (const id of [...this.sealedDirty]) {
        const sealed = this.sealed.get(id);
        if (!sealed) continue;
        await this.repo.write(waitingFile(id), `${JSON.stringify(sealed)}\n`);
        if (this.sealed.get(id) === sealed) this.sealedDirty.delete(id);
      }
      const state = `${JSON.stringify(this.state, null, 2)}\n`;
      if (state !== this.savedState) {
        this.savedState = undefined; // until it is written, in case it can't be
        await this.repo.write(STATE_FILE, state);
        this.savedState = state;
      }
      for (const id of [...this.sealedDirty]) {
        if (this.sealed.has(id)) continue;
        await this.repo.remove(waitingFile(id));
        this.sealedDirty.delete(id);
      }
      await this.changeLog.save(this.repo);
    });
    this.savingState = saved.catch(() => {});
    return saved;
  }

  /**
   * Writes everything still waiting. Call before the process exits. A section that can't be written
   * doesn't keep the others from being saved (since 0.14.0): it is told of when they are, and tried
   * again the next time.
   */
  async flush(): Promise<void> {
    const ids = new Set([...this.unwritten, ...this.writeTimers.keys()]);
    for (const id of ids) clearTimeout(this.writeTimers.get(id));
    const failed: unknown[] = [];
    for (const id of ids) await this.writeSection(id).catch((error: unknown) => failed.push(error));
    const waiting = this.repoTimer !== undefined;
    clearTimeout(this.repoTimer);
    this.repoTimer = undefined;
    await this.saveState();
    // Open editors still hear about it; in the cloud a room flushes after every call, before the timer would.
    if (waiting) this.emit('repo');
    if (failed.length) throw failed[0];
  }

  private blocksAtHead(id: string): Block[] {
    return this.headSections.get(id) ?? [];
  }

  /** Sections now, in tree order, then those only in the last commit. */
  private allSectionIds(): string[] {
    return [...new Set([...this.sectionIds(), ...this.files.keys(), ...this.headFiles.keys()])];
  }

  /** The folder each section's file is in now. */
  private places(): Map<string, string> {
    return placesOf(this.files);
  }
}

/** A problem the user (or agent) can fix, reported as a plain message rather than a crash. */
export class UserError extends Error {}

// -----------------------------------------------------------------------------
// The arrangement, while organize tries its ops

/**
 * A copy of the tree and of where each section's file is, which organize changes op by op. Any
 * op that can't be done throws, and the engine's own state is untouched.
 */
class Arrangement {
  readonly tree: TreeItem[];
  readonly files: Map<string, string>;
  readonly created: { id: string; title: string }[] = [];
  /**
   * Sections whose files moved, in the order they moved. A path is only ever taken after the
   * section that had it moved away, so writing in this order never overwrites a file not yet written elsewhere.
   */
  readonly moved: string[] = [];
  /** Sections a move op named, to another folder or within one, in the order of the ops. */
  readonly sectionMoves: string[] = [];
  /** Whether a section or folder moved, or a folder was made or renamed. */
  arranged = false;

  constructor(
    tree: readonly TreeItem[],
    files: ReadonlyMap<string, string>,
    /** Section IDs in use outside this copy, such as ones only in the last commit. */
    private readonly inUse: (id: string) => boolean,
    /** For an AI: a section with the same title in a folder, which it should write in instead of making another. */
    private readonly twin?: (folder: string, title: string) => { id: string; made?: string } | undefined,
  ) {
    this.tree = cloneTree(tree);
    this.files = new Map(files);
  }

  apply(op: OrganizeOp): string {
    switch (op.op) {
      case 'section':
        return this.addSection(op.title, op.in ?? '', op.after);
      case 'folder':
        return this.addFolder(op.name, op.in ?? '', op.after);
      case 'move':
        return this.move(op.id, op.to, op.after);
      case 'rename':
        return this.rename(op.folder, op.name);
    }
  }

  private addSection(title: string, into: string, after: string | null | undefined): string {
    const folder = this.folder(into);
    const clean = oneLine(title);
    if (!clean) throw new UserError('A section needs a title.');
    if (this.twin) {
      const made = this.created.find((section) => folderOf(this.files.get(section.id)!) === folder && comparableTitle(section.title) === comparableTitle(clean));
      const twin = made ? { id: made.id, made: 'made by this call' } : this.twin(folder, clean);
      if (twin) {
        throw new UserError(
          `A section called "${clean}" is already in ${where(folder)}: ${twin.id}${twin.made ? `, ${twin.made}` : ''}. Write in it with path: "${twin.id}", or give the new one another title.`,
        );
      }
    }
    const id = uniqueName(slugify(clean) || 'untitled', (name) => this.inUse(name) || this.files.has(name));
    this.files.set(id, this.fileFor(folder, id, id));
    this.insert(folder, id, after);
    this.created.push({ id, title: clean });
    return `✓ section ${id} in ${where(folder)}`;
  }

  private addFolder(name: string, into: string, after: string | null | undefined): string {
    const parent = this.folder(into);
    const clean = folderName(name);
    const dir = folderDir(clean);
    if (!dir) throw new UserError(`"${name}" has no letters or digits to name a folder with.`);
    const path = joinPath(parent, dir);
    if (this.items(parent).some((item) => typeof item !== 'string' && item.folder === dir)) throw new UserError(`There is already a folder ${path}/.`);
    this.checkLength(sectionFile(path, 'x'.repeat(20)));
    this.insert(parent, { folder: dir, name: clean, items: [] }, after);
    this.arranged = true;
    return `✓ folder ${path}/ "${clean}"`;
  }

  private move(ref: string, to: string | undefined, after: string | null | undefined): string {
    const section = ref.trim().endsWith('/') ? undefined : resolveIn(this.files, ref);
    if (section) {
      const from = folderOf(this.files.get(section)!);
      const dest = to === undefined ? from : this.folder(to);
      this.take(from, (item) => item === section);
      this.insert(dest, section, after);
      if (dest !== from) this.place(section, this.fileFor(dest, stemOf(this.files.get(section)!), section));
      this.sectionMoves.push(section);
      this.arranged = true;
      return dest === from ? `✓ moved ${section} within ${where(dest)}` : `✓ moved ${section} to ${where(dest)}`;
    }
    const path = this.folder(ref, `No section or folder "${ref}".`);
    if (!path) throw new UserError("The top can't be moved.");
    const parent = parentOf(path);
    const dest = to === undefined ? parent : this.folder(to);
    if (dest === path || dest.startsWith(`${path}/`)) throw new UserError(`${path}/ can't go inside itself.`);
    const item = this.take(parent, (candidate) => typeof candidate !== 'string' && joinPath(parent, candidate.folder) === path) as Exclude<TreeItem, string>;
    if (dest !== parent && this.items(dest).some((other) => typeof other !== 'string' && other.folder === item.folder)) {
      throw new UserError(`There is already a folder ${joinPath(dest, item.folder)}/.`);
    }
    this.insert(dest, item, after);
    this.repath(path, joinPath(dest, item.folder));
    this.arranged = true;
    return dest === parent ? `✓ moved ${path}/ within ${where(dest)}` : `✓ moved ${path}/ to ${where(dest)}`;
  }

  private rename(ref: string, name: string): string {
    const path = this.folder(ref);
    if (!path) throw new UserError("The top can't be renamed.");
    const clean = folderName(name);
    const dir = folderDir(clean);
    if (!dir) throw new UserError(`"${name}" has no letters or digits to name a folder with.`);
    const parent = parentOf(path);
    const siblings = this.items(parent);
    const folder = siblings.find((item): item is Exclude<TreeItem, string> => typeof item !== 'string' && joinPath(parent, item.folder) === path)!;
    if (dir !== folder.folder && siblings.some((item) => typeof item !== 'string' && item.folder === dir)) throw new UserError(`There is already a folder ${joinPath(parent, dir)}/.`);
    const renamed = joinPath(parent, dir);
    folder.name = clean;
    folder.folder = dir;
    this.repath(path, renamed);
    this.arranged = true;
    return `✓ renamed ${path}/ to ${renamed}/ "${clean}"`;
  }

  /**
   * A folder's path from a name for it: its path (with or without a trailing `/`), or, when only
   * one folder has it, its display name or directory name. "" is the top.
   */
  private folder(ref: string, missing?: string): string {
    const path = folderPathOf(ref);
    if (folderItems(this.tree, path)) return path;
    const wanted = path.toLowerCase();
    const matches = outline(this.tree).filter(
      (entry) => entry.kind === 'folder' && (entry.name!.toLowerCase() === wanted || entry.key.slice(entry.key.lastIndexOf('/') + 1).toLowerCase() === wanted),
    );
    if (matches.length === 1) return matches[0]!.key;
    const folders = outline(this.tree).filter((entry) => entry.kind === 'folder');
    const list = folders.length ? ` The folders are: ${folders.slice(0, 12).map((entry) => `${entry.key}/`).join(', ')}${folders.length > 12 ? ' …' : ''}.` : ' There are no folders yet.';
    throw new UserError(`${missing ?? `No folder "${ref}".`}${list}`);
  }

  private items(path: string): TreeItem[] {
    return folderItems(this.tree, path)!;
  }

  private insert(folder: string, item: TreeItem, after: string | null | undefined): void {
    const items = this.items(folder);
    if (after === undefined) return void items.push(item);
    if (after === null) return void items.unshift(item);
    const name = after.trim();
    const section = name.endsWith('/') ? undefined : resolveIn(this.files, name);
    const path = folderPathOf(name);
    const at = items.findIndex((candidate) =>
      typeof candidate === 'string' ? candidate === section : joinPath(folder, candidate.folder) === path || candidate.folder === path,
    );
    if (at < 0) throw new UserError(`"${after}" isn't in ${where(folder)}, so nothing can go after it there.`);
    items.splice(at + 1, 0, item);
  }

  private take(folder: string, match: (item: TreeItem) => boolean): TreeItem {
    const items = this.items(folder);
    const at = items.findIndex(match);
    if (at < 0) throw new Error(`The tree has lost track of an item in ${where(folder)}.`);
    return items.splice(at, 1)[0]!;
  }

  /** The file for a section in a folder: named `stem` if that is free there, else after its ID. */
  private fileFor(folder: string, stem: string, id: string): string {
    const taken = (rel: string) => [...this.files].some(([other, file]) => other !== id && file === rel);
    let rel = sectionFile(folder, stem);
    if (taken(rel)) rel = sectionFile(folder, id);
    if (taken(rel)) throw new UserError(`Another file is already called ${fileName(rel)} in ${where(folder)}.`);
    this.checkLength(rel);
    return rel;
  }

  /** Every section under folder `from` now lives under `to`. */
  private repath(from: string, to: string): void {
    if (from === to) return;
    const prefix = `${LAYOUT.sections}/${from}/`;
    for (const [id, rel] of this.files) {
      if (!rel.startsWith(prefix)) continue;
      const moved = `${LAYOUT.sections}/${to}/${rel.slice(prefix.length)}`;
      this.checkLength(moved);
      this.place(id, moved);
    }
  }

  private place(id: string, rel: string): void {
    this.files.set(id, rel);
    this.moved.push(id);
  }

  private checkLength(rel: string): void {
    if (rel.length > MAX_PATH) throw new UserError(`That would make the path ${rel} too long for Windows. Use shorter names or fewer folders.`);
  }
}

// -----------------------------------------------------------------------------
// Helpers

function fileName(rel: string): string {
  return rel.slice(rel.lastIndexOf('/') + 1);
}

/** A section file's path, for a folder path ("" for the top) and a file name without `.md`. */
export function sectionFile(folder: string, stem: string): string {
  return `${LAYOUT.sections}/${joinPath(folder, stem)}.md`;
}

function isSectionFile(rel: string): boolean {
  return rel.startsWith(`${LAYOUT.sections}/`) && rel.endsWith('.md');
}

/** Before folders, a section's ID was its path inside `sections/`, without `.md`. */
function oldIdOf(rel: string): string {
  return rel.slice(LAYOUT.sections.length + 1, -'.md'.length);
}

function stemOf(rel: string): string {
  return fileName(rel).slice(0, -'.md'.length);
}

/** The folder a section file is in, such as `research` for `sections/research/pricing.md`. */
function folderOf(rel: string): string {
  const inner = rel.slice(LAYOUT.sections.length + 1);
  return inner.includes('/') ? inner.slice(0, inner.lastIndexOf('/')) : '';
}

function parentOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

function placesOf(files: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...files].map(([id, rel]) => [id, folderOf(rel)]));
}

/** A folder path from a name for it: no slashes at either end, "" for the top. */
function folderPathOf(ref: string): string {
  return trimEnds(ref.trim(), '/');
}

function where(folder: string): string {
  return folder ? `${folder}/` : 'the top';
}

/** A folder's directory name from its display name: a slug, never one of the names Windows keeps. */
function folderDir(name: string): string {
  const slug = slugify(name);
  return slug && isReservedName(slug) ? `${slug}-folder` : slug;
}

/** A folder's display name, on one line and at most 100 characters. */
function folderName(name: string): string {
  const clean = oneLine(name);
  if (clean.length > 100) throw new UserError('A folder name can be at most 100 characters.');
  return clean;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** A title as two sections' titles are compared: on one line, and in any case. */
function comparableTitle(title: string): string {
  return oneLine(title).normalize('NFKC').toLowerCase();
}

function idAt(files: ReadonlyMap<string, string>, rel: string): string | undefined {
  for (const [id, file] of files) if (file === rel) return id;
  return undefined;
}

/** A section ID from a name for it, among `files`: the ID itself, or its file's path. */
function resolveIn(files: ReadonlyMap<string, string>, ref: string): string | undefined {
  const name = ref.trim().replace(/^\^/, '');
  if (files.has(name)) return name;
  if (files.has(name.toLowerCase())) return name.toLowerCase();
  return idAt(files, `${LAYOUT.sections}/${name.replace(/^\/+/, '').replace(/^sections\//, '').replace(/\.md$/, '')}.md`);
}

/**
 * IDs for section files, in their order: the ID in each file's front matter, and one from its file
 * name for a file without one. When several files claim an ID, such as a file and its copy, the
 * one at that ID's path in `known` (the last commit) keeps it, then one named after it, then the
 * first; the others get IDs from their names. So a copy never takes the ID of its original.
 */
function assignIds(files: readonly (readonly [string, string | undefined])[], known: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const claims = new Map<string, string[]>();
  for (const [rel, id] of files) if (id) claims.set(id, [...(claims.get(id) ?? []), rel]);
  const ids = new Map<string, string>();
  const used = new Set<string>();
  for (const [id, rels] of claims) {
    ids.set(rels.find((rel) => known.get(id) === rel) ?? rels.find((rel) => stemOf(rel) === id) ?? rels[0]!, id);
    used.add(id);
  }
  for (const [rel] of files) {
    if (ids.has(rel)) continue;
    const id = uniqueName(slugify(stemOf(rel)) || 'untitled', (name) => used.has(name));
    ids.set(rel, id);
    used.add(id);
  }
  return new Map(files.map(([rel]) => [rel, ids.get(rel)!]));
}

function blockIdOf(key: string): string {
  return key.replace(/^removed:/, '');
}

/** The files that store a section: its Markdown, plus a JSON source and an SVG preview per canvas. */
function sectionFiles(rel: string, blocks: Block[], frontMatter: string): Map<string, string> {
  const files = new Map([[rel, serializeSection({ blocks, frontMatter })]]);
  for (const block of blocks) {
    if (block.type !== 'canvas') continue;
    // An editor's save is checked like a file, so only well-formed elements are ever written.
    const elements = canvasElements(block.attrs?.elements);
    files.set(`${LAYOUT.canvas}/${block.id}.json`, `${JSON.stringify({ version: 1, elements }, null, 2)}\n`);
    files.set(`${LAYOUT.canvas}/${block.id}.svg`, `${renderCanvasSvg(elements, { aspect: block.attrs?.aspect ?? DEFAULT_ASPECT })}\n`);
  }
  return files;
}

/** A canvas file's elements, only the well-formed ones: the file may have come from anyone's Git history. */
function parseCanvasFile(json: string | undefined): CanvasElement[] {
  if (!json) return [];
  try {
    return canvasElements(JSON.parse(json)?.elements);
  } catch {
    return [];
  }
}

/** A picture somebody put in the notebook, and not one of the files Quillipi writes itself. */
function isPicture(src: string | undefined): src is string {
  return src !== undefined && isNotebookPath(src) && /\.(png|jpe?g|gif|webp|svg)$/i.test(src) && !src.startsWith(`${LAYOUT.canvas}/`);
}

/**
 * The picture files a block needs beside it in a commit, including those inside a drawing. An image
 * may also name a web address, or in a notebook written elsewhere a file outside it, which no commit
 * can hold: before 0.14.0 one such image stopped every commit.
 */
function assetsOf(block: Block): string[] {
  if (block.type === 'image') return [block.attrs?.src].filter(isPicture);
  if (block.type === 'canvas') return (block.attrs?.elements ?? []).map((element) => (element.kind === 'image' ? element.src : undefined)).filter(isPicture);
  return [];
}

/**
 * Local state from .inklog/state.json; a damaged file starts afresh rather than stopping the notebook
 * from opening. Before 0.6.0 the makers of each block were called `touches` and were only 'person'
 * or 'agent', which stay valid maker keys: 'agent' is an AI from before the update.
 */
function readState(text: string | undefined): Partial<LocalState> {
  let state: unknown;
  try {
    state = JSON.parse(text ?? '{}');
  } catch {
    return {};
  }
  if (!state || typeof state !== 'object' || Array.isArray(state)) return {};
  const { touches, ...rest } = state as Partial<LocalState> & { touches?: LocalState['makers'] };
  return touches && !rest.makers ? { ...rest, makers: touches } : rest;
}

/** A block's version without its ID, as a kept version holds it beside its block's ID. */
function withoutId({ id: _id, ...version }: Block): Omit<Block, 'id'> {
  return version;
}

/**
 * Renames a maker key everywhere local state keeps one (since 0.8.0, for the upgrade of a cloud
 * room's plain `person` to its owner's number): makers, the arrangement's and the instructions',
 * kept versions, moves, what chats are told, and each person's own records.
 */
function renameMaker(state: LocalState, from: string, to: string): void {
  const swap = (key: string) => (key === from ? to : key);
  const list = (keys: string[] | undefined) => keys && keys.reduce<string[]>((makers, key) => lastMaker(makers, swap(key)), []);
  for (const blocks of Object.values(state.makers)) for (const [block, keys] of Object.entries(blocks)) blocks[block] = list(keys)!;
  if (state.layout) state.layout = list(state.layout);
  if (state.instructions) state.instructions = list(state.instructions);
  for (const record of state.conflicts ?? []) {
    record.by = swap(record.by);
    if (record.for !== undefined) record.for = swap(record.for);
    if (record.savedBy !== undefined) record.savedBy = swap(record.savedBy);
  }
  for (const move of Object.values(state.moves ?? {})) move.by = swap(move.by);
  for (const visit of Object.values(state.visits ?? {})) {
    for (const note of visit.heard ?? []) if (note.by !== undefined) note.by = swap(note.by);
    for (const went of visit.went ?? []) went.by = swap(went.by);
  }
  const moved = <T>(records: Record<string, T> | undefined, join: (kept: T, old: T) => T): Record<string, T> | undefined => {
    if (!records || !(from in records)) return records;
    const { [from]: old, ...rest } = records;
    return { ...rest, [to]: rest[to] === undefined ? old! : join(rest[to]!, old!) };
  };
  state.leftOut = moved(state.leftOut, (kept, old) => [...new Set([...kept, ...old])]);
  state.tickedBy = moved(state.tickedBy, (kept, old) => [...new Set([...kept, ...old])]);
  state.visitedBy = moved(state.visitedBy, (kept, old) => Math.max(kept, old));
  state.people = moved(state.people, (kept) => kept);
  if (state.aiPeople) for (const [app, person] of Object.entries(state.aiPeople)) state.aiPeople[app] = swap(person);
}

/** An AI's maker key: its connection, with its visit when it passed one (`ai:<connection>#v7k2`). */
function aiKey(actor: AgentActor): string {
  return actor.visit ? `ai:${actor.connection}#${actor.visit}` : `ai:${actor.connection}`;
}

/** A person at work: the one named, or with nobody named, the notebook's own person. */
function personActor(person?: Person): PersonActor {
  return person ? { kind: 'person', person } : { kind: 'person' };
}

/** Whether a maker key is a person's: plain `person`, or `person:<GitHub number>` (since 0.8.0). */
function isPerson(key: string): boolean {
  return key === PERSON_KEY || key.startsWith(PERSON_PREFIX);
}

/** A person's GitHub number from their maker key; none for plain `person`. */
function personIdOf(key: string): string | undefined {
  return key.startsWith(PERSON_PREFIX) ? key.slice(PERSON_PREFIX.length) : undefined;
}

/** Whether whose an AI's work is, by its key, is an organization's (since 0.11.2). */
function isOrg(key: string): boolean {
  return key.startsWith(ORG_PREFIX);
}

/**
 * Whom an AI works for as the app names them (core's AiPerson): a person's GitHub number, or an
 * organization as `org:<id>` (since 0.11.2), its key as it is; none for plain `person`.
 */
function whoseIdOf(key: string): string | undefined {
  return isOrg(key) ? key : personIdOf(key);
}

/** Whose key an organization's work goes by (since 0.11.2): `org:<id>`, the same as AiPerson's `id` for it. */
function orgKeyOf(org: AiOrg): string {
  return `${ORG_PREFIX}${org.id}`;
}

/** An AI as its app's shared visit, v0, whatever visit it came with, still working for whom it works for. */
function sharedVisit(agent: AgentRef): AgentActor {
  const { agent: name, connection, person, org } = agentActor(agent);
  return { kind: 'agent', agent: name, connection, ...(person ? { person } : {}), ...(org ? { org } : {}) };
}

/** The app a maker key belongs to: the key of its connection's shared visit, v0. */
function connectionKey(key: string): string {
  return key.replace(VISIT_IN_KEY, '');
}

/** The visit in a maker key; undefined for the shared visit v0, the person and AIs from before 0.6.0. */
function visitOf(key: string): string | undefined {
  return key.startsWith('ai:') ? VISIT_IN_KEY.exec(key)?.[1] : undefined;
}

/** A visit as an AI may write it: with quotes or spaces, or in capitals. */
function cleanVisit(visit: string): string {
  return trimEnds(visit.trim(), '"\'`').toLowerCase();
}

/** Items by a key, in the order the keys first come. */
function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return groups;
}

/** A `section key` pair, split; the arrangement and the AI instructions have the section "". */
function splitKey(full: string): [string, string] {
  const space = full.indexOf(' ');
  return [full.slice(0, space), full.slice(space + 1)];
}

/** Where a pending change's makers are kept: its block, as `section blockId`, whether it was changed or removed. */
function slotOf(section: string, key: string): string {
  return `${section} ${blockIdOf(key)}`;
}

/** The blocks a waiting commit is about, as `section blockId`, with the arrangement and the AI instructions by their own keys. */
function slotsOf(record: WaitingRecord): string[] {
  return [...new Set(Object.keys(record.parts).map((full) => slotOf(...splitKey(full))))];
}

/** Whether a maker key is an AI whose connection is known: not the person, nor an AI from before 0.6.0. */
function isAi(key: string): boolean {
  return key.startsWith('ai:');
}

function changeCount(count: number): string {
  return `${count} change${count === 1 ? '' : 's'}`;
}

function them(count: number): string {
  return count === 1 ? 'it' : 'them';
}

/** Pending changes as an AI reads them: "plan ^p4 ^p5, pricing ^p1". */
function changeList(changes: readonly PendingChange[]): string {
  return blocksText(changes.map((change) => [change.section, blockIdOf(change.key)]));
}

/** Blocks by section, such as "plan ^p4 ^p5, pricing ^p1", the folders as words, and at most 8 IDs, then how many more. */
function blocksText(blocks: readonly (readonly [string, string])[]): string {
  const bySection = groupBy(
    blocks.filter(([section]) => section),
    ([section]) => section,
  );
  const parts: string[] = [];
  let room = 8;
  let more = 0;
  for (const [section, items] of bySection) {
    const ids = [...new Set(items.map(([, block]) => `^${block}`))];
    const shown = ids.slice(0, room);
    more += ids.length - shown.length;
    room -= shown.length;
    if (shown.length) parts.push(`${section} ${shown.join(' ')}`);
  }
  for (const block of new Set(blocks.filter(([section]) => !section).map(([, block]) => block))) parts.push(block === LAYOUT_CHANGE.key ? 'the folders and order' : 'the AI instructions');
  return `${parts.join(', ')}${more ? ` and ${more} more` : ''}`;
}

/** Block IDs for 'since you read', such as "^a ^b changed", at most eight and then how many more. */
function listed(ids: readonly string[], what: string): string {
  if (!ids.length) return '';
  return `${ids.slice(0, 8).join(' ')}${ids.length > 8 ? ` and ${ids.length - 8} more` : ''} ${what}`;
}

/** The blocks of a section that differ from the last commit: changed, added, moved or removed. */
function differentFrom(head: readonly Block[], blocks: readonly Block[]): Set<string> {
  const diff = diffBlocks(head, blocks);
  return new Set([...diff.changes.keys(), ...diff.removed.flatMap((removal) => removal.blocks.map((block) => block.id))]);
}

/** Makers with `key` as the last: whoever changed it most recently. */
function lastMaker(makers: readonly string[] | undefined, key: string): string[] {
  return [...(makers ?? []).filter((other) => other !== key), key];
}

/** How read's uncommitted line says what happened to a block. */
const CHANGE_WORDS: Record<PendingChange['change'], string> = { modified: 'edited', added: 'new', removed: 'deleted', moved: 'moved' };

/** How the card for undoing an AI says what it had done to a block. */
const UNDO_CHANGE: Record<PendingChange['change'], NonNullable<UndoLine['change']>> = { modified: 'edited', added: 'added', removed: 'deleted', moved: 'moved' };

/** The most blocks read's uncommitted line names, then how many more. */
const MAX_LISTED = 30;
/** The sections whose blame is kept, the latest asked for. */
const MAX_BLAMED = 20;

/** Names for a sentence: "you", "ChatGPT and you", "Karan, ChatGPT and you". */
function andList(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** A block's first words, for people, or what it is when it has none. */
function wordsOf(block: Block | undefined): string {
  if (!block) return '';
  const text = plainText(block).replace(/\s+/g, ' ').trim();
  if (text) return text.length > 80 ? `${text.slice(0, 79)}…` : text;
  return { table: 'A table', canvas: 'A drawing', image: 'An image', hr: 'A divider', code: 'A code block' }[block.type as string] ?? 'An empty line';
}

/**
 * A section's blocks with one block taken out (null), changed, or put back: after the block before
 * it when it went, if that is still here, else after the nearest block before it in the last
 * commit that is, else at the top when it was first, and otherwise at the end.
 */
function placeBlock(blocks: readonly Block[], id: string, block: Block | null, after: string | null | undefined, head: readonly Block[]): Block[] {
  const at = blocks.findIndex((candidate) => candidate.id === id);
  if (block === null) return blocks.filter((candidate) => candidate.id !== id);
  if (at >= 0) return blocks.map((candidate) => (candidate.id === id ? block : candidate));
  const here = new Set(blocks.map((candidate) => candidate.id));
  let anchor: string | null | undefined = after && here.has(after) ? after : after === null ? null : undefined;
  if (anchor === undefined) {
    const inHead = head.findIndex((candidate) => candidate.id === id);
    if (inHead >= 0) anchor = head.slice(0, inHead).findLast((candidate) => here.has(candidate.id))?.id ?? null;
  }
  const index = anchor === undefined ? blocks.length : anchor === null ? 0 : blocks.findIndex((candidate) => candidate.id === anchor) + 1;
  return [...blocks.slice(0, index), block, ...blocks.slice(index)];
}

/** Minutes left until a time, for an AI: "1 more minute", "9 more minutes". */
function minutesLeft(until: number, now: number): string {
  const minutes = Math.max(1, Math.ceil((until - now) / MINUTE_MS));
  return minutes === 1 ? '1 more minute' : `${minutes} more minutes`;
}

/** A wait, for an AI: "14 seconds", "1 minute", "23 minutes". */
function waitText(ms: number): string {
  if (ms < MINUTE_MS) {
    const seconds = Math.max(1, Math.ceil(ms / 1000));
    return seconds === 1 ? '1 second' : `${seconds} seconds`;
  }
  const minutes = Math.ceil(ms / MINUTE_MS);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

/** The file that holds a drawing's shapes. */
function drawingFile(block: string): string {
  return `${LAYOUT.canvas}/${block}.json`;
}

/** The blocks of a section file's text, as stored. */
function blocksOf(text: string | undefined): Block[] {
  return parseSection(text ?? '').blocks;
}

/** A person as a Git author or co-author: their name and email, which is all Git keeps. */
function gitAuthor({ name, email }: Person): Person {
  return { name, email };
}

/** Records by person with one person's list set, or theirs dropped when it is empty; undefined when none is left. */
function keepFor<T>(records: Record<string, T[]> | undefined, key: string, list: T[]): Record<string, T[]> | undefined {
  const { [key]: _old, ...rest } = records ?? {};
  const kept = list.length ? { ...rest, [key]: list } : rest;
  return Object.keys(kept).length ? kept : undefined;
}

/** Records by person, each list changed by `change`, without those left empty; undefined when none is left. */
function keepEach<T>(records: Record<string, T[]> | undefined, change: (list: T[], key: string) => T[]): Record<string, T[]> | undefined {
  const kept = Object.entries(records ?? {})
    .map(([key, list]) => [key, change(list, key)] as const)
    .filter(([, list]) => list.length);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/**
 * How many of the blocks a commit changed (`was` → `made`) aren't back as they were in `result`:
 * those changed again since, which a merge keeps.
 */
function changesKept(was: readonly Block[], made: readonly Block[], result: readonly Block[]): number {
  const diff = diffBlocks(was, made);
  const touched = [...[...diff.changes].flatMap(([id, change]) => (change === 'moved' ? [] : [id])), ...diff.removed.flatMap((removal) => removal.blocks.map((block) => block.id))];
  const before = byId(was);
  const now = byId(result);
  return touched.filter((id) => {
    const old = before.get(id);
    const current = now.get(id);
    return old && current ? !sameContent(old, current) : old !== current;
  }).length;
}

function sameNames(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  return a.size === b.size && [...a].every(([path, name]) => b.get(path) === name);
}
