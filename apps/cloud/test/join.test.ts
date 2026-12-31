/**
 * People joining an organization (0.9.1, Design: Teams, T2b): invites by GitHub username and by
 * link, the invite page and signing in from it, who may come in, sessions that end at once, roles,
 * removal and leaving, each person's own instructions, default and log, a notebook's old address
 * after a move, and the library's storage 3. Tested on the library, and through the Worker as
 * browsers and AI apps use it.
 */
import { CLOSE_NO_ACCESS, CLOSE_SIGNED_OUT } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callTool } from '../src/door.js';
import { appSettingsUrl } from '../src/github.js';
import { inviteAt, inviteToken } from '../src/invite.js';
import { LIBRARY_STORAGE, Library, type LibraryChange, NEW_NOTEBOOKS_PER_DAY } from '../src/library.js';
import { PER_VISITOR } from '../src/sign-in-limits.js';
import { Browser, ORIGIN, TestApp, cloud, connect, continueToGitHub, owner, post, startConnecting, text } from './apps.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const PRIYA = { id: 9001, login: 'priya', name: 'Priya Shah' };
const RAVI = { id: 9002, login: 'ravi', name: 'Ravi Rao' };
const priya = { id: '9001', login: 'priya', name: 'Priya Shah' };
const ravi = { id: '9002', login: 'ravi', name: 'Ravi Rao' };
const acme = { name: 'Acme', slug: 'acme' };
const DAY = 24 * 60 * 60_000;
const HOUR = 60 * 60_000;
const SHA = 'a'.repeat(64);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function shelf(clock = { now: Date.UTC(2026, 11, 12) }) {
  const sql = nodeSql();
  const closed: { room: string; person: string; code: number; reason: string }[] = [];
  const changes: LibraryChange[] = [];
  const library = new Library(sql, {
    rooms: { create: async () => 'made', adopt: async () => '', close: async (room, person, code, reason) => void closed.push({ room, person, code, reason }) },
    now: () => clock.now,
    // Letters and invites have tests of their own (inbox.test.ts).
    onChange: (change) => change.type !== 'inbox' && change.type !== 'invites' && changes.push(change),
  });
  library.keepSettings(SETTINGS);
  return { library, sql, clock, closed, changes };
}

/** Someone joins with the organization's link, as after signing in from it. */
function joinWithLink(library: Library, org: string, person: { id: string; login: string; name: string }, role?: 'admin') {
  library.keepPerson(person);
  const link = library.inviteLink(OWNER, org);
  library.join(person.id, link.id, link.version);
  if (role) library.setRole(OWNER, org, person.id, role);
}

describe('invites in the library', () => {
  it('invites a GitHub account, which only that account can use, joining as the invite’s role', () => {
    const { library, clock, changes } = shelf();
    const org = library.makeOrg(OWNER, acme);
    library.keepPerson(priya);
    expect(library.standing(priya.id)).toBe('none');
    const [invite] = library.invitePeople(OWNER, org.id, [{ id: priya.id, login: 'priya', name: 'Priya Shah' }], 'member');
    expect(invite).toMatchObject({ kind: 'person', person: priya.id, login: 'priya', role: 'member', by: OWNER, ends: clock.now + 7 * DAY });
    expect(library.standing(priya.id)).toBe('invited');
    expect(library.waiting(priya.id)).toEqual([expect.objectContaining({ org: expect.objectContaining({ name: 'Acme' }), by: 'The Octocat' })]);
    // Nobody else can use it, whoever holds its link.
    expect(() => library.join(ravi.id, invite!.id)).toThrow('This invite is for @priya.');
    changes.length = 0;
    expect(library.join(priya.id, invite!.id)).toMatchObject({ slug: 'acme', role: 'member', members: 2 });
    expect(library.standing(priya.id)).toBe('member');
    expect(library.inviteView(invite!.id)).toBeUndefined();
    expect(changes).toEqual([{ type: 'member', org: org.id, person: priya.id, how: 'joined' }]);
    expect(library.auditLog(OWNER, org.id).entries.map((entry) => entry.what)).toEqual(['joined', 'person invited', 'org made']);
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ who: { kind: 'person', id: priya.id, name: 'Priya Shah' }, how: 'invite', by: 'The Octocat', now: 'member' });
    expect(library.auditLog(OWNER, org.id).entries[1]).toMatchObject({ what: 'person invited', about: { id: priya.id, name: 'Priya Shah', login: 'priya' }, now: 'member' });
    // Her Home hears every organization and card again; the owner's, Acme with two people.
    expect(library.messagesFor(priya.id, changes[0]!).map((message) => message.type)).toEqual(['orgs', 'cards']);
    expect(library.messagesFor(OWNER, changes[0]!)).toEqual([{ type: 'org', org: expect.objectContaining({ id: org.id, members: 2 }) }]);
  });

  it('lets only Owners and Admins invite, refuses someone already in, renews an invite sent again, and keeps to the plan’s 10 places', () => {
    const { library, clock } = shelf();
    const org = library.makeOrg(OWNER, acme);
    joinWithLink(library, org.id, priya);
    expect(() => library.invitePeople(priya.id, org.id, [ravi], 'member')).toThrow('Only Owners and Admins of Acme invite people.');
    expect(() => library.invitePeople(OWNER, org.id, [priya], 'member')).toThrow('@priya is already in Acme.');
    const [first] = library.invitePeople(OWNER, org.id, [ravi], 'member');
    clock.now += DAY;
    const [again] = library.invitePeople(OWNER, org.id, [ravi], 'admin');
    expect(again).toMatchObject({ id: first!.id, role: 'admin', ends: clock.now + 7 * DAY });
    // Two in it and one invited: seven places left.
    const many = Array.from({ length: 8 }, (_, index) => ({ id: String(10_000 + index), login: `person-${index}` }));
    expect(() => library.invitePeople(OWNER, org.id, many, 'member')).toThrow('Acme has room for 10 people during early access, and 3 are in it or invited. Invite at most 7 more, or cancel an invite first.');
    library.invitePeople(OWNER, org.id, many.slice(0, 7), 'member');
    // Full: the link lets nobody more in, and the audit log keeps every invite.
    const link = library.inviteLink(OWNER, org.id);
    expect(() => library.join('20000', link.id, link.version)).toThrow('Acme is full: early access covers 10 people. Ask The Octocat to make room.');
    expect(library.auditLog(OWNER, org.id).entries.filter((entry) => entry.what === 'person invited')).toHaveLength(9);
    // Invites end after 7 days.
    clock.now += 7 * DAY;
    expect(library.inviteView(again!.id)).toBeUndefined();
    expect(library.standing(ravi.id)).toBe('none');
    expect(library.orgPeople(OWNER, org.id).invites!.filter((invite) => invite.kind === 'person')).toEqual([]);
  });

  it('makes one link for Members that anyone can join with until it ends, and Reset stops every copy at once', () => {
    const { library, clock } = shelf();
    const org = library.makeOrg(OWNER, acme);
    const link = library.inviteLink(OWNER, org.id);
    expect(link).toMatchObject({ kind: 'link', role: 'member', version: 1, joined: 0 });
    expect(library.inviteLink(OWNER, org.id)).toEqual(link);
    library.keepPerson(priya);
    library.join(priya.id, link.id, 1);
    expect(library.orgPeople(OWNER, org.id).invites![0]).toMatchObject({ kind: 'link', joined: 1, byName: 'The Octocat' });
    const reset = library.inviteLink(OWNER, org.id, true);
    expect(reset).toMatchObject({ id: link.id, version: 2, joined: 0 });
    expect(() => library.join(ravi.id, link.id, 1)).toThrow('This invite has ended. Ask whoever sent it for a new one.');
    library.join(ravi.id, reset.id, 2);
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'joined', how: 'link', now: 'member' });
    // Ended after 7 days, it lets nobody in, and making it again makes a new one.
    clock.now += 7 * DAY + 1;
    expect(library.inviteView(link.id)).toBeUndefined();
    expect(library.inviteLink(OWNER, org.id)).toMatchObject({ id: link.id, version: 3 });
    expect(library.auditLog(OWNER, org.id).entries.map((entry) => entry.what)).toEqual(['invite link reset', 'joined', 'invite link reset', 'joined', 'invite link made', 'org made']);
    // A link never makes an Admin.
    expect(library.inviteLink(OWNER, org.id).role).toBe('member');
  });

  it('cancels an invite and takes a no, and someone already in stays as they are', () => {
    const { library } = shelf();
    const org = library.makeOrg(OWNER, acme);
    const [invite] = library.invitePeople(OWNER, org.id, [priya, ravi], 'member');
    library.cancelInvite(OWNER, org.id, invite!.id);
    expect(library.standing(priya.id)).toBe('none');
    expect(() => library.cancelInvite(OWNER, org.id, invite!.id)).toThrow('That invite has already ended.');
    const ravis = library.waiting(ravi.id)[0]!.invite;
    library.decline(ravi.id, ravis.id);
    expect(library.waiting(ravi.id)).toEqual([]);
    expect(library.auditLog(OWNER, org.id).entries.map((entry) => entry.what).slice(0, 2)).toEqual(['invite declined', 'invite cancelled']);
    joinWithLink(library, org.id, priya, 'admin');
    const link = library.inviteLink(OWNER, org.id);
    expect(library.join(priya.id, link.id, link.version)).toMatchObject({ role: 'admin' });
  });
});

describe('roles, removal and leaving', () => {
  it('lets Owners and Admins change roles, only Owners change who the Owners are, and keeps the last Owner', async () => {
    const { library, changes } = shelf();
    const org = library.makeOrg(OWNER, acme);
    joinWithLink(library, org.id, priya);
    joinWithLink(library, org.id, ravi, 'admin');
    await expect(library.setRole(priya.id, org.id, ravi.id, 'member')).rejects.toThrow('Only Owners and Admins of Acme can change that.');
    changes.length = 0;
    expect(await library.setRole(ravi.id, org.id, priya.id, 'admin')).toMatchObject({ role: 'admin' });
    expect(changes).toEqual([{ type: 'member', org: org.id, person: priya.id, how: 'role' }]);
    await expect(library.setRole(ravi.id, org.id, priya.id, 'owner')).rejects.toThrow('Only an Owner of Acme can change who its Owners are.');
    await expect(library.setRole(ravi.id, org.id, OWNER, 'admin')).rejects.toThrow('Only an Owner of Acme can change who its Owners are.');
    await expect(library.setRole(OWNER, org.id, OWNER, 'admin')).rejects.toThrow('You are Acme’s only Owner. Make someone else an Owner first.');
    // A Guest sees only what is shared with them by name (since 0.10.2): Priya has nothing of her own yet.
    await expect(library.setRole(OWNER, org.id, priya.id, 'guest')).rejects.toThrow('Priya Shah has no notebook in Acme shared with them by name, so as a Guest they’d see nothing.');
    await expect(library.setRole(OWNER, org.id, priya.id, 'visitor' as never)).rejects.toThrow('Choose Owner, Admin, Member or Guest.');
    await library.setRole(OWNER, org.id, priya.id, 'owner');
    expect(await library.setRole(OWNER, org.id, OWNER, 'admin')).toMatchObject({ role: 'admin' });
    expect(library.auditLog(priya.id, org.id).entries[0]).toMatchObject({ what: 'role changed', about: { id: OWNER, name: 'The Octocat' }, was: 'owner', now: 'admin' });
  });

  it('removes someone and lets people leave: at once for their AIs and open pages, telling their AIs why', async () => {
    const { library, closed, changes } = shelf();
    const org = library.makeOrg(OWNER, acme);
    const beta = library.makeOrg(OWNER, { name: 'Beta', slug: 'beta' });
    await library.create({ title: 'Roadmap', by: 'The Octocat', space: { kind: 'org', id: org.id } });
    await library.create({ title: 'Plan', by: 'The Octocat', space: { kind: 'org', id: beta.id } });
    joinWithLink(library, org.id, priya);
    joinWithLink(library, beta.id, priya);
    await library.create({ title: 'Diary', by: 'Priya Shah', person: priya.id });
    const priyasClaude = { person: priya.id, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };
    expect(library.route('acme/roadmap', false, priyasClaude)).toMatchObject({ id: 'acme-roadmap' });
    await expect(library.removePerson(priya.id, org.id, OWNER)).rejects.toThrow('Only Owners and Admins of Acme can change that.');
    await expect(library.removePerson(OWNER, org.id, OWNER)).rejects.toThrow('To leave Acme, use Leave.');
    changes.length = 0;
    await library.removePerson(OWNER, org.id, priya.id);
    // Her pages in Acme's notebooks close, saying why; still in Beta, the rest of hers stays open.
    expect(closed).toEqual([{ room: 'acme-roadmap', person: priya.id, code: CLOSE_NO_ACCESS, reason: 'You’re no longer in Acme: an Owner or Admin removed you.' }]);
    expect(changes).toEqual([{ type: 'member', org: org.id, person: priya.id, how: 'removed' }]);
    expect(library.messagesFor(priya.id, changes[0]!)).toEqual([{ type: 'org-removed', id: org.id }]);
    // The link she joined with ends with her (since 0.14.0): she may have kept it.
    const [link, removed] = library.auditLog(OWNER, org.id).entries;
    expect(removed).toMatchObject({ what: 'removed', about: { id: priya.id, name: 'Priya Shah' }, was: 'member' });
    expect(link).toMatchObject({ what: 'invite cancelled', name: 'Acme' });
    expect(link).not.toHaveProperty('about');
    // Her AI is told why Acme's notebooks are out of reach, and the app the same.
    expect(() => library.route('acme/roadmap', false, priyasClaude)).toThrow('Priya Shah was removed from Acme, so its notebooks are out of reach. The notebooks here are: beta/plan, diary.');
    expect(library.session(priya.id, 0, 'acme/roadmap')).toMatchObject({ standing: 'member', gone: { org: 'Acme', how: 'removed' } });
    expect(library.session(priya.id, 0, 'acme/roadmap')).not.toHaveProperty('opened');
    // Leaving her last organization, she can't come in at all: every page of hers closes, Home too.
    closed.length = 0;
    changes.length = 0;
    await library.leave(priya.id, beta.id);
    expect(library.standing(priya.id)).toBe('none');
    expect(closed.map(({ room, code, reason }) => `${room} ${code} ${reason}`)).toEqual([`beta-plan ${CLOSE_NO_ACCESS} You left Beta.`, `priya-diary ${CLOSE_NO_ACCESS} You left Beta, your last organization here.`]);
    expect(changes).toContainEqual({ type: 'closed', person: priya.id, code: CLOSE_NO_ACCESS, reason: 'You left Beta, your last organization here.' });
    expect(() => library.route('diary', false, priyasClaude)).toThrow('Priya Shah isn’t in this Quillipi any more, so Claude via claude.ai can’t use its notebooks.');
    // The last Owner stays; an Admin can't remove an Owner.
    await expect(library.leave(OWNER, org.id)).rejects.toThrow('You are Acme’s only Owner. Make someone else an Owner first, or delete Acme in its Settings.');
    joinWithLink(library, org.id, ravi, 'admin');
    await expect(library.removePerson(ravi.id, org.id, OWNER)).rejects.toThrow('Only an Owner can remove an Owner of Acme.');
    // Back with an invite of her own, nothing is held against her.
    const [invite] = library.invitePeople(OWNER, org.id, [priya], 'member');
    library.join(priya.id, invite!.id);
    expect(library.route('acme/roadmap', false, priyasClaude)).toMatchObject({ id: 'acme-roadmap' });
  });
});

describe('who may come in, and their sessions', () => {
  it('lets in the owner, people in an organization and those an invite waits for, and asks nobody before the owner is known', () => {
    const { library } = shelf();
    expect(library.standing(OWNER)).toBe('owner');
    expect(library.standing(priya.id)).toBe('none');
    expect(library.alone()).toBe(true);
    const org = library.makeOrg(OWNER, acme);
    library.invitePeople(OWNER, org.id, [priya], 'member');
    expect(library.standing(priya.id)).toBe('invited');
    expect(library.alone()).toBe(false);
    const fresh = new Library(nodeSql(), { rooms: { create: async () => 'made', adopt: async () => '' } });
    expect(fresh.standing('1234')).toBe('owner');
  });

  it('ends every session from before Sign out everywhere, closes their pages, and marks them active at most hourly', async () => {
    const { library, sql, clock, closed, changes } = shelf();
    const org = library.makeOrg(OWNER, acme);
    await library.create({ title: 'Roadmap', by: 'The Octocat', space: { kind: 'org', id: org.id } });
    joinWithLink(library, org.id, priya);
    const issued = clock.now;
    const active = () => sql.exec('SELECT active FROM people WHERE id = ?', priya.id).toArray()[0]?.active;
    expect(library.session(priya.id, issued)).toEqual({ standing: 'member', ended: false, person: { id: priya.id, login: 'priya', name: 'Priya Shah', email: '9001+priya@users.noreply.github.com' } });
    expect(active()).toBe(clock.now);
    clock.now += 1000;
    library.session(priya.id, issued);
    expect(active()).toBe(clock.now - 1000);
    clock.now += 2 * HOUR;
    library.session(priya.id, issued, 'acme/roadmap');
    expect(active()).toBe(clock.now);
    expect(library.session(priya.id, issued, 'acme/roadmap').opened).toEqual({ room: 'acme-roadmap', person: expect.objectContaining({ id: priya.id }), address: 'acme/roadmap', level: 'edit' });
    await library.signOutEverywhere(priya.id);
    expect(library.session(priya.id, issued)).toMatchObject({ ended: true });
    expect(library.session(priya.id, clock.now + 1)).toMatchObject({ ended: false });
    expect(closed).toEqual([{ room: 'acme-roadmap', person: priya.id, code: CLOSE_SIGNED_OUT, reason: 'You signed out everywhere. Sign in again to go on.' }]);
    expect(changes).toContainEqual({ type: 'closed', person: priya.id, code: CLOSE_SIGNED_OUT, reason: 'You signed out everywhere. Sign in again to go on.' });
    await expect(library.signOutEverywhere('4242')).rejects.toThrow('Quillipi doesn’t know you yet.');
  });

  it('keeps a person as GitHub names them, the owner’s name staying the one Quillipi’s settings give', () => {
    const { library } = shelf();
    expect(library.keepPerson({ id: '9001', login: 'priya' })).toEqual({ id: '9001', login: 'priya', name: 'priya', email: '9001+priya@users.noreply.github.com' });
    expect(library.keepPerson({ id: '9001', login: 'priya-s', name: '  Priya\nShah ' })).toEqual({ id: '9001', login: 'priya-s', name: 'Priya Shah', email: '9001+priya-s@users.noreply.github.com' });
    expect(library.keepPerson({ id: OWNER, login: 'OctoCat2', name: 'Someone' })).toMatchObject({ name: 'The Octocat', login: 'OctoCat2' });
    expect(() => library.keepPerson({ id: 'x', login: 'x' })).toThrow('number');
    // No AI takes the name of someone its person can see; who else is here isn't told (since 0.14.0).
    expect(library.peopleNames(OWNER)).toEqual(['The Octocat', 'OctoCat2']);
    joinWithLink(library, library.makeOrg(OWNER, acme).id, { id: '9001', login: 'priya-s', name: 'Priya Shah' });
    expect(library.peopleNames(OWNER)).toEqual(['The Octocat', 'OctoCat2', 'Priya Shah', 'priya-s']);
  });
});

describe('each person’s own', () => {
  it('keeps each person’s AI instructions, default notebook, AIs’ log and new notebooks a day apart', async () => {
    const { library } = shelf();
    const org = library.makeOrg(OWNER, acme);
    await library.create({ title: 'Roadmap', by: 'The Octocat', space: { kind: 'org', id: org.id } });
    await library.create({ title: 'Diary', by: 'The Octocat' });
    joinWithLink(library, org.id, priya);
    library.setInstructions('Write completely and correctly.', OWNER);
    library.setInstructions('Keep it brief.', priya.id);
    const karansClaude = { person: OWNER, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };
    const priyasClaude = { person: priya.id, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };
    // Each person's go to their own AIs alone, in every notebook.
    expect(library.route('acme/roadmap', false, karansClaude).shared.person?.text).toBe('Write completely and correctly.');
    expect(library.route('acme/roadmap', false, priyasClaude).shared.person?.text).toBe('Keep it brief.');
    expect(library.instructionHistory(priya.id).map((version) => version.text)).toEqual(['Keep it brief.']);
    library.setDefault('diary', OWNER);
    library.setDefault('acme-roadmap', priya.id);
    expect(library.directory(undefined, OWNER).default).toBe('diary');
    expect(library.directory(undefined, priya.id).default).toBe('acme-roadmap');
    expect(() => library.setDefault('diary', priya.id)).toThrow('No notebook "diary".');
    library.makeKey(priya.id, 'n8n', 'edit', SHA);
    expect(library.rights(20, priya.id).map((change) => change.what)).toEqual(['key made']);
    expect(library.rights(20, OWNER)).toEqual([]);
    expect(library.inbox(OWNER).letters.filter((letter) => letter.what === 'key made')).toEqual([]);
    // Notebooks a day count per person.
    for (let n = 0; n < NEW_NOTEBOOKS_PER_DAY; n++) await library.create({ title: `Idea ${n}`, by: 'Priya Shah', person: priya.id });
    await expect(library.create({ title: 'One more', by: 'Priya Shah', person: priya.id })).rejects.toThrow(`Quillipi makes at most ${NEW_NOTEBOOKS_PER_DAY} notebooks a day for each person and their AIs`);
    await expect(library.create({ title: 'Mine', by: 'The Octocat' })).resolves.toMatchObject({ id: 'mine' });
  });

  it('makes only the owner make organizations, so who comes in is theirs to decide', () => {
    const { library } = shelf();
    const org = library.makeOrg(OWNER, acme);
    joinWithLink(library, org.id, priya);
    expect(() => library.makeOrg(priya.id, { name: 'Beta', slug: 'beta' })).toThrow('Only The Octocat makes organizations here. Ask to be invited to one.');
  });

  it('writes to Owners and Admins who joined and left, not of themselves', async () => {
    const { library, clock } = shelf();
    const org = library.makeOrg(OWNER, acme);
    clock.now += 1000;
    joinWithLink(library, org.id, priya);
    clock.now += 1000;
    joinWithLink(library, org.id, ravi);
    await library.leave(ravi.id, org.id);
    expect(library.inbox(OWNER).letters.map(({ what, by, org: where }) => `${by?.name}: ${what}, ${where?.name}`)).toEqual(['Ravi Rao: person left, Acme', 'Ravi Rao: person joined, Acme', 'Priya Shah: person joined, Acme']);
    expect(library.inbox(priya.id).letters).toEqual([]);
  });
});

describe('a notebook’s old address (T2a’s live check)', () => {
  it('reaches it for 90 days after it moves, saying its new one, until another notebook takes the address', async () => {
    const { library, clock } = shelf();
    const org = library.makeOrg(OWNER, acme);
    await library.create({ title: 'Test', by: 'The Octocat' });
    library.move(OWNER, 'test', { kind: 'org', id: org.id });
    library.move(OWNER, 'test', { kind: 'person', id: OWNER });
    expect(library.openFor(OWNER, 'acme/test')).toMatchObject({ room: 'test', address: 'test' });
    expect(library.route('acme/test')).toMatchObject({ id: 'test', name: 'test', renamed: 'acme/test' });
    // One made in Acme with that name takes the address from now on.
    await library.create({ title: 'Test', by: 'The Octocat', space: { kind: 'org', id: org.id } });
    expect(library.route('acme/test')).toMatchObject({ id: 'acme-test', name: 'acme/test' });
    expect(library.route('acme/test')).not.toHaveProperty('renamed');
    // A notebook whose room isn't its old name is reached through its old address only for 90 days.
    await library.create({ title: 'Roadmap', by: 'The Octocat', space: { kind: 'org', id: org.id } });
    library.move(OWNER, 'acme-roadmap', { kind: 'person', id: OWNER });
    expect(library.route('acme/roadmap')).toMatchObject({ id: 'acme-roadmap', name: 'roadmap', renamed: 'acme/roadmap' });
    clock.now += 91 * DAY;
    expect(() => library.route('acme/roadmap')).toThrow('No notebook "acme/roadmap".');
  });
});

describe('the library’s storage 3 (0.9.1)', () => {
  it('moves a library from 0.9.0 forward: the owner’s default, last visit, instructions and AIs’ log become theirs by number', () => {
    // 0.10.0, 0.10.2 and 0.11.0 raised it again, to 4, 5 and 6 (access, guests and ai-rules tests in this folder); this move still runs on the way.
    expect(LIBRARY_STORAGE).toBe(7);
    const sql = nodeSql();
    // As 0.9.0 left it, in what this cares about.
    sql.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    sql.exec("INSERT INTO settings (key, value) VALUES ('storage', '2'), ('default', 'plan')");
    sql.exec('CREATE TABLE instructions (version INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, at INTEGER NOT NULL)');
    sql.exec("INSERT INTO instructions (text, at) VALUES ('Write completely.', 1)");
    sql.exec('CREATE TABLE visits (person TEXT PRIMARY KEY, at INTEGER NOT NULL)');
    sql.exec("INSERT INTO visits (person, at) VALUES ('OctoCat', 1234)");
    sql.exec('CREATE TABLE rights (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, entry TEXT NOT NULL)');
    sql.exec('INSERT INTO rights (at, entry) VALUES (5, ?)', JSON.stringify({ at: 5, connection: 'c1', ai: 'Claude', what: 'connected' }));
    const library = new Library(sql, { rooms: { create: async () => 'made', adopt: async () => '' } });
    library.keepSettings(SETTINGS);
    expect(sql.exec("SELECT value FROM settings WHERE key = 'storage'").toArray()[0]?.value).toBe('7');
    expect(library.instructions(OWNER)).toBe('Write completely.');
    expect(library.rights(20, OWNER).map((change) => change.ai)).toEqual(['Claude']);
    expect(sql.exec("SELECT value FROM settings WHERE key = 'default'").toArray()).toEqual([]);
    expect(sql.exec('SELECT person, room FROM defaults').toArray()).toEqual([{ person: OWNER, room: 'plan' }]);
    expect(library.visit(OWNER)).toBe(1234);
    expect(sql.exec("SELECT person FROM visits WHERE person = 'OctoCat'").toArray()).toEqual([]);
    // Opening it again changes nothing twice.
    new Library(sql, { rooms: { create: async () => 'made', adopt: async () => '' } }).keepSettings(SETTINGS);
    expect(sql.exec('SELECT COUNT(*) AS n FROM instructions').toArray()[0]?.n).toBe(1);
  });
});

/** Continue with GitHub from a browser, as whoever GitHub has signed in, coming back to `next`. */
async function signIn(c: Awaited<ReturnType<typeof cloud>>, browser: Browser, next: string, login?: string): Promise<Response> {
  const toGitHub = await browser.open(new URL('/signin', ORIGIN), { method: 'POST', body: new URLSearchParams({ next, ...(login ? { login } : {}) }) });
  return browser.open(c.github.authorize(new URL(toGitHub.headers.get('location')!)));
}

const form = (body: string) => ({ method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' }, body });

describe('through the Worker', () => {
  it('invites by username, end to end: the link, the invite page before and after signing in, Join, and Acme’s Home', async () => {
    const c = await cloud({}, { rooms: 'real' });
    c.github.addAccount('priya', PRIYA.id, 'User');
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id });
    expect(await (await post(karan, `/api/orgs/${org.id}/invites`, { usernames: ['nobody-here'], role: 'member' })).json()).toEqual({ error: 'There is no GitHub account @nobody-here. Check the spelling.' });
    expect(await (await post(karan, `/api/orgs/${org.id}/invites`, { usernames: ['not a name'], role: 'member' })).json()).toEqual({ error: '“not a name” isn’t a GitHub username: those have only letters, digits and single hyphens.' });
    const { invites } = await (await post(karan, `/api/orgs/${org.id}/invites`, { usernames: ['@priya', 'Priya'], role: 'member' })).json();
    expect(invites).toEqual([expect.objectContaining({ kind: 'person', for: { id: '9001', login: 'priya' }, role: 'member', by: { id: OWNER, name: 'The Octocat' }, link: expect.stringMatching(/^https:\/\/quillipi\.example\.workers\.dev\/invite\/[a-z2-9]{8}\.[A-Za-z0-9_-]{43}$/) })]);
    const link = new URL(invites[0].link);
    expect(await inviteAt(c.env as never, link.pathname)).toMatchObject({ view: { org: { name: 'Acme' } } });
    expect(await inviteAt(c.env as never, `${link.pathname.slice(0, -2)}AA`)).toBeUndefined();

    // Priya, not signed in: who invited her, to what, as what, for which account, and nothing more.
    c.github.signedIn = PRIYA;
    const browser = new Browser(c);
    let page = await browser.open(link);
    let html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain('<h1>Join Acme</h1>');
    expect(html).toContain('<strong>The Octocat</strong> invited you as a <strong>Member</strong>: you can work in the notebooks open to everyone in Acme, and in those shared with you, and so can your AIs.');
    expect(html).toContain('This invite is for the GitHub account <strong>@priya</strong>.');
    expect(html).toContain('<input type="hidden" name="login" value="priya">');
    expect(html).toContain('Your own notebooks here stay yours: Quillipi shows them to nobody in Acme. Everything here is kept in the Cloudflare and GitHub accounts of The Octocat, who can read it there.');
    expect(html).not.toContain('Roadmap');
    expect(page.headers.get('content-security-policy')).toContain("img-src https://avatars.githubusercontent.com; form-action 'self' https://github.com");
    expect(page.headers.get('strict-transport-security')).toBe('max-age=31536000');

    // Continue with GitHub, which suggests her account, and back to the invite, signed in.
    const toGitHub = await browser.open(new URL('/signin', ORIGIN), { method: 'POST', body: new URLSearchParams({ next: link.pathname, login: 'priya' }) });
    const github = new URL(toGitHub.headers.get('location')!);
    expect(github.searchParams.get('login')).toBe('priya');
    const back = await browser.open(c.github.authorize(github));
    expect(back.status).toBe(303);
    expect(back.headers.get('location')).toBe(link.pathname);
    // Only invited so far: the app sends her to her invite.
    const me = await browser.open(new URL('/api/me', ORIGIN));
    expect(me.status).toBe(403);
    expect(await me.json()).toEqual({ error: 'Join the organization that invited you first.', invite: '/invite' });
    expect((await browser.open(new URL('/invite', ORIGIN))).headers.get('location')).toBe(link.pathname);
    page = await browser.open(link);
    html = await page.text();
    expect(html).toContain('Joining as <strong>@priya</strong>');
    expect(html).toContain('<span class="avatar" aria-hidden="true">P<span style="background-image: url(\'https://avatars.githubusercontent.com/u/9001?s=64&amp;v=4\')"></span></span>');
    expect(html).toContain(`<form method="post" action="${link.pathname}">`);

    // Join, from Quillipi's own page alone.
    expect((await browser.open(link, { ...form('decision=join'), headers: { origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' } })).status).toBe(403);
    const joined = await browser.open(link, form('decision=join'));
    expect(joined.status).toBe(303);
    expect(joined.headers.get('location')).toBe('/o/acme?joined=1');
    const home = await (await browser.open(new URL('/api/home', ORIGIN))).json();
    expect(home.me).toEqual({ login: 'priya', name: 'Priya Shah', github: 'octo-notebooks', id: '9001', owner: false, ownerName: 'The Octocat' });
    expect(home.orgs).toEqual([expect.objectContaining({ slug: 'acme', role: 'member', members: 2 })]);
    expect(home.cards.map((card: { address: string }) => card.address)).toEqual(['acme/roadmap']);
    expect(home).toMatchObject({ aiConnected: true, ais: 0 });
    expect(home).not.toHaveProperty('updates');
    // The invite is used; its link opens nothing more.
    expect((await browser.open(link)).status).toBe(410);
    expect((await (await browser.open(new URL('/api/settings', ORIGIN))).json()).error).toBe('Only the owner of this Quillipi sees its settings.');

    // Karan's People: both of them, and nothing waiting; Priya's People has no invites in it.
    const people = await (await karan.open(new URL(`/api/orgs/${org.id}/people`, ORIGIN))).json();
    expect(people.people.map((person: { name: string; role: string }) => `${person.name} ${person.role}`)).toEqual(['The Octocat owner', 'Priya Shah member']);
    expect(people.invites).toEqual([]);
    expect(await (await browser.open(new URL(`/api/orgs/${org.id}/people`, ORIGIN))).json()).not.toHaveProperty('invites');
    expect(c.notebooks.library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'joined', how: 'invite' });
  });

  it('lets in no stranger, but anyone with the link until it is reset, and answers an invite for someone else', async () => {
    const c = await cloud({}, { rooms: 'real' });
    c.github.addAccount('priya', PRIYA.id, 'User');
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    c.github.signedIn = RAVI;
    const stranger = new Browser(c);
    const refused = await signIn(c, stranger, '/');
    expect(refused.status).toBe(403);
    expect(await refused.text()).toContain('You’re signed in to GitHub as ravi. Only The Octocat and the people invited to one of this Quillipi’s organizations can come in.');
    // With the link, the same account comes back to it, and joins.
    const link = new URL((await (await post(karan, `/api/orgs/${org.id}/link`, {})).json()).link);
    const back = await signIn(c, stranger, link.pathname);
    expect(back.headers.get('location')).toBe(link.pathname);
    expect((await stranger.open(link, form('decision=join'))).headers.get('location')).toBe('/o/acme?joined=1');
    // Reset: the old link opens nothing, and lets nobody new sign in.
    const fresh = new URL((await (await post(karan, `/api/orgs/${org.id}/link`, { reset: true })).json()).link);
    expect(fresh.href).not.toBe(link.href);
    expect((await stranger.open(link)).status).toBe(410);
    c.github.addAccount('sana', 9003, 'User');
    c.github.signedIn = { id: 9003, login: 'sana' };
    expect((await signIn(c, new Browser(c), link.pathname)).status).toBe(403);
    // An invite to another organization for Priya, opened as Ravi, says whose it is.
    const beta = await (await post(karan, '/api/orgs', { name: 'Beta', slug: 'beta' })).json();
    const { invites } = await (await post(karan, `/api/orgs/${beta.id}/invites`, { usernames: ['priya'], role: 'admin' })).json();
    const html = await (await stranger.open(new URL(invites[0].link))).text();
    expect(html).toContain('This invite is for <strong>@priya</strong>, and you’re signed in as <strong>@ravi</strong>.');
    expect(await (await stranger.open(new URL(invites[0].link), form('decision=join'))).text()).toContain('This invite is for @priya.');
    // Opened by someone already in its organization, it has nothing more to do.
    const own = await (await post(karan, `/api/orgs/${org.id}/invites`, { usernames: ['priya'], role: 'member' })).json();
    expect(await (await stranger.open(new URL(own.invites[0].link))).text()).toContain('You joined Acme already');
  });

  it('ends sessions at once: Sign out everywhere, and someone removed from their last organization', async () => {
    // The Worker's clock and the library's move together, as Cloudflare's do.
    const start = Date.UTC(2026, 11, 12, 10);
    vi.useFakeTimers({ now: start, toFake: ['Date'] });
    const c = await cloud({}, { rooms: 'real' });
    const at = (time: number) => {
      vi.setSystemTime(time);
      c.notebooks.clock.now = time;
    };
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const link = new URL((await (await post(karan, `/api/orgs/${org.id}/link`, {})).json()).link);
    c.github.signedIn = PRIYA;
    const phone = new Browser(c);
    await signIn(c, phone, link.pathname);
    await phone.open(link, form('decision=join'));
    const laptop = new Browser(c);
    await signIn(c, laptop, '/');
    expect((await laptop.open(new URL('/api/me', ORIGIN))).status).toBe(200);
    at(start + 60_000);
    const out = await phone.open(new URL('/signout', ORIGIN), form('everywhere=1'));
    expect(out.headers.get('location')).toBe('/signin');
    const ended = await laptop.open(new URL('/api/me', ORIGIN));
    expect(ended.status).toBe(401);
    expect(await ended.json()).toEqual({ error: 'You signed out everywhere. Sign in again.', signIn: '/signin' });
    // Signed in again, then removed from her one organization: let in no more.
    at(start + 120_000);
    await signIn(c, laptop, '/');
    expect((await laptop.open(new URL('/api/home', ORIGIN))).status).toBe(200);
    expect((await post(karan, `/api/orgs/${org.id}/people/9001/remove`, {})).status).toBe(200);
    const gone = await laptop.open(new URL('/api/home', ORIGIN));
    expect(gone.status).toBe(403);
    expect(await gone.json()).toEqual({ error: 'This GitHub account isn’t in this Quillipi any more. Ask The Octocat or an Admin of your organization to invite you again.', gone: true });
    expect(gone.headers.getSetCookie()).toContainEqual(expect.stringMatching(/^__Host-inklog=; .*Max-Age=0/));
  });

  it('says why a notebook is out of reach after leaving, and names a moved notebook’s address now', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const beta = await (await post(karan, '/api/orgs', { name: 'Beta', slug: 'beta' })).json();
    await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id });
    c.notebooks.library.keepPerson(priya);
    for (const each of [org, beta]) {
      const link = c.notebooks.library.inviteLink(OWNER, each.id);
      c.notebooks.library.join(priya.id, link.id, link.version);
    }
    c.github.signedIn = PRIYA;
    const browser = new Browser(c);
    await signIn(c, browser, '/');
    expect((await browser.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN))).status).toBe(200);
    expect((await post(browser, `/api/orgs/${org.id}/leave`, {})).status).toBe(200);
    const left = await browser.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN));
    expect(left.status).toBe(403);
    expect(await left.json()).toEqual({ error: 'You left Acme, so its notebooks are out of reach.', gone: true });
    // Moved out of Acme, the notebook answers its old address, saying its new one.
    await post(karan, '/api/notebooks/acme-roadmap/move', { to: null });
    const moved = await karan.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN));
    expect(moved.status).toBe(200);
    expect(moved.headers.get('quillipi-address')).toBe('roadmap');
    expect((await karan.open(new URL('/api/n/roadmap/repo', ORIGIN))).headers.get('quillipi-address')).toBeNull();
  });

  it('lists the invites waiting, takes Not now, and lets people in an organization, only, make the Worker look people up', async () => {
    const c = await cloud({}, { rooms: 'real' });
    c.github.addAccount('priya', PRIYA.id, 'User');
    c.github.addAccount('ravi', RAVI.id, 'User');
    const karan = await owner(c);
    const acmeOrg = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const betaOrg = await (await post(karan, '/api/orgs', { name: 'Beta', slug: 'beta' })).json();
    await post(karan, `/api/orgs/${acmeOrg.id}/invites`, { usernames: ['priya'], role: 'member' });
    await post(karan, `/api/orgs/${betaOrg.id}/invites`, { usernames: ['priya', 'ravi'], role: 'member' });
    c.github.signedIn = PRIYA;
    const browser = new Browser(c);
    // Signing in at the address, she is sent to her invites: two, each to open.
    const back = await signIn(c, browser, '/');
    expect(back.headers.get('location')).toBe('/invite');
    const list = await (await browser.open(new URL('/invite', ORIGIN))).text();
    expect(list).toContain('Acme <span class="muted">from The Octocat</span>');
    expect(list).toContain('Beta <span class="muted">from The Octocat</span>');
    const token = await inviteToken(c.env as never, c.notebooks.library.waiting(priya.id).find((view) => view.org.name === 'Beta')!.invite);
    expect(await (await browser.open(new URL(`/invite/${token}`, ORIGIN), form('decision=decline'))).text()).toContain('You said no to joining Beta. The Octocat can invite you again.');
    expect(c.notebooks.library.waiting(priya.id).map((view) => view.org.name)).toEqual(['Acme']);
    // A Member can't make Quillipi look people up on GitHub.
    const acmeLink = c.notebooks.library.waiting(priya.id)[0]!;
    c.notebooks.library.join(priya.id, acmeLink.invite.id);
    const asked = c.github.requests.length;
    expect(await (await post(browser, `/api/orgs/${acmeOrg.id}/invites`, { usernames: ['ravi'], role: 'member' })).json()).toEqual({ error: 'Only Owners and Admins of Acme invite people.' });
    expect(c.github.requests.length).toBe(asked);
    expect((await (await browser.open(new URL('/invite', ORIGIN))).text())).toContain('Nothing new waits for @priya here.');
  });
});

describe('sign-in limits for people let in no more', () => {
  it('never limits someone signed in, and counts a removed person’s old session as a stranger’s', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    c.notebooks.library.keepPerson(priya);
    const link = c.notebooks.library.inviteLink(OWNER, org.id);
    c.notebooks.library.join(priya.id, link.id, link.version);
    c.github.signedIn = PRIYA;
    const browser = new Browser(c);
    await signIn(c, browser, '/');
    const authorize = () => browser.open(new URL('/authorize?response_type=code&client_id=nobody', ORIGIN));
    for (let n = 0; n < PER_VISITOR + 5; n++) expect((await authorize()).status).not.toBe(429);
    await c.notebooks.library.removePerson(OWNER, org.id, priya.id);
    const statuses: number[] = [];
    for (let n = 0; n < PER_VISITOR + 1; n++) statuses.push((await authorize()).status);
    expect(statuses.slice(0, PER_VISITOR)).not.toContain(429);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('a private GitHub App (0.9.2)', () => {
  it('stops people outside its organization at GitHub, and tells the owner on People until it is public', async () => {
    const start = Date.UTC(2026, 11, 13, 6);
    vi.useFakeTimers({ now: start, toFake: ['Date'] });
    const c = await cloud({}, { rooms: 'real' });
    c.github.appPublic = false;
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    // The App's owner, as GitHub's `GET /app` names it.
    const settings = `https://github.com/organizations/${c.github.owner}/settings/apps/quillipi-test/advanced`;
    const people = async () => (await karan.open(new URL(`/api/orgs/${org.id}/people`, ORIGIN))).json();
    expect((await people()).githubApp).toEqual({ private: true, settings });
    // As on GitHub since 2025-06-24: someone invited can't sign in to a private App.
    const link = new URL((await (await post(karan, `/api/orgs/${org.id}/link`, {})).json()).link);
    c.github.signedIn = PRIYA;
    await expect(signIn(c, new Browser(c), link.pathname)).rejects.toThrow('GitHub: 404');
    // Asked again at most once a minute while private; once public, the notice goes.
    c.github.appPublic = true;
    const asked = c.github.requests.filter((request) => request.startsWith('GET /apps/')).length;
    expect((await people()).githubApp).toEqual({ private: true, settings });
    expect(c.github.requests.filter((request) => request.startsWith('GET /apps/')).length).toBe(asked);
    vi.setSystemTime(start + 61_000);
    expect(await people()).not.toHaveProperty('githubApp');
    const browser = new Browser(c);
    expect((await signIn(c, browser, link.pathname)).headers.get('location')).toBe(link.pathname);
    // Once public, GitHub is asked again only a day later; members never see the notice.
    await browser.open(link, form('decision=join'));
    expect(await (await browser.open(new URL(`/api/orgs/${org.id}/people`, ORIGIN))).json()).not.toHaveProperty('githubApp');
  });

  it('says nothing when GitHub can’t be asked, and names the App’s settings for an account or an organization', async () => {
    const c = await cloud({}, { rooms: 'real' });
    c.github.use(async (request, next) => (new URL(request.url).pathname.startsWith('/apps/') ? new Response('{"message":"API rate limit exceeded"}', { status: 403 }) : next(request)));
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    expect(await (await karan.open(new URL(`/api/orgs/${org.id}/people`, ORIGIN))).json()).not.toHaveProperty('githubApp');
    expect(appSettingsUrl('https://github.com/', { slug: 'quillipi-kimet', owner: 'Ki-met', organization: false })).toBe('https://github.com/settings/apps/quillipi-kimet/advanced');
    expect(appSettingsUrl('https://github.com', { slug: 'quillipi', owner: 'Qi-notebooks', organization: true })).toBe('https://github.com/organizations/Qi-notebooks/settings/apps/quillipi/advanced');
  });
});

describe('an AI of someone in an organization', () => {
  it('connects as them, credited to them, and is refused for someone only invited or let in no more', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const library = c.notebooks.library;
    const org = library.makeOrg(OWNER, acme);
    await library.create({ title: 'Roadmap', by: 'The Octocat', space: { kind: 'org', id: org.id } });
    library.invitePeople(OWNER, org.id, [priya], 'member');
    c.github.signedIn = PRIYA;
    // Only invited: join first.
    const early = new TestApp();
    const { browser, html } = await startConnecting(c, early);
    expect(html).toContain('GitHub then checks who you are: The Octocat, or someone in one of this Quillipi’s organizations.');
    const { github, back } = await continueToGitHub(c, browser, html);
    expect(github.searchParams.get('login')).toBeNull();
    expect(back.status).toBe(403);
    expect(await back.text()).toContain('An invite waits for priya here. Open https://quillipi.example.workers.dev/invite to join');
    // In Acme, her Claude connects as her.
    library.join(priya.id, library.waiting(priya.id)[0]!.invite.id);
    const claude = await connect(c, new TestApp());
    expect(text(await claude.callTool({ name: 'map', arguments: { notebook: 'acme/roadmap' } }))).toMatch(/^Roadmap · 1 sections/);
    expect(c.notebooks.actors.at(-1)).toMatchObject({ agent: 'Claude via claude.ai', person: { id: priya.id, name: 'Priya Shah' } });
    expect(library.peopleNames(OWNER)).toContain('Priya Shah');
    // Removed from her one organization, her AI is refused at its next call.
    await library.removePerson(OWNER, org.id, priya.id);
    await expect(claude.callTool({ name: 'map', arguments: { notebook: 'acme/roadmap' } })).rejects.toThrow();
    await expect(callTool(c.env, { person: priya.id, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' }, 'map', {})).rejects.toThrow('Priya Shah isn’t in this Quillipi any more, so Claude via claude.ai can’t use its notebooks.');
  });
});
