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
 */
import {
  type AccessKey,
  type AgentActor,
  type AuditEntry,
  type AuditWho,
  type LibraryMessage,
  type Org,
  type Space,
  notebookAddress,
  sameSpace,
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
} from '@inklog/core';
import { UserError } from '@inklog/engine';
import { type SqlDatabase, claimStorage } from './durable-store.js';
import type { NewNotebookDetails } from './notebook-host.js';
import { type NewOrg, type OrgChange, Orgs, type SlugCheck } from './orgs.js';
import { SECRETS, SETTINGS, type SettingName, type SettingView, type Settings, isSetting, newSecret, own } from './settings.js';
import type { SetupRecord } from './setup.js';
import { type Admission, SignInLimits } from './sign-in-limits.js';

/** The library's Durable Object has this name; there is one. */
export const LIBRARY_NAME = 'library';
/** New notebooks a day, at most, so a runaway agent can't fill the organization with repos. */
export const NEW_NOTEBOOKS_PER_DAY = 20;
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
/**
 * The shape of the library's storage that this code reads and writes: its tables and what they
 * hold. 1 is the shape it kept from step 3.3, including before it was recorded; 2 (0.6.0) adds the
 * table of connections. A release that changes the shape so that an older Quillipi would misread
 * it raises this, and moves an older library forward when it opens (durable-store.ts). The access
 * keys of 0.6.3 only add columns that 0.6.2 never reads, so it stays 2: 0.6.2 still opens the
 * library, where keys simply don't work. The modes and notebooks of 0.7.4 only add columns and
 * tables too: 0.7.3 still opens the library, and there every AI may read and write everything.
 * The people of 0.8.0 are a new table that 0.7.4 never reads, and nothing it reads changes, so 0.7.4
 * still opens the library (its rooms are storage 3, which it refuses).
 */
export const LIBRARY_STORAGE = 2;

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

/** The notebooks' rooms, as the library reaches them. */
export interface Rooms {
  create(id: string, details: NewNotebookDetails): Promise<'made' | 'taken'>;
  adopt(id: string): Promise<string>;
}

/**
 * A change Home's live connections hear of, each person only what they may see (messageFor): a
 * card, with the space it left when it moved (`was`), so those who saw it there are told it went; a
 * card taken back, with its space; the first AI; an organization changed, made or deleted, with its
 * members then.
 */
export type LibraryChange =
  | { type: 'card'; card: NotebookCard; was?: Space }
  | { type: 'removed'; id: string; space?: Space }
  | { type: 'ai'; name?: string }
  | { type: 'org'; id: string }
  | { type: 'org-removed'; id: string; members: string[] };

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
  /** The owner's instructions for every notebook, if there are any. */
  shared?: string;
  /** The notebooks, when asked for: map names them. */
  directory?: Directory;
  /** Who is calling, when the door said: the app's connection, with the name its work is credited by. */
  actor?: AgentActor;
  /** What the caller may do, when the door said who it is (since 0.7.4). */
  mode?: AiMode;
}

/** What a caller may do, as the door asks on every request, so a change applies from its very next call (since 0.7.4). */
export interface Access {
  actor: AgentActor;
  mode: AiMode;
  /** The notebooks it may use, by ID; missing for every notebook, new ones too. */
  notebooks?: string[];
}

/** A change to what a connection may do, from the Agents page: either part, or both. */
export interface Rights {
  mode?: AiMode;
  /** The notebooks it may use, by ID, or null for every notebook, new ones too. */
  notebooks?: string[] | null;
}

/** Who is calling through the door: the person an app works for, and the app's sign-in or access key. */
export interface Caller {
  /** The person's GitHub account number, which stays the same when they rename the account. */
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
}

/** A notebook added from its repo already on GitHub, by the owner or from a chat. */
export interface AddedNotebook {
  repo: string;
  by: string;
  byAgent?: boolean;
  /** Who adds it, or whom the AI works for: only the Quillipi's owner may, since the repos are in their organization for notebooks. */
  person?: string;
}

/** What one person reaches at an address in the app: the notebook's room, and who they are, for the room. */
export interface Opened {
  room: string;
  person: Person;
}

export interface LibraryOptions {
  rooms: Rooms;
  now?: () => number;
  onChange?: (change: LibraryChange) => void;
}

export class Library {
  private readonly now: () => number;
  private readonly signIns: SignInLimits;
  /** The organizations, their members, old addresses and audit log (since 0.9.0). */
  readonly orgs: Orgs;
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
    this.signIns = new SignInLimits(sql, this.now);
    this.orgs = new Orgs(sql, this.now);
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
  directory(only?: readonly string[], person = this.ownerId() ?? ''): Directory {
    const notebooks = this.cards()
      .filter((card) => !card.archived && this.canSee(person, card) && (!only || only.includes(card.id)))
      .map((card) => ({ id: card.id, name: this.addressOf(card), title: card.title }));
    const fallback = this.defaultFor(person, only);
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
   * route says so (`renamed`), for the AI to be told the new one.
   */
  route(name?: string, withDirectory = false, caller?: Caller): Route {
    const shared = this.instructions();
    const access = caller ? this.access(caller) : undefined;
    const person = caller?.person ?? this.ownerId() ?? '';
    const only = access?.notebooks;
    let card: NotebookCard | undefined;
    let renamed: string | undefined;
    if (name === undefined) {
      const id = this.defaultFor(person, only);
      card = id === undefined ? undefined : this.card(id);
    } else {
      const found = this.findFor(person, name);
      card = found?.card;
      if (found?.how === 'old' || found?.how === 'room') renamed = name.trim();
    }
    if (!card || (only && !only.includes(card.id))) {
      const known = () => this.directory(only, person).notebooks.map((notebook) => notebook.name);
      if (name === undefined) {
        throw new UserError(only ? `${access!.actor.agent} may use no notebook now. Only people choose which, on the Agents page.` : 'There are no notebooks yet. Make one with create_notebook.');
      }
      if (card && only) {
        throw new UserError(`${access!.actor.agent} may use only these notebooks: ${known().join(', ')}. Only people choose which, on the Agents page.`);
      }
      const list = known();
      throw new UserError(`No notebook "${name}". ${list.length ? `The notebooks here are: ${list.join(', ')}.` : 'There are no notebooks yet. Make one with create_notebook.'}`);
    }
    const address = this.addressOf(card);
    return {
      id: card.id,
      name: address,
      ...(renamed && renamed !== address ? { renamed } : {}),
      ...(shared ? { shared } : {}),
      ...(withDirectory ? { directory: this.directory(only, person) } : {}),
      ...(access ? { actor: access.actor, mode: access.mode } : {}),
    };
  }

  // New notebooks -------------------------------------------------------------------

  /**
   * Makes a notebook: picks its name in its space and its permanent room from the title, writes its
   * card, and starts its room with an About section and a first commit by the person who made it,
   * or whom the AI works for. The room is taken before it is asked, so two New notebooks at the same
   * moment never get the same one. `byAgent` says an AI asked, from a chat; an AI asking again within
   * 5 minutes for the notebook it just made, in the same space with the same title and line, gets
   * that one rather than a second.
   *
   * Its name is unique in its space (`roadmap`); its room, which is also its GitHub repo, is unique in
   * the Quillipi and never changes: the name for the owner's own notebooks, as before 0.9.0, and with
   * its organization's address first in one (`acme-roadmap`), so the repos sort by their owner.
   */
  async create({ title, about, colour, by, byAgent = false, person, space }: NewNotebook): Promise<NotebookCard> {
    const name = notebookTitle(title);
    if (!name) throw new UserError('A new notebook needs a title.');
    if (name.length > MAX_TITLE) throw new UserError(`A title can be at most ${MAX_TITLE} characters.`);
    if (colour !== undefined && !isNotebookColour(colour)) throw new UserError(`"${colour}" is not a colour; give one as #rrggbb.`);
    const line = about === undefined ? '' : aboutLine(about);
    const who = person ?? this.ownerId() ?? '';
    // Before the owner is known (only under wrangler dev's routes) a notebook is theirs once they are (fillSpaces).
    const where: Space | undefined = space ?? (who ? { kind: 'person', id: who } : undefined);
    if (where) this.mayMakeIn(who, where);
    if (byAgent) {
      const now = this.now();
      const again = this.cards().find(
        (card) =>
          card.byAgent && card.createdBy === by && card.from === 'new' && !card.archived && card.title === name && (card.about ?? '') === line && now - card.createdAt < REPEAT_MS && (!where || sameSpace(this.spaceOf(card), where)),
      );
      if (again) return again;
    }
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const madeToday = Number(this.sql.exec('SELECT count FROM made WHERE day = ?', day).toArray()[0]?.count ?? 0);
    if (madeToday >= NEW_NOTEBOOKS_PER_DAY) {
      throw new UserError(`Quillipi makes at most ${NEW_NOTEBOOKS_PER_DAY} notebooks a day, to stop a runaway agent. Try again tomorrow (UTC), or use a notebook that exists.`);
    }
    const names = where ? this.namesIn(where) : new Set<string>();
    const short = notebookId(name, (candidate) => names.has(candidate));
    // The room counts its own -2, -3 across the Quillipi, from the title's plain name.
    const plain = notebookId(name, () => false);
    const base = where ? this.roomBase(where, plain) : plain;
    const maker = this.person(who);
    const occupied = new Set<string>();
    for (let tries = 0; tries < ROOMS_TRIED; tries++) {
      const id = notebookId(base, (candidate) => occupied.has(candidate) || this.card(candidate) !== undefined);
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
      if (where?.kind === 'org') this.orgs.log(where.id, this.auditWho(who, byAgent ? by : undefined), { what: 'notebook made', name });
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
    if (!card) return; // a room the library no longer lists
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

  /** Archives a notebook or brings it back; with `person`, only one who may manage it (their own, or as an organization's Owner or Admin). */
  archive(id: string, archived: boolean, person?: string): NotebookCard {
    const card = this.need(id, person);
    if (person !== undefined && !this.canManage(person, card)) throw new UserError(`Only Owners and Admins of its organization can archive ${card.title}.`);
    const next = { ...card, archived, updatedAt: this.now() };
    this.save(next);
    this.options.onChange?.({ type: 'card', card: next });
    return next;
  }

  /** Which notebook tools use when they name none; with `person`, one they can see. */
  setDefault(id: string, person?: string): void {
    this.need(id, person);
    this.sql.exec('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', 'default', id);
  }

  // Instructions for every notebook ------------------------------------------------------

  /** The owner's instructions for every notebook, or "" when there are none. */
  instructions(): string {
    const row = this.sql.exec('SELECT text FROM instructions ORDER BY version DESC LIMIT 1').toArray()[0];
    return row ? String(row.text) : '';
  }

  /** Every version kept, newest first, with when each was saved. */
  instructionHistory(): { version: number; text: string; at: number }[] {
    return this.sql
      .exec('SELECT version, text, at FROM instructions ORDER BY version DESC')
      .toArray()
      .map((row) => ({ version: Number(row.version), text: String(row.text), at: Number(row.at) }));
  }

  /** Saves a new version, if the text changed. Only the person does this; no agent tool can. */
  setInstructions(text: string): void {
    const clean = text.replace(/\r\n?/g, '\n').trim();
    if (clean.length > MAX_INSTRUCTIONS) throw new UserError(`Instructions can be at most ${MAX_INSTRUCTIONS} characters; these are ${clean.length}.`);
    if (clean === this.instructions()) return;
    this.sql.exec('INSERT INTO instructions (text, at) VALUES (?, ?)', clean, this.now());
    this.sql.exec('DELETE FROM instructions WHERE version <= (SELECT MAX(version) FROM instructions) - ?', KEPT_INSTRUCTIONS);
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
      return true;
    });
  }

  // People (since 0.8.0) ---------------------------------------------------------------------

  /** A person, by their GitHub account's number, as commits name them; undefined for someone not here. */
  person(id: string): Person | undefined {
    const row = this.sql.exec('SELECT id, login, name, email FROM people WHERE id = ?', id).toArray()[0];
    if (!row) return undefined;
    return { id: String(row.id), name: String(row.name), email: String(row.email), ...(row.login ? { login: String(row.login) } : {}) };
  }

  /**
   * What a person reaches at an address in the app (`inklog`, `acme/roadmap`, or a notebook's room,
   * as links from before it moved): its room and who they are, as commits name them; undefined when
   * the notebook isn't here or isn't theirs to see, so an unknown name reaches no room and another
   * person's notebook answers as one that doesn't exist. T3 adds what they may do there.
   */
  openFor(person: string, address: string): Opened | undefined {
    const found = this.findFor(person, address);
    const who = this.person(person);
    if (!found || found.how === 'title' || !who) return undefined;
    return { room: found.card.id, person: who };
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

  /** A card as the app gets it: with its space, its name and its address. */
  present(card: NotebookCard): NotebookCard {
    return { ...card, space: this.spaceOf(card), name: this.nameOf(card), address: this.addressOf(card) };
  }

  /**
   * Whether a person may see a notebook: their own, or one of an organization they are in as Owner,
   * Admin or Member. A guest sees only notebooks shared with them, which T3 brings; nobody sees
   * another person's own notebooks, the organization's Owners included (Guarantees, Design: Teams).
   */
  canSee(person: string, card: NotebookCard): boolean {
    const space = this.spaceOf(card);
    if (space.kind === 'person') return space.id === person;
    const role = this.orgs.role(person, space.id);
    return role === 'owner' || role === 'admin' || role === 'member';
  }

  /** Every card the person may see, as the app gets them. */
  cardsFor(person: string): NotebookCard[] {
    return this.cards()
      .filter((card) => this.canSee(person, card))
      .map((card) => this.present(card));
  }

  /** The organizations the person is in, by name, each with their role. */
  orgsOf(person: string): Org[] {
    return this.orgs.of(person);
  }

  /** Whether an organization's address can be had: Make an organization and its settings check as you type. */
  slugCheck(slug: string): SlugCheck {
    return this.orgs.check(slug);
  }

  /** Makes an organization with the person as its Owner, on the Teams plan's early access. */
  makeOrg(person: string, details: NewOrg): Org {
    const org = this.orgs.make(person, this.auditWho(person), details);
    this.options.onChange?.({ type: 'org', id: org.id });
    return this.orgs.view(org, 'owner');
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

  /** Deletes an organization that holds no notebooks, archived ones included (its Owners, with its name typed). */
  deleteOrg(person: string, id: string, typed: string): void {
    const { members } = this.orgs.delete(person, id, typed, this.cardsIn({ kind: 'org', id }).length);
    this.options.onChange?.({ type: 'org-removed', id, members });
  }

  /** An organization's audit log, newest first, for its Owners and Admins. */
  auditLog(person: string, id: string, limit?: number): AuditEntry[] {
    return this.orgs.audit(person, id, limit);
  }

  /**
   * The space an organization's address names, for a notebook a person or their AI makes there
   * (`create_notebook`'s `in`); their own notebooks when left out.
   */
  spaceFor(person: string | undefined, org?: string): Space {
    person ??= this.ownerId() ?? '';
    if (org === undefined || !org.trim()) return { kind: 'person', id: person };
    const found = this.orgs.bySlug(org.replace(/^\/+|\/+$/g, ''));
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
   * (`pricing-2`). The person must be able to manage it where it is (their own, or as the
   * organization's Owner or Admin) and to make notebooks where it goes. Both organizations' audit
   * logs say so, and those who could see it before and can't now are told it went.
   */
  move(person: string, id: string, to: Space): NotebookCard {
    const card = this.need(id, person);
    const from = this.spaceOf(card);
    if (sameSpace(from, to)) throw new UserError(`${card.title} is already there.`);
    if (!this.canManage(person, card)) throw new UserError(`Only Owners and Admins of its organization can move ${card.title}.`);
    this.mayMakeIn(person, to);
    const names = this.namesIn(to);
    const name = names.has(this.nameOf(card)) ? notebookId(this.nameOf(card), (candidate) => names.has(candidate)) : this.nameOf(card);
    const next: NotebookCard = { ...card, space: to, name, updatedAt: this.now() };
    const who = this.auditWho(person);
    this.sql.transaction(() => {
      this.save(next);
      if (from.kind === 'org') this.orgs.log(from.id, who, { what: 'notebook moved out', name: card.title, now: this.spaceName(to) });
      if (to.kind === 'org') this.orgs.log(to.id, who, { what: 'notebook moved in', name: card.title, was: this.spaceName(from) });
    });
    this.options.onChange?.({ type: 'card', card: next, was: from });
    return this.present(next);
  }

  /**
   * What one person's live connection to Home hears of a change, or undefined when it isn't theirs
   * to see: a card they may see, with its address; a card that moved where they can't see it, as
   * removed; an organization they are in, as they see it.
   */
  messageFor(person: string, change: LibraryChange): LibraryMessage | undefined {
    switch (change.type) {
      case 'card':
        if (this.canSee(person, change.card)) return { type: 'card', card: this.present(change.card) };
        return change.was && this.mayHaveSeen(person, change.was) ? { type: 'removed', id: change.card.id } : undefined;
      case 'removed':
        return !change.space || this.mayHaveSeen(person, change.space) ? { type: 'removed', id: change.id } : undefined;
      case 'ai':
        return person === this.ownerId() ? { type: 'ai', ...(change.name ? { name: change.name } : {}) } : undefined;
      case 'org': {
        const org = this.orgs.viewFor(person, change.id);
        return org ? { type: 'org', org } : undefined;
      }
      case 'org-removed':
        return change.members.includes(person) ? { type: 'org-removed', id: change.id } : undefined;
    }
  }

  /** Whether a space's notebooks are the person's to see: their own, or an organization's they are in. */
  private mayHaveSeen(person: string, space: Space): boolean {
    if (space.kind === 'person') return space.id === person;
    const role = this.orgs.role(person, space.id);
    return role === 'owner' || role === 'admin' || role === 'member';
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
    const visible = this.cards().filter((card) => this.canSee(person, card));
    const { org, name } = splitAddress(text);
    if (org !== undefined) {
      const found = this.orgs.bySlug(org);
      if (!found) return undefined;
      const space: Space = { kind: 'org', id: found.org.id };
      const wanted = new Set([name.toLowerCase(), slugify(name)]);
      const card = visible.find((each) => sameSpace(this.spaceOf(each), space) && wanted.has(this.nameOf(each)));
      return card ? { card, how: found.old ? 'old' : 'address' } : undefined;
    }
    const mine: Space = { kind: 'person', id: person };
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
    return titled ? { card: titled, how: 'title' } : undefined;
  }

  /** Whether the person may make notebooks in a space: their own, or an organization's as Owner, Admin or Member; else why not. */
  private mayMakeIn(person: string, space: Space): void {
    if (space.kind === 'person') {
      if (space.id !== person) throw new UserError('Notebooks are made in your own space or an organization you are in.');
      return;
    }
    const org = this.orgs.record(space.id);
    const role = org && this.orgs.role(person, org.id);
    if (!org || !role) throw new UserError('No such organization.');
    if (role === 'guest') throw new UserError(`Guests can’t make notebooks in ${org.name}.`);
  }

  /** Whether the person may move or archive a notebook: their own, or as its organization's Owner or Admin. */
  private canManage(person: string, card: NotebookCard): boolean {
    const space = this.spaceOf(card);
    if (space.kind === 'person') return space.id === person;
    const role = this.orgs.role(person, space.id);
    return role === 'owner' || role === 'admin';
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
   * The caller's actor, as actorFor, with what it may do (since 0.7.4). The door asks on every
   * request, so a change on the Agents page applies from the AI's very next call.
   */
  access(caller: Caller): Access {
    const connection = caller.client.startsWith(KEY_CLIENT) ? this.liveKey(caller) : this.connect(caller);
    this.markUsed(connection);
    // The person it works for (since 0.8.0), as commits name them, so the room knows whose its work is.
    const person = this.person(connection.person);
    return {
      actor: { kind: 'agent', agent: connection.label, connection: connection.id, ...(person ? { person } : {}) },
      mode: connection.mode,
      ...(connection.notebooks ? { notebooks: connection.notebooks } : {}),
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
      this.logRights({
        connection: connection.id,
        ai: connection.label,
        what: 'connected',
        ...(isNew ? {} : { again: true }),
        mode: connection.mode,
        ...(connection.notebooks ? { notebooks: connection.notebooks } : {}),
      });
    }
    this.noteAiConnected(connection.label);
    return { ...connection, client: caller.client, app: caller.app, via };
  }

  /** Notes that the person disconnected an app (app-api.ts), for the log; it is listed as signed out already. */
  disconnected(person: string, id: string): void {
    const connection = this.connection(person, id);
    if (!connection || connection.via === 'key' || connection.out !== undefined) return;
    this.sql.exec('UPDATE connections SET out = ? WHERE id = ?', this.now(), id);
    this.logRights({ connection: id, ai: connection.label, what: 'disconnected' });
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
      this.logRights({ connection: id, ai: connection.label, ...keyMark(connection), what: 'mode', mode: rights.mode, was: connection.mode });
      changed.mode = rights.mode;
    }
    if (rights.notebooks !== undefined) {
      const notebooks = rights.notebooks === null ? undefined : this.notebookList(rights.notebooks, person);
      if (!sameList(notebooks, connection.notebooks)) {
        this.sql.exec('UPDATE connections SET notebooks = ? WHERE id = ?', notebooks ? JSON.stringify(notebooks) : null, id);
        this.logRights({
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

  /** The latest changes to what AIs may do, newest first, for the Agents page. */
  rights(limit = 20): RightsChange[] {
    return this.sql
      .exec('SELECT id, entry FROM rights ORDER BY id DESC LIMIT ?', limit)
      .toArray()
      .map((row) => ({ ...(JSON.parse(String(row.entry)) as Omit<RightsChange, 'id'>), id: Number(row.id) }));
  }

  /** The changes that ring the bell, an AI connected or a key made, after `since`, newest first, for Home. */
  rightsSince(since: number | undefined): RightsChange[] {
    if (since === undefined) return [];
    return this.sql
      .exec('SELECT id, entry FROM rights WHERE at > ? ORDER BY id DESC', since)
      .toArray()
      .map((row) => ({ ...(JSON.parse(String(row.entry)) as Omit<RightsChange, 'id'>), id: Number(row.id) }))
      .filter((change) => change.what === 'connected' || change.what === 'key made')
      .slice(0, 20);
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
   * name they were made with. Never a person's name (`people`), so an AI's work is never taken for
   * theirs, and never another connection's, so credit stays plain.
   */
  renameConnection(person: string, id: string, name: string, people: readonly (string | undefined)[]): Connection {
    const connection = this.connection(person, id);
    if (!connection) throw new UserError('That AI isn’t connected any more.');
    if (connection.via === 'key' && !connection.live) throw new UserError('That key was deleted.');
    const label = this.nameFor(person, name, people, id);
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
  makeKey(person: string, name: string, mode: AiMode, secret: string, people: readonly (string | undefined)[]): AccessKey {
    if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error('An access key is kept as its SHA-256, in hex.');
    if (!isAiMode(mode)) throw new UserError('Choose Read and write, Commits wait for you, or Read only.');
    if (this.keys(person).length >= MAX_ACCESS_KEYS) throw new UserError(`You can have at most ${MAX_ACCESS_KEYS} access keys. Delete one you no longer use, then make this one.`);
    const label = this.nameFor(person, name, people);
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
    this.logRights({ connection: id, ai: label, key: true, what: 'key made', mode });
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
    this.logRights({ connection: id, ai: key.label, key: true, what: 'key deleted' });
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
    if (key.used === undefined) this.noteAiConnected(key.label);
    this.markUsed(key);
    return { person: key.person, client: key.client, app: key.label };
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

  /** Logs a change to what an AI may do, keeping the latest MAX_RIGHTS_KEPT. */
  private logRights(entry: Omit<RightsChange, 'id' | 'at'>): void {
    const at = this.now();
    this.sql.exec('INSERT INTO rights (at, entry) VALUES (?, ?)', at, JSON.stringify({ at, ...entry }));
    this.sql.exec('DELETE FROM rights WHERE id NOT IN (SELECT id FROM rights ORDER BY id DESC LIMIT ?)', MAX_RIGHTS_KEPT);
  }

  /** The notebooks the person chose, as IDs of notebooks here they can see, each once, in the library's order; at least one. */
  private notebookList(ids: readonly string[], person: string): string[] {
    if (!Array.isArray(ids)) throw new UserError('Send the notebooks as a list of IDs, or null for every notebook.');
    const cards = this.cards().filter((card) => this.canSee(person, card));
    const unknown = ids.find((id) => !cards.some((card) => card.id === id));
    if (unknown !== undefined) throw new UserError(`No notebook "${String(unknown)}".`);
    const chosen = cards.filter((card) => ids.includes(card.id)).map((card) => card.id);
    if (!chosen.length) throw new UserError('Choose at least one notebook, or every notebook.');
    return chosen.sort();
  }

  /** A connection's notebooks that are still here: a notebook is never deleted, but a list is checked anyway. */
  private stillHere(ids: readonly string[]): string[] {
    return ids.filter((id) => this.card(id) !== undefined);
  }

  /**
   * A connection's name from what the person typed, tidied: never a person's name (`people`), so an
   * AI's work is never taken for theirs, and never another connection's, so credit stays plain.
   */
  private nameFor(person: string, name: string, people: readonly (string | undefined)[], except?: string): string {
    const label = aiName(name);
    if (!label) throw new UserError('Give it a name.');
    if (label.length > MAX_AI_NAME) throw new UserError(`A name can be at most ${MAX_AI_NAME} characters.`);
    if (isPersonName(label, people)) throw new UserError(`“${label}” is a person’s name. An AI goes by a name of its own, so its work is never taken for a person’s.`);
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

  // Visits ----------------------------------------------------------------------------------

  /** Records that a person opened Home now, and returns when they did before, for "Since your last visit". */
  visit(person: string): number | undefined {
    const before = this.sql.exec('SELECT at FROM visits WHERE person = ?', person).toArray()[0]?.at;
    this.sql.exec('INSERT INTO visits (person, at) VALUES (?, ?) ON CONFLICT (person) DO UPDATE SET at = excluded.at', person, this.now());
    return before === undefined ? undefined : Number(before);
  }

  // Inside ----------------------------------------------------------------------------------

  /**
   * The notebook tools use when a call names none: the owner's default, when the person may see it
   * and, for an AI limited to some notebooks (`only`), use it; else, limited, the first of its own by
   * title (since 0.7.4); else the first the person can see that was made (since 0.9.0).
   */
  private defaultFor(person: string, only?: readonly string[]): string | undefined {
    const usable = (card: NotebookCard) => this.canSee(person, card) && (!only || only.includes(card.id));
    const chosen = this.sql.exec("SELECT value FROM settings WHERE key = 'default'").toArray()[0]?.value;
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

  /** Takes back a card whose room didn't start; Home may have seen it from the room's first report. */
  private remove(id: string): void {
    const card = this.card(id);
    this.sql.exec('DELETE FROM cards WHERE id = ?', id);
    this.options.onChange?.({ type: 'removed', id, ...(card ? { space: this.spaceOf(card) } : {}) });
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
  };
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

/**
 * Adds the columns a table lacks. Each release opens the library the same way, so this is how a
 * table gains columns that an older release leaves alone (LIBRARY_STORAGE).
 */
function addColumns(sql: SqlDatabase, table: string, columns: Record<string, string>): void {
  const present = new Set(sql.exec(`PRAGMA table_info(${table})`).toArray().map((row) => String(row.name)));
  for (const [name, type] of Object.entries(columns)) {
    if (!present.has(name)) sql.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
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
