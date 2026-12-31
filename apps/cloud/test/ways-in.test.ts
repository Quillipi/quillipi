/**
 * Ways in that the security review before Launch found open (0.14.0, Design: Teams, T7), each closed:
 * a removed person coming back, an AI's request that doesn't say whose it is, names told across
 * organizations, one person's notebook given to another, and logs that could be pushed out.
 */
import { describe, expect, it } from 'vitest';
import { door } from '../src/door.js';
import type { Env } from '../src/env.js';
import { Library } from '../src/library.js';
import { Browser, ORIGIN, cloud, owner, post } from './apps.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const PRIYA = { id: '9001', login: 'priya', name: 'Priya Shah' };
const RAVI = { id: '9002', login: 'ravi', name: 'Ravi Rao' };
const LEE = { id: '9010', login: 'lee', name: 'Lee Min' };
const SECOND = { id: '9099', login: 'ravi-2', name: 'Someone New' };
const DAY = 24 * 60 * 60_000;

type Who = typeof PRIYA;

/** A library with Acme, whose Owner is The Octocat, Priya a Member and Ravi an Admin; and Beta, where only Lee is. */
function teams() {
  const clock = { now: 1_800_000_000_000 };
  const library = new Library(nodeSql(), { rooms: { create: async () => 'made', adopt: async () => '' }, now: () => clock.now });
  library.keepSettings(SETTINGS);
  const acme = library.makeOrg(OWNER, { name: 'Acme', slug: 'acme' });
  const beta = library.makeOrg(OWNER, { name: 'Beta', slug: 'beta' });
  const join = (org: { id: string }, who: Who, role: 'member' | 'admin') => {
    library.keepPerson(who);
    const [invite] = library.invitePeople(OWNER, org.id, [who], role);
    library.join(who.id, invite!.id);
  };
  join(acme, PRIYA, 'member');
  join(acme, RAVI, 'admin');
  join(beta, LEE, 'admin');
  const people = () => library.orgPeople(OWNER, acme.id);
  return { library, clock, acme, beta, join, people };
}

describe('someone removed from an organization', () => {
  it('stays out: not by the link they kept, nor by one made later, only by an invite of their own', async () => {
    const { library, acme, people } = teams();
    const link = library.inviteLink(RAVI.id, acme.id);
    await library.removePerson(OWNER, acme.id, RAVI.id);
    // The link he could copy ends with him, for anyone he gave it to as well.
    expect(library.inviteView(link.id)).toBeUndefined();
    expect(people().invites).toEqual([]);
    library.keepPerson(SECOND);
    for (const who of [RAVI, SECOND]) expect(() => library.join(who.id, link.id, link.version)).toThrow('This invite has ended.');
    // A new link is for the others.
    const next = library.inviteLink(OWNER, acme.id);
    expect(() => library.join(RAVI.id, next.id, next.version)).toThrow('You were removed from Acme, so its invite link doesn’t let you back in. Ask The Octocat to invite you by your GitHub username.');
    expect(library.standing(RAVI.id)).toBe('none');
    expect(library.join(SECOND.id, next.id, next.version)).toMatchObject({ role: 'member' });
    const [invite] = library.invitePeople(OWNER, acme.id, [RAVI], 'member');
    expect(library.join(RAVI.id, invite!.id)).toMatchObject({ role: 'member' });
    // Back by choice, he may leave and come back by the link, as anyone may.
    await library.leave(RAVI.id, acme.id);
    expect(library.join(RAVI.id, next.id, next.version)).toMatchObject({ role: 'member' });
  });

  it('leaves nobody behind who would come in as an Admin: the invites they sent end with them', async () => {
    const { library, acme, people } = teams();
    const [asAdmin] = library.invitePeople(RAVI.id, acme.id, [SECOND], 'admin');
    const [others] = library.invitePeople(OWNER, acme.id, [LEE], 'member');
    await library.removePerson(OWNER, acme.id, RAVI.id);
    library.keepPerson(SECOND);
    expect(() => library.join(SECOND.id, asAdmin!.id)).toThrow('This invite has ended.');
    expect(people().invites!.map((invite) => invite.id)).toEqual([others!.id]);
    // The audit log says what ended, after who was removed.
    expect(library.auditLog(OWNER, acme.id).entries.slice(0, 2)).toMatchObject([
      { who: { kind: 'person', id: OWNER }, what: 'invite cancelled', about: { id: SECOND.id, login: 'ravi-2' } },
      { who: { kind: 'person', id: OWNER }, what: 'removed', about: { id: RAVI.id, name: 'Ravi Rao' }, was: 'admin' },
    ]);
  });

  it('is much the same for someone made less: an Admin made a Member leaves no invites to Admins, a Guest none', async () => {
    const { library, acme, people } = teams();
    const roadmap = await library.create({ title: 'Roadmap', by: 'The Octocat', space: { kind: 'org', id: acme.id } });
    const [asAdmin, asMember] = [library.invitePeople(RAVI.id, acme.id, [SECOND], 'admin')[0]!, library.invitePeople(RAVI.id, acme.id, [LEE], 'member')[0]!];
    const waiting = () => people().invites!.map((invite) => invite.id);
    await library.setRole(OWNER, acme.id, RAVI.id, 'member');
    expect(waiting()).toEqual([asMember.id]);
    expect(library.inviteView(asAdmin.id)).toBeUndefined();
    await library.grant(OWNER, roadmap.id, RAVI.id, 'edit');
    await library.setRole(OWNER, acme.id, RAVI.id, 'guest');
    expect(waiting()).toEqual([]);
  });

  it('removing a Guest leaves the invite link, which no Guest sees; and an Admin’s keys are named, which go on working', async () => {
    const { library, acme, people } = teams();
    const roadmap = await library.create({ title: 'Roadmap', by: 'The Octocat', space: { kind: 'org', id: acme.id } });
    const link = library.inviteLink(OWNER, acme.id);
    const { invite } = await library.shareWith(OWNER, roadmap.id, LEE, 'view');
    library.join(LEE.id, invite!.id);
    await library.removePerson(OWNER, acme.id, LEE.id);
    expect(library.inviteView(link.id)).toBeDefined();
    library.makeOrgKey(RAVI.id, acme.id, { name: 'n8n', mode: 'edit', notebooks: null }, 'a'.repeat(64));
    const ravi = (view = people()) => view.people.find((person) => person.id === RAVI.id)!;
    expect(ravi().keys).toEqual(['n8n']);
    // Its Members don't hear of its keys.
    expect(ravi(library.orgPeople(PRIYA.id, acme.id))).not.toHaveProperty('keys');
  });
});

describe('an AI’s request', () => {
  it('that doesn’t say whose it is gets nothing, where before it was taken for the owner’s', async () => {
    const c = await cloud({}, { rooms: 'real' });
    await post(await owner(c), '/api/notebooks', { title: 'Diary' });
    const ask = (props: object, auth?: object) =>
      door.fetch(
        new Request(new URL('/mcp', ORIGIN), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'map', arguments: {} } }) }),
        c.env as unknown as Env,
        { props, ...(auth ? { auth } : {}), waitUntil: () => {} } as unknown as ExecutionContext,
      );
    for (const auth of [undefined, {}, { userId: OWNER }, { clientId: 'x' }, { userId: '', clientId: 'x' }]) {
      const reply = await ask({ agent: 'Claude via claude.ai' }, auth);
      expect(reply.status, JSON.stringify(auth)).toBe(401);
      expect(await reply.json()).toEqual({ error: 'invalid_token', error_description: 'This sign-in doesn’t say who it is for. Connect Quillipi again from your app.' });
    }
    expect(await (await ask({ agent: 'Claude via claude.ai' }, { userId: OWNER, clientId: 'x' })).text()).toContain('Diary');
  });

  it('for a new notebook never gets another person’s, though both AIs have one name and ask for one title', async () => {
    const { library, acme } = teams();
    const ask = (who: Who) => library.create({ title: 'Salaries', by: 'Claude via claude.ai', byAgent: true, person: who.id, space: { kind: 'org', id: acme.id } });
    const [ravis, priyas] = [await ask(RAVI), await ask(PRIYA)];
    expect(ravis.id).not.toBe(priyas.id);
    expect([ravis.maker, priyas.maker]).toEqual([RAVI.id, PRIYA.id]);
    // Asked again by the same person's, it is the same one, as before.
    expect((await ask(PRIYA)).id).toBe(priyas.id);
  });
});

describe('names', () => {
  it('of people in another organization are told to nobody', async () => {
    const { library, acme, beta } = teams();
    const roadmap = await library.create({ title: 'Roadmap', by: 'The Octocat', space: { kind: 'org', id: acme.id } });
    // Ravi, an Admin of Acme, tries the number of someone who is only in Beta.
    for (const refused of [library.grant(RAVI.id, roadmap.id, LEE.id, 'view'), library.setRole(RAVI.id, acme.id, LEE.id, 'admin'), library.removePerson(RAVI.id, acme.id, LEE.id)]) {
      await expect(refused).rejects.toThrow(/^They aren’t in Acme/);
    }
    // A name of theirs is refused for his AIs only where he can see them.
    expect(library.makeKey(RAVI.id, 'Lee Min', 'read', 'a'.repeat(64))).toMatchObject({ name: 'Lee Min' });
    expect(library.makeOrgKey(RAVI.id, acme.id, { name: 'lee', mode: 'read', notebooks: null }, 'b'.repeat(64))).toMatchObject({ name: 'lee' });
    for (const name of ['Priya Shah', 'PRIYA', 'ravi rao', 'The Octocat']) expect(() => library.makeKey(RAVI.id, name, 'read', 'c'.repeat(64)), name).toThrow('is a person’s name');
    expect(library.peopleNames(LEE.id)).toEqual(['Lee Min', 'lee', 'The Octocat', 'OctoCat']);
    // A Guest sees those in the notebook shared with them, and their names stay theirs there too.
    const { invite } = await library.shareWith(OWNER, roadmap.id, LEE, 'view');
    library.join(LEE.id, invite!.id);
    expect(library.peopleNames(LEE.id)).toEqual(expect.arrayContaining(['Priya Shah', 'Ravi Rao']));
    await library.setMembers(OWNER, roadmap.id, 'none');
    expect(library.peopleNames(LEE.id)).not.toContain('Priya Shah');
    expect(beta.id).not.toBe(acme.id);
  });

  it('of organizations are told only to those who choose one', () => {
    const { library } = teams();
    expect(library.slugCheck(OWNER, 'beta')).toMatchObject({ free: false, problem: 'beta is taken.' });
    expect(library.slugCheck(RAVI.id, 'acme-2')).toEqual({ free: true });
    for (const who of [PRIYA.id, '4242']) expect(() => library.slugCheck(who, 'beta')).toThrow('Only people who run an organization here choose an address.');
  });
});

describe('an invite for one GitHub account', () => {
  it('goes by its number: renamed, it still joins, and whoever has its old name now gets nothing', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const { id: room } = await (await post(karan, '/api/notebooks', { title: 'Pricing', org: org.id })).json();
    c.github.addAccount('lee', 9010, 'User');
    const shared = await (await post(karan, `/api/notebooks/${room}/access`, { username: 'lee', level: 'view' })).json();
    const link = new URL(shared.invited[0].link).pathname;
    /** Opens the invite signed in as this account, as GitHub names it now. */
    const opens = async (id: number, login: string) => {
      c.github.signedIn = { id, login, name: login };
      const browser = new Browser(c);
      const toGitHub = await browser.open(new URL('/signin', ORIGIN), { method: 'POST', body: new URLSearchParams({ next: link }) });
      const back = await browser.open(c.github.authorize(new URL(toGitHub.headers.get('location')!)));
      return { browser, page: back.ok ? await back.text() : await (await browser.open(new URL(link, ORIGIN))).text() };
    };
    // The account it was for calls itself lee-min now, and someone else took lee.
    const { page: his } = await opens(9010, 'lee-min');
    expect(his).toContain('Joining as <strong>@lee-min</strong>');
    expect(his).toContain('Pricing');
    // Someone in this Quillipi who took the old name is told whose invite it is, and nothing of what it holds.
    c.github.addAccount('lee-other', 9011, 'User');
    const beta = await (await post(karan, '/api/orgs', { name: 'Beta', slug: 'beta' })).json();
    const [invite] = (await (await post(karan, `/api/orgs/${beta.id}/invites`, { usernames: ['lee-other'], role: 'member' })).json()).invites;
    c.github.signedIn = { id: 9011, login: 'lee', name: 'Other' };
    const other = new Browser(c);
    const toGitHub = await other.open(new URL('/signin', ORIGIN), { method: 'POST', body: new URLSearchParams({ next: new URL(invite.link).pathname }) });
    await other.open(c.github.authorize(new URL(toGitHub.headers.get('location')!)));
    await other.open(new URL(invite.link), { method: 'POST', headers: { origin: ORIGIN }, body: new URLSearchParams({ decision: 'join' }) });
    const page = await (await other.open(new URL(link, ORIGIN))).text();
    expect(page).toContain('This invite is for another GitHub account, which was called <strong>@lee</strong> when it was sent.');
    expect(page).not.toContain('Pricing');
    expect(page).not.toContain('value="join"');
  });
});

describe('a log', () => {
  it('of what someone’s AIs may do keeps theirs, whatever anyone else changes', () => {
    const { library } = teams();
    library.makeKey(PRIYA.id, 'n8n', 'read', 'a'.repeat(64));
    library.makeKey(RAVI.id, 'cron', 'read', 'b'.repeat(64));
    const { id } = library.keys(RAVI.id)[0]!;
    for (let n = 0; n < 250; n++) library.setRights(RAVI.id, id, { mode: n % 2 ? 'read' : 'edit' });
    expect(library.rights(1000, RAVI.id)).toHaveLength(200);
    expect(library.rights(1000, PRIYA.id)).toMatchObject([{ what: 'key made', ai: 'n8n' }]);
  });

  it('of an organization is read to its first entry, a page at a time, and changing things back and forth hides nothing', () => {
    const { library, clock, acme } = teams();
    for (let n = 0; n < 5_300; n++) library.setRules(RAVI.id, acme.id, { invite: n % 2 === 0 });
    const all: { id: number; what: string }[] = [];
    let before: number | undefined;
    let pages = 0;
    do {
      const page = library.auditLog(OWNER, acme.id, before);
      expect(page.entries.length).toBeLessThanOrEqual(200);
      all.push(...page.entries);
      before = page.older ? page.entries.at(-1)!.id : undefined;
      pages += 1;
    } while (before !== undefined);
    expect(all.at(-1)).toMatchObject({ what: 'org made' });
    expect(all.length).toBeGreaterThan(5_300);
    expect(pages).toBe(Math.ceil(all.length / 200));
    expect(new Set(all.map((entry) => entry.id)).size).toBe(all.length);
    expect(() => library.auditLog(PRIYA.id, acme.id)).toThrow('Only Owners and Admins of Acme can change that.');
    // After 90 days they go, as the log says.
    clock.now += 91 * DAY;
    library.setRules(OWNER, acme.id, { makeNotebooks: false });
    expect(library.auditLog(OWNER, acme.id)).toEqual({ entries: [expect.objectContaining({ what: 'org rules' })] });
  });
});

