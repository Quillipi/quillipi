/**
 * Organizations (since 0.9.0, step T2a of Design: Teams), kept in the library's database beside the
 * cards: each organization with its permanent ID, its address (slug), name, colour and plan; its
 * members with their roles; the addresses it gave up, which stay its own for 90 days; and the audit
 * log of every organization, which nobody can edit.
 *
 * Since 0.9.1 (step T2b) people join: the invites waiting, each for one GitHub account by its
 * number or for anyone holding the organization's one link (which only makes Members), each ending
 * after 7 days; joining, leaving and removal, with who left kept for 90 days so their AIs are told
 * why; and roles changed, the last Owner always kept.
 *
 * Since 0.10.0 (step T3a) each organization keeps its Members' rules (core's access.ts): whether
 * Members make notebooks and invite people, and what everyone gets in a new notebook. Members who
 * may invite do so by username, as Members, and see and cancel only their own invites.
 *
 * Since 0.10.2 (step T3b) Guests: someone from outside the organization whom a notebook is shared
 * with by GitHub username gets an invite as a Guest of it, which holds each notebook shared with
 * them there and their level in it, and waits 7 days for that account alone. Guests have places of
 * their own (10 during early access, their invites included), apart from the Members' 10; a Guest
 * left with no notebook shared with them is no longer in the organization (`guestOut`).
 *
 * Since 0.11.0 (step T4a) each organization keeps its rules for AIs (core's ai-rules.ts): what AIs
 * may do in its notebooks, which AI apps may work there and whether people's access keys may, which
 * its Owners and Admins change, each change in the audit log.
 *
 * Since 0.10.3 (step T3c) an Owner deletes an organization, with its name typed, whatever it holds:
 * its rows leave these tables whole (`takeOut`), to wait 30 days in Recently deleted (trash.ts) with
 * its notebooks, and its address stays held for it, so Restore puts everything back (`putBack`);
 * once it is erased, what is left of it here goes (`forget`).
 *
 * The library (library.ts) is the one place that reaches these, and it asks here who may do what
 * before it changes a card.
 */
import {
  AI_RULE_WORDS,
  type AiRules,
  AUDIT_DAYS,
  type AuditEntry,
  type AuditPage,
  type AuditWho,
  INVITE_DAYS,
  type InviteAs,
  type InviteRole,
  type Level,
  MAX_ORG_NAME,
  MAX_ORG_SLUG,
  MEMBERS_WORDS,
  OLD_SLUG_DAYS,
  type Org,
  type OrgPlan,
  type OrgRole,
  type OrgRules,
  aRole,
  TEAMS_GUESTS,
  TEAMS_MEMBERS,
  TEAMS_PRICE,
  aiRulesOf,
  appList,
  canInOrg,
  colourFor,
  isAiMode,
  isInviteAs,
  isInviteRole,
  isLevel,
  isMembersGet,
  isNotebookColour,
  newId,
  orgName,
  rulesOf,
  slugProblem,
} from '@inklog/core';
import { UserError } from '@inklog/engine';
import { type SqlDatabase, type SqlValue, addColumns } from './durable-store.js';

const DAY_MS = 24 * 60 * 60_000;
/**
 * The audit entries one organization keeps at most, besides the 90 days, so a runaway client can't
 * fill the library. High enough (since 0.14.0; before, 5,000) that nobody hides what they did by
 * changing something back and forth until it is gone: that would be all of a day's requests.
 */
const AUDIT_KEPT = 100_000;
/** The audit log comes a page at a time. */
const AUDIT_PAGE = 200;

/** An organization as the library keeps it. */
export interface OrgRecord {
  id: string;
  slug: string;
  name: string;
  colour: string;
  made: number;
  by: string;
  plan: OrgPlan;
  /** What its Members may do (since 0.10.0); the defaults for one from before, kept as nothing. */
  rules: OrgRules;
  /** What AIs may do in its notebooks (since 0.11.0); the defaults for one from before, kept as nothing. */
  ai: AiRules;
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

/** A notebook a Guest's invite holds (since 0.10.2): its room, and their level there once they join. */
export interface GuestNotebook {
  room: string;
  level: Level;
}

/** An invite as the library keeps it (since 0.9.1). */
export interface InviteRecord {
  id: string;
  org: string;
  /** For one GitHub account, or for anyone holding the link. */
  kind: 'person' | 'link';
  /** A person's invite: the account it waits for, by number, and how GitHub named it then. */
  person?: string;
  login?: string;
  name?: string;
  /** What it makes them: a Member or an Admin, or since 0.10.2 a Guest of `notebooks`. A link only ever makes Members. */
  role: InviteAs;
  /** The notebooks shared with them by username while they were outside it, with their levels (since 0.10.2). */
  notebooks?: GuestNotebook[];
  made: number;
  /** Who made it, by GitHub number. */
  by: string;
  ends: number;
  /** A link's version: Reset raises it, so every copy of the old link stops at once (invite.ts signs it). */
  version: number;
  /** How many people joined with it. */
  joined: number;
}

/** A GitHub account to invite, as GitHub names it. */
export interface Invitee {
  id: string;
  login: string;
  name?: string;
}

/** A member of an organization, as its People list starts from. */
export interface MemberRecord {
  person: string;
  role: OrgRole;
  joined: number;
}

/**
 * An organization's rows as they were in the live tables (since 0.10.3): its own, its members' and
 * its invites', as takeOut took them out for Recently deleted and putBack puts them back.
 */
export interface OrgRows {
  org: Record<string, SqlValue>;
  members: Record<string, SqlValue>[];
  invites: Record<string, SqlValue>[];
}

/** What the audit log is given to keep. */
export type NewEntry = Omit<AuditEntry, 'id' | 'at'>;

/** Someone who left an organization or was removed, kept 90 days, so their AIs are told why. */
export interface Departure {
  at: number;
  how: 'left' | 'removed';
}

export class Orgs {
  constructor(
    private readonly sql: SqlDatabase,
    private readonly now: () => number,
    /** Hears each entry of the audit log as it is written, for the letters it makes (library.ts, since 0.13.1). */
    private readonly onEntry: (org: string, entry: NewEntry) => void = () => {},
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
    // People joining (0.9.1): the invites waiting, and who left, for 90 days.
    sql.exec(`CREATE TABLE IF NOT EXISTS invites (
      id TEXT PRIMARY KEY,
      org TEXT NOT NULL,
      kind TEXT NOT NULL,
      person TEXT,
      login TEXT,
      name TEXT,
      role TEXT NOT NULL,
      made INTEGER NOT NULL,
      by TEXT NOT NULL,
      ends INTEGER NOT NULL,
      version INTEGER NOT NULL,
      joined INTEGER NOT NULL
    )`);
    sql.exec('CREATE INDEX IF NOT EXISTS invites_org ON invites (org)');
    sql.exec('CREATE INDEX IF NOT EXISTS invites_person ON invites (person)');
    sql.exec('CREATE TABLE IF NOT EXISTS departures (org TEXT NOT NULL, person TEXT NOT NULL, at INTEGER NOT NULL, how TEXT NOT NULL, PRIMARY KEY (org, person))');
    // The Members' rules (0.10.0), as JSON; nothing for an organization that keeps the defaults.
    addColumns(sql, 'orgs', { rules: 'TEXT' });
    // The notebooks a Guest's invite holds (0.10.2), as JSON: each room with the level it gives.
    addColumns(sql, 'invites', { notebooks: 'TEXT' });
    // The rules for AIs (0.11.0), as JSON; nothing for an organization that keeps the defaults.
    addColumns(sql, 'orgs', { ai: 'TEXT' });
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

  /** The person's role in each organization they are in, by its ID (since 0.10.0), read in one query for answers that hold many notebooks. */
  rolesOf(person: string): Map<string, OrgRole> {
    return new Map(
      this.sql
        .exec('SELECT org, role FROM members WHERE person = ?', person)
        .toArray()
        .flatMap((row) => (isRole(row.role) ? [[String(row.org), row.role] as const] : [])),
    );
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

  /** The people in an organization with their roles, the earliest to join first. */
  memberRecords(org: string): MemberRecord[] {
    return this.sql
      .exec('SELECT person, role, joined FROM members WHERE org = ? ORDER BY joined, person', org)
      .toArray()
      .flatMap((row) => (isRole(row.role) ? [{ person: String(row.person), role: row.role, joined: Number(row.joined) }] : []));
  }

  /** Whether anyone but `person` is in an organization here, or an invite waits for anyone, a link included. */
  others(person: string): boolean {
    if (this.sql.exec('SELECT 1 FROM members WHERE person != ? LIMIT 1', person).toArray().length) return true;
    return this.sql.exec('SELECT 1 FROM invites WHERE ends > ? LIMIT 1', this.now()).toArray().length > 0;
  }

  /** Whether the person is in any organization here, in any role. */
  inAny(person: string): boolean {
    return this.sql.exec('SELECT 1 FROM members WHERE person = ? LIMIT 1', person).toArray().length > 0;
  }

  /** Whether the person is in an organization here as more than a Guest (since 0.10.2): such a person has a space of their own. */
  inAnyAsMore(person: string): boolean {
    return this.sql.exec("SELECT 1 FROM members WHERE person = ? AND role != 'guest' LIMIT 1", person).toArray().length > 0;
  }

  /** The Guests' invites waiting in an organization that hold a notebook (since 0.10.2), the newest first, for its Share. */
  guestInvitesFor(org: string, room: string): InviteRecord[] {
    this.tidyInvites();
    return this.sql
      .exec("SELECT * FROM invites WHERE org = ? AND kind = 'person' AND notebooks IS NOT NULL ORDER BY made DESC, id", org)
      .toArray()
      .map(inviteOf)
      .filter((invite) => invite.notebooks?.some((notebook) => notebook.room === room));
  }

  /** Why the person is no longer in an organization, for 90 days after they left or were removed. */
  departure(org: string, person: string): Departure | undefined {
    const row = this.sql.exec('SELECT at, how FROM departures WHERE org = ? AND person = ? AND at > ?', org, person, this.now() - OLD_SLUG_DAYS * DAY_MS).toArray()[0];
    return row ? { at: Number(row.at), how: row.how === 'removed' ? 'removed' : 'left' } : undefined;
  }

  /** When the person last left or was removed from an organization, in the last 90 days; 0 when they didn't. */
  lastLeft(person: string): number {
    return Number(this.sql.exec('SELECT MAX(at) AS at FROM departures WHERE person = ? AND at > ?', person, this.now() - OLD_SLUG_DAYS * DAY_MS).toArray()[0]?.at ?? 0);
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
      rules: rulesOf(undefined),
      ai: aiRulesOf(undefined),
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
   * Changes what its Members may do (since 0.10.0): its Owners and Admins only. Each rule that
   * changed goes into the audit log, with its value before and after.
   */
  setRules(person: string, who: AuditWho, id: string, change: Partial<OrgRules>): { org: OrgRecord; changed: boolean } {
    const org = this.manage(person, id);
    const next: OrgRules = { ...org.rules };
    const entries: Omit<AuditEntry, 'id' | 'at' | 'who'>[] = [];
    for (const rule of ['makeNotebooks', 'invite'] as const) {
      const value = change[rule];
      if (value === undefined) continue;
      if (typeof value !== 'boolean') throw new UserError('Send each rule as true or false.');
      if (value === org.rules[rule]) continue;
      next[rule] = value;
      entries.push({ what: 'org rules', rule, was: org.rules[rule] ? 'on' : 'off', now: value ? 'on' : 'off' });
    }
    if (change.newNotebooks !== undefined) {
      if (!isMembersGet(change.newNotebooks)) throw new UserError(`Choose ${Object.values(MEMBERS_WORDS).join(', ')} for new notebooks.`);
      if (change.newNotebooks !== org.rules.newNotebooks) {
        next.newNotebooks = change.newNotebooks;
        entries.push({ what: 'org rules', rule: 'newNotebooks', was: org.rules.newNotebooks, now: change.newNotebooks });
      }
    }
    if (!entries.length) return { org, changed: false };
    this.sql.transaction(() => {
      this.sql.exec('UPDATE orgs SET rules = ? WHERE id = ?', JSON.stringify(next), id);
      for (const entry of entries) this.log(id, who, { ...entry, name: org.name });
    });
    return { org: { ...org, rules: next }, changed: true };
  }

  /**
   * Changes what AIs may do in an organization's notebooks (since 0.11.0): its Owners and Admins
   * only. `mode` caps every AI there; `apps` lists the AI apps that may work there, by the names they
   * sign in with, or is null for every app; `keys` says whether people's access keys may. Each part
   * that changed goes into the audit log, with its value before and after.
   */
  setAiRules(person: string, who: AuditWho, id: string, change: { mode?: unknown; apps?: unknown; keys?: unknown }): { org: OrgRecord; changed: boolean } {
    const org = this.manage(person, id);
    const next: AiRules = { ...org.ai };
    const entries: Omit<AuditEntry, 'id' | 'at' | 'who'>[] = [];
    if (change.mode !== undefined) {
      if (!isAiMode(change.mode)) throw new UserError(`Choose ${Object.values(AI_RULE_WORDS).map((words) => words.name).join(', ')} for what AIs may do.`);
      if (change.mode !== org.ai.mode) {
        next.mode = change.mode;
        entries.push({ what: 'ai rules', rule: 'mode', was: org.ai.mode, now: change.mode });
      }
    }
    if (change.apps !== undefined) {
      if (change.apps !== null && !Array.isArray(change.apps)) throw new UserError('Send the apps as a list of names, or null for every app.');
      const apps = change.apps === null ? undefined : appList(change.apps);
      if (!sameApps(apps, org.ai.apps)) {
        if (apps) next.apps = apps;
        else delete next.apps;
        entries.push({ what: 'ai rules', rule: 'apps', was: appsWord(org.ai.apps), now: appsWord(apps) });
      }
    }
    if (change.keys !== undefined) {
      if (typeof change.keys !== 'boolean') throw new UserError('Say whether access keys may come in as true or false.');
      if (change.keys !== org.ai.keys) {
        next.keys = change.keys;
        entries.push({ what: 'ai rules', rule: 'keys', was: org.ai.keys ? 'on' : 'off', now: change.keys ? 'on' : 'off' });
      }
    }
    if (!entries.length) return { org, changed: false };
    this.sql.transaction(() => {
      this.sql.exec('UPDATE orgs SET ai = ? WHERE id = ?', JSON.stringify(next), id);
      for (const entry of entries) this.log(id, who, { ...entry, name: org.name });
    });
    return { org: { ...org, ai: next }, changed: true };
  }

  /**
   * The organization, if the person may delete it (since 0.10.3; before, only an empty one): its
   * Owners, with its name typed, as GitHub asks for a repo's. Whatever it holds goes with it, to wait
   * 30 days in Recently deleted.
   */
  mayDelete(person: string, id: string, typed: string): OrgRecord {
    const org = this.need(person, id);
    if (this.role(person, id) !== 'owner') throw new UserError(`Only an Owner of ${org.name} can delete it.`);
    if (orgName(typed).toLowerCase() !== org.name.toLowerCase()) throw new UserError(`Type its name, ${org.name}, to delete it.`);
    return org;
  }

  /**
   * Takes an organization out of the live tables, for Recently deleted (since 0.10.3): its row, its
   * members and its invites, as they were. Its address stays held for it, so nobody takes it while it
   * waits and Restore always gets it back; its audit log, who left it and its old addresses stay
   * where they are, unread while it is gone. The library runs this in its own transaction.
   */
  takeOut(id: string): OrgRows {
    const org = this.sql.exec('SELECT * FROM orgs WHERE id = ?', id).toArray()[0];
    if (!org) throw new UserError('No such organization.');
    const rows: OrgRows = {
      org,
      members: this.sql.exec('SELECT * FROM members WHERE org = ?', id).toArray(),
      invites: this.sql.exec('SELECT * FROM invites WHERE org = ?', id).toArray(),
    };
    this.sql.exec('DELETE FROM members WHERE org = ?', id);
    this.sql.exec('DELETE FROM invites WHERE org = ?', id);
    this.sql.exec('DELETE FROM orgs WHERE id = ?', id);
    // Held until it is restored or erased, whichever comes first, rather than for a time.
    this.sql.exec('INSERT INTO old_slugs (slug, org, until) VALUES (?, ?, ?) ON CONFLICT (slug) DO UPDATE SET org = excluded.org, until = excluded.until', String(org.slug), id, Number.MAX_SAFE_INTEGER);
    return rows;
  }

  /**
   * Puts an organization back as takeOut took it out: its row, its members in their roles, and its
   * invites that haven't ended. Its address is its own again. The library runs this in its own
   * transaction.
   */
  putBack({ org, members, invites }: OrgRows): void {
    insertRow(this.sql, 'orgs', org);
    for (const member of members) insertRow(this.sql, 'members', member);
    for (const invite of invites) if (Number(invite.ends) > this.now()) insertRow(this.sql, 'invites', invite);
    this.sql.exec('DELETE FROM old_slugs WHERE slug = ? AND org = ?', String(org.slug), String(org.id));
  }

  /** What is left of an organization once it is erased: its audit log, who left it and its old addresses (since 0.10.3). */
  forget(id: string): void {
    this.sql.exec('DELETE FROM audit WHERE space = ?', `org:${id}`);
    this.sql.exec('DELETE FROM departures WHERE org = ?', id);
    this.sql.exec('DELETE FROM old_slugs WHERE org = ?', id);
  }

  // People joining, leaving and their roles (since 0.9.1) ------------------------------------

  /** An invite by its ID while it lasts: one that ended, was cancelled or was used up answers nothing. */
  invite(id: string): InviteRecord | undefined {
    const row = this.sql.exec('SELECT * FROM invites WHERE id = ?', id).toArray()[0];
    const invite = row && inviteOf(row);
    return invite && invite.ends > this.now() ? invite : undefined;
  }

  /** The organization's link, ended or not, so People can offer to make a new one. */
  linkOf(org: string): InviteRecord | undefined {
    const row = this.sql.exec("SELECT * FROM invites WHERE org = ? AND kind = 'link'", org).toArray()[0];
    return row ? inviteOf(row) : undefined;
  }

  /**
   * The invites waiting in an organization, each person's, the newest first (the link is linkOf's):
   * all of them for its Owners and Admins, and for a Member who may invite (since 0.10.0) their own.
   */
  invites(person: string, id: string): InviteRecord[] {
    const { manager } = this.mayInvite(person, id);
    this.tidyInvites();
    return this.sql
      .exec("SELECT * FROM invites WHERE org = ? AND kind = 'person' ORDER BY made DESC, id", id)
      .toArray()
      .map(inviteOf)
      .filter((invite) => manager || invite.by === person);
  }

  /** The invites waiting for a GitHub account, to organizations it isn't in yet, the newest first. */
  waitingFor(person: string): InviteRecord[] {
    this.tidyInvites();
    return this.sql
      .exec("SELECT * FROM invites WHERE kind = 'person' AND person = ? AND org NOT IN (SELECT org FROM members WHERE person = ?) ORDER BY made DESC, id", person, person)
      .toArray()
      .map(inviteOf);
  }

  /** The invite waiting for a GitHub account in one organization, if any (since 0.10.2): joining with the link carries a Guest's notebooks over. */
  personInvite(org: string, person: string): InviteRecord | undefined {
    this.tidyInvites();
    const row = this.sql.exec("SELECT * FROM invites WHERE org = ? AND kind = 'person' AND person = ?", org, person).toArray()[0];
    return row ? inviteOf(row) : undefined;
  }

  /** Whether an invite waits for this GitHub account. */
  invited(person: string): boolean {
    return this.waitingFor(person).length > 0;
  }

  /**
   * Invites GitHub accounts, its Owners and Admins only: each invite waits 7 days for that account
   * alone, and an account already invited gets its invite again, for 7 more days, with this role.
   * Everyone in the organization and every invite waiting counts toward its plan's people, so an
   * organization can't be invited past them. Each invite goes into the audit log.
   */
  invitePeople(person: string, who: AuditWho, id: string, invitees: readonly Invitee[], role: InviteRole): InviteRecord[] {
    const { org, manager } = this.mayInvite(person, id);
    if (!isInviteRole(role)) throw new UserError('Invite people as Members or Admins.');
    if (!manager && role !== 'member') throw new UserError(`Members of ${org.name} invite people as Members. An Owner or Admin can make them an Admin after they join.`);
    const inside = new Set(this.members(id));
    const already = invitees.find((invitee) => inside.has(invitee.id));
    if (already) throw new UserError(`@${already.login} is already in ${org.name}.`);
    this.tidyInvites();
    // A Guest's invite holds a guest place, not a Member's (since 0.10.2), so inviting them as a Member takes one.
    const waiting = new Set(this.sql.exec("SELECT person FROM invites WHERE org = ? AND kind = 'person' AND role != 'guest'", id).toArray().map((row) => String(row.person)));
    const fresh = new Set(invitees.filter((invitee) => !waiting.has(invitee.id)).map((invitee) => invitee.id));
    const places = org.plan.members - this.seats(id);
    if (fresh.size > places) {
      throw new UserError(`${org.name} has room for ${org.plan.members} people during early access, and ${org.plan.members - places} are in it or invited. ${places > 0 ? `Invite at most ${places} more, or` : 'Remove someone or'} cancel an invite first.`);
    }
    const now = this.now();
    const made: InviteRecord[] = [];
    this.sql.transaction(() => {
      for (const invitee of invitees) {
        const kept = this.sql.exec("SELECT id FROM invites WHERE org = ? AND kind = 'person' AND person = ?", id, invitee.id).toArray()[0];
        const inviteId = kept ? String(kept.id) : this.newInviteId();
        const invite: InviteRecord = { id: inviteId, org: id, kind: 'person', person: invitee.id, login: invitee.login, ...(invitee.name ? { name: invitee.name } : {}), role, made: now, by: person, ends: now + INVITE_DAYS * DAY_MS, version: 1, joined: 0 };
        this.sql.exec(
          `INSERT INTO invites (id, org, kind, person, login, name, role, made, by, ends, version, joined) VALUES (?, ?, 'person', ?, ?, ?, ?, ?, ?, ?, 1, 0)
           ON CONFLICT (id) DO UPDATE SET login = excluded.login, name = excluded.name, role = excluded.role, made = excluded.made, by = excluded.by, ends = excluded.ends`,
          inviteId,
          id,
          invitee.id,
          invitee.login,
          invitee.name ?? null,
          role,
          now,
          person,
          invite.ends,
        );
        this.log(id, who, { what: 'person invited', name: org.name, about: { id: invitee.id, name: invitee.name ?? invitee.login, login: invitee.login }, now: role });
        made.push(invite);
      }
    });
    return made;
  }

  /**
   * Invites someone from outside the organization as a Guest of one of its notebooks, by their GitHub
   * account, at a level (since 0.10.2); the library has checked that the person sharing has Full
   * access to it and may invite people. Sharing another notebook with them before they join adds it
   * to the same invite, renewed for 7 more days; sharing one again changes its level. A new Guest's
   * invite takes one of the plan's guest places. Each goes into the audit log.
   */
  inviteGuest(person: string, who: AuditWho, id: string, invitee: Invitee, notebook: GuestNotebook & { title: string }): InviteRecord {
    const org = this.need(person, id);
    if (!isLevel(notebook.level)) throw new UserError('Choose Can view, Can edit or Can review.');
    if (this.role(invitee.id, id)) throw new UserError(`@${invitee.login} is already in ${org.name}.`);
    this.tidyInvites();
    const kept = this.sql.exec("SELECT * FROM invites WHERE org = ? AND kind = 'person' AND person = ?", id, invitee.id).toArray()[0];
    const before = kept ? inviteOf(kept) : undefined;
    if (before && before.role !== 'guest') throw new UserError(`@${invitee.login} is invited to ${org.name} as ${aRole(before.role)}. Share ${notebook.title} with them once they join.`);
    if (!before) {
      const used = this.guestPlaces(id);
      if (used >= org.plan.guests) throw new UserError(`${org.name} has room for ${org.plan.guests} guests during early access, and ${used} are in it or invited. Remove a guest, or cancel a guest’s invite, first.`);
    }
    const now = this.now();
    const notebooks = [...(before?.notebooks ?? []).filter((each) => each.room !== notebook.room), { room: notebook.room, level: notebook.level }];
    const invite: InviteRecord = { id: before?.id ?? this.newInviteId(), org: id, kind: 'person', person: invitee.id, login: invitee.login, ...(invitee.name ? { name: invitee.name } : {}), role: 'guest', notebooks, made: now, by: person, ends: now + INVITE_DAYS * DAY_MS, version: 1, joined: 0 };
    this.sql.transaction(() => {
      this.sql.exec(
        `INSERT INTO invites (id, org, kind, person, login, name, role, made, by, ends, version, joined, notebooks) VALUES (?, ?, 'person', ?, ?, ?, 'guest', ?, ?, ?, 1, 0, ?)
         ON CONFLICT (id) DO UPDATE SET login = excluded.login, name = excluded.name, made = excluded.made, by = excluded.by, ends = excluded.ends, notebooks = excluded.notebooks`,
        invite.id,
        id,
        invitee.id,
        invitee.login,
        invitee.name ?? null,
        now,
        person,
        invite.ends,
        JSON.stringify(notebooks),
      );
      this.log(id, who, { what: 'guest invited', name: notebook.title, about: { id: invitee.id, name: invitee.name ?? invitee.login, login: invitee.login }, now: notebook.level });
    });
    return invite;
  }

  /**
   * Takes one notebook off a Guest's invite (since 0.10.2), from that notebook's Share; the invite
   * goes when it holds no notebook any more. Both go into the audit log.
   */
  unshareInvite(person: string, who: AuditWho, id: string, inviteId: string, notebook: { room: string; title: string }): void {
    const org = this.need(person, id);
    const row = this.sql.exec("SELECT * FROM invites WHERE id = ? AND org = ? AND kind = 'person'", inviteId, id).toArray()[0];
    const invite = row && inviteOf(row);
    const held = invite?.notebooks?.find((each) => each.room === notebook.room);
    if (!invite || !held || invite.ends <= this.now()) throw new UserError('That invite has already ended.');
    const about = { id: invite.person!, name: invite.name ?? invite.login ?? invite.person!, ...(invite.login ? { login: invite.login } : {}) };
    const left = invite.notebooks!.filter((each) => each.room !== notebook.room);
    this.sql.transaction(() => {
      this.log(id, who, { what: 'notebook unshared', name: notebook.title, about, was: held.level });
      if (left.length || invite.role !== 'guest') {
        this.sql.exec('UPDATE invites SET notebooks = ? WHERE id = ?', left.length ? JSON.stringify(left) : null, inviteId);
        return;
      }
      this.sql.exec('DELETE FROM invites WHERE id = ?', inviteId);
      this.log(id, who, { what: 'invite cancelled', name: org.name, about });
    });
  }

  /**
   * A Guest left with no notebook shared with them in the organization (since 0.10.2), as the library
   * found: they are no longer in it, kept 90 days as removed so their AIs are told why, and the audit
   * log names who left them so, by taking back the last one or moving it out.
   */
  guestOut(who: AuditWho, id: string, target: { id: string; name: string; login?: string }): boolean {
    const org = this.record(id);
    if (!org || this.role(target.id, id) !== 'guest') return false;
    this.sql.transaction(() => {
      this.sql.exec('DELETE FROM members WHERE org = ? AND person = ?', id, target.id);
      this.depart(id, target.id, 'removed');
      this.log(id, who, { what: 'guest out', name: org.name, about: target });
    });
    return true;
  }

  /** The organization's invite link, made now if it has none, or a new one for 7 days in place of one that ended: its Owners and Admins only. */
  makeLink(person: string, who: AuditWho, id: string): InviteRecord {
    const org = this.manage(person, id);
    const link = this.linkOf(id);
    if (link && link.ends > this.now()) return link;
    return this.newLink(person, who, org, link, link ? 'invite link reset' : 'invite link made');
  }

  /** A new invite link in place of the old one, which stops at once wherever it was sent: its Owners and Admins only. */
  resetLink(person: string, who: AuditWho, id: string): InviteRecord {
    const org = this.manage(person, id);
    return this.newLink(person, who, org, this.linkOf(id), 'invite link reset');
  }

  /** Cancels an invite, a person's or the link: its Owners and Admins, or a Member who may invite their own (since 0.10.0). */
  cancel(person: string, who: AuditWho, id: string, inviteId: string): void {
    const { org, manager } = this.mayInvite(person, id);
    const row = this.sql.exec('SELECT * FROM invites WHERE id = ? AND org = ?', inviteId, id).toArray()[0];
    if (!row) throw new UserError('That invite has already ended.');
    const invite = inviteOf(row);
    if (!manager && (invite.kind === 'link' || invite.by !== person)) throw new UserError(`Only Owners and Admins of ${org.name} cancel invites someone else sent.`);
    this.sql.transaction(() => this.endInvite(org, who, invite));
  }

  /** An invite ends before its time, so its link opens nothing, and the audit log says so. */
  private endInvite(org: OrgRecord, who: AuditWho, invite: InviteRecord): void {
    this.sql.exec('DELETE FROM invites WHERE id = ?', invite.id);
    this.log(org.id, who, { what: 'invite cancelled', name: org.name, ...(invite.kind === 'person' ? { about: { id: invite.person!, name: invite.name ?? invite.login ?? invite.person!, ...(invite.login ? { login: invite.login } : {}) } } : {}) });
  }

  /**
   * Joins the person to an invite's organization, in the invite's role: a person's invite only for
   * the account it waits for, a link for anyone, until the organization's plan has no more room.
   * A person's invite goes once used; a link counts who joined with it. Someone already in it stays
   * as they are, and someone who was removed comes back only by an invite of their own (since 0.14.0).
   * `inviter` is who sent it, by name, for the audit log.
   */
  accept(person: string, who: AuditWho, invite: InviteRecord, inviter: string, also?: () => void): { org: OrgRecord; role: OrgRole; already: boolean } {
    const org = this.record(invite.org);
    if (!org) throw new UserError('This invite’s organization is gone.');
    if (invite.kind === 'person' && invite.person !== person) throw new UserError(`This invite is for @${invite.login ?? 'someone else'}.`);
    const role = this.role(person, org.id);
    if (role) {
      if (invite.kind === 'person') this.sql.exec('DELETE FROM invites WHERE id = ?', invite.id);
      return { org, role, already: true };
    }
    if (invite.kind === 'link' && this.departure(org.id, person)?.how === 'removed') {
      throw new UserError(`You were removed from ${org.name}, so its invite link doesn’t let you back in. Ask ${inviter} to invite you by your GitHub username.`);
    }
    if (invite.role === 'guest') {
      // A Guest's invite holds a guest place (since 0.10.2).
      if (this.guestsIn(org.id) >= org.plan.guests) throw new UserError(`${org.name} is full: early access covers ${org.plan.guests} guests. Ask ${inviter} to make room.`);
    } else {
      const inside = this.memberRecords(org.id).filter((member) => member.role !== 'guest').length;
      // A person's invite already holds its place; anyone joining with the link needs a free one.
      if (inside >= org.plan.members || (invite.kind === 'link' && this.seats(org.id) >= org.plan.members)) {
        throw new UserError(`${org.name} is full: early access covers ${org.plan.members} people. Ask ${inviter} to make room.`);
      }
    }
    this.sql.transaction(() => {
      this.sql.exec('INSERT INTO members (org, person, role, joined, by) VALUES (?, ?, ?, ?, ?)', org.id, person, invite.role, this.now(), invite.by);
      // The library's own part, such as a Guest's levels in the notebooks shared with them, in the same transaction.
      also?.();
      if (invite.kind === 'person') this.sql.exec('DELETE FROM invites WHERE id = ?', invite.id);
      else this.sql.exec('UPDATE invites SET joined = joined + 1 WHERE id = ?', invite.id);
      this.sql.exec("DELETE FROM invites WHERE org = ? AND kind = 'person' AND person = ?", org.id, person);
      this.sql.exec('DELETE FROM departures WHERE org = ? AND person = ?', org.id, person);
      this.log(org.id, who, { what: 'joined', name: org.name, now: invite.role, how: invite.kind === 'link' ? 'link' : 'invite', by: inviter });
    });
    return { org, role: invite.role, already: false };
  }

  /** Says no to an invite waiting for the person's account: it goes, and the audit log says so. */
  decline(person: string, who: AuditWho, inviteId: string): void {
    const invite = this.invite(inviteId);
    if (!invite || invite.kind !== 'person' || invite.person !== person) return;
    const org = this.record(invite.org);
    this.sql.transaction(() => {
      this.sql.exec('DELETE FROM invites WHERE id = ?', inviteId);
      if (org) this.log(org.id, who, { what: 'invite declined', name: org.name });
    });
  }

  /**
   * Gives someone in the organization another role: its Owners and Admins, but only Owners change
   * who its Owners are, and the last Owner stays one. Since 0.10.2 a Guest can be made a Member (or
   * more) while a Member's place is free, and someone made a Guest while a guest place is; the
   * library first checks that a new Guest keeps a notebook shared with them, and `also` runs its own
   * part (their levels) in the same transaction. The invites they sent end where they could send them
   * no more (since 0.14.0): an Admin's to Admins, and all of a new Guest's.
   */
  setRole(person: string, who: AuditWho, id: string, target: { id: string; name: string; login?: string }, role: OrgRole, also?: () => void): boolean {
    const org = this.manage(person, id);
    const theirs = this.role(target.id, id);
    if (!theirs) throw new UserError(notInOrg(org));
    if (!isRole(role)) throw new UserError('Choose Owner, Admin, Member or Guest.');
    if (role === theirs) return false;
    if ((theirs === 'owner' || role === 'owner') && this.role(person, id) !== 'owner') throw new UserError(`Only an Owner of ${org.name} can change who its Owners are.`);
    if (theirs === 'owner' && this.owners(id) <= 1) throw new UserError(`${target.id === person ? 'You are' : `${target.name} is`} ${org.name}’s only Owner. Make someone else an Owner first.`);
    if (target.id === person && role === 'guest') throw new UserError('You can’t make yourself a Guest. Ask another Owner or Admin.');
    if (theirs === 'guest') {
      const used = this.seats(id);
      if (used >= org.plan.members) throw new UserError(`${org.name} has room for ${org.plan.members} people during early access, and ${used} are in it or invited. Remove someone or cancel an invite first.`);
    }
    if (role === 'guest') {
      const used = this.guestPlaces(id);
      if (used >= org.plan.guests) throw new UserError(`${org.name} has room for ${org.plan.guests} guests during early access, and ${used} are in it or invited. Remove a guest, or cancel a guest’s invite, first.`);
    }
    this.sql.transaction(() => {
      this.sql.exec('UPDATE members SET role = ? WHERE org = ? AND person = ?', role, id, target.id);
      this.log(id, who, { what: 'role changed', name: org.name, about: target, was: theirs, now: role });
      if (role === 'member' || role === 'guest') {
        for (const invite of this.sentBy(id, target.id)) if (role === 'guest' || invite.role === 'admin') this.endInvite(org, who, invite);
      }
      also?.();
    });
    return true;
  }

  /**
   * Takes someone out of the organization: its Owners and Admins, but only Owners remove an Owner.
   * Who was removed is kept 90 days, so their AIs are told why they can't reach it, and what could
   * bring them back, or somebody they'd send, ends with them (since 0.14.0): the invites they sent,
   * and, unless they were a Guest, who never sees it, the invite link, which they may have kept.
   */
  remove(person: string, who: AuditWho, id: string, target: { id: string; name: string; login?: string }): void {
    const org = this.manage(person, id);
    if (target.id === person) throw new UserError(`To leave ${org.name}, use Leave.`);
    const theirs = this.role(target.id, id);
    if (!theirs) throw new UserError(notInOrg(org));
    if (theirs === 'owner' && this.role(person, id) !== 'owner') throw new UserError(`Only an Owner can remove an Owner of ${org.name}.`);
    const link = theirs === 'guest' ? undefined : this.linkOf(id);
    this.sql.transaction(() => {
      this.sql.exec('DELETE FROM members WHERE org = ? AND person = ?', id, target.id);
      this.depart(id, target.id, 'removed');
      this.log(id, who, { what: 'removed', name: org.name, about: target, was: theirs });
      for (const invite of this.sentBy(id, target.id)) this.endInvite(org, who, invite);
      if (link && link.ends > this.now()) this.endInvite(org, who, link);
    });
  }

  /** The invites waiting that somebody sent to people by name. */
  private sentBy(id: string, person: string): InviteRecord[] {
    return this.sql.exec("SELECT * FROM invites WHERE org = ? AND kind = 'person' AND by = ? AND ends > ?", id, person, this.now()).toArray().map(inviteOf);
  }

  /** The person leaves the organization, unless they are its last Owner. */
  leave(person: string, who: AuditWho, id: string): void {
    const org = this.need(person, id);
    if (this.role(person, id) === 'owner' && this.owners(id) <= 1) {
      throw new UserError(`You are ${org.name}’s only Owner. Make someone else an Owner first, or delete ${org.name} in its Settings.`);
    }
    this.sql.transaction(() => {
      this.sql.exec('DELETE FROM members WHERE org = ? AND person = ?', id, person);
      this.depart(id, person, 'left');
      this.log(id, who, { what: 'left', name: org.name });
    });
  }

  private newLink(person: string, who: AuditWho, org: OrgRecord, before: InviteRecord | undefined, what: 'invite link made' | 'invite link reset'): InviteRecord {
    const now = this.now();
    const link: InviteRecord = { id: before?.id ?? this.newInviteId(), org: org.id, kind: 'link', role: 'member', made: now, by: person, ends: now + INVITE_DAYS * DAY_MS, version: (before?.version ?? 0) + 1, joined: 0 };
    this.sql.transaction(() => {
      this.sql.exec(
        `INSERT INTO invites (id, org, kind, role, made, by, ends, version, joined) VALUES (?, ?, 'link', 'member', ?, ?, ?, ?, 0)
         ON CONFLICT (id) DO UPDATE SET made = excluded.made, by = excluded.by, ends = excluded.ends, version = excluded.version, joined = 0`,
        link.id,
        org.id,
        now,
        person,
        link.ends,
        link.version,
      );
      this.log(org.id, who, { what, name: org.name, now: 'member' });
    });
    return link;
  }

  /**
   * Everyone in the organization but its Guests, and every Member's and Admin's invite waiting: the
   * places its plan counts for people. Before 0.10.2 every person's invite counted, when none was a Guest's.
   */
  private seats(id: string): number {
    const inside = Number(this.sql.exec("SELECT COUNT(*) AS n FROM members WHERE org = ? AND role != 'guest'", id).toArray()[0]?.n ?? 0);
    const waiting = Number(this.sql.exec("SELECT COUNT(*) AS n FROM invites WHERE org = ? AND kind = 'person' AND role != 'guest' AND ends > ?", id, this.now()).toArray()[0]?.n ?? 0);
    return inside + waiting;
  }

  /** The Guests in the organization (since 0.10.2). */
  private guestsIn(id: string): number {
    return Number(this.sql.exec("SELECT COUNT(*) AS n FROM members WHERE org = ? AND role = 'guest'", id).toArray()[0]?.n ?? 0);
  }

  /** Its Guests and the Guests' invites waiting: the guest places its plan counts (since 0.10.2). */
  private guestPlaces(id: string): number {
    const waiting = Number(this.sql.exec("SELECT COUNT(*) AS n FROM invites WHERE org = ? AND kind = 'person' AND role = 'guest' AND ends > ?", id, this.now()).toArray()[0]?.n ?? 0);
    return this.guestsIn(id) + waiting;
  }

  private owners(id: string): number {
    return Number(this.sql.exec("SELECT COUNT(*) AS n FROM members WHERE org = ? AND role = 'owner'", id).toArray()[0]?.n ?? 0);
  }

  private depart(id: string, person: string, how: Departure['how']): void {
    this.sql.exec('INSERT INTO departures (org, person, at, how) VALUES (?, ?, ?, ?) ON CONFLICT (org, person) DO UPDATE SET at = excluded.at, how = excluded.how', id, person, this.now(), how);
    this.sql.exec('DELETE FROM departures WHERE at < ?', this.now() - OLD_SLUG_DAYS * DAY_MS);
  }

  /** People's invites that ended go; a link stays, so People can offer to make a new one. */
  private tidyInvites(): void {
    this.sql.exec("DELETE FROM invites WHERE kind = 'person' AND ends <= ?", this.now());
  }

  private newInviteId(): string {
    return newId(new Set(this.sql.exec('SELECT id FROM invites').toArray().map((row) => String(row.id))));
  }

  // The audit log --------------------------------------------------------------------------

  /** Adds an entry to an organization's audit log, which keeps 90 days. Nothing else writes to it. */
  log(org: string, who: AuditWho, entry: Omit<NewEntry, 'who'>): void {
    const at = this.now();
    const space = `org:${org}`;
    this.sql.exec('INSERT INTO audit (space, at, entry) VALUES (?, ?, ?)', space, at, JSON.stringify({ who, ...entry }));
    this.sql.exec('DELETE FROM audit WHERE space = ? AND at < ?', space, at - AUDIT_DAYS * DAY_MS);
    this.sql.exec('DELETE FROM audit WHERE space = ? AND id <= (SELECT MAX(id) FROM audit WHERE space = ?) - ?', space, space, AUDIT_KEPT);
    this.onEntry(org, { who, ...entry });
  }

  /**
   * A page of an organization's audit log, newest first, for its Owners and Admins only: the entries
   * older than `before`, or the newest. `older` says that there are more (since 0.14.0; before, only
   * the newest could be read).
   */
  audit(person: string, id: string, before?: number): AuditPage {
    this.manage(person, id);
    const rows = this.sql.exec('SELECT id, at, entry FROM audit WHERE space = ? AND id < ? ORDER BY id DESC LIMIT ?', `org:${id}`, before ?? Number.MAX_SAFE_INTEGER, AUDIT_PAGE + 1).toArray();
    const entries = rows.slice(0, AUDIT_PAGE).map((row) => ({ ...(JSON.parse(String(row.entry)) as Omit<AuditEntry, 'id' | 'at'>), id: Number(row.id), at: Number(row.at) }));
    return { entries, ...(rows.length > AUDIT_PAGE ? { older: true } : {}) };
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

  /**
   * The organization if the person may invite people to it: its Owners and Admins, and its Members
   * when its rules let them (since 0.10.0); `manager` says which.
   */
  mayInvite(person: string, id: string): { org: OrgRecord; manager: boolean } {
    const org = this.need(person, id);
    const role = this.role(person, id);
    if (!canInOrg(role, 'invite', org.rules)) throw new UserError(`Only Owners and Admins of ${org.name} invite people.`);
    return { org, manager: role === 'owner' || role === 'admin' };
  }

  /** One organization as someone with `role` sees it: its people counted apart from its Guests (since 0.10.2). */
  view(org: OrgRecord, role: OrgRole): Org {
    const counts = this.sql.exec("SELECT SUM(role != 'guest') AS members, SUM(role = 'guest') AS guests FROM members WHERE org = ?", org.id).toArray()[0];
    return {
      id: org.id,
      slug: org.slug,
      name: org.name,
      colour: org.colour,
      role,
      members: Number(counts?.members ?? 0),
      guests: Number(counts?.guests ?? 0),
      plan: org.plan,
      made: org.made,
      rules: org.rules,
      ai: org.ai,
    };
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

/** A row as it was read, written back as it was, its columns named by the row itself. */
function insertRow(sql: SqlDatabase, table: 'orgs' | 'members' | 'invites', row: Record<string, SqlValue>): void {
  const columns = Object.keys(row);
  sql.exec(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, ...columns.map((column) => row[column] ?? null));
}

export function isRole(value: unknown): value is OrgRole {
  return value === 'owner' || value === 'admin' || value === 'member' || value === 'guest';
}

function inviteOf(row: Record<string, unknown>): InviteRecord {
  const kind = row.kind === 'link' ? 'link' : 'person';
  const notebooks = kind === 'person' && typeof row.notebooks === 'string' ? guestNotebooksOf(row.notebooks) : [];
  return {
    id: String(row.id),
    org: String(row.org),
    kind,
    ...(row.person !== null && row.person !== undefined ? { person: String(row.person) } : {}),
    ...(row.login !== null && row.login !== undefined ? { login: String(row.login) } : {}),
    ...(row.name !== null && row.name !== undefined ? { name: String(row.name) } : {}),
    // A link only ever makes Members; a Guest's invite stays a Guest's, and joining with one that holds no notebook is refused (library.ts).
    role: kind === 'person' && isInviteAs(row.role) ? row.role : 'member',
    ...(notebooks.length ? { notebooks } : {}),
    made: Number(row.made),
    by: String(row.by),
    ends: Number(row.ends),
    version: Number(row.version),
    joined: Number(row.joined),
  };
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
    rules: rulesOf(typeof row.rules === 'string' ? safeJson(row.rules) : undefined),
    ai: aiRulesOf(typeof row.ai === 'string' ? safeJson(row.ai) : undefined),
  };
}

/** Someone who isn't in the organization, never by name: they may be in another one here, which is nobody's business in this one. */
function notInOrg(org: OrgRecord): string {
  return `They aren’t in ${org.name} any more.`;
}

/** Two app lists the same, or both every app. */
function sameApps(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (!a || !b) return a === b;
  return a.length === b.length && a.every((app) => b.includes(app));
}

/** An app list as the audit log keeps it: `every app`, or the names, as they read in a sentence. */
function appsWord(apps: readonly string[] | undefined): string {
  if (!apps) return 'every app';
  return apps.length ? apps.join(', ') : 'no app';
}

/** A Guest's invite's notebooks as kept: each a room and a level; anything else is left out. */
function guestNotebooksOf(text: string): GuestNotebook[] {
  const list = safeJson(text);
  if (!Array.isArray(list)) return [];
  return list.flatMap((each: unknown) => {
    const { room, level } = (each && typeof each === 'object' ? each : {}) as Partial<Record<'room' | 'level', unknown>>;
    return typeof room === 'string' && room && isLevel(level) ? [{ room, level }] : [];
  });
}

/** Kept JSON, or nothing when it doesn't parse, so a damaged rule reads as the default. */
function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
