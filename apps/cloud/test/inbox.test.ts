/**
 * The Inbox (0.13.1, Design: Teams, T6b): the letters the library writes, to whom and to nobody else;
 * that a letter about something its reader can't see any more isn't shown, unless it tells of that
 * loss; new and read; how long letters are kept; and what open pages hear. Tested on the library, on
 * rooms that tell it, and through the Worker as a browser uses it.
 */
import { CLOSE_SIGNED_OUT, INBOX_DAYS, INBOX_MORE, INBOX_NEWEST, type Letter, type LetterText, type LetterWhat, type Person } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROOM_STORAGE, type SqlDatabase } from '../src/durable-store.js';
import { withPerson } from '../src/editor-door.js';
import { Letters } from '../src/inbox.js';
import { LibraryObject } from '../src/library-object.js';
import { LIBRARY_STORAGE, Library, type LibraryChange } from '../src/library.js';
import { Browser, ORIGIN, cloud, owner, post } from './apps.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const PRIYA = { id: '9001', login: 'priya', name: 'Priya Shah' };
const RAVI = { id: '9002', login: 'ravi', name: 'Ravi Rao' };
const SANA = { id: '9003', login: 'sana', name: 'Sana Iyer' };
const LEE = { id: '9004', login: 'lee-m', name: 'Lee Min' };
const CLAUDE = 'https://claude.ai/oauth/claude-code-client-metadata';
const DAY = 24 * 60 * 60_000;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function shelf(sql = nodeSql()) {
  const clock = { now: Date.UTC(2026, 11, 28, 6) };
  const changes: LibraryChange[] = [];
  const library = new Library(sql, {
    rooms: { create: async () => 'made', adopt: async () => '', close: async () => undefined, access: async () => undefined, erase: async () => ({ erased: true, onGitHub: true }) },
    now: () => clock.now,
    onChange: (change) => changes.push(change),
  });
  library.keepSettings(SETTINGS);
  return { library, clock, changes, sql };
}

/** Acme, run by the owner and Ravi (an Admin), with Priya a Member; its Roadmap, which Members edit; and nothing in any Inbox yet. */
async function acmeWithPeople() {
  const all = shelf();
  const { library } = all;
  const org = library.makeOrg(OWNER, { name: 'Acme', slug: 'acme' });
  for (const person of [PRIYA, RAVI]) {
    library.keepPerson(person);
    const link = library.inviteLink(OWNER, org.id);
    library.join(person.id, link.id, link.version);
  }
  await library.setRole(OWNER, org.id, RAVI.id, 'admin');
  const roadmap = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
  all.sql.exec('DELETE FROM inbox');
  await Promise.resolve();
  all.changes.length = 0;
  return { ...all, org, roadmap };
}

function joinAsGuest(library: Library, person: { id: string; login: string; name: string }) {
  library.keepPerson(person);
  return library.join(person.id, library.waiting(person.id)[0]!.invite.id);
}

/** Who has which letters, oldest first, each as "who did it: what (about whom)". */
function mail(library: Library) {
  const say = ({ what, by, about }: Letter) => `${by ? `${by.name}: ` : ''}${what}${about ? ` (${about.name})` : ''}`;
  const all = [['Owner', OWNER], ...[PRIYA, RAVI, SANA, LEE].map(({ name, id }) => [name.split(' ')[0]!, id])] as [string, string][];
  return Object.fromEntries(all.flatMap(([name, id]) => (library.inbox(id).letters.length ? [[name, library.inbox(id).letters.map(say).reverse()]] : [])));
}

/** To whom letters of one kind were written, in that order, whether or not they may read them now. */
function writtenTo(sql: SqlDatabase, what: LetterWhat): string[] {
  const rows = sql.exec('SELECT person, letter FROM inbox ORDER BY id').toArray();
  return rows.flatMap(({ person, letter }) => ((JSON.parse(String(letter)) as LetterText).what === what ? [String(person)] : []));
}

const count = (sql: SqlDatabase, table: 'inbox' | 'org_ais') => Number(sql.exec(`SELECT COUNT(*) AS n FROM ${table}`).toArray()[0]!.n);

describe('who gets a letter', () => {
  it('tells an organization’s Owners and Admins who came and went, but not whoever did it', async () => {
    const { library, org, sql } = await acmeWithPeople();
    library.keepPerson(LEE);
    const [invite] = library.invitePeople(RAVI.id, org.id, [LEE], 'member');
    library.join(LEE.id, invite!.id);
    expect(mail(library)).toEqual({ Owner: ['Lee Min: person joined'], Ravi: ['Lee Min: person joined'] });
    expect(library.inbox(OWNER).letters[0]).toMatchObject({ org: { id: org.id, name: 'Acme', slug: 'acme' }, by: { kind: 'person', id: LEE.id }, role: { now: 'member' } });

    sql.exec('DELETE FROM inbox');
    await library.setRole(OWNER, org.id, LEE.id, 'admin');
    await library.leave(LEE.id, org.id);
    // Not written to Priya, a Member, who would find it if she ran Acme one day.
    expect(writtenTo(sql, 'person left').sort()).toEqual([OWNER, RAVI.id]);
    await library.removePerson(RAVI.id, org.id, PRIYA.id);
    // Priya hears that she was removed, and by whom; Lee, who left, has nothing of Acme's to read any more.
    expect(mail(library)).toEqual({ Owner: ['Lee Min: person left', 'Ravi Rao: person removed (Priya Shah)'], Ravi: ['Lee Min: person left'], Priya: ['Ravi Rao: you were removed'] });
    expect(library.inbox(PRIYA.id).letters[0]!.org).toEqual({ id: org.id, name: 'Acme' });

    sql.exec('DELETE FROM inbox');
    const [again] = library.invitePeople(OWNER, org.id, [PRIYA], 'member');
    library.decline(PRIYA.id, again!.id);
    expect(mail(library)).toEqual({ Owner: ['Priya Shah: invite declined'], Ravi: ['Priya Shah: invite declined'] });
  });

  it('tells someone their new role, and what changed of what they may do in a notebook', async () => {
    const { library, org, roadmap } = await acmeWithPeople();
    await library.setRole(OWNER, org.id, RAVI.id, 'member');
    expect(library.inbox(RAVI.id).letters[0]).toMatchObject({ what: 'role changed', role: { now: 'member', was: 'admin' }, by: { id: OWNER } });

    await library.grant(OWNER, roadmap.id, PRIYA.id, 'review');
    library.readLetters(PRIYA.id);
    // Can edit is what every Member has here anyway, so Can view changes nothing for her.
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'edit');
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'view');
    const levels = library.inbox(PRIYA.id).letters.map(({ what, level }) => [what, level?.was, level?.now]).reverse();
    expect(levels).toEqual([['level changed', 'edit', 'review'], ['level changed', 'review', 'edit']]);

    for (const { id } of [PRIYA, RAVI]) library.readLetters(id);
    await library.setMembers(OWNER, roadmap.id, 'none');
    // Priya's own Can view is what is left to her, and Ravi has nothing.
    expect(library.inbox(PRIYA.id).letters[0]).toMatchObject({ what: 'level changed', level: { was: 'edit', now: 'view' } });
    expect(library.inbox(RAVI.id).letters[0]).toMatchObject({ what: 'notebook unshared', notebook: { id: roadmap.id, title: 'Roadmap' } });
    expect(library.inbox(RAVI.id).letters[0]!.notebook).not.toHaveProperty('address');
    library.readLetters(RAVI.id);
    await library.setMembers(OWNER, roadmap.id, 'edit');
    expect(library.inbox(RAVI.id).letters[0]).toMatchObject({ what: 'notebook shared', level: { now: 'edit' }, notebook: { address: 'acme/roadmap' } });
    expect(library.inbox(OWNER).letters).toEqual([]);
  });

  it('tells a Guest of a notebook shared with them, and of the last one taken back, though they are out of the organization then', async () => {
    const { library, org, roadmap } = await acmeWithPeople();
    const pricing = await library.create({ title: 'Pricing', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    await library.shareWith(OWNER, roadmap.id, SANA, 'view');
    joinAsGuest(library, SANA);
    expect(library.inbox(SANA.id).letters).toEqual([]);
    await library.shareWith(OWNER, pricing.id, SANA, 'edit');
    expect(library.inbox(SANA.id).letters[0]).toMatchObject({ what: 'notebook shared', notebook: { title: 'Pricing', address: 'acme/pricing' }, level: { now: 'edit' } });
    library.readLetters(SANA.id);
    await library.grant(OWNER, pricing.id, SANA.id, null);
    await library.grant(OWNER, roadmap.id, SANA.id, null);
    expect(library.orgsOf(SANA.id)).toEqual([]);
    // What was about Pricing while she had it is gone with it; that it went, and Roadmap too, she may know.
    expect(library.inbox(SANA.id).letters.map(({ what, notebook }) => `${what}: ${notebook!.title}`)).toEqual(['notebook unshared: Roadmap', 'notebook unshared: Pricing']);
  });

  it('tells everyone who could see a notebook or an organization that it was deleted, and that it came back', async () => {
    const { library, org, roadmap, clock } = await acmeWithPeople();
    await library.deleteNotebook(RAVI.id, roadmap.id, 'Roadmap');
    expect(mail(library)).toEqual({ Owner: ['Ravi Rao: notebook deleted'], Priya: ['Ravi Rao: notebook deleted'] });
    expect(library.inbox(PRIYA.id).letters[0]!.until).toBe(clock.now + 30 * DAY);
    // It leads to Recently deleted for someone who may restore it there, while it waits.
    expect(library.inbox(OWNER).letters[0]!.restore).toBe(true);
    expect(library.inbox(PRIYA.id).letters[0]).not.toHaveProperty('restore');
    library.restore(OWNER, roadmap.id);
    expect(library.inbox(OWNER).letters[0]).not.toHaveProperty('restore');
    expect(library.inbox(PRIYA.id).letters[0]).toMatchObject({ what: 'notebook restored', notebook: { address: 'acme/roadmap' } });

    await library.deleteOrg(OWNER, org.id, 'Acme');
    expect(library.inbox(PRIYA.id).letters[0]!.until).toBe(clock.now + 30 * DAY);
    // Of Acme's letters only its end is left to read, until it is back.
    expect(mail(library)).toEqual({ Owner: ['Ravi Rao: notebook deleted'], Ravi: ['The Octocat: org deleted'], Priya: ['The Octocat: org deleted'] });
    library.restore(OWNER, `org:${org.id}`);
    expect(mail(library)).toEqual({ Owner: ['Ravi Rao: notebook deleted'], Ravi: ['The Octocat: notebook restored', 'The Octocat: org restored'], Priya: ['The Octocat: notebook restored', 'The Octocat: org restored'] });
  });

  it('leads another Owner of a deleted organization to where it can be restored, and nobody else', async () => {
    const { library, org } = await acmeWithPeople();
    await library.setRole(OWNER, org.id, RAVI.id, 'owner');
    await library.deleteOrg(OWNER, org.id, 'Acme');
    expect(library.inbox(RAVI.id).letters[0]).toMatchObject({ what: 'org deleted', restore: true });
    expect(library.inbox(PRIYA.id).letters[0]).not.toHaveProperty('restore');
  });

  it('tells what changed again before its reader looked once, as it stands now, and not at all when it is back as it was', async () => {
    const { library, org, roadmap } = await acmeWithPeople();
    const letters = () => library.inbox(PRIYA.id).letters.map(({ what, by, level, role }) => [by!.name, what, (level ?? role)!.was, (level ?? role)!.now]);
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'review');
    await library.grant(RAVI.id, roadmap.id, PRIYA.id, 'full');
    expect(letters()).toEqual([['Ravi Rao', 'level changed', 'edit', 'full']]);
    await library.grant(OWNER, roadmap.id, PRIYA.id, null);
    expect(letters()).toEqual([]);

    await library.setMembers(OWNER, roadmap.id, 'none');
    await library.setMembers(OWNER, roadmap.id, 'view');
    expect(letters()).toEqual([['The Octocat', 'level changed', 'edit', 'view']]);
    // One she has read stays, and what comes after it is news again.
    library.readLetters(PRIYA.id);
    await library.setMembers(OWNER, roadmap.id, 'edit');
    expect(letters()).toEqual([['The Octocat', 'level changed', 'view', 'edit'], ['The Octocat', 'level changed', 'edit', 'view']]);

    library.readLetters(PRIYA.id);
    await library.setRole(OWNER, org.id, PRIYA.id, 'admin');
    expect(letters()[0]).toEqual(['The Octocat', 'role changed', 'member', 'admin']);
    await library.setRole(OWNER, org.id, PRIYA.id, 'member');
    expect(library.inbox(PRIYA.id).unread).toBe(0);
  });

  it('tells those who lose a notebook moved out of their organization, and none of those it comes to', async () => {
    const { library, org, roadmap } = await acmeWithPeople();
    const beta = library.makeOrg(OWNER, { name: 'Beta', slug: 'beta' });
    library.keepPerson(LEE);
    const link = library.inviteLink(OWNER, beta.id);
    library.join(LEE.id, link.id, link.version);
    await library.move(OWNER, roadmap.id, { kind: 'org', id: beta.id });
    expect(mail(library)).toEqual({ Owner: ['Lee Min: person joined'], Priya: ['The Octocat: notebook moved out'], Ravi: ['The Octocat: notebook moved out'] });
    expect(library.inbox(PRIYA.id).letters[0]!.org).toMatchObject({ id: org.id, name: 'Acme' });
  });

  it('tells whoever asked how their commit was answered, and whose AI did, but not the one who answered', async () => {
    const { library, roadmap } = await acmeWithPeople();
    library.reviewed(roadmap.id, OWNER, { id: 'r7k2qa', how: 'approved', message: 'Set the Team price\n\nWith why.', by: 'Claude (Priya Shah)', asker: PRIYA.id, agent: 'Claude', number: 13 });
    library.reviewed(roadmap.id, OWNER, { id: 'r7k2qb', how: 'sent-back', message: 'Rewrite the FAQ', by: 'Priya Shah', asker: PRIYA.id, note: 'Use rupees,\nnot dollars.' });
    library.reviewed(roadmap.id, OWNER, { id: 'r7k2qc', how: 'approved', message: 'Mine', by: 'Claude (The Octocat)', asker: OWNER, agent: 'Claude', number: 14 });
    library.reviewed(roadmap.id, OWNER, { id: 'r7k2qd', how: 'approved', message: 'A bot’s', by: 'n8n (Acme)', number: 15 });
    expect(library.inbox(PRIYA.id).letters.map(({ what, commit, notebook }) => ({ what, commit, at: notebook!.address }))).toEqual([
      { what: 'commit sent back', commit: { id: 'r7k2qb', message: 'Rewrite the FAQ', note: 'Use rupees,' }, at: 'acme/roadmap' },
      { what: 'commit approved', commit: { id: 'r7k2qa', message: 'Set the Team price', agent: 'Claude', number: 13 }, at: 'acme/roadmap' },
    ]);
    expect(Object.keys(mail(library))).toEqual(['Priya']);
  });

  it('tells Owners and Admins of an AI the first time it works in their organization, and of a key made for it', async () => {
    const { library, org, sql } = await acmeWithPeople();
    const claude = { person: PRIYA.id, client: CLAUDE, app: 'Claude via claude.ai' };
    library.signedIn(claude, 'web', [CLAUDE]);
    // Hers to know that it connected; Acme's once it comes in.
    expect(mail(library)).toEqual({ Priya: ['Claude via claude.ai: ai connected'] });
    for (let n = 0; n < 3; n++) library.route('acme/roadmap', false, claude);
    expect(mail(library)).toEqual({ Owner: ['Claude via claude.ai: org ai'], Ravi: ['Claude via claude.ai: org ai'], Priya: ['Claude via claude.ai: ai connected'] });
    expect(library.inbox(OWNER).letters[0]).toMatchObject({ by: { kind: 'ai', id: PRIYA.id, of: 'Priya Shah' }, mode: 'edit' });
    // After the library slept, it is still not news.
    const awake = shelf(sql).library;
    awake.route('acme/roadmap', false, claude);
    expect(awake.inbox(OWNER).letters).toHaveLength(1);
    library.makeOrgKey(RAVI.id, org.id, { name: 'n8n', mode: 'review', notebooks: null }, 'a'.repeat(64));
    expect(library.inbox(OWNER).letters[0]).toMatchObject({ what: 'org key made', by: { id: RAVI.id }, about: { kind: 'ai', name: 'n8n' }, mode: 'review' });
    expect(library.inbox(RAVI.id).letters.map(({ what }) => what)).toEqual(['org ai']);
    // What the key's bot does there is no AI coming in, since they heard of the key.
    library.route('acme/roadmap', false, library.keyCaller('a'.repeat(64))!);
    expect(library.inbox(OWNER).letters.map(({ what }) => what)).toEqual(['org key made', 'org ai']);
    // An Admin's own AI is told to the others who run Acme; he has heard that it connected.
    const codex = { person: RAVI.id, client: 'https://codex.example/client.json', app: 'Codex' };
    library.signedIn(codex, 'web', [codex.client]);
    library.route('acme/roadmap', false, codex);
    expect(library.inbox(OWNER).letters[0]).toMatchObject({ what: 'org ai', by: { name: 'Codex', of: 'Ravi Rao' } });
    expect(library.inbox(RAVI.id).letters.map(({ what }) => what)).toEqual(['ai connected', 'org ai']);
  });

  it('tells of an AI that worked only elsewhere until the library slept, and forgets those of an erased organization', async () => {
    const { library, org, clock, sql } = await acmeWithPeople();
    const claude = { person: PRIYA.id, client: CLAUDE, app: 'Claude via claude.ai' };
    await library.create({ title: 'Diary', by: 'Priya Shah', person: PRIYA.id });
    library.signedIn(claude, 'web', [CLAUDE]);
    library.route('diary', false, claude);
    const awake = shelf(sql).library;
    awake.route('acme/roadmap', false, claude);
    expect(awake.inbox(OWNER).letters.map(({ what }) => what)).toEqual(['org ai']);
    await library.deleteOrg(OWNER, org.id, 'Acme');
    expect(count(sql, 'org_ais')).toBe(1);
    clock.now += 31 * DAY;
    await library.eraseDue();
    expect(count(sql, 'org_ais')).toBe(0);
  });

  it('doesn’t call an AI new that worked in an organization before this Quillipi kept letters', async () => {
    const { library, sql } = await acmeWithPeople();
    const claude = { person: PRIYA.id, client: CLAUDE, app: 'Claude via claude.ai' };
    library.signedIn(claude, 'web', [CLAUDE]);
    library.route('acme/roadmap', false, claude);
    // As a library from 0.13.0: no letters, and its AIs already at work.
    for (const table of ['inbox', 'org_ais']) sql.exec(`DROP TABLE ${table}`);
    sql.exec("DELETE FROM settings WHERE key = 'letters'");
    const upgraded = shelf(sql).library;
    upgraded.route('acme/roadmap', false, claude);
    expect(upgraded.inbox(OWNER)).toEqual({ letters: [], unread: 0 });
  });
});

describe('reading letters', () => {
  it('counts what is new, reads one or all, and lets nobody read another’s', async () => {
    const { library, roadmap } = await acmeWithPeople();
    for (const [id, note] of [['r00001', 'One'], ['r00002', 'Two'], ['r00003', 'Three']] as const) library.reviewed(roadmap.id, OWNER, { id, how: 'sent-back', message: note, by: 'Priya Shah', asker: PRIYA.id });
    const { letters, unread } = library.inbox(PRIYA.id);
    expect(unread).toBe(3);
    library.readLetters(RAVI.id, letters[0]!.id);
    expect(library.inbox(PRIYA.id).unread).toBe(3);
    library.readLetters(PRIYA.id, letters[0]!.id);
    expect(library.inbox(PRIYA.id)).toMatchObject({ unread: 2, letters: [{ read: true }, {}, {}] });
    expect(library.inbox(PRIYA.id).letters[1]).not.toHaveProperty('read');
    library.readLetters(PRIYA.id);
    expect(library.inbox(PRIYA.id).unread).toBe(0);
  });

  it('neither shows nor counts one about a notebook its reader can’t open, until they can again', async () => {
    const { library, roadmap } = await acmeWithPeople();
    library.reviewed(roadmap.id, OWNER, { id: 'r00001', how: 'approved', message: 'The secret plan', by: 'Priya Shah', asker: PRIYA.id, number: 3 });
    await library.setMembers(OWNER, roadmap.id, 'none');
    const inbox = library.inbox(PRIYA.id);
    expect(inbox.letters.map(({ what }) => what)).toEqual(['notebook unshared']);
    expect(inbox.unread).toBe(1);
    expect(JSON.stringify(inbox)).not.toContain('secret');
    await library.setMembers(OWNER, roadmap.id, 'view');
    expect(library.inbox(PRIYA.id).letters.map(({ what }) => what)).toEqual(['level changed', 'commit approved']);
  });

  it('keeps an Admin’s letters from someone who no longer runs the organization', async () => {
    const { library, org } = await acmeWithPeople();
    library.keepPerson(LEE);
    const [invite] = library.invitePeople(OWNER, org.id, [LEE], 'member');
    library.join(LEE.id, invite!.id);
    expect(mail(library)).toMatchObject({ Ravi: ['Lee Min: person joined'] });
    await library.setRole(OWNER, org.id, RAVI.id, 'member');
    expect(mail(library)).toMatchObject({ Ravi: ['The Octocat: role changed'] });
  });

  it('gives the newest at once and older ones a page at a time, of one tab or all', async () => {
    const { library, roadmap } = await acmeWithPeople();
    const total = INBOX_NEWEST + INBOX_MORE + 5;
    for (let n = 1; n <= total; n++) library.reviewed(roadmap.id, OWNER, { id: 'r00001', how: 'approved', message: `Commit ${n}`, by: 'Priya Shah', asker: PRIYA.id, number: n });
    library.makeKey(PRIYA.id, 'n8n', 'read', 'a'.repeat(64));
    const now = library.inbox(PRIYA.id);
    expect([now.letters.length, now.unread, now.older]).toEqual([INBOX_NEWEST, total + 1, true]);
    const more = library.lettersOf(PRIYA.id, { before: now.letters.at(-1)!.id });
    expect([more.letters.length, more.older]).toEqual([INBOX_MORE, true]);
    const rest = library.lettersOf(PRIYA.id, { before: more.letters.at(-1)!.id });
    expect(rest.letters.at(-1)!.commit!.message).toBe('Commit 1');
    expect(rest.older).toBeUndefined();
    expect(new Set([...now.letters, ...more.letters, ...rest.letters].map(({ id }) => id)).size).toBe(total + 1);
    expect(library.lettersOf(PRIYA.id, { tab: 'ais' }).letters.map(({ what }) => what)).toEqual(['key made']);
    expect(library.lettersOf(PRIYA.id, { tab: 'invites' })).toEqual({ letters: [] });
  });

  it('keeps letters 90 days', async () => {
    const { library, roadmap, clock, sql } = await acmeWithPeople();
    const answer = { how: 'approved' as const, by: 'Priya Shah', asker: PRIYA.id };
    library.reviewed(roadmap.id, OWNER, { ...answer, id: 'r00001', message: 'Old' });
    clock.now += (INBOX_DAYS - 1) * DAY;
    library.reviewed(roadmap.id, OWNER, { ...answer, id: 'r00002', message: 'New' });
    expect(library.inbox(PRIYA.id).letters).toHaveLength(2);
    clock.now += 2 * DAY;
    // Past its day it isn't shown, whether or not a newer letter had it cleared away.
    expect(library.inbox(PRIYA.id).letters.map(({ commit }) => commit!.message)).toEqual(['New']);
    expect(count(sql, 'inbox')).toBe(2);
    library.reviewed(roadmap.id, OWNER, { ...answer, id: 'r00003', message: 'Newer' });
    expect(count(sql, 'inbox')).toBe(2);
  });

  it('keeps the newest 1,000 of someone who gets that many, and all of everyone else’s', () => {
    const letters = new Letters(nodeSql(), () => 1);
    const answered = (n: number): LetterText => ({ what: 'commit approved', commit: { id: 'r00001', message: `Commit ${n}` } });
    letters.write([RAVI.id], answered(0));
    for (let n = 1; n <= 1003; n++) letters.write([PRIYA.id], answered(n));
    const kept = [...letters.of(PRIYA.id)];
    expect([kept.length, kept[0]!.commit!.message, kept.at(-1)!.commit!.message]).toEqual([1000, 'Commit 1003', 'Commit 4']);
    expect([...letters.of(RAVI.id)]).toHaveLength(1);
  });

  it('has one letter for words kept in the same paragraph again and again, and another for another paragraph', async () => {
    const { library, roadmap } = await acmeWithPeople();
    const kept = (block: string) => library.wordsKept(roadmap.id, PRIYA.id, { by: RAVI.id, section: { id: 'plan', title: 'Plan', block } });
    for (const block of ['a1', 'a1', 'b2', 'a1']) kept(block);
    expect(library.inbox(PRIYA.id).letters.map(({ section, by }) => `${section!.block} ${by!.name}`)).toEqual(['a1 Ravi Rao', 'b2 Ravi Rao']);
    // Once read, it is a letter of its own.
    library.readLetters(PRIYA.id);
    kept('a1');
    expect(library.inbox(PRIYA.id)).toMatchObject({ unread: 1, letters: [{}, { read: true }, { read: true }] });
  });
});

describe('what open pages hear', () => {
  it('is one message for each change, to those whose Inbox or invites it touched, once it is done', async () => {
    const { library, org, roadmap, changes } = await acmeWithPeople();
    const about = () => changes.splice(0).filter((change) => change.type === 'inbox' || change.type === 'invites');
    library.reviewed(roadmap.id, OWNER, { id: 'r00001', how: 'approved', message: 'A', by: 'Priya Shah', asker: PRIYA.id });
    library.reviewed(roadmap.id, OWNER, { id: 'r00002', how: 'approved', message: 'B', by: 'Priya Shah', asker: PRIYA.id });
    expect(about()).toEqual([]);
    await Promise.resolve();
    // The owner's own pages read theirs again too: what they did may change what they may read.
    const [change] = about();
    expect(change).toEqual({ type: 'inbox', people: [PRIYA.id, OWNER] });
    expect(library.messagesFor(PRIYA.id, change!)).toEqual([{ type: 'inbox', inbox: library.inbox(PRIYA.id) }]);
    expect(library.messagesFor(RAVI.id, change!)).toEqual([]);

    // Her other pages hear that she read them, once however often she says so.
    library.readLetters(PRIYA.id);
    library.readLetters(PRIYA.id);
    await Promise.resolve();
    expect(about()).toEqual([{ type: 'inbox', people: [PRIYA.id] }]);

    library.keepPerson(LEE);
    const [invite] = library.invitePeople(OWNER, org.id, [LEE], 'member');
    await Promise.resolve();
    expect(about()).toEqual([{ type: 'invites', people: [LEE.id] }]);
    // The app asks for them then, or is told that there are none.
    expect(library.messagesFor(LEE.id, { type: 'invites', people: [LEE.id] })).toEqual([{ type: 'invites' }]);
    library.cancelInvite(OWNER, org.id, invite!.id);
    await Promise.resolve();
    expect(about()).toEqual([{ type: 'invites', people: [LEE.id] }]);
    expect(library.messagesFor(LEE.id, { type: 'invites', people: [LEE.id] })).toEqual([{ type: 'invites', none: true }]);
    expect(library.messagesFor(PRIYA.id, { type: 'invites', people: [LEE.id] })).toEqual([]);
  });
});

describe('the library’s live connection', () => {
  interface Socket {
    tags: string[];
    attachment: unknown;
    sent: { type: string }[];
    closed?: number;
  }

  /** The library as Cloudflare runs it, with live connections that keep what it attaches to them. */
  function libraryObject() {
    const sql = nodeSql();
    const sockets: Socket[] = [];
    const handles = new Map<unknown, Socket>();
    const handleOf = (socket: Socket) => [...handles].find(([, each]) => each === socket)![0];
    vi.stubGlobal('WebSocketPair', function WebSocketPair() {
      const socket: Socket = { tags: [], attachment: null, sent: [] };
      const handle = {
        serializeAttachment: (value: unknown) => void (socket.attachment = value),
        deserializeAttachment: () => socket.attachment,
        send: (text: string) => void socket.sent.push(JSON.parse(text)),
        close: (code: number) => void (socket.closed = code),
      };
      handles.set(handle, socket);
      return { 0: {}, 1: handle };
    });
    const ctx = {
      storage: { sql: { exec: (query: string, ...bindings: never[]) => sql.exec(query, ...bindings) }, transactionSync: (body: () => unknown) => sql.transaction(body), getAlarm: async () => null, setAlarm: async () => {} },
      acceptWebSocket: (handle: unknown, tags: string[]) => void sockets.push(Object.assign(handles.get(handle)!, { tags })),
      getWebSockets: (tag?: string) => sockets.filter((socket) => !tag || socket.tags.includes(tag)).map(handleOf),
    };
    const rooms = { idFromName: (name: string) => name, get: () => ({ closeFor: async () => {}, accessFor: async () => {} }) };
    const object = new LibraryObject(ctx as never, { ...SETTINGS, NOTEBOOK: rooms } as never);
    /** Opens someone's Home, whose browser signed in at `issued`: the socket, or the answer when it was refused. */
    const open = async (person: { id: string; name: string }, issued = Date.now()) => {
      const before = sockets.length;
      const request = new Request(new URL('/api/library/ws', ORIGIN), { headers: { upgrade: 'websocket' } });
      // Node can't answer 101, as Cloudflare does.
      const answer = await object.fetch(withPerson(request, { person: { ...person, email: `${person.id}@example.com` }, issued })).catch(() => undefined);
      return { socket: sockets[before], status: answer?.status };
    };
    return { object, open };
  }
  const KARAN = { id: OWNER, name: 'The Octocat' };

  it('tells a page its person’s Inbox and whether invites wait, as it opens', async () => {
    const { object, open } = libraryObject();
    object.makeKey(OWNER, 'n8n', 'read', 'a'.repeat(64));
    await new Promise((resolve) => setTimeout(resolve, 0)); // the pages open then have been told of it
    const { socket } = await open(KARAN);
    expect(socket!.sent.map(({ type }) => type)).toEqual(['cards', 'orgs', 'inbox', 'invites']);
    expect(socket!.sent.slice(2)).toEqual([{ type: 'inbox', inbox: object.inbox(OWNER) }, { type: 'invites', none: true }]);
    expect(object.inbox(OWNER)).toMatchObject({ unread: 1, letters: [{ what: 'key made' }] });
  });

  it('is only for who may come in now, whatever the Worker heard before, and is nobody’s once it was closed (0.14.0)', async () => {
    const { object, open } = libraryObject();
    const org = object.makeOrg(OWNER, { name: 'Acme', slug: 'acme' });
    const isHere = () => object.orgPeople(OWNER, org.id).people.map((person) => person.here ?? false);
    expect(isHere()).toEqual([false]);
    const { socket } = await open(KARAN);
    expect(isHere()).toEqual([true]);
    expect(await open({ id: '4242', name: 'Mallory' })).toEqual({ status: 403 });

    await object.signOutEverywhere(OWNER);
    expect(socket).toMatchObject({ closed: CLOSE_SIGNED_OUT, attachment: null });
    // One that was on its way with the sign-in from before is refused.
    expect(await open(KARAN, Date.now() - 1000)).toEqual({ status: 403 });
    // And the one that was closed hears nothing more, though a program may keep it open.
    const heard = socket!.sent.length;
    object.changeOrg(OWNER, org.id, { name: 'Acme Works' });
    expect(socket!.sent).toHaveLength(heard);
  });
});

describe('storage', () => {
  it('isn’t raised: 0.13.0 opens a library with letters, which it never reads', () => {
    expect(LIBRARY_STORAGE).toBe(7);
    expect(ROOM_STORAGE).toBe(4);
  });
});

describe('through the Worker', () => {
  it('comes with Home, gives older letters and marks them read, for the person signed in alone', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    expect((await post(karan, '/api/keys', { name: 'n8n', mode: 'read' })).status).toBe(200);
    const get = async (path: string) => (await karan.open(new URL(path, ORIGIN))).json();
    const { inbox } = await get('/api/home');
    expect(inbox).toMatchObject({ unread: 1, letters: [{ what: 'key made', by: { kind: 'ai', name: 'n8n' }, mode: 'read' }] });
    expect(await get('/api/inbox')).toEqual({ letters: inbox.letters });
    expect(await get('/api/inbox?tab=reviews')).toEqual({ letters: [] });
    expect(await get(`/api/inbox?tab=ais&before=${inbox.letters[0].id}`)).toEqual({ letters: [] });
    expect(await get('/api/invites')).toEqual({ invites: [] });
    expect((await post(karan, '/api/inbox/read', { id: 'one' })).status).toBe(400);
    expect((await post(karan, '/api/inbox/read', { id: inbox.letters[0].id })).status).toBe(200);
    expect((await get('/api/home')).inbox).toMatchObject({ unread: 0, letters: [{ read: true }] });
    expect((await post(karan, '/api/inbox/read', {})).status).toBe(200);
    // A stranger, not signed in, reads nobody's.
    expect((await new Browser(c).open(new URL('/api/inbox', ORIGIN))).status).toBe(401);
  });

  it('writes to someone whose words another person saved over in a room, and to whoever asked for a review there', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const { library } = c.notebooks;
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const { id: room } = await (await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    library.keepPerson(PRIYA);
    const link = library.inviteLink(OWNER, org.id);
    library.join(PRIYA.id, link.id, link.version);
    const { host } = c.notebooks.room(room);
    const KARAN: Person = { id: OWNER, name: 'The Octocat', email: 'k@example.com' };
    const HER: Person = { id: PRIYA.id, name: PRIYA.name, email: 'p@example.com' };
    const call = async (by: Person, method: string, path: string, body: unknown = {}) => {
      const [name, query] = path.split('?');
      const bytes = new TextEncoder().encode(JSON.stringify(body));
      const level = by === KARAN ? 'full' : 'edit';
      return ((await host.editorCall({ method, path: name!, query: new URLSearchParams(query), contentType: 'application/json', body: async () => bytes }, by, level, undefined, 'everyone')) as { json: any }).json;
    };
    const section = () => call(KARAN, 'GET', 'section?id=about');
    const line = (text: string) => ({ id: 'aaaaaaaa', type: 'p' as const, text });
    const save = async (by: Person, base: { version: string; blocks: { id: string }[] }, text: string) => {
      const blocks = [...base.blocks.filter((block) => block.id !== 'aaaaaaaa'), line(text)];
      const reply = await host.editorMessage(JSON.stringify({ type: 'save', request: 1, section: 'about', base: base.version, blocks }), {}, by, by === KARAN ? 'full' : 'edit');
      expect(reply).toMatchObject({ type: 'saved' });
    };
    await save(HER, await section(), 'Gyms pay monthly.');
    // Both change the same words from the same version: Priya's save comes first, and Karan's stays.
    const both = await section();
    await save(HER, both, 'Gyms pay yearly.');
    await save(KARAN, both, 'Gyms pay weekly.');
    // She asks for a review of what is there, and he sends it back.
    await call(HER, 'POST', 'include', { section: 'about', key: 'aaaaaaaa', included: true });
    const { asked } = await call(HER, 'POST', 'commit', { message: 'How gyms pay' });
    await call(KARAN, 'POST', 'review', { id: asked, version: 1, answer: 'send-back', note: 'Monthly, please.' });
    expect(library.inbox(PRIYA.id).letters.reverse().map(({ what, by, section: at, commit }) => ({ what, by: by!.name, ...(at ? { at } : {}), ...(commit ? { commit } : {}) }))).toEqual([
      { what: 'words kept', by: 'The Octocat', at: { id: 'about', title: 'About', block: 'aaaaaaaa' } },
      { what: 'commit sent back', by: 'The Octocat', commit: { id: asked, message: 'How gyms pay', note: 'Monthly, please.' } },
    ]);
    expect(library.inbox(OWNER).letters.map(({ what }) => what)).toEqual(['person joined']);
  });
});
