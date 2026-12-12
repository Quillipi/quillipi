/**
 * Organizations (since 0.9.0, step T2a of Design: Teams), kept in the library's database beside the
 * cards: each organization with its permanent ID, its address (slug), name, colour and plan; its
 * members with their roles; the addresses it gave up, which stay its own for 90 days; and the audit
 * log of every organization, which nobody can edit.
 *
 * The library (library.ts) is the one place that reaches these, and it asks here who may do what
 * before it changes a card. In T2a only the Quillipi's owner signs in, so every organization has one
 * member, its Owner; the members table is already the one T2b fills with invites.
 */
import {
  AUDIT_DAYS,
  type AuditEntry,
  type AuditWho,
  MAX_ORG_NAME,
  MAX_ORG_SLUG,
  OLD_SLUG_DAYS,
  type Org,
  type OrgPlan,
  type OrgRole,
  TEAMS_GUESTS,
  TEAMS_MEMBERS,
  TEAMS_PRICE,
  colourFor,
  isNotebookColour,
  newId,
  orgName,
  slugProblem,
} from '@inklog/core';
import { UserError } from '@inklog/engine';
import type { SqlDatabase } from './durable-store.js';

const DAY_MS = 24 * 60 * 60_000;
/** The audit entries one organization keeps at most, besides the 90 days, so a runaway client can't fill the library. */
const AUDIT_KEPT = 5000;

/** An organization as the library keeps it. */
export interface OrgRecord {
  id: string;
  slug: string;
  name: string;
  colour: string;
  made: number;
  by: string;
  plan: OrgPlan;
}

/** What a new organization is made with, from Make an organization. */
export interface NewOrg {
  name: string;
  slug: string;
  colour?: string;
}

/** A change to an organization's general settings: any of them. */
export interface OrgChange {
  name?: string;
  slug?: string;
  colour?: string;
}

/** Whether an address can be had: free, or why not, with a free one to suggest when it is taken. */
export interface SlugCheck {
  free: boolean;
  problem?: string;
  suggestion?: string;
}

export class Orgs {
  constructor(
    private readonly sql: SqlDatabase,
    private readonly now: () => number,
  ) {
    sql.exec(`CREATE TABLE IF NOT EXISTS orgs (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      colour TEXT NOT NULL,
      made INTEGER NOT NULL,
      by TEXT NOT NULL,
      plan TEXT NOT NULL
    )`);
    sql.exec(`CREATE TABLE IF NOT EXISTS members (
      org TEXT NOT NULL,
      person TEXT NOT NULL,
      role TEXT NOT NULL,
      joined INTEGER NOT NULL,
      by TEXT,
      PRIMARY KEY (org, person)
    )`);
    sql.exec('CREATE INDEX IF NOT EXISTS members_person ON members (person)');
    sql.exec('CREATE TABLE IF NOT EXISTS old_slugs (slug TEXT PRIMARY KEY, org TEXT NOT NULL, until INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, space TEXT NOT NULL, at INTEGER NOT NULL, entry TEXT NOT NULL)');
    sql.exec('CREATE INDEX IF NOT EXISTS audit_space ON audit (space, id)');
  }

  // Reading ------------------------------------------------------------------------------

  /** An organization by its permanent ID. */
  record(id: string): OrgRecord | undefined {
    const row = this.sql.exec('SELECT * FROM orgs WHERE id = ?', id).toArray()[0];
    return row ? recordOf(row) : undefined;
  }

  /** An organization by its address now, or by one it gave up in the last 90 days (`old`). */
  bySlug(slug: string): { org: OrgRecord; old: boolean } | undefined {
    const wanted = slug.trim().toLowerCase();
    const row = this.sql.exec('SELECT * FROM orgs WHERE slug = ?', wanted).toArray()[0];
    if (row) return { org: recordOf(row), old: false };
    const old = this.sql.exec('SELECT org FROM old_slugs WHERE slug = ? AND until > ?', wanted, this.now()).toArray()[0];
    const org = old ? this.record(String(old.org)) : undefined;
    return org ? { org, old: true } : undefined;
  }

  /** The person's role in the organization, or undefined when they aren't in it. */
  role(person: string, org: string): OrgRole | undefined {
    const row = this.sql.exec('SELECT role FROM members WHERE org = ? AND person = ?', org, person).toArray()[0];
    return row && isRole(row.role) ? row.role : undefined;
  }

  /** The organizations the person is in, by name. */
  of(person: string): Org[] {
    return this.sql
      .exec('SELECT orgs.*, members.role AS role FROM orgs JOIN members ON members.org = orgs.id WHERE members.person = ? ORDER BY orgs.name COLLATE NOCASE, orgs.id', person)
      .toArray()
      .flatMap((row) => (isRole(row.role) ? [this.view(recordOf(row), row.role)] : []));
  }

  /** One organization as the person sees it, if they are in it. */
  viewFor(person: string, id: string): Org | undefined {
    const org = this.record(id);
    const role = org && this.role(person, id);
    return org && role ? this.view(org, role) : undefined;
  }

  /** The people in an organization, by GitHub number. */
  members(org: string): string[] {
    return this.sql.exec('SELECT person FROM members WHERE org = ? ORDER BY joined, person', org).toArray().map((row) => String(row.person));
  }

  /** Whether an address can be had now: well formed, and neither an organization's nor one given up in the last 90 days. */
  check(slug: string): SlugCheck {
    const wanted = slug.trim().toLowerCase();
    const problem = slugProblem(wanted);
    if (problem) return { free: false, problem };
    if (!this.taken(wanted)) return { free: true };
    for (let n = 2; ; n++) {
      const suffix = `-${n}`;
      const suggestion = `${wanted.slice(0, MAX_ORG_SLUG - suffix.length).replace(/-+$/, '')}${suffix}`;
      if (!this.taken(suggestion)) return { free: false, problem: `${wanted} is taken.`, suggestion };
    }
  }

  // Changing ----------------------------------------------------------------------------

  /**
   * Makes an organization with `person` as its Owner and its Teams plan on early access, which is
   * free now and keeps its price for life; the audit log's first entry says so.
   */
  make(person: string, who: AuditWho, { name, slug, colour }: NewOrg): OrgRecord {
    const tidy = this.name(name);
    const address = this.free(slug);
    if (colour !== undefined && !isNotebookColour(colour)) throw new UserError(`"${colour}" is not a colour; give one as #rrggbb.`);
    const now = this.now();
    const org: OrgRecord = {
      id: newId(new Set(this.sql.exec('SELECT id FROM orgs').toArray().map((row) => String(row.id)))),
      slug: address,
      name: tidy,
      colour: colour ?? colourFor(address),
      made: now,
      by: person,
      plan: { name: 'teams', state: 'early-access', price: TEAMS_PRICE, currency: 'USD', members: TEAMS_MEMBERS, guests: TEAMS_GUESTS, since: now },
    };
    this.sql.transaction(() => {
      this.sql.exec('INSERT INTO orgs (id, slug, name, colour, made, by, plan) VALUES (?, ?, ?, ?, ?, ?, ?)', org.id, org.slug, org.name, org.colour, org.made, org.by, JSON.stringify(org.plan));
      this.sql.exec('INSERT INTO members (org, person, role, joined) VALUES (?, ?, ?, ?)', org.id, person, 'owner', now);
      // An address given up by another organization was free; given up by this one it couldn't be.
      this.sql.exec('DELETE FROM old_slugs WHERE slug = ?', org.slug);
      this.log(org.id, who, { what: 'org made', name: org.name, now: 'Teams, free during early access' });
    });
    return org;
  }

  /**
   * Changes an organization's name, address or colour: its Owners and Admins only. An address it
   * gives up stays its own for 90 days, so old links and AIs that know it still arrive. Each change
   * goes into the audit log.
   */
  change(person: string, who: AuditWho, id: string, change: OrgChange): { org: OrgRecord; changed: boolean } {
    const org = this.manage(person, id);
    const next: OrgRecord = { ...org };
    const entries: Omit<AuditEntry, 'id' | 'at' | 'who'>[] = [];
    if (change.name !== undefined) {
      const tidy = this.name(change.name);
      if (tidy !== org.name) {
        next.name = tidy;
        entries.push({ what: 'org renamed', was: org.name, now: tidy });
      }
    }
    if (change.slug !== undefined) {
      const wanted = change.slug.trim().toLowerCase();
      if (wanted !== org.slug) {
        // Its own address from before is its own to take back.
        const mine = this.bySlug(wanted);
        next.slug = mine?.org.id === id ? wanted : this.free(wanted);
        entries.push({ what: 'org address', was: org.slug, now: next.slug });
      }
    }
    if (change.colour !== undefined && change.colour !== org.colour) {
      if (!isNotebookColour(change.colour)) throw new UserError(`"${change.colour}" is not a colour; give one as #rrggbb.`);
      next.colour = change.colour;
      entries.push({ what: 'org colour', was: org.colour, now: change.colour });
    }
    if (!entries.length) return { org, changed: false };
    this.sql.transaction(() => {
      if (next.slug !== org.slug) {
        this.sql.exec('DELETE FROM old_slugs WHERE slug = ?', next.slug);
        this.sql.exec('INSERT INTO old_slugs (slug, org, until) VALUES (?, ?, ?) ON CONFLICT (slug) DO UPDATE SET org = excluded.org, until = excluded.until', org.slug, id, this.now() + OLD_SLUG_DAYS * DAY_MS);
      }
      this.sql.exec('UPDATE orgs SET slug = ?, name = ?, colour = ? WHERE id = ?', next.slug, next.name, next.colour, id);
      for (const entry of entries) this.log(id, who, { ...entry, name: next.name });
    });
    return { org: next, changed: true };
  }

  /**
   * Deletes an organization, its Owners only, with its name typed. `notebooks` is how many it holds,
   * archived ones included: in T2a only an empty one can go, with its members, its old addresses and
   * its audit log. Deleting one that holds notebooks or people, with 30 days to undo it, is T3's.
   */
  delete(person: string, id: string, typed: string, notebooks: number): { org: OrgRecord; members: string[] } {
    const org = this.need(person, id);
    if (this.role(person, id) !== 'owner') throw new UserError(`Only an Owner of ${org.name} can delete it.`);
    if (orgName(typed).toLowerCase() !== org.name.toLowerCase()) throw new UserError(`Type its name, ${org.name}, to delete it.`);
    if (notebooks > 0) {
      throw new UserError(`${org.name} holds ${notebooks === 1 ? '1 notebook' : `${notebooks} notebooks`}, archived ones included. Move ${notebooks === 1 ? 'it' : 'them'} out first, with Move to… on ${notebooks === 1 ? 'its' : 'each'} menu.`);
    }
    const members = this.members(id);
    this.sql.transaction(() => {
      this.sql.exec('DELETE FROM members WHERE org = ?', id);
      this.sql.exec('DELETE FROM old_slugs WHERE org = ?', id);
      this.sql.exec('DELETE FROM audit WHERE space = ?', `org:${id}`);
      this.sql.exec('DELETE FROM orgs WHERE id = ?', id);
    });
    return { org, members };
  }

  // The audit log --------------------------------------------------------------------------

  /** Adds an entry to an organization's audit log, which keeps 90 days. Nothing else writes to it. */
  log(org: string, who: AuditWho, entry: Omit<AuditEntry, 'id' | 'at' | 'who'>): void {
    const at = this.now();
    const space = `org:${org}`;
    this.sql.exec('INSERT INTO audit (space, at, entry) VALUES (?, ?, ?)', space, at, JSON.stringify({ who, ...entry }));
    this.sql.exec('DELETE FROM audit WHERE space = ? AND at < ?', space, at - AUDIT_DAYS * DAY_MS);
    this.sql.exec('DELETE FROM audit WHERE space = ? AND id <= (SELECT MAX(id) FROM audit WHERE space = ?) - ?', space, space, AUDIT_KEPT);
  }

  /** An organization's audit log, newest first: its Owners and Admins only. */
  audit(person: string, id: string, limit = 200): AuditEntry[] {
    this.manage(person, id);
    return this.sql
      .exec('SELECT id, at, entry FROM audit WHERE space = ? ORDER BY id DESC LIMIT ?', `org:${id}`, Math.max(1, Math.min(limit, 500)))
      .toArray()
      .map((row) => ({ ...(JSON.parse(String(row.entry)) as Omit<AuditEntry, 'id' | 'at'>), id: Number(row.id), at: Number(row.at) }));
  }

  // Inside ------------------------------------------------------------------------------

  /** The organization if the person is in it, else the same refusal as for one that doesn't exist, so nothing leaks. */
  need(person: string, id: string): OrgRecord {
    const org = this.record(id);
    if (!org || !this.role(person, id)) throw new UserError('No such organization.');
    return org;
  }

  /** The organization if the person is its Owner or Admin. */
  manage(person: string, id: string): OrgRecord {
    const org = this.need(person, id);
    const role = this.role(person, id);
    if (role !== 'owner' && role !== 'admin') throw new UserError(`Only Owners and Admins of ${org.name} can change that.`);
    return org;
  }

  view(org: OrgRecord, role: OrgRole): Org {
    const members = Number(this.sql.exec('SELECT COUNT(*) AS n FROM members WHERE org = ?', org.id).toArray()[0]?.n ?? 0);
    return { id: org.id, slug: org.slug, name: org.name, colour: org.colour, role, members, plan: org.plan, made: org.made };
  }

  private name(text: string): string {
    const tidy = orgName(text);
    if (!tidy) throw new UserError('Give the organization a name.');
    if (tidy.length > MAX_ORG_NAME) throw new UserError(`A name can be at most ${MAX_ORG_NAME} characters.`);
    return tidy;
  }

  /** The address if it can be had, else why not. */
  private free(slug: string): string {
    const wanted = slug.trim().toLowerCase();
    const check = this.check(wanted);
    if (!check.free) throw new UserError(check.suggestion ? `${check.problem} Try ${check.suggestion}.` : (check.problem ?? 'That address can’t be had.'));
    return wanted;
  }

  private taken(slug: string): boolean {
    if (this.sql.exec('SELECT 1 FROM orgs WHERE slug = ?', slug).toArray().length) return true;
    this.sql.exec('DELETE FROM old_slugs WHERE until <= ?', this.now());
    return this.sql.exec('SELECT 1 FROM old_slugs WHERE slug = ?', slug).toArray().length > 0;
  }
}

export function isRole(value: unknown): value is OrgRole {
  return value === 'owner' || value === 'admin' || value === 'member' || value === 'guest';
}

function recordOf(row: Record<string, unknown>): OrgRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    colour: String(row.colour),
    made: Number(row.made),
    by: String(row.by),
    plan: JSON.parse(String(row.plan)) as OrgPlan,
  };
}
