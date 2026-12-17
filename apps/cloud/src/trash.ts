/**
 * Recently deleted (since 0.10.3, step T3c of Design: Teams), kept in the library's database beside
 * the cards: what was deleted, whole, so Restore puts back exactly what was there, and which rooms
 * may never hold another notebook.
 *
 * - `deleted`: one entry for each deleted notebook, or organization with its notebooks, holding
 *   everything that left the live tables (a notebook's card and its people's own levels there; an
 *   organization's rows, its members, invites and notebooks), when it was deleted and by whom, and
 *   when Quillipi erases it; once due, how its erasing stands.
 * - `deleted_people`: the people in each deleted organization, with their roles, so its Owners can
 *   still come in to restore it, and its people's AIs are told why its notebooks are out of reach.
 * - `deleted_rooms`: the rooms of what waits here, and `rooms_gone` the rooms erased: neither is ever
 *   given to a new notebook, so a room's storage, and its GitHub repo of the same name, never meet
 *   another notebook.
 *
 * Every live table holds only what is live, so everything that reads them, from Home to the door,
 * never sees what is deleted. A Quillipi from before 0.10.3 never reads these tables, so it doesn't
 * see what is deleted either; it can't restore or erase it, and nothing of it is lost.
 *
 * The library (library.ts) is the one place that reaches these, and it runs each change in its own
 * transaction, so nothing here opens one.
 */
import type { Level, NotebookCard, OrgRole } from '@inklog/core';
import type { SqlDatabase, SqlValue } from './durable-store.js';
import { type OrgRows, isRole } from './orgs.js';

/** One person's own level in a notebook, as the `grants` table keeps it. */
export interface GrantRow {
  person: string;
  level: Level;
  by: string;
  at: number;
}

/** A deleted notebook: its card as it was, its people's own levels, and its address then, which AIs may still name. */
export interface DeletedNotebook {
  card: NotebookCard;
  grants: GrantRow[];
  address: string;
}

/** A deleted organization's rows, as orgs.ts took them out, and its notebooks. */
export interface DeletedOrg {
  rows: OrgRows;
  notebooks: DeletedNotebook[];
}

/** How erasing stands for an entry past its day: the rooms erased, what it waits for, and when it tries again. */
export interface Erasing {
  done: string[];
  waiting?: string;
  next?: number;
  /** For each room erased, whether GitHub had all of it. */
  onGitHub?: Record<string, boolean>;
}

export interface TrashEntry {
  /** A notebook's room, or `org:<id>`. */
  id: string;
  kind: 'notebook' | 'org';
  /** Where it lived: `person:<number>` or `org:<id>`, as spaceKey writes it. */
  space: string;
  at: number;
  /** Who deleted it, by GitHub number. */
  by: string;
  /** When Quillipi erases it. */
  until: number;
  notebook?: DeletedNotebook;
  org?: DeletedOrg;
  erasing?: Erasing;
}

export class Trash {
  constructor(private readonly sql: SqlDatabase) {
    sql.exec(`CREATE TABLE IF NOT EXISTS deleted (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      space TEXT NOT NULL,
      at INTEGER NOT NULL,
      by TEXT NOT NULL,
      until INTEGER NOT NULL,
      record TEXT NOT NULL,
      erasing TEXT
    )`);
    sql.exec('CREATE INDEX IF NOT EXISTS deleted_until ON deleted (until)');
    sql.exec('CREATE TABLE IF NOT EXISTS deleted_people (entry TEXT NOT NULL, person TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY (entry, person))');
    sql.exec('CREATE INDEX IF NOT EXISTS deleted_people_person ON deleted_people (person)');
    sql.exec('CREATE TABLE IF NOT EXISTS deleted_rooms (room TEXT PRIMARY KEY, entry TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS rooms_gone (room TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  }

  /** Keeps something deleted, with the rooms it holds and, for an organization, its people and their roles. */
  put(entry: TrashEntry, people: readonly { person: string; role: OrgRole }[] = []): void {
    const record = entry.kind === 'notebook' ? { notebook: entry.notebook } : { org: entry.org };
    this.sql.exec(
      'INSERT INTO deleted (id, kind, space, at, by, until, record, erasing) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
      entry.id,
      entry.kind,
      entry.space,
      entry.at,
      entry.by,
      entry.until,
      JSON.stringify(record),
    );
    for (const room of roomsOf(entry)) this.sql.exec('INSERT INTO deleted_rooms (room, entry) VALUES (?, ?)', room, entry.id);
    for (const { person, role } of people) this.sql.exec('INSERT INTO deleted_people (entry, person, role) VALUES (?, ?, ?)', entry.id, person, role);
  }

  get(id: string): TrashEntry | undefined {
    const row = this.sql.exec('SELECT * FROM deleted WHERE id = ?', id).toArray()[0];
    return row ? entryOf(row) : undefined;
  }

  /** Everything waiting here, the latest deleted first. */
  all(): TrashEntry[] {
    return this.sql.exec('SELECT * FROM deleted ORDER BY at DESC, id').toArray().map(entryOf);
  }

  /** The deleted notebooks of one space, the latest first. */
  notebooksIn(space: string): TrashEntry[] {
    return this.sql.exec("SELECT * FROM deleted WHERE kind = 'notebook' AND space = ? ORDER BY at DESC, id", space).toArray().map(entryOf);
  }

  /** The deleted organizations a person was in, with their role there, the latest first. */
  orgsOf(person: string): { entry: TrashEntry; role: OrgRole }[] {
    return this.sql
      .exec('SELECT deleted.*, deleted_people.role AS role FROM deleted JOIN deleted_people ON deleted_people.entry = deleted.id WHERE deleted_people.person = ? ORDER BY deleted.at DESC, deleted.id', person)
      .toArray()
      .flatMap((row) => (isRole(row.role) ? [{ entry: entryOf(row), role: row.role }] : []));
  }

  /** Whether the person is an Owner of an organization waiting here, who may still come in to restore it. */
  ownsWaitingOrg(person: string): boolean {
    return this.sql.exec("SELECT 1 FROM deleted_people WHERE person = ? AND role = 'owner' LIMIT 1", person).toArray().length > 0;
  }

  /** Takes an entry out, for Restore: its rooms are live again. */
  take(id: string): void {
    this.sql.exec('DELETE FROM deleted WHERE id = ?', id);
    this.sql.exec('DELETE FROM deleted_rooms WHERE entry = ?', id);
    this.sql.exec('DELETE FROM deleted_people WHERE entry = ?', id);
  }

  /** An entry erased for good: it goes, and its rooms are kept as gone, never to be used again. */
  erased(entry: TrashEntry, at: number): void {
    for (const room of roomsOf(entry)) this.sql.exec('INSERT INTO rooms_gone (room, at) VALUES (?, ?) ON CONFLICT (room) DO NOTHING', room, at);
    this.take(entry.id);
  }

  saveErasing(id: string, erasing: Erasing): void {
    this.sql.exec('UPDATE deleted SET erasing = ? WHERE id = ?', JSON.stringify(erasing), id);
  }

  /** A deleted notebook's card takes its room's latest report, so Recently deleted shows how its backup stands. */
  report(entry: TrashEntry, card: NotebookCard): void {
    if (entry.kind === 'notebook' && entry.notebook) {
      this.sql.exec('UPDATE deleted SET record = ? WHERE id = ?', JSON.stringify({ notebook: { ...entry.notebook, card } }), entry.id);
      return;
    }
    if (!entry.org) return;
    const notebooks = entry.org.notebooks.map((notebook) => (notebook.card.id === card.id ? { ...notebook, card } : notebook));
    this.sql.exec('UPDATE deleted SET record = ? WHERE id = ?', JSON.stringify({ org: { ...entry.org, notebooks } }), entry.id);
  }

  /** The entry holding a room that waits here, if any. */
  holding(room: string): TrashEntry | undefined {
    const row = this.sql.exec('SELECT entry FROM deleted_rooms WHERE room = ?', room).toArray()[0];
    return row ? this.get(String(row.entry)) : undefined;
  }

  /** Whether a room may never hold a new notebook: it waits here, or was erased. */
  roomTaken(room: string): boolean {
    if (this.sql.exec('SELECT 1 FROM deleted_rooms WHERE room = ?', room).toArray().length) return true;
    return this.sql.exec('SELECT 1 FROM rooms_gone WHERE room = ?', room).toArray().length > 0;
  }

  /** Whether a room was erased. */
  gone(room: string): boolean {
    return this.sql.exec('SELECT 1 FROM rooms_gone WHERE room = ?', room).toArray().length > 0;
  }

  /** Entries past their day whose next try has come, the earliest due first. */
  due(at: number): TrashEntry[] {
    return this.sql
      .exec('SELECT * FROM deleted WHERE until <= ? ORDER BY until, id', at)
      .toArray()
      .map(entryOf)
      .filter((entry) => (entry.erasing?.next ?? 0) <= at);
  }

  /** When erasing next has work: the earliest day still to come, or the earliest try again of one past its day. */
  next(): number | undefined {
    const times = this.all().map((entry) => entry.erasing?.next ?? entry.until);
    return times.length ? Math.min(...times) : undefined;
  }
}

/** Every room an entry holds: a notebook's own, or an organization's notebooks'. */
export function roomsOf(entry: Pick<TrashEntry, 'kind' | 'id' | 'notebook' | 'org'>): string[] {
  return entry.kind === 'notebook' ? [entry.id] : (entry.org?.notebooks ?? []).map((notebook) => notebook.card.id);
}

function entryOf(row: Record<string, SqlValue>): TrashEntry {
  const record = JSON.parse(String(row.record)) as { notebook?: DeletedNotebook; org?: DeletedOrg };
  const kind = row.kind === 'org' ? 'org' : 'notebook';
  return {
    id: String(row.id),
    kind,
    space: String(row.space),
    at: Number(row.at),
    by: String(row.by),
    until: Number(row.until),
    ...(kind === 'notebook' && record.notebook ? { notebook: record.notebook } : {}),
    ...(kind === 'org' && record.org ? { org: record.org } : {}),
    ...(typeof row.erasing === 'string' ? { erasing: JSON.parse(row.erasing) as Erasing } : {}),
  };
}
