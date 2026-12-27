/**
 * Everyone's letters (since 0.13.1, step T6b of Design: Teams, TD14; core's inbox.ts), kept in the
 * library's database beside the people and organizations they are about.
 *
 * - `inbox`: one row for each letter to each person, numbered as they were written, with when its
 *   reader read it. A letter goes 90 days after it was written, and past MAX_KEPT the oldest go first.
 * - `org_ais`: which AI connections have worked in each organization, so its Owners and Admins hear of
 *   one once, the first time.
 *
 * What waits for a person isn't kept here: a commit to review is on its notebook's card, and an invite
 * among its organization's, so neither can say it waits once it was answered. A Quillipi from before
 * 0.13.1 never reads these tables, so going back to one loses no letter; it only writes none.
 *
 * The library (library.ts) is the one place that reaches these: it decides who gets a letter, and
 * looks up what each one names, for its reader, every time it is read.
 */
import { INBOX_DAYS, type InboxTab, type LetterText, inPlaceOf, isStanding, sameThing, tabOf } from '@inklog/core';
import type { SqlDatabase } from './durable-store.js';

const DAY_MS = 24 * 60 * 60_000;
/** The most letters kept for one person: more than 10 a day for their 90 days. */
const MAX_KEPT = 1000;
/** Read so many at a time, since a page needs few and a person may have hundreds. */
const READ_AT_ONCE = 50;

/** A letter as it was written. */
export interface KeptLetter extends LetterText {
  id: number;
  at: number;
  read?: true;
}

export class Letters {
  constructor(
    private readonly sql: SqlDatabase,
    private readonly now: () => number,
  ) {
    sql.exec(`CREATE TABLE IF NOT EXISTS inbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person TEXT NOT NULL,
      at INTEGER NOT NULL,
      tab TEXT,
      letter TEXT NOT NULL,
      read INTEGER
    )`);
    sql.exec('CREATE INDEX IF NOT EXISTS inbox_person ON inbox (person, id)');
    sql.exec('CREATE INDEX IF NOT EXISTS inbox_at ON inbox (at)');
    sql.exec('CREATE TABLE IF NOT EXISTS org_ais (org TEXT NOT NULL, connection TEXT NOT NULL, PRIMARY KEY (org, connection))');
  }

  /** Writes a letter to each of these people. It stands in for one about the same thing that they haven't read yet, and may then have nothing left to tell (core's inPlaceOf). */
  write(people: Iterable<string>, letter: LetterText): void {
    const at = this.now();
    for (const person of people) {
      const unread = isStanding(letter.what) ? this.unreadLike(person, letter) : undefined;
      if (unread) this.sql.exec('DELETE FROM inbox WHERE id = ?', unread.id);
      const text = unread ? inPlaceOf(unread, letter) : letter;
      if (!text) continue;
      this.sql.exec('INSERT INTO inbox (person, at, tab, letter) VALUES (?, ?, ?, ?)', person, at, tabOf(text.what) ?? null, JSON.stringify(text));
      this.sql.exec('DELETE FROM inbox WHERE person = ? AND id <= (SELECT id FROM inbox WHERE person = ? ORDER BY id DESC LIMIT 1 OFFSET ?)', person, person, MAX_KEPT);
    }
    this.sql.exec('DELETE FROM inbox WHERE at < ?', at - INBOX_DAYS * DAY_MS);
  }

  /** A person's letters, newest first: those before letter `before`, those in one `tab`, or only those not read yet. */
  *of(person: string, { before = Number.MAX_SAFE_INTEGER, tab, unread = false }: { before?: number; tab?: InboxTab; unread?: boolean } = {}): Generator<KeptLetter> {
    const oldest = this.now() - INBOX_DAYS * DAY_MS;
    for (let last = before; ; ) {
      const rows = this.sql
        .exec(`SELECT id, at, letter, read FROM inbox WHERE person = ? AND id < ? AND at >= ?${tab ? ' AND tab = ?' : ''}${unread ? ' AND read IS NULL' : ''} ORDER BY id DESC LIMIT ?`, person, last, oldest, ...(tab ? [tab] : []), READ_AT_ONCE)
        .toArray();
      for (const row of rows) yield { ...(JSON.parse(String(row.letter)) as LetterText), id: Number(row.id), at: Number(row.at), ...(row.read === null ? {} : { read: true as const }) };
      if (rows.length < READ_AT_ONCE) return;
      last = Number(rows.at(-1)!.id);
    }
  }

  /** Marks one of a person's letters read, or all of them. */
  read(person: string, id?: number): void {
    this.sql.exec(`UPDATE inbox SET read = ? WHERE person = ? AND read IS NULL${id === undefined ? '' : ' AND id = ?'}`, this.now(), person, ...(id === undefined ? [] : [id]));
  }

  private unreadLike(person: string, letter: LetterText): KeptLetter | undefined {
    for (const kept of this.of(person, { unread: true })) if (sameThing(kept, letter)) return kept;
    return undefined;
  }

  /** Whether this is the first time an AI connection works in an organization; from now on it isn't. */
  cameIn(org: string, connection: string): boolean {
    if (this.sql.exec('SELECT connection FROM org_ais WHERE org = ? AND connection = ?', org, connection).toArray().length) return false;
    this.sql.exec('INSERT INTO org_ais (org, connection) VALUES (?, ?)', org, connection);
    return true;
  }

  /** An organization is erased: its AIs are nobody's to hear of. */
  forgetOrg(org: string): void {
    this.sql.exec('DELETE FROM org_ais WHERE org = ?', org);
  }
}
