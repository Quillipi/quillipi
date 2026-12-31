/**
 * Who may do what in each notebook (0.10.0, Design: Teams, T3a): what everyone in an organization
 * gets in a notebook, a level given to one person there, the Members' rules, Full access for whoever
 * makes or moves a notebook in, AIs never doing more than their person, every change told at once to
 * the rooms and to Home, and the library's storage 4. Tested on the library, in a room, and through
 * the Worker as every role and as a stranger.
 */
import { CLOSE_NO_ACCESS, CLOSE_SIGNED_OUT, type Level, type NotebookCard } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callTool } from '../src/door.js';
import { claimStorage } from '../src/durable-store.js';
import { LEVEL_HEADER, withPerson } from '../src/editor-door.js';
import { LIBRARY_STORAGE, type LevelNow, Library, type LibraryChange } from '../src/library.js';
import { NotebookObject } from '../src/notebook-object.js';
import { Browser, ORIGIN, cloud, owner, post } from './apps.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const PRIYA = { id: '9001', login: 'priya', name: 'Priya Shah' };
const RAVI = { id: '9002', login: 'ravi', name: 'Ravi Rao' };
const SANA = { id: '9003', login: 'sana', name: 'Sana Iyer' };
const acme = { name: 'Acme', slug: 'acme' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A library with what it told the rooms and Home's connections. */
function shelf() {
  const levels: { room: string; person: string; level: Level | undefined; reason: string }[] = [];
  const closed: { room: string; person: string }[] = [];
  const changes: LibraryChange[] = [];
  const library = new Library(nodeSql(), {
    rooms: {
      create: async () => 'made',
      adopt: async () => '',
      close: async (room, person) => void closed.push({ room, person }),
      access: async (room, person, level, reason) => void levels.push({ room, person, level, reason }),
    },
    // Letters and invites have tests of their own (inbox.test.ts).
    onChange: (change) => change.type !== 'inbox' && change.type !== 'invites' && changes.push(change),
  });
  library.keepSettings(SETTINGS);
  return { library, levels, closed, changes };
}

/** Acme with Priya and Ravi as Members, Sana as an Admin, and Acme's Roadmap, made by the owner. */
async function acmeWithPeople() {
  const all = shelf();
  const { library } = all;
  const org = library.makeOrg(OWNER, acme);
  for (const person of [PRIYA, RAVI, SANA]) {
    library.keepPerson(person);
    const link = library.inviteLink(OWNER, org.id);
    library.join(person.id, link.id, link.version);
  }
  await library.setRole(OWNER, org.id, SANA.id, 'admin');
  const roadmap = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
  all.levels.length = 0;
  all.changes.length = 0;
  return { ...all, org, roadmap };
}

const levelOf = (library: Library, person: string, room: string) => library.levelOf(person, library.card(room)!);

describe('levels in the library', () => {
  it('gives Owners and Admins Full access, Members what the notebook gives them, and nobody else anything', async () => {
    const { library, roadmap } = await acmeWithPeople();
    expect(roadmap).toMatchObject({ members: 'edit', maker: OWNER });
    expect(levelOf(library, OWNER, roadmap.id)).toBe('full');
    expect(levelOf(library, SANA.id, roadmap.id)).toBe('full');
    expect(levelOf(library, PRIYA.id, roadmap.id)).toBe('edit');
    expect(levelOf(library, '4242', roadmap.id)).toBeUndefined();
    // Every card says the person's own level, and how many people have one of their own.
    expect(library.cardsFor(PRIYA.id).find((card) => card.id === roadmap.id)).toMatchObject({ members: 'edit', access: { level: 'edit', people: 0 } });
    expect(library.openFor(PRIYA.id, 'acme/roadmap')).toMatchObject({ room: 'acme-roadmap', level: 'edit' });
  });

  it('keeps a notebook from Members it gives nothing to, as if it didn’t exist, while those given a level keep theirs', async () => {
    const { library, roadmap, levels, changes, org } = await acmeWithPeople();
    await library.grant(OWNER, roadmap.id, RAVI.id, 'review');
    levels.length = 0;
    changes.length = 0;
    const card = await library.setMembers(OWNER, roadmap.id, 'none');
    expect(card).toMatchObject({ members: 'none', access: { level: 'full', people: 1 } });
    expect(levelOf(library, PRIYA.id, roadmap.id)).toBeUndefined();
    expect(levelOf(library, RAVI.id, roadmap.id)).toBe('review');
    // Priya: no card, no address, no AI route, no room; the same answer as for a notebook that doesn't exist.
    expect(library.cardsFor(PRIYA.id).map((each) => each.id)).not.toContain(roadmap.id);
    expect(library.openFor(PRIYA.id, 'acme/roadmap')).toBeUndefined();
    expect(library.openFor(PRIYA.id, roadmap.id)).toBeUndefined();
    const priyasClaude = { person: PRIYA.id, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };
    expect(() => library.route('acme/roadmap', false, priyasClaude)).toThrow('No notebook "acme/roadmap".');
    expect(() => library.accessList(PRIYA.id, roadmap.id)).toThrow('No notebook "acme-roadmap".');
    // The rooms heard at once: Priya's pages close there with why; Ravi's level stays as it was.
    expect(levels).toEqual([{ room: roadmap.id, person: PRIYA.id, level: undefined, reason: 'The Octocat changed who can see Roadmap, so you can’t open it any more.' }]);
    // Home: the card to those who still see it, and that it went to Priya alone, by name to nobody else.
    expect(changes).toEqual([{ type: 'card', card: expect.objectContaining({ id: roadmap.id }), lost: [PRIYA.id] }]);
    expect(library.messageFor(PRIYA.id, changes[0]!)).toEqual({ type: 'removed', id: roadmap.id });
    expect(library.messageFor(RAVI.id, changes[0]!)).toEqual({ type: 'card', card: expect.objectContaining({ access: { level: 'review', people: 1 } }) });
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'notebook access', name: 'Roadmap', was: 'edit', now: 'none', who: { kind: 'person', id: OWNER } });
  });

  it('gives a level to one Member, changes and takes it back, each in the audit log, telling the room each time', async () => {
    const { library, roadmap, levels, org } = await acmeWithPeople();
    await library.setMembers(OWNER, roadmap.id, 'view');
    levels.length = 0;
    const list = await library.grant(OWNER, roadmap.id, PRIYA.id, 'edit');
    expect(levels).toEqual([{ room: roadmap.id, person: PRIYA.id, level: 'edit', reason: expect.any(String) }]);
    expect(list).toMatchObject({
      room: roadmap.id,
      address: 'acme/roadmap',
      title: 'Roadmap',
      org: { slug: 'acme', name: 'Acme' },
      members: 'view',
      level: 'full',
      people: [
        { id: OWNER, name: 'The Octocat', level: 'full', role: 'owner', maker: true },
        { id: SANA.id, name: 'Sana Iyer', level: 'full', role: 'admin' },
        { id: PRIYA.id, name: 'Priya Shah', login: 'priya', level: 'edit', role: 'member', grant: 'edit' },
      ],
    });
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'full');
    // Full access lets her share it in turn, and give someone else a level.
    await library.grant(PRIYA.id, roadmap.id, RAVI.id, 'review');
    expect(levelOf(library, RAVI.id, roadmap.id)).toBe('review');
    await library.grant(OWNER, roadmap.id, PRIYA.id, null);
    expect(levelOf(library, PRIYA.id, roadmap.id)).toBe('view');
    expect(library.auditLog(OWNER, org.id).entries.slice(0, 4).map((entry) => [entry.what, entry.about?.name, entry.was, entry.now])).toEqual([
      ['notebook unshared', 'Priya Shah', 'full', undefined],
      ['notebook shared', 'Ravi Rao', undefined, 'review'],
      ['notebook shared', 'Priya Shah', 'edit', 'full'],
      ['notebook shared', 'Priya Shah', undefined, 'edit'],
    ]);
  });

  it('refuses access changes to anyone without Full access, to Owners and Admins, to strangers and on a notebook of one’s own', async () => {
    const { library, roadmap } = await acmeWithPeople();
    await expect(library.setMembers(PRIYA.id, roadmap.id, 'view')).rejects.toThrow('Only people with Full access to Roadmap change who can see it.');
    await expect(library.grant(PRIYA.id, roadmap.id, RAVI.id, 'edit')).rejects.toThrow('Only people with Full access to Roadmap change who can see it.');
    await expect(library.grant(OWNER, roadmap.id, SANA.id, 'view')).rejects.toThrow('Sana Iyer is an Admin of Acme, with Full access to every notebook in it.');
    await expect(library.grant(OWNER, roadmap.id, '4242', 'view')).rejects.toThrow('They aren’t in Acme. Share it with their GitHub username to invite them as a Guest, or invite them to Acme first.');
    await expect(library.grant(OWNER, roadmap.id, PRIYA.id, 'everything' as never)).rejects.toThrow('Choose Can view, Can edit, Can review, Full access, or none.');
    await expect(library.setMembers(OWNER, roadmap.id, 'all' as never)).rejects.toThrow('Choose Can edit, Can view, No access.');
    const diary = await library.create({ title: 'Diary', by: 'Priya Shah', person: PRIYA.id });
    await expect(library.grant(PRIYA.id, diary.id, RAVI.id, 'view')).rejects.toThrow('A notebook of your own is yours alone. To work on it with others, move it into an organization.');
    expect(library.accessList(PRIYA.id, diary.id)).toEqual({ room: diary.id, address: 'diary', title: 'Diary', level: 'full', people: [{ id: PRIYA.id, name: 'Priya Shah', login: 'priya', level: 'full' }] });
  });

  it('gives a Member who makes a notebook Full access to it, and what the rules say to everyone else', async () => {
    const { library, org } = await acmeWithPeople();
    library.setRules(OWNER, org.id, { newNotebooks: 'view' });
    const plan = await library.create({ title: 'Plan', by: 'Priya Shah', person: PRIYA.id, space: { kind: 'org', id: org.id } });
    expect(plan).toMatchObject({ members: 'view', maker: PRIYA.id });
    expect(levelOf(library, PRIYA.id, plan.id)).toBe('full');
    expect(levelOf(library, RAVI.id, plan.id)).toBe('view');
    expect(library.accessList(RAVI.id, plan.id).people.find((person) => person.id === PRIYA.id)).toMatchObject({ grant: 'full', maker: true });
    // Her AI making one is the same: Full access for the person it works for.
    const notes = await library.create({ title: 'Notes', by: 'Claude via claude.ai', byAgent: true, person: PRIYA.id, space: { kind: 'org', id: org.id } });
    expect(levelOf(library, PRIYA.id, notes.id)).toBe('full');
  });
});

describe('the Members’ rules', () => {
  it('lets Owners and Admins stop Members making notebooks, and logs each rule that changed', async () => {
    const { library, org, changes } = await acmeWithPeople();
    expect(() => library.setRules(PRIYA.id, org.id, { makeNotebooks: false })).toThrow('Only Owners and Admins of Acme can change that.');
    const after = library.setRules(SANA.id, org.id, { makeNotebooks: false, newNotebooks: 'none' });
    expect(after.rules).toEqual({ makeNotebooks: false, invite: false, newNotebooks: 'none' });
    expect(changes).toContainEqual({ type: 'org', id: org.id });
    expect(library.orgsOf(PRIYA.id)[0]!.rules).toEqual(after.rules);
    await expect(library.create({ title: 'Plan', by: 'Priya Shah', person: PRIYA.id, space: { kind: 'org', id: org.id } })).rejects.toThrow('Only Owners and Admins make notebooks in Acme.');
    expect(library.auditLog(OWNER, org.id).entries.slice(0, 2).map((entry) => [entry.what, entry.rule, entry.was, entry.now])).toEqual([
      ['org rules', 'newNotebooks', 'edit', 'none'],
      ['org rules', 'makeNotebooks', 'on', 'off'],
    ]);
    // Asking for what is already so changes nothing and logs nothing.
    library.setRules(OWNER, org.id, { makeNotebooks: false });
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ rule: 'newNotebooks' });
  });

  it('lets Members invite when the rules say so: by username, as Members, seeing and cancelling their own invites alone', async () => {
    const { library, org } = await acmeWithPeople();
    const neel = { id: '9004', login: 'neel', name: 'Neel' };
    expect(() => library.invitePeople(PRIYA.id, org.id, [neel], 'member')).toThrow('Only Owners and Admins of Acme invite people.');
    library.setRules(OWNER, org.id, { invite: true });
    expect(() => library.invitePeople(PRIYA.id, org.id, [neel], 'admin')).toThrow('Members of Acme invite people as Members.');
    const [mine] = library.invitePeople(PRIYA.id, org.id, [neel], 'member');
    const [ownerss] = library.invitePeople(OWNER, org.id, [{ id: '9005', login: 'tara' }], 'member');
    expect(library.orgPeople(PRIYA.id, org.id).invites!.map((invite) => invite.id)).toEqual([mine!.id]);
    expect(library.orgPeople(RAVI.id, org.id).invites).toEqual([]);
    expect(() => library.cancelInvite(PRIYA.id, org.id, ownerss!.id)).toThrow('Only Owners and Admins of Acme cancel invites someone else sent.');
    expect(() => library.inviteLink(PRIYA.id, org.id)).toThrow('Only Owners and Admins of Acme can change that.');
    library.cancelInvite(PRIYA.id, org.id, mine!.id);
    expect(library.orgPeople(OWNER, org.id).invites!.filter((invite) => invite.kind === 'person').map((invite) => invite.id)).toEqual([ownerss!.id]);
  });
});

describe('moves, roles and leaving change levels at once', () => {
  it('closes the pages of those who can’t see a notebook after it moves out, the gap since 0.9.1', async () => {
    const { library, roadmap, levels, changes } = await acmeWithPeople();
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'review');
    levels.length = 0;
    changes.length = 0;
    const moved = await library.move(OWNER, roadmap.id, { kind: 'person', id: OWNER });
    expect(moved).toMatchObject({ address: 'roadmap', access: { level: 'full', people: 0 } });
    expect(moved).not.toHaveProperty('members');
    expect(levels.map(({ person, level }) => [person, level])).toEqual([
      [PRIYA.id, undefined],
      [RAVI.id, undefined],
      [SANA.id, undefined],
    ]);
    expect(levels[0]!.reason).toBe('Roadmap moved to The Octocat’s notebooks, so you can’t open it any more.');
    expect(changes).toEqual([{ type: 'card', card: expect.objectContaining({ id: roadmap.id }), lost: [PRIYA.id, RAVI.id, SANA.id] }]);
  });

  it('moves a Member’s own notebook in with Full access for them and the organization’s rules for everyone else, keeping nobody’s old level', async () => {
    const { library, org, levels } = await acmeWithPeople();
    const diary = await library.create({ title: 'Diary', by: 'Priya Shah', person: PRIYA.id });
    library.setRules(OWNER, org.id, { newNotebooks: 'view' });
    const moved = await library.move(PRIYA.id, diary.id, { kind: 'org', id: org.id });
    expect(moved).toMatchObject({ address: 'acme/diary', members: 'view', maker: PRIYA.id, access: { level: 'full', people: 1 } });
    expect(levelOf(library, RAVI.id, diary.id)).toBe('view');
    expect(levels).toContainEqual({ room: diary.id, person: RAVI.id, level: 'view', reason: expect.any(String) });
    // Out of Acme it would leave everyone else's reach, so moving it out is for Acme's Owners and
    // Admins (since 0.10.2): Priya, with Full access, is refused; Sana, an Admin, takes it to her own.
    await expect(library.move(PRIYA.id, diary.id, { kind: 'person', id: PRIYA.id })).rejects.toThrow('Only Owners and Admins of Acme move its notebooks out of it.');
    await library.move(SANA.id, diary.id, { kind: 'person', id: SANA.id });
    expect(library.accessList(SANA.id, diary.id).people).toEqual([{ id: SANA.id, name: 'Sana Iyer', login: 'sana', level: 'full' }]);
    expect(levelOf(library, PRIYA.id, diary.id)).toBeUndefined();
    expect(levelOf(library, RAVI.id, diary.id)).toBeUndefined();
  });

  it('follows a role change in every notebook of the organization', async () => {
    const { library, org, roadmap, levels, changes } = await acmeWithPeople();
    await library.setMembers(OWNER, roadmap.id, 'none');
    levels.length = 0;
    changes.length = 0;
    await library.setRole(OWNER, org.id, SANA.id, 'member');
    expect(levels).toEqual([{ room: roadmap.id, person: SANA.id, level: undefined, reason: 'Your role in Acme changed, so you can’t open this notebook any more.' }]);
    // Her Home hears every organization and card again, at her new levels.
    expect(library.messagesFor(SANA.id, changes[0]!).map((message) => message.type)).toEqual(['orgs', 'cards']);
    await library.setRole(OWNER, org.id, SANA.id, 'admin');
    expect(levels.at(-1)).toMatchObject({ person: SANA.id, level: 'full' });
  });

  it('takes someone’s own levels away when they leave, so being invited again starts afresh', async () => {
    const { library, org, roadmap } = await acmeWithPeople();
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'full');
    await library.leave(PRIYA.id, org.id);
    const link = library.inviteLink(OWNER, org.id);
    library.join(PRIYA.id, link.id, link.version);
    expect(levelOf(library, PRIYA.id, roadmap.id)).toBe('edit');
    expect(library.cardsFor(OWNER).find((card) => card.id === roadmap.id)!.access).toEqual({ level: 'full', people: 0 });
  });
});

describe('an AI never does more than its person', () => {
  it('only reads where its person can only view, and the route says why; elsewhere keeps its own mode', async () => {
    const { library, roadmap, org } = await acmeWithPeople();
    const priyasClaude = { person: PRIYA.id, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };
    expect(library.route('acme/roadmap', false, priyasClaude)).toMatchObject({ mode: 'edit' });
    expect(library.route('acme/roadmap', false, priyasClaude)).not.toHaveProperty('limits');
    await library.setMembers(OWNER, roadmap.id, 'view');
    // What limits it, which the door and the room put in words (since 0.11.0; before, a sentence).
    expect(library.route('acme/roadmap', false, priyasClaude)).toMatchObject({ mode: 'read', limits: ['person'], org: 'Acme' });
    // Its own Read only needs no reason from its person.
    library.setRights(PRIYA.id, library.access(priyasClaude).actor.connection, { mode: 'read' });
    expect(library.route('acme/roadmap', false, priyasClaude)).not.toHaveProperty('limits');
    // Its person's own notebooks are theirs in full.
    await library.create({ title: 'Diary', by: 'Priya Shah', person: PRIYA.id });
    library.setRights(PRIYA.id, library.access(priyasClaude).actor.connection, { mode: 'edit' });
    expect(library.route('diary', false, priyasClaude)).toMatchObject({ mode: 'edit' });
    expect(org.id).toBeTruthy();
  });
});

describe('an AI through the door, at its person’s level', () => {
  it('reads where its person can only view, is told why when it tries to write, and writes once they can edit', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', acme)).json();
    const roadmap = await (await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    const library = c.notebooks.library;
    library.keepPerson(PRIYA);
    const link = library.inviteLink(OWNER, org.id);
    library.join(PRIYA.id, link.id, link.version);
    await library.setMembers(OWNER, roadmap.id, 'view');
    const claude = { person: PRIYA.id, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };
    const map = await callTool(c.env, claude, 'map', { notebook: 'acme/roadmap' });
    expect(map).toMatch(/you: Claude via claude\.ai for Priya Shah · visit v\w{4} · read only, since Priya Shah can only view acme\/roadmap/);
    await expect(callTool(c.env, claude, 'patch', { notebook: 'acme/roadmap', path: 'about', ops: [{ op: 'insert', after: null, type: 'p', text: 'Hi' }] })).rejects.toThrow(
      'Priya Shah can only view acme/roadmap, so Claude via claude.ai may only read it, and can’t use patch. Someone with Full access to it can change that, in its Share.',
    );
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'edit');
    expect(await callTool(c.env, claude, 'patch', { notebook: 'acme/roadmap', path: 'about', ops: [{ op: 'insert', after: null, type: 'p', text: 'Hi' }] })).toMatch(/^✓/);
  });
});

describe('the library’s storage 4 (0.10.0)', () => {
  it('opens a library 0.9.2 kept, giving Members of every notebook from before what they had, and 0.9.2 then refuses it', async () => {
    // 0.10.2 and 0.11.0 raised it again, to 5 and 6 (guests.test.ts and ai-rules.test.ts in this folder); this move still runs on the way.
    expect(LIBRARY_STORAGE).toBe(7);
    const sql = nodeSql();
    const make = () => new Library(sql, { rooms: { create: async () => 'made', adopt: async () => '' } });
    const before = make();
    before.keepSettings(SETTINGS);
    const org = before.makeOrg(OWNER, acme);
    before.keepPerson(PRIYA);
    const link = before.inviteLink(OWNER, org.id);
    before.join(PRIYA.id, link.id, link.version);
    await before.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    // As 0.9.2 left it: storage 3, cards without what Members get, no rules and no grants.
    const card = JSON.parse(String(sql.exec("SELECT card FROM cards WHERE id = 'acme-roadmap'").toArray()[0]!.card)) as NotebookCard;
    delete card.members;
    delete card.maker;
    sql.exec("UPDATE cards SET card = ? WHERE id = 'acme-roadmap'", JSON.stringify(card));
    sql.exec('DROP TABLE grants');
    sql.exec("UPDATE settings SET value = '3' WHERE key = 'storage'");
    const library = make();
    library.keepSettings(SETTINGS);
    expect(sql.exec("SELECT value FROM settings WHERE key = 'storage'").toArray()[0]?.value).toBe('7');
    expect(levelOf(library, PRIYA.id, 'acme-roadmap')).toBe('edit');
    expect(library.orgsOf(PRIYA.id)[0]!.rules).toEqual({ makeNotebooks: true, invite: false, newNotebooks: 'edit' });
    // 0.9.2 reads up to 3, so it changes nothing in this library.
    expect(() => claimStorage(sql, 'settings', 3, 'Quillipi’s library')).toThrow('Quillipi’s library was saved by a newer Quillipi (storage version 7; this one reads up to 3).');
  });
});

describe('a room at each level (0.10.0)', () => {
  const KARAN = { id: '583231', login: 'OctoCat', name: 'Karan', email: '583231+OctoCat@users.noreply.github.com' };
  const PRIYA_PERSON = { id: PRIYA.id, login: 'priya', name: 'Priya Shah', email: '9001+priya@users.noreply.github.com' };

  /** A room's Durable Object in Node, with hibernating sockets that keep their attachments. */
  /** A room as Cloudflare runs it, whose library says `levelNow` when a connection that just opened asks again. */
  function roomObject(levelNow: (...asked: unknown[]) => LevelNow = () => ({ level: 'edit' })) {
    const sql = nodeSql();
    const sockets: { tags: string[]; attachment: unknown; sent: string[]; closed?: [number, string] }[] = [];
    const socketOf = (entry: (typeof sockets)[number]) => ({
      deserializeAttachment: () => entry.attachment,
      serializeAttachment: (value: unknown) => void (entry.attachment = value),
      send: (text: string) => void entry.sent.push(text),
      close: (code: number, reason: string) => void (entry.closed = [code, reason]),
    });
    const handles = new Map<unknown, (typeof sockets)[number]>();
    const ctx = {
      storage: {
        sql: { exec: (query: string, ...bindings: never[]) => sql.exec(query, ...bindings) },
        transactionSync: (body: () => unknown) => sql.transaction(body),
        getAlarm: async () => null,
        setAlarm: async () => {},
        kv: (() => {
          const kept = new Map<string, unknown>();
          return { get: (key: string) => kept.get(key), put: (key: string, value: unknown) => void kept.set(key, value), delete: (key: string) => kept.delete(key) };
        })(),
      },
      waitUntil: () => {},
      acceptWebSocket: (socket: unknown, tags: string[]) => {
        const entry = { tags, attachment: null, sent: [] as string[] };
        sockets.push(entry);
        handles.set(socket, entry);
      },
      getWebSockets: (tag?: string) => sockets.filter((entry) => !tag || entry.tags.includes(tag)).map(socketOf),
      getTags: () => ['gym'],
    };
    const library = { idFromName: (name: string) => name, get: () => ({ settings: async () => ({}), instructions: async () => '', update: async () => {}, here: async () => {}, levelNow: async (...asked: unknown[]) => levelNow(...asked) }) };
    const env = { LIBRARY: library, OWNER_NAME: 'Karan', OWNER_EMAIL: KARAN.email, GITHUB_USER_ID: KARAN.id, GITHUB_USER_LOGIN: KARAN.login };
    vi.stubGlobal('WebSocketPair', function WebSocketPair() {
      // The room's own side, as acceptWebSocket kept it.
      const entry = () => handles.get(pair)!;
      const pair = {
        serializeAttachment: (value: unknown) => void (entry().attachment = value),
        deserializeAttachment: () => entry().attachment,
        send: (text: string) => void entry().sent.push(text),
        close: (code: number, reason: string) => void (entry().closed = [code, reason]),
      };
      return { 0: {}, 1: pair };
    });
    return { object: new NotebookObject(ctx as never, env as never), sockets };
  }

  const call = (path: string, init: RequestInit = {}) => new Request(`https://quillipi.example.workers.dev/api/n/gym/${path}`, init);
  const sections = () => call('sections', { method: 'POST', body: JSON.stringify({ title: 'Plan' }), headers: { 'content-type': 'application/json' } });

  it('does nothing above the level the Worker says, and reads it as Can view when it says none', async () => {
    const { object } = roomObject();
    const denied = await object.fetch(withPerson(sections(), { person: PRIYA_PERSON, issued: Date.now() }, 'view'));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: 'You can view this notebook only, so you can’t change it.', denied: true });
    const unsaid = new Request(sections(), { headers: { ...Object.fromEntries(withPerson(sections(), { person: PRIYA_PERSON, issued: Date.now() }).headers), [LEVEL_HEADER]: 'everything' } });
    expect((await object.fetch(unsaid)).status).toBe(403);
    expect((await object.fetch(withPerson(sections(), { person: PRIYA_PERSON, issued: Date.now() }, 'edit'))).status).toBe(200);
    expect(((await (await object.fetch(withPerson(call('repo'), { person: PRIYA_PERSON, issued: Date.now() }, 'edit'))).json()) as { level: string }).level).toBe('edit');
  });

  it('keeps each live connection’s level, changes it when the library says, and closes it when the person has none', async () => {
    const { object, sockets } = roomObject();
    await object.fetch(withPerson(call('repo'), { person: KARAN, issued: Date.now() }, 'full'));
    const ws = () => call('ws', { headers: { upgrade: 'websocket' } });
    await object.fetch(withPerson(ws(), { person: PRIYA_PERSON, issued: Date.now() }, 'edit')).catch(() => undefined);
    expect(sockets[0]).toMatchObject({ tags: ['gym', `person:${PRIYA.id}`], attachment: { person: PRIYA_PERSON, level: 'edit' } });
    await object.accessFor(PRIYA.id, 'view', 'unused');
    expect(sockets[0]!.attachment).toMatchObject({ level: 'view' });
    const sent = sockets[0]!.sent.map((text) => JSON.parse(text) as { type: string });
    expect(sent.findLast((message) => message.type === 'repo')).toMatchObject({ type: 'repo', info: { level: 'view', person: { id: PRIYA.id } } });
    // Since 0.12.0 everyone also hears she only views now.
    expect(sent.at(-1)).toMatchObject({ type: 'presence' });
    await object.accessFor(PRIYA.id, undefined, 'Karan changed who can see Gym, so you can’t open it any more.');
    expect(sockets[0]!.closed).toEqual([CLOSE_NO_ACCESS, 'Karan changed who can see Gym, so you can’t open it any more.']);
  });

  it('asks the library again as a connection opens, since what the Worker heard may have changed on the way (0.14.0)', async () => {
    const ws = () => call('ws', { headers: { upgrade: 'websocket' } });
    const opened = async (levelNow: Parameters<typeof roomObject>[0]) => {
      const { object, sockets } = roomObject(levelNow);
      await object.fetch(withPerson(ws(), { person: PRIYA_PERSON, issued: 1234 }, 'edit')).catch(() => undefined);
      await vi.waitFor(() => expect(asked).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      return { object, socket: sockets[0]! };
    };
    const asked: unknown[][] = [];
    const says = (now: LevelNow | Error) => {
      asked.length = 0;
      return (...what: unknown[]) => {
        asked.push(what);
        if (now instanceof Error) throw now;
        return now;
      };
    };
    // Nothing changed: she stays as she was. The library was asked of her, her sign-in and this notebook.
    const { socket: same } = await opened(says({ level: 'edit' }));
    expect(asked).toEqual([[PRIYA.id, 1234, 'gym']]);
    expect(same.attachment).toMatchObject({ level: 'edit' });
    expect(same.closed).toBeUndefined();
    // Lowered while it opened: from now on she only views.
    const { socket: lowered } = await opened(says({ level: 'view' }));
    await vi.waitFor(() => expect(lowered.attachment).toMatchObject({ level: 'view' }));
    expect(lowered.closed).toBeUndefined();
    // Removed, or signed out everywhere, while it opened: it closes, and is nobody's.
    expect((await opened(says({}))).socket).toMatchObject({ closed: [CLOSE_NO_ACCESS, 'You can’t open this notebook any more.'], attachment: null });
    expect((await opened(says({ signedOut: true }))).socket).toMatchObject({ closed: [CLOSE_SIGNED_OUT, 'You signed out everywhere. Sign in again to go on.'], attachment: null });
    // The library can't say: it closes, and her page opens another, rather than go on unchecked.
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await opened(says(new Error('The library is down.')))).socket).toMatchObject({ closed: [1013, 'Quillipi is starting anew. Open the notebook again.'], attachment: null });
    quiet.mockRestore();
  });

  it('takes a connection whose level it can’t read for one that only views (0.14.0)', async () => {
    const { object, sockets } = roomObject();
    await object.fetch(withPerson(call('ws', { headers: { upgrade: 'websocket' } }), { person: PRIYA_PERSON, issued: Date.now() }, 'edit')).catch(() => undefined);
    const save = async () => {
      await object.webSocketMessage(object['ctx'].getWebSockets()[0]!, JSON.stringify({ type: 'save', request: 1, section: 'overview', base: '', blocks: [] }));
      return JSON.parse(sockets[0]!.sent.at(-1)!) as { type: string; denied?: boolean };
    };
    expect(await save()).toMatchObject({ type: 'saved' });
    sockets[0]!.attachment = { ...(sockets[0]!.attachment as object), level: 'everything' };
    expect(await save()).toMatchObject({ type: 'error', denied: true });
  });

  it('hears no more from a page it closed, though the page goes on sending (0.14.0)', async () => {
    const { object, sockets } = roomObject();
    await object.fetch(withPerson(call('ws', { headers: { upgrade: 'websocket' } }), { person: PRIYA_PERSON, issued: Date.now() }, 'edit')).catch(() => undefined);
    const section = async () => (await (await object.fetch(withPerson(call('section?id=overview'), { person: KARAN, issued: Date.now() }, 'full'))).json()) as { version: string; blocks: unknown[] };
    const before = await section();
    const socket = object['ctx'].getWebSockets()[0]!;
    await object.closeFor(PRIYA.id, CLOSE_NO_ACCESS, 'You’re no longer in Acme: an Owner or Admin removed you.');
    const told = sockets[0]!.sent.length;
    await object.webSocketMessage(socket, JSON.stringify({ type: 'save', request: 1, section: 'overview', base: before.version, blocks: [...before.blocks, { id: 'aaaa1111', type: 'p', text: 'Still here.' }] }));
    await object.webSocketMessage(socket, JSON.stringify({ type: 'here', section: 'overview', active: true }));
    expect(await section()).toEqual(before);
    // Nor is she told anything more, or shown to the others.
    await object.runTool('gym', 'Claude', 'patch', { path: 'overview', ops: [{ op: 'insert', after: null, type: 'p', text: 'Without her.' }] });
    expect(sockets[0]!.sent).toHaveLength(told);
  });
});

describe('every call as every role, through the Worker', () => {
  /** Signs someone in with GitHub, as the stand-in GitHub says they are. */
  async function signIn(c: Awaited<ReturnType<typeof cloud>>, account: { id: string; login: string; name: string }): Promise<Browser> {
    c.github.addAccount(account.login, Number(account.id), 'User');
    c.github.signedIn = { id: Number(account.id), login: account.login, name: account.name };
    const browser = new Browser(c);
    const toGitHub = await browser.open(new URL('/signin', ORIGIN), { method: 'POST', body: new URLSearchParams({ next: '/' }) });
    await browser.open(c.github.authorize(new URL(toGitHub.headers.get('location')!)));
    return browser;
  }

  it('answers each person at their level, and someone outside the organization as if the notebook didn’t exist', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', acme)).json();
    const other = await (await post(karan, '/api/orgs', { name: 'Beta', slug: 'beta' })).json();
    const roadmap = await (await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    const library = c.notebooks.library;
    const people = { admin: SANA, member: PRIYA, viewer: RAVI, stranger: { id: '9009', login: 'zed', name: 'Zed' } };
    for (const [role, person] of Object.entries(people)) {
      library.keepPerson(person);
      const link = library.inviteLink(OWNER, role === 'stranger' ? other.id : org.id);
      library.join(person.id, link.id, link.version);
    }
    await library.setRole(OWNER, org.id, SANA.id, 'admin');
    await library.setMembers(OWNER, roadmap.id, 'view');
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'edit');
    const browsers = { owner: karan, admin: await signIn(c, SANA), member: await signIn(c, PRIYA), viewer: await signIn(c, RAVI), stranger: await signIn(c, people.stranger) };
    const at = '/api/o/acme/n/roadmap';
    // Each call, and the answer each person gets: a status for each of owner, admin, member (Can edit), viewer (Can view), stranger.
    const table: [string, string, unknown, number[]][] = [
      ['GET', `${at}/repo`, undefined, [200, 200, 200, 200, 404]],
      ['GET', `${at}/section?id=about`, undefined, [200, 200, 200, 200, 404]],
      ['POST', `${at}/sections`, { title: 'Plan' }, [200, 200, 200, 403, 404]],
      ['POST', `${at}/details`, { about: 'What we build next' }, [200, 200, 403, 403, 404]],
      ['POST', `${at}/instructions`, { text: 'Write simply.' }, [200, 200, 403, 403, 404]],
      ['GET', `/api/notebooks/${roadmap.id}/access`, undefined, [200, 200, 200, 200, 400]],
      ['POST', `/api/notebooks/${roadmap.id}/access`, { members: 'view' }, [200, 200, 400, 400, 400]],
      ['POST', `/api/notebooks/${roadmap.id}/archive`, { archived: false }, [200, 200, 400, 400, 400]],
    ];
    for (const [method, path, body, expected] of table) {
      const statuses: number[] = [];
      for (const browser of Object.values(browsers)) {
        const answer = method === 'GET' ? await browser.open(new URL(path, ORIGIN)) : await post(browser, path, body);
        statuses.push(answer.status);
      }
      expect(statuses, `${method} ${path}`).toEqual(expected);
    }
    // The stranger learns nothing, not even that it exists.
    expect(await (await browsers.stranger.open(new URL(`${at}/repo`, ORIGIN))).json()).toEqual({ error: 'No notebook "acme/roadmap".' });
    expect(await (await browsers.stranger.open(new URL(`/api/notebooks/${roadmap.id}/access`, ORIGIN))).json()).toEqual({ error: `No notebook "${roadmap.id}".` });
    // Each person's level is in the notebook's info, for the app to show what they may use.
    const levels = await Promise.all(Object.values(browsers).slice(0, 4).map(async (browser) => ((await (await browser.open(new URL(`${at}/repo`, ORIGIN))).json()) as { level: string }).level));
    expect(levels).toEqual(['full', 'full', 'edit', 'view']);
  });
});
