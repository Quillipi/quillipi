/**
 * Guests (0.10.2, Design: Teams, T3b): a notebook shared by GitHub username with someone outside its
 * organization invites them as a Guest of it; once they join they have a level of their own there,
 * at most Can review, and see nothing else in it; a Guest left with no notebook shared with them is
 * no longer in it; People lists Guests with their notebooks; roles both ways; moving a notebook out
 * of an organization is for its Owners and Admins; and the library's storage 5. Tested on the
 * library, and through the Worker as browsers use it.
 */
import { CLOSE_NO_ACCESS, type Level, TEAMS_GUESTS } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { claimStorage } from '../src/durable-store.js';
import { inviteAt } from '../src/invite.js';
import { LIBRARY_STORAGE, Library, type LibraryChange } from '../src/library.js';
import { Browser, MCP, ORIGIN, cloud, owner, post } from './apps.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const PRIYA = { id: '9001', login: 'priya', name: 'Priya Shah' };
const RAVI = { id: '9002', login: 'ravi', name: 'Ravi Rao' };
const SANA = { id: '9003', login: 'sana', name: 'Sana Iyer' };
const LEE = { id: '9004', login: 'lee-m', name: 'Lee Min' };
const acme = { name: 'Acme', slug: 'acme' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A library with what it told the rooms and Home's connections. */
function shelf() {
  const levels: { room: string; person: string; level: Level | undefined; reason: string }[] = [];
  const closed: { room: string; person: string; code: number; reason: string }[] = [];
  const changes: LibraryChange[] = [];
  const library = new Library(nodeSql(), {
    rooms: {
      create: async () => 'made',
      adopt: async () => '',
      close: async (room, person, code, reason) => void closed.push({ room, person, code, reason }),
      access: async (room, person, level, reason) => void levels.push({ room, person, level, reason }),
    },
    onChange: (change) => changes.push(change),
  });
  library.keepSettings(SETTINGS);
  return { library, levels, closed, changes };
}

/** Acme with Priya as a Member and Ravi as an Admin, and Acme's Roadmap and Pricing, made by the owner. */
async function acmeWithPeople() {
  const all = shelf();
  const { library } = all;
  const org = library.makeOrg(OWNER, acme);
  for (const person of [PRIYA, RAVI]) {
    library.keepPerson(person);
    const link = library.inviteLink(OWNER, org.id);
    library.join(person.id, link.id, link.version);
  }
  await library.setRole(OWNER, org.id, RAVI.id, 'admin');
  const space = { kind: 'org' as const, id: org.id };
  const roadmap = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space });
  const pricing = await library.create({ title: 'Pricing', by: 'The Octocat', person: OWNER, space });
  all.levels.length = 0;
  all.closed.length = 0;
  all.changes.length = 0;
  return { ...all, org, roadmap, pricing };
}

/** Someone outside Acme signs in and joins with the Guest's invite waiting for them. */
function joinAsGuest(library: Library, person: { id: string; login: string; name: string }) {
  library.keepPerson(person);
  const [view] = library.waiting(person.id);
  return library.join(person.id, view!.invite.id);
}

const levelOf = (library: Library, person: string, room: string) => library.levelOf(person, library.card(room)!);

describe('sharing a notebook with someone outside its organization', () => {
  it('invites them as a Guest of it, for that account alone, adding more notebooks to the same invite until they join', async () => {
    const { library, org, roadmap, pricing, changes } = await acmeWithPeople();
    const { access, invite } = await library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login, name: SANA.name }, 'edit');
    expect(invite).toMatchObject({ kind: 'person', person: SANA.id, login: 'sana', role: 'guest', notebooks: [{ room: roadmap.id, level: 'edit' }] });
    // Only those who can change who sees it see who waits, with when it ends; the Worker signs the link.
    expect(access?.invited).toEqual([{ id: invite!.id, version: 1, for: { id: SANA.id, login: 'sana', name: 'Sana Iyer' }, level: 'edit', ends: invite!.ends, by: { id: OWNER, name: 'The Octocat' } }]);
    expect(library.accessList(PRIYA.id, roadmap.id)).not.toHaveProperty('invited');
    expect(changes).toContainEqual({ type: 'card', card: expect.objectContaining({ id: roadmap.id }) });
    expect(library.standing(SANA.id)).toBe('invited');
    // Pricing, then Roadmap again at another level: the same invite, renewed, Roadmap's level changed.
    await library.shareWith(RAVI.id, pricing.id, { id: SANA.id, login: SANA.login }, 'view');
    await library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login }, 'review');
    const [view] = library.waiting(SANA.id);
    expect(view!.invite).toMatchObject({ id: invite!.id, role: 'guest', notebooks: [{ room: pricing.id, level: 'view' }, { room: roadmap.id, level: 'review' }], by: OWNER });
    expect(view!.notebooks).toEqual([
      { room: pricing.id, address: 'acme/pricing', title: 'Pricing', level: 'view' },
      { room: roadmap.id, address: 'acme/roadmap', title: 'Roadmap', level: 'review' },
    ]);
    expect(library.auditLog(OWNER, org.id).entries.slice(0, 3)).toEqual([
      expect.objectContaining({ what: 'guest invited', name: 'Roadmap', about: { id: SANA.id, name: 'sana', login: 'sana' }, now: 'review', who: expect.objectContaining({ id: OWNER }) }),
      expect.objectContaining({ what: 'guest invited', name: 'Pricing', now: 'view', who: expect.objectContaining({ id: RAVI.id }) }),
      expect.objectContaining({ what: 'guest invited', name: 'Roadmap', about: { id: SANA.id, name: 'Sana Iyer', login: 'sana' }, now: 'edit' }),
    ]);
    // Someone in Acme gets a level of their own there instead, as Share's people always did.
    const list = await library.shareWith(OWNER, roadmap.id, { id: PRIYA.id, login: PRIYA.login }, 'review');
    expect(list.invite).toBeUndefined();
    expect(levelOf(library, PRIYA.id, roadmap.id)).toBe('review');
  });

  it('keeps a Guest to Can review, and lets only Full access with the right to invite share outside the organization', async () => {
    const { library, org, roadmap } = await acmeWithPeople();
    await expect(library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login }, 'full')).rejects.toThrow('@sana isn’t in Acme, so they join as a Guest, and Guests get at most Can review. Full access stays with Acme’s own people.');
    await expect(library.shareWith(OWNER, roadmap.id, { id: OWNER, login: 'OctoCat' }, 'view')).rejects.toThrow('That’s you.');
    // Priya can edit Roadmap but not change who sees it.
    expect(() => library.mayShareWithGuestsIn(PRIYA.id, roadmap.id)).toThrow('Only people with Full access to Roadmap change who can see it.');
    // With Full access, a Member shares with Guests only while Acme lets Members invite people.
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'full');
    expect(() => library.mayShareWithGuestsIn(PRIYA.id, roadmap.id)).toThrow('Sharing Roadmap with someone outside Acme invites them as a Guest, which its Owners and Admins do, and its Members while Acme lets Members invite people.');
    library.setRules(OWNER, org.id, { invite: true });
    const { invite } = await library.shareWith(PRIYA.id, roadmap.id, { id: SANA.id, login: SANA.login }, 'view');
    expect(invite).toMatchObject({ role: 'guest', by: PRIYA.id });
    // A personal notebook is its person's alone.
    const diary = await library.create({ title: 'Diary', by: 'The Octocat', person: OWNER });
    await expect(library.shareWith(OWNER, diary.id, { id: SANA.id, login: SANA.login }, 'view')).rejects.toThrow('A notebook of your own is yours alone.');
  });

  it('gives Guests 10 places of their own, invites included, apart from the Members’ 10', async () => {
    const { library, org, roadmap } = await acmeWithPeople();
    for (let n = 0; n < TEAMS_GUESTS; n++) await library.shareWith(OWNER, roadmap.id, { id: String(8000 + n), login: `guest-${n}` }, 'view');
    await expect(library.shareWith(OWNER, roadmap.id, { id: '8999', login: 'one-more' }, 'view')).rejects.toThrow('Acme has room for 10 guests during early access, and 10 are in it or invited. Remove a guest, or cancel a guest’s invite, first.');
    // A Guest's invite takes no Member's place: 3 people are in Acme, so 7 more can still be invited.
    expect(library.invitePeople(OWNER, org.id, Array.from({ length: 7 }, (_, n) => ({ id: String(7000 + n), login: `member-${n}` })), 'member')).toHaveLength(7);
    expect(() => library.invitePeople(OWNER, org.id, [{ id: '7999', login: 'eleventh' }], 'member')).toThrow('Acme has room for 10 people during early access');
    // Sharing more with someone already invited as a Guest takes no new place.
    expect((await library.shareWith(OWNER, roadmap.id, { id: '8000', login: 'guest-0' }, 'edit')).invite?.notebooks).toEqual([{ room: roadmap.id, level: 'edit' }]);
    // Someone invited as a Member is shared notebooks once they join.
    await expect(library.shareWith(OWNER, roadmap.id, { id: '7000', login: 'member-0' }, 'view')).rejects.toThrow('@member-0 is invited to Acme as a Member. Share Roadmap with them once they join.');
  });

  it('changes a Guest’s invite from a notebook’s Share, and ends it when no notebook is left on it', async () => {
    const { library, org, roadmap, pricing } = await acmeWithPeople();
    const { invite } = await library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login }, 'view');
    await library.shareWith(OWNER, pricing.id, { id: SANA.id, login: SANA.login }, 'edit');
    expect(library.shareInvite(OWNER, roadmap.id, invite!.id, 'review').invited).toEqual([expect.objectContaining({ id: invite!.id, level: 'review' })]);
    expect(() => library.shareInvite(OWNER, roadmap.id, invite!.id, 'full')).toThrow('Guests get at most Can review.');
    expect(library.shareInvite(OWNER, roadmap.id, invite!.id, null)).not.toHaveProperty('invited');
    expect(library.waiting(SANA.id)[0]!.invite.notebooks).toEqual([{ room: pricing.id, level: 'edit' }]);
    library.shareInvite(OWNER, pricing.id, invite!.id, null);
    expect(library.waiting(SANA.id)).toEqual([]);
    expect(library.standing(SANA.id)).toBe('none');
    expect(library.auditLog(OWNER, org.id).entries.slice(0, 2)).toEqual([
      expect.objectContaining({ what: 'invite cancelled', about: expect.objectContaining({ id: SANA.id }) }),
      expect.objectContaining({ what: 'notebook unshared', name: 'Pricing', was: 'edit' }),
    ]);
    expect(() => library.shareInvite(OWNER, pricing.id, invite!.id, 'view')).toThrow('That invite has already ended.');
  });
});

describe('a Guest, once they join', () => {
  it('reaches only the notebooks shared with them, at their level, by the app and by their AIs, and opens the first', async () => {
    const { library, org, roadmap, pricing, changes } = await acmeWithPeople();
    await library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login }, 'edit');
    const joined = joinAsGuest(library, SANA);
    expect(joined).toMatchObject({ slug: 'acme', role: 'guest', members: 3, guests: 1, opens: 'acme/roadmap' });
    expect(changes).toContainEqual({ type: 'member', org: org.id, person: SANA.id, how: 'joined' });
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'joined', now: 'guest', how: 'invite', by: 'The Octocat' });
    expect(levelOf(library, SANA.id, roadmap.id)).toBe('edit');
    expect(levelOf(library, SANA.id, pricing.id)).toBeUndefined();
    expect(library.cardsFor(SANA.id).map((card) => card.address)).toEqual(['acme/roadmap']);
    expect(library.openFor(SANA.id, 'acme/pricing')).toBeUndefined();
    const claude = { person: SANA.id, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };
    expect(library.route(undefined, true, claude)).toMatchObject({ id: roadmap.id, mode: 'edit', directory: { notebooks: [{ id: roadmap.id, name: 'acme/roadmap', title: 'Roadmap' }] } });
    expect(() => library.route('acme/pricing', false, claude)).toThrow('No notebook "acme/pricing". The notebooks here are: acme/roadmap.');
    // Only a Guest here: no space of their own, no notebooks to make, no People, no Full access.
    expect(library.session(SANA.id, Date.now())).toMatchObject({ standing: 'member', guest: true });
    expect(library.session(PRIYA.id, Date.now())).not.toHaveProperty('guest');
    await expect(library.create({ title: 'Notes', by: 'Sana Iyer', person: SANA.id })).rejects.toThrow('Guests see only the notebooks shared with them, so they make no notebooks here.');
    await expect(library.create({ title: 'Notes', by: 'Sana Iyer', person: SANA.id, space: { kind: 'org', id: org.id } })).rejects.toThrow('Guests can’t make notebooks in Acme.');
    expect(() => library.orgPeople(SANA.id, org.id)).toThrow('Guests of Acme see only the notebooks shared with them.');
    await expect(library.grant(OWNER, roadmap.id, SANA.id, 'full')).rejects.toThrow('Sana Iyer is a Guest of Acme: Guests get at most Can review. Full access stays with Acme’s own people.');
    // Share shows them to everyone there, as a Guest with their own level.
    expect(library.accessList(PRIYA.id, roadmap.id).people).toContainEqual({ id: SANA.id, name: 'Sana Iyer', login: 'sana', level: 'edit', role: 'guest', grant: 'edit' });
    // Sharing more with them now is at once, with no new invite.
    const more = await library.shareWith(OWNER, pricing.id, { id: SANA.id, login: SANA.login }, 'view');
    expect(more.invite).toBeUndefined();
    expect(levelOf(library, SANA.id, pricing.id)).toBe('view');
  });

  it('can’t join when the notebook shared with them left the organization, and a link carries a Guest’s notebooks over', async () => {
    const { library, org, roadmap, pricing } = await acmeWithPeople();
    await library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login }, 'edit');
    await library.move(OWNER, roadmap.id, { kind: 'person', id: OWNER });
    library.keepPerson(SANA);
    const [view] = library.waiting(SANA.id);
    expect(view!.notebooks).toBeUndefined();
    expect(() => library.join(SANA.id, view!.invite.id)).toThrow('The notebook The Octocat shared with you isn’t in Acme any more, so this invite has nothing to open. Ask The Octocat to share it again.');
    expect(library.orgs.role(SANA.id, org.id)).toBeUndefined();
    // Lee, invited as a Guest of Pricing, joins with Acme's link instead: a Member, with Pricing's level kept.
    await library.shareWith(OWNER, pricing.id, { id: LEE.id, login: LEE.login }, 'review');
    library.keepPerson(LEE);
    const link = library.inviteLink(OWNER, org.id);
    expect(library.join(LEE.id, link.id, link.version)).toMatchObject({ role: 'member' });
    expect(levelOf(library, LEE.id, pricing.id)).toBe('review');
  });

  it('leaves once no notebook is shared with them, by Remove access or by its moving out, at once for their pages and AIs', async () => {
    const { library, org, roadmap, pricing, closed, changes } = await acmeWithPeople();
    await library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login }, 'edit');
    await library.shareWith(OWNER, pricing.id, { id: SANA.id, login: SANA.login }, 'view');
    joinAsGuest(library, SANA);
    changes.length = 0;
    // Pricing taken back: Roadmap is still hers.
    await library.grant(OWNER, pricing.id, SANA.id, null);
    expect(library.orgs.role(SANA.id, org.id)).toBe('guest');
    // Roadmap moved out by its Owner: nothing left for her in Acme, so she isn't in it any more.
    await library.move(OWNER, roadmap.id, { kind: 'person', id: OWNER });
    expect(library.orgs.role(SANA.id, org.id)).toBeUndefined();
    expect(library.standing(SANA.id)).toBe('none');
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'guest out', about: { id: SANA.id, name: 'Sana Iyer', login: 'sana' }, who: expect.objectContaining({ id: OWNER }) });
    expect(changes).toContainEqual({ type: 'member', org: org.id, person: SANA.id, how: 'removed' });
    // Acme was her only organization here: Home and every notebook of hers close, saying why.
    expect(changes).toContainEqual({ type: 'closed', person: SANA.id, code: CLOSE_NO_ACCESS, reason: 'No notebook in Acme is shared with you any more, and it was your last organization here.' });
    expect(() => library.access({ person: SANA.id, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' })).toThrow('Sana Iyer isn’t in this Quillipi any more');
    // Pricing's Remove access alone does it too, for a Guest of one notebook.
    await library.shareWith(OWNER, pricing.id, { id: LEE.id, login: LEE.login }, 'edit');
    joinAsGuest(library, LEE);
    closed.length = 0;
    await library.grant(RAVI.id, pricing.id, LEE.id, null);
    expect(library.orgs.role(LEE.id, org.id)).toBeUndefined();
    expect(closed).toContainEqual({ room: pricing.id, person: LEE.id, code: CLOSE_NO_ACCESS, reason: 'No notebook in Acme is shared with you any more.' });
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'guest out', about: { id: LEE.id }, who: expect.objectContaining({ id: RAVI.id }) });
  });
});

describe('Guests in People, and roles both ways', () => {
  it('lists each Guest with the notebooks shared with them that the person looking may see, and Guests’ invites with theirs', async () => {
    const { library, org, roadmap, pricing } = await acmeWithPeople();
    await library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login }, 'edit');
    await library.shareWith(OWNER, pricing.id, { id: SANA.id, login: SANA.login }, 'view');
    joinAsGuest(library, SANA);
    await library.shareWith(OWNER, pricing.id, { id: LEE.id, login: LEE.login, name: LEE.name }, 'review');
    // Pricing kept from Members: Priya doesn't see its name in Sana's row.
    await library.setMembers(OWNER, pricing.id, 'none');
    const forOwner = library.orgPeople(OWNER, org.id);
    expect(forOwner.people.find((person) => person.id === SANA.id)).toMatchObject({
      role: 'guest',
      notebooks: [
        { room: pricing.id, address: 'acme/pricing', title: 'Pricing', level: 'view' },
        { room: roadmap.id, address: 'acme/roadmap', title: 'Roadmap', level: 'edit' },
      ],
    });
    expect(forOwner.people.find((person) => person.id === PRIYA.id)).not.toHaveProperty('notebooks');
    expect(forOwner.invites?.find((invite) => invite.person === LEE.id)).toMatchObject({ role: 'guest', shared: [{ room: pricing.id, title: 'Pricing', level: 'review' }] });
    // Members see Guests too, with only the notebooks they may see.
    expect(library.orgPeople(PRIYA.id, org.id).people.find((person) => person.id === SANA.id)!.notebooks).toEqual([{ room: roadmap.id, address: 'acme/roadmap', title: 'Roadmap', level: 'edit' }]);
    expect(library.orgsOf(OWNER)[0]).toMatchObject({ members: 3, guests: 1 });
  });

  it('makes a Guest a Member while a place is free, and a Member a Guest who keeps only what was shared with them, at most Can review', async () => {
    const { library, org, roadmap, pricing, levels } = await acmeWithPeople();
    await library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login }, 'edit');
    joinAsGuest(library, SANA);
    levels.length = 0;
    expect(await library.setRole(OWNER, org.id, SANA.id, 'member')).toMatchObject({ members: 4, guests: 0 });
    expect(levelOf(library, SANA.id, pricing.id)).toBe('edit');
    expect(levels).toContainEqual({ room: pricing.id, person: SANA.id, level: 'edit', reason: expect.any(String) });
    // Priya has no notebook of her own level, and Ravi is an Admin: as Guests they would see nothing.
    await expect(library.setRole(OWNER, org.id, PRIYA.id, 'guest')).rejects.toThrow('Priya Shah has no notebook in Acme shared with them by name');
    await expect(library.setRole(OWNER, org.id, RAVI.id, 'guest')).rejects.toThrow('Ravi Rao has no notebook in Acme shared with them by name');
    await expect(library.setRole(RAVI.id, org.id, RAVI.id, 'guest')).rejects.toThrow();
    // Given Full access to Pricing, Priya made a Guest keeps Pricing at Can review, and loses Roadmap.
    await library.grant(OWNER, pricing.id, PRIYA.id, 'full');
    levels.length = 0;
    expect(await library.setRole(RAVI.id, org.id, PRIYA.id, 'guest')).toMatchObject({ members: 3, guests: 1 });
    expect(levelOf(library, PRIYA.id, pricing.id)).toBe('review');
    expect(levelOf(library, PRIYA.id, roadmap.id)).toBeUndefined();
    expect(levels).toEqual(expect.arrayContaining([{ room: roadmap.id, person: PRIYA.id, level: undefined, reason: 'Your role in Acme changed, so you can’t open this notebook any more.' }]));
    expect(library.auditLog(OWNER, org.id).entries.slice(0, 2)).toEqual([
      expect.objectContaining({ what: 'notebook shared', name: 'Pricing', about: expect.objectContaining({ id: PRIYA.id }), was: 'full', now: 'review' }),
      expect.objectContaining({ what: 'role changed', about: expect.objectContaining({ id: PRIYA.id }), was: 'member', now: 'guest' }),
    ]);
    // Her own notebooks stay hers to open, but she makes no new ones while she is only a Guest.
    expect(library.guestOnly(PRIYA.id)).toBe(true);
  });

  it('keeps a Guest made a Member to the Members’ places', async () => {
    const { library, org, roadmap } = await acmeWithPeople();
    await library.shareWith(OWNER, roadmap.id, { id: SANA.id, login: SANA.login }, 'edit');
    joinAsGuest(library, SANA);
    library.invitePeople(OWNER, org.id, Array.from({ length: 7 }, (_, n) => ({ id: String(7000 + n), login: `member-${n}` })), 'member');
    await expect(library.setRole(OWNER, org.id, SANA.id, 'member')).rejects.toThrow('Acme has room for 10 people during early access, and 10 are in it or invited. Remove someone or cancel an invite first.');
  });
});

describe('the library’s storage 5 (0.10.2)', () => {
  it('opens a library 0.10.1 kept, changing nothing in it, and 0.10.1 then refuses it', async () => {
    // 0.11.0 raised it again, to 6 (ai-rules.test.ts in this folder); this move still runs on the way.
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
    // As 0.10.1 left it: storage 4, and invites with no notebooks.
    sql.exec('ALTER TABLE invites DROP COLUMN notebooks');
    sql.exec("UPDATE settings SET value = '4' WHERE key = 'storage'");
    const library = make();
    library.keepSettings(SETTINGS);
    expect(sql.exec("SELECT value FROM settings WHERE key = 'storage'").toArray()[0]?.value).toBe('7');
    expect(library.orgsOf(PRIYA.id)).toEqual([expect.objectContaining({ role: 'member', members: 2, guests: 0 })]);
    expect(levelOf(library, PRIYA.id, 'acme-roadmap')).toBe('edit');
    expect(library.inviteLink(OWNER, org.id)).toMatchObject({ kind: 'link', role: 'member' });
    // 0.10.1 reads up to 4, so it changes nothing in this library.
    expect(() => claimStorage(sql, 'settings', 4, 'Quillipi’s library')).toThrow('Quillipi’s library was saved by a newer Quillipi (storage version 7; this one reads up to 4).');
  });
});

/** Signs a browser in with GitHub as whoever the stand-in GitHub says, coming back to `next`. */
async function signIn(c: Awaited<ReturnType<typeof cloud>>, browser: Browser, next: string, login?: string): Promise<Response> {
  const toGitHub = await browser.open(new URL('/signin', ORIGIN), { method: 'POST', body: new URLSearchParams({ next, ...(login ? { login } : {}) }) });
  return browser.open(c.github.authorize(new URL(toGitHub.headers.get('location')!)));
}

const form = (body: string) => ({ method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' }, body });

describe('through the Worker', () => {
  it('shares Roadmap with @sana end to end: the invite in Share, its page before and after signing in, Join, and what a Guest reaches', async () => {
    const c = await cloud({}, { rooms: 'real' });
    c.github.addAccount('sana', Number(SANA.id), 'User');
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const roadmap = await (await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    await post(karan, '/api/notebooks', { title: 'Pricing', org: org.id });
    expect(await (await post(karan, `/api/notebooks/${roadmap.id}/access`, { username: 'not a name', level: 'edit' })).json()).toEqual({ error: '“not a name” isn’t a GitHub username: those have only letters, digits and single hyphens.' });
    expect(await (await post(karan, `/api/notebooks/${roadmap.id}/access`, { username: 'nobody-here', level: 'edit' })).json()).toEqual({ error: 'There is no GitHub account @nobody-here. Check the spelling.' });
    const shared = await (await post(karan, `/api/notebooks/${roadmap.id}/access`, { username: '@sana', level: 'edit' })).json();
    expect(shared.invited).toEqual([
      expect.objectContaining({ for: { id: SANA.id, login: 'sana' }, level: 'edit', by: { id: OWNER, name: 'The Octocat' }, link: expect.stringMatching(/^https:\/\/quillipi\.example\.workers\.dev\/invite\/[a-z2-9]{8}\.[A-Za-z0-9_-]{43}$/) }),
    ]);
    expect(shared.invited[0]).not.toHaveProperty('version');
    const link = new URL(shared.invited[0].link);
    expect(await inviteAt(c.env as never, link.pathname)).toMatchObject({ view: { invite: { role: 'guest' } } });

    // Sana, not signed in: who invited whom, to what organization, as a Guest; never which notebook.
    c.github.signedIn = { id: Number(SANA.id), login: 'sana', name: 'Sana Iyer' };
    const browser = new Browser(c);
    let html = await (await browser.open(link)).text();
    expect(html).toContain('<strong>The Octocat</strong> invited you as a <strong>Guest</strong>: you see only the notebooks shared with you in Acme, and so do your AIs.');
    expect(html).toContain('This invite is for the GitHub account <strong>@sana</strong>.');
    expect(html).toContain('Everything here is kept in the Cloudflare and GitHub accounts of The Octocat, who can read it there.');
    expect(html).not.toContain('Your own notebooks here stay yours');
    expect(html).not.toContain('Roadmap');
    // Signed in as @sana: the notebook, and what she can do there.
    await signIn(c, browser, link.pathname, 'sana');
    html = await (await browser.open(link)).text();
    expect(html).toContain('<strong>The Octocat</strong> invited you to <strong>Roadmap</strong> in Acme, as a <strong>Guest</strong> who can edit it: you see only the notebooks shared with you in Acme, and so do your AIs.');
    expect(html).toContain('>Join as a Guest</button>');
    // Join opens Roadmap itself.
    const joined = await browser.open(link, form('decision=join'));
    expect(joined.status).toBe(303);
    expect(joined.headers.get('location')).toBe('/o/acme/n/roadmap');
    const home = await (await browser.open(new URL('/api/home', ORIGIN))).json();
    expect(home.me).toMatchObject({ login: 'sana', owner: false, guest: true });
    expect(home.orgs).toEqual([expect.objectContaining({ slug: 'acme', role: 'guest', members: 1, guests: 1 })]);
    expect(home.cards.map((card: { address: string; access: { level: string } }) => `${card.address} ${card.access.level}`)).toEqual(['acme/roadmap edit']);
    // No People, no notebook of her own, and Pricing answers as if it didn't exist.
    expect(await (await browser.open(new URL(`/api/orgs/${org.id}/people`, ORIGIN))).json()).toEqual({ error: 'Guests of Acme see only the notebooks shared with them.' });
    expect((await (await post(browser, '/api/notebooks', { title: 'Mine' })).json()).error).toBe('Guests see only the notebooks shared with them, so they make no notebooks here.');
    expect((await browser.open(new URL('/api/o/acme/n/pricing/repo', ORIGIN))).status).toBe(404);
    expect((await browser.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN))).status).toBe(200);
    // Karan's People: Sana among the Guests, with Roadmap.
    const people = await (await karan.open(new URL(`/api/orgs/${org.id}/people`, ORIGIN))).json();
    expect(people.people.find((person: { id: string }) => person.id === SANA.id)).toMatchObject({ role: 'guest', notebooks: [{ title: 'Roadmap', level: 'edit' }] });
  });

  it('answers a former Guest’s AI at the door with why, as Cloudflare carries the refusal across, not with a crash', async () => {
    const c = await cloud({}, { rooms: 'real' });
    c.github.addAccount('sana', Number(SANA.id), 'User');
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const roadmap = await (await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    const shared = await (await post(karan, `/api/notebooks/${roadmap.id}/access`, { username: 'sana', level: 'edit' })).json();
    const link = new URL(shared.invited[0].link);
    c.github.signedIn = { id: Number(SANA.id), login: 'sana', name: 'Sana Iyer' };
    const browser = new Browser(c);
    await signIn(c, browser, link.pathname, 'sana');
    await browser.open(link, form('decision=join'));
    const { secret } = await (await post(browser, '/api/keys', { name: 'Sana laptop' })).json();
    const call = () =>
      c.fetch(MCP, {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
    expect((await call()).status).toBe(200);
    // Roadmap unshared, she is no longer a Guest, and her AI hears why at its next call.
    await post(karan, `/api/notebooks/${roadmap.id}/access`, { person: SANA.id, level: null });
    const refused = await call();
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: 'invalid_token', error_description: 'Sana Iyer isn’t in this Quillipi any more, so Sana laptop can’t use its notebooks. Someone in it can invite them again.' });
  });

  it('lets nobody make the Worker look people up on GitHub who may not share the notebook with Guests', async () => {
    const c = await cloud({}, { rooms: 'real' });
    c.github.addAccount('priya', Number(PRIYA.id), 'User');
    c.github.addAccount('sana', Number(SANA.id), 'User');
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const roadmap = await (await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    const { invites } = await (await post(karan, `/api/orgs/${org.id}/invites`, { usernames: ['priya'], role: 'member' })).json();
    c.github.signedIn = { id: Number(PRIYA.id), login: 'priya', name: 'Priya Shah' };
    const browser = new Browser(c);
    await signIn(c, browser, new URL(invites[0].link).pathname, 'priya');
    await browser.open(new URL(invites[0].link), form('decision=join'));
    const asked = c.github.requests.length;
    expect((await (await post(browser, `/api/notebooks/${roadmap.id}/access`, { username: 'sana', level: 'view' })).json()).error).toBe('Only people with Full access to Roadmap change who can see it.');
    expect(c.github.requests.length).toBe(asked);
  });
});
