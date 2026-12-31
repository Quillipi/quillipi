/**
 * Organizations (0.9.0, step T2a of Design: Teams): making them, their addresses, notebooks made in
 * them and moved between spaces, who sees what, the audit log, deleting one (since 0.10.3 with
 * everything in it, to Recently deleted: deleting.test.ts), and the upgrade of cards from before; in
 * the library, through the app's calls and through the door.
 *
 * In T2a only the owner signs in, so every organization has one member. The tests that need a second
 * person put them in an organization's members table themselves, as T2b's invites will, to show that
 * nothing of one person's reaches another already.
 */
import { TEAMS_PRICE } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { notebookPath } from '../src/app-api.js';
import { callTool } from '../src/door.js';
import { Library, type LibraryChange } from '../src/library.js';
import { ORIGIN, cloud, owner, post } from './apps.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const PRIYA = '9001';
const DAY = 24 * 60 * 60_000;
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };

function shelf(clock = { now: Date.UTC(2026, 11, 12) }) {
  const sql = nodeSql();
  const made: { id: string; by?: string }[] = [];
  const changes: LibraryChange[] = [];
  const library = new Library(sql, {
    rooms: { create: async (id, details) => (made.push({ id, by: details.by?.name }), 'made'), adopt: async () => 'Imported.' },
    now: () => clock.now,
    onChange: (change) => changes.push(change),
  });
  library.keepSettings(SETTINGS);
  /** Someone else, put in an organization as T2b's invites will. */
  const join = (org: string, person: string, role = 'member') => {
    sql.exec('INSERT INTO people (id, login, name, email, made) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING', person, 'priya', 'Priya Shah', `${person}+priya@users.noreply.github.com`, clock.now);
    sql.exec('INSERT INTO members (org, person, role, joined) VALUES (?, ?, ?, ?)', org, person, role, clock.now);
  };
  return { library, sql, clock, made, changes, join };
}

const acme = { name: 'Acme', slug: 'acme' };

describe('making an organization', () => {
  it('makes its maker the Owner, on the Teams plan’s early access, and the audit log says so', () => {
    const { library, changes } = shelf();
    const org = library.makeOrg(OWNER, { name: '  Acme   Labs ', slug: 'acme', colour: '#0f8b8d' });
    expect(org).toMatchObject({ slug: 'acme', name: 'Acme Labs', colour: '#0f8b8d', role: 'owner', members: 1 });
    expect(org.id).toMatch(/^[a-z2-9]{8}$/);
    expect(org.plan).toMatchObject({ name: 'teams', state: 'early-access', price: TEAMS_PRICE, currency: 'USD', members: 10, guests: 10 });
    expect(library.orgsOf(OWNER)).toEqual([org]);
    expect(changes).toEqual([{ type: 'org', id: org.id }]);
    expect(library.auditLog(OWNER, org.id).entries).toEqual([
      { id: expect.any(Number), at: Date.UTC(2026, 11, 12), who: { kind: 'person', id: OWNER, name: 'The Octocat' }, what: 'org made', name: 'Acme Labs', now: 'Teams, free during early access' },
    ]);
    // Its colour comes from its address when none is chosen.
    expect(library.makeOrg(OWNER, { name: 'Beta', slug: 'beta' }).colour).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('checks the address as it is typed: well formed, free, and a free one suggested when it is taken', () => {
    const { library } = shelf();
    expect(library.slugCheck(OWNER, 'acme')).toEqual({ free: true });
    library.makeOrg(OWNER, acme);
    expect(library.slugCheck(OWNER, 'ACME ')).toEqual({ free: false, problem: 'acme is taken.', suggestion: 'acme-2' });
    library.makeOrg(OWNER, { name: 'Acme two', slug: 'acme-2' });
    expect(library.slugCheck(OWNER, 'acme').suggestion).toBe('acme-3');
    expect(library.slugCheck(OWNER, '')).toEqual({ free: false, problem: 'Give it an address.' });
    expect(library.slugCheck(OWNER, 'Acme Labs').problem).toBe('An address has only lowercase letters, digits and hyphens.');
    expect(library.slugCheck(OWNER, '-acme').problem).toBe('An address can’t start or end with a hyphen, or have two together.');
    expect(library.slugCheck(OWNER, 'a'.repeat(40)).problem).toBe('An address can be at most 39 characters.');
    expect(() => library.makeOrg(OWNER, acme)).toThrow('acme is taken. Try acme-3.');
    expect(() => library.makeOrg(OWNER, { name: '  ', slug: 'blank' })).toThrow('Give the organization a name.');
    expect(() => library.makeOrg(OWNER, { name: 'x'.repeat(61), slug: 'long' })).toThrow('A name can be at most 60 characters.');
    expect(() => library.makeOrg(OWNER, { name: 'Red', slug: 'red', colour: 'red' })).toThrow('"red" is not a colour; give one as #rrggbb.');
  });

  it('changes its name, address and colour, each in the audit log; the old address still reaches it for 90 days', async () => {
    const { library, clock, changes } = shelf();
    const org = library.makeOrg(OWNER, { ...acme, colour: '#0f8b8d' });
    await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    changes.length = 0;
    const changed = library.changeOrg(OWNER, org.id, { name: 'Acme Inc', slug: 'acme-inc', colour: '#c4413b' });
    expect(changed).toMatchObject({ id: org.id, slug: 'acme-inc', name: 'Acme Inc', colour: '#c4413b' });
    // Home hears the organization, and its notebook again, at its new address.
    expect(changes).toEqual([{ type: 'org', id: org.id }, { type: 'card', card: expect.objectContaining({ id: 'acme-roadmap' }) }]);
    expect(library.cardsFor(OWNER).find((card) => card.id === 'acme-roadmap')?.address).toBe('acme-inc/roadmap');
    expect(library.auditLog(OWNER, org.id).entries.map((entry) => [entry.what, entry.was, entry.now])).toEqual([
      ['org colour', '#0f8b8d', '#c4413b'],
      ['org address', 'acme', 'acme-inc'],
      ['org renamed', 'Acme', 'Acme Inc'],
      ['notebook made', undefined, undefined],
      ['org made', undefined, 'Teams, free during early access'],
    ]);
    // The old address is still its own: nobody else can take it, and it reaches the notebook, saying where it is now.
    expect(library.slugCheck(OWNER, 'acme')).toMatchObject({ free: false });
    expect(library.route('acme/roadmap')).toMatchObject({ id: 'acme-roadmap', name: 'acme-inc/roadmap', renamed: 'acme/roadmap' });
    expect(library.openFor(OWNER, 'acme/roadmap')).toMatchObject({ room: 'acme-roadmap' });
    // It can take it back, and nothing changes when nothing does.
    expect(library.changeOrg(OWNER, org.id, { slug: 'acme' }).slug).toBe('acme');
    expect(library.auditLog(OWNER, org.id).entries).toHaveLength(6);
    library.changeOrg(OWNER, org.id, { name: 'Acme Inc' });
    expect(library.auditLog(OWNER, org.id).entries).toHaveLength(6);
    // After 90 days an address it gave up is free for anyone.
    library.changeOrg(OWNER, org.id, { slug: 'acme-co' });
    clock.now += 91 * DAY;
    expect(library.slugCheck(OWNER, 'acme')).toEqual({ free: true });
    expect(() => library.route('acme/roadmap')).toThrow('No notebook "acme/roadmap".');
  });

  it('lets only its Owners and Admins change it, and to anyone else it doesn’t exist', () => {
    const { library, join } = shelf();
    const org = library.makeOrg(OWNER, acme);
    expect(() => library.changeOrg(PRIYA, org.id, { name: 'Mine' })).toThrow('No such organization.');
    expect(() => library.auditLog(PRIYA, org.id).entries).toThrow('No such organization.');
    join(org.id, PRIYA);
    expect(() => library.changeOrg(PRIYA, org.id, { name: 'Mine' })).toThrow('Only Owners and Admins of Acme can change that.');
    expect(() => library.auditLog(PRIYA, org.id).entries).toThrow('Only Owners and Admins of Acme can change that.');
    expect(library.orgsOf(PRIYA)).toEqual([expect.objectContaining({ id: org.id, role: 'member', members: 2 })]);
  });
});

describe('notebooks in organizations', () => {
  it('are named in their space, with a room and repo of their own, and AIs know them as acme/roadmap', async () => {
    const { library, made } = shelf();
    const org = library.makeOrg(OWNER, acme);
    const beta = library.makeOrg(OWNER, { name: 'Beta', slug: 'beta' });
    const mine = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER });
    const theirs = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    const betas = await library.create({ title: 'Roadmap', by: 'Claude via claude.ai', byAgent: true, person: OWNER, space: { kind: 'org', id: beta.id } });
    expect([mine, theirs, betas].map((card) => [card.id, card.name])).toEqual([
      ['roadmap', 'roadmap'],
      ['acme-roadmap', 'roadmap'],
      ['beta-roadmap', 'roadmap'],
    ]);
    expect(library.cardsFor(OWNER).map((card) => card.address).sort()).toEqual(['acme/roadmap', 'beta/roadmap', 'roadmap']);
    // Each room's first commit is made by the person who made it.
    expect(made).toEqual([
      { id: 'roadmap', by: 'The Octocat' },
      { id: 'acme-roadmap', by: 'The Octocat' },
      { id: 'beta-roadmap', by: 'The Octocat' },
    ]);
    expect(library.route('acme/roadmap')).toMatchObject({ id: 'acme-roadmap', name: 'acme/roadmap' });
    expect(library.route('Acme/Roadmap').id).toBe('acme-roadmap');
    expect(library.route('roadmap').id).toBe('roadmap');
    expect(library.route('beta-roadmap')).toMatchObject({ id: 'beta-roadmap', name: 'beta/roadmap', renamed: 'beta-roadmap' });
    expect(library.directory().notebooks.map((notebook) => notebook.name).sort()).toEqual(['acme/roadmap', 'beta/roadmap', 'roadmap']);
    // The audit log names who made it: a person, or an AI with the person it works for.
    expect(library.auditLog(OWNER, beta.id).entries[0]).toMatchObject({ what: 'notebook made', name: 'Roadmap', who: { kind: 'ai', name: 'Claude via claude.ai', person: OWNER } });
    // A second one of the same name in a space gets the next free name; a room taken by another space's notebook is skipped.
    await library.create({ title: 'Acme roadmap', by: 'The Octocat', person: OWNER });
    const second = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    expect([second.id, second.name]).toEqual(['acme-roadmap-3', 'roadmap-2']);
  });

  it('are made only where the person may make them', async () => {
    const { library, join } = shelf();
    const org = library.makeOrg(OWNER, acme);
    await expect(library.create({ title: 'Plan', by: 'Priya', person: PRIYA, space: { kind: 'org', id: org.id } })).rejects.toThrow('No such organization.');
    await expect(library.create({ title: 'Plan', by: 'Priya', person: PRIYA, space: { kind: 'person', id: OWNER } })).rejects.toThrow('Notebooks are made in your own space or an organization you are in.');
    join(org.id, PRIYA, 'guest');
    await expect(library.create({ title: 'Plan', by: 'Priya', person: PRIYA, space: { kind: 'org', id: org.id } })).rejects.toThrow('Guests can’t make notebooks in Acme.');
    expect(library.spaceFor(OWNER, 'acme')).toEqual({ kind: 'org', id: org.id });
    expect(library.spaceFor(OWNER)).toEqual({ kind: 'person', id: OWNER });
    expect(() => library.spaceFor(OWNER, 'nope')).toThrow('No organization "nope" here. Yours are: acme.');
  });

  it('are found by an address with slashes round it, and a long run of slashes takes a moment (0.10.1)', () => {
    const { library } = shelf();
    const org = library.makeOrg(OWNER, acme);
    expect(library.spaceFor(OWNER, '/acme/')).toEqual({ kind: 'org', id: org.id });
    expect(library.spaceFor(OWNER, '///acme')).toEqual({ kind: 'org', id: org.id });
    const long = `a${'/'.repeat(100_000)}b`;
    const start = performance.now();
    expect(() => library.spaceFor(OWNER, long)).toThrow('here. Yours are: acme.');
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('who sees what', () => {
  it('shows a person their own notebooks and their organizations’, and nothing else, anywhere', async () => {
    const { library, join } = shelf();
    const org = library.makeOrg(OWNER, acme);
    await library.create({ title: 'Diary', by: 'The Octocat', person: OWNER });
    await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    // Priya isn't in Acme: she sees nothing, and every way in answers as if there were nothing.
    expect(library.cardsFor(PRIYA)).toEqual([]);
    expect(library.orgsOf(PRIYA)).toEqual([]);
    expect(library.openFor(PRIYA, 'acme/roadmap')).toBeUndefined();
    expect(library.openFor(PRIYA, 'acme-roadmap')).toBeUndefined();
    expect(library.openFor(PRIYA, 'diary')).toBeUndefined();
    const priyasClaude = { person: PRIYA, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };
    // Not let in here at all, her AI reaches nothing, whatever it names (since 0.9.1).
    expect(() => library.route('acme/roadmap', false, priyasClaude)).toThrow('isn’t in this Quillipi any more, so Claude via claude.ai can’t use its notebooks.');
    expect(() => library.route(undefined, false, priyasClaude)).toThrow('isn’t in this Quillipi any more');
    // As a member of Acme she sees its notebooks, and still none of the owner's own.
    join(org.id, PRIYA);
    expect(library.cardsFor(PRIYA).map((card) => card.address)).toEqual(['acme/roadmap']);
    expect(library.openFor(PRIYA, 'acme/roadmap')).toMatchObject({ room: 'acme-roadmap', person: { id: PRIYA, name: 'Priya Shah' } });
    expect(library.openFor(PRIYA, 'diary')).toBeUndefined();
    expect(library.route(undefined, true, priyasClaude)).toMatchObject({ id: 'acme-roadmap', directory: { notebooks: [{ id: 'acme-roadmap', name: 'acme/roadmap', title: 'Roadmap' }] } });
    expect(() => library.route('diary', false, priyasClaude)).toThrow('No notebook "diary". The notebooks here are: acme/roadmap.');
    // A guest sees an organization's notebooks only when they are shared with them, which T3 brings.
    join(org.id, '4242', 'guest');
    expect(library.cardsFor('4242')).toEqual([]);
  });

  it('tells each Home only what is theirs: a card they may see, one that left their sight, the first AI to the owner', async () => {
    const { library, join } = shelf();
    const org = library.makeOrg(OWNER, acme);
    join(org.id, PRIYA);
    const roadmap = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    const diary = await library.create({ title: 'Diary', by: 'The Octocat', person: OWNER });
    expect(library.messageFor(PRIYA, { type: 'card', card: roadmap })).toEqual({ type: 'card', card: expect.objectContaining({ id: 'acme-roadmap', address: 'acme/roadmap' }) });
    expect(library.messageFor(PRIYA, { type: 'card', card: diary })).toBeUndefined();
    expect(library.messageFor(PRIYA, { type: 'removed', id: diary.id, lost: [OWNER] })).toBeUndefined();
    expect(library.messageFor(PRIYA, { type: 'ai', name: 'Claude' })).toBeUndefined();
    expect(library.messageFor(OWNER, { type: 'ai', name: 'Claude' })).toEqual({ type: 'ai', name: 'Claude' });
    expect(library.messageFor(PRIYA, { type: 'org', id: org.id })).toEqual({ type: 'org', org: expect.objectContaining({ role: 'member' }) });
    expect(library.messageFor('4242', { type: 'org', id: org.id })).toBeUndefined();
    // Moved out of Acme, the roadmap leaves Priya's sight: she is told it went, and nothing more.
    const moved = await library.move(OWNER, roadmap.id, { kind: 'person', id: OWNER });
    expect(library.messageFor(PRIYA, { type: 'card', card: moved, lost: [PRIYA] })).toEqual({ type: 'removed', id: 'acme-roadmap' });
    // Someone who never could see it hears nothing, not even its name (since 0.10.0).
    expect(library.messageFor('4242', { type: 'card', card: moved, lost: [PRIYA] })).toBeUndefined();
  });
});

describe('moving a notebook', () => {
  it('changes only where it lives: its room, repo and history stay, its old address still reaches it, and both logs say so', async () => {
    const { library, changes } = shelf();
    const org = library.makeOrg(OWNER, acme);
    const pricing = await library.create({ title: 'Pricing', by: 'The Octocat', person: OWNER });
    changes.length = 0;
    const moved = await library.move(OWNER, 'pricing', { kind: 'org', id: org.id });
    expect(moved).toMatchObject({ id: 'pricing', name: 'pricing', address: 'acme/pricing', space: { kind: 'org', id: org.id }, members: 'edit', access: { level: 'full', people: 0 } });
    expect(changes).toEqual([{ type: 'card', card: expect.objectContaining({ id: 'pricing' }) }]);
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'notebook moved in', name: 'Pricing', was: 'The Octocat’s notebooks', who: { kind: 'person', id: OWNER } });
    // Links and AIs from before still reach it by its room, and an AI is told its address.
    expect(library.openFor(OWNER, 'pricing')).toMatchObject({ room: 'pricing' });
    expect(library.route('pricing')).toMatchObject({ id: 'pricing', name: 'acme/pricing', renamed: 'pricing' });
    expect(library.route('acme/pricing')).not.toHaveProperty('renamed');
    expect(library.route('Pricing')).not.toHaveProperty('renamed'); // its title, which still is its title
    // A notebook of the same name where it goes keeps both: the one moving takes the next free name.
    await library.create({ title: 'Pricing', by: 'The Octocat', person: OWNER });
    const back = await library.move(OWNER, 'pricing', { kind: 'person', id: OWNER });
    expect(back).toMatchObject({ id: 'pricing', name: 'pricing-2', address: 'pricing-2' });
    expect(back).not.toHaveProperty('members');
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'notebook moved out', name: 'Pricing', now: 'The Octocat’s notebooks' });
    await expect(library.move(OWNER, 'pricing', { kind: 'person', id: OWNER })).rejects.toThrow('Pricing is already there.');
    expect(pricing.id).toBe('pricing');
  });

  it('is for someone with Full access to it, into a space they may make notebooks in', async () => {
    const { library, join } = shelf();
    const org = library.makeOrg(OWNER, acme);
    await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    await library.create({ title: 'Diary', by: 'The Octocat', person: OWNER });
    await expect(library.move(PRIYA, 'diary', { kind: 'person', id: PRIYA })).rejects.toThrow('No notebook "diary".');
    join(org.id, PRIYA);
    await expect(library.move(PRIYA, 'acme-roadmap', { kind: 'person', id: PRIYA })).rejects.toThrow('Only people with Full access to Roadmap can move it.');
    await expect(library.move(OWNER, 'diary', { kind: 'person', id: PRIYA })).rejects.toThrow('Notebooks are made in your own space or an organization you are in.');
    expect(() => library.archive('acme-roadmap', true, PRIYA)).toThrow('Only people with Full access to Roadmap can archive it.');
    expect(() => library.archive('diary', true, PRIYA)).toThrow('No notebook "diary".');
    expect(library.archive('acme-roadmap', true, OWNER).archived).toBe(true);
  });
});

describe('deleting an organization', () => {
  it('is for its Owners, with its name typed, and takes everything in it to Recently deleted, its address held for it (since 0.10.3)', async () => {
    const { library, sql, changes, join } = shelf();
    const org = library.makeOrg(OWNER, acme);
    await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    library.archive('acme-roadmap', true, OWNER);
    await expect(library.deleteOrg(OWNER, org.id, 'Acne')).rejects.toThrow('Type its name, Acme, to delete it.');
    join(org.id, PRIYA, 'admin');
    await expect(library.deleteOrg(PRIYA, org.id, 'Acme')).rejects.toThrow('Only an Owner of Acme can delete it.');
    library.inviteLink(OWNER, org.id);
    library.changeOrg(OWNER, org.id, { slug: 'acme-co' });
    changes.length = 0;
    // Before 0.10.3 only an empty one could go, at once and for good; now everything in it goes with it, for 30 days.
    const item = await library.deleteOrg(OWNER, org.id, ' acme ');
    expect(item).toMatchObject({ id: `org:${org.id}`, kind: 'org', title: 'Acme', notebooks: 1, people: 2, guests: 0, until: Date.UTC(2026, 11, 12) + 30 * DAY });
    expect(changes[0]).toEqual({ type: 'org-removed', id: org.id, members: [OWNER, PRIYA] });
    expect(library.orgsOf(OWNER)).toEqual([]);
    expect(library.orgsOf(PRIYA)).toEqual([]);
    expect(library.cardsFor(OWNER)).toEqual([]);
    for (const table of ['orgs', 'members', 'invites', 'cards', 'grants']) expect(sql.exec(`SELECT COUNT(*) AS n FROM ${table}`).toArray()[0]?.n).toBe(0);
    // Its address is held while it waits, and the one it gave up stays its own; its audit log waits with it.
    expect(library.slugCheck(OWNER, 'acme-co').free).toBe(false);
    expect(library.slugCheck(OWNER, 'acme').free).toBe(false);
    expect(Number(sql.exec("SELECT COUNT(*) AS n FROM audit WHERE space = ?", `org:${org.id}`).toArray()[0]?.n)).toBeGreaterThan(0);
  });
});

describe('the upgrade from 0.8.2', () => {
  it('makes every card from before the owner’s own, named by its room, once, without a storage raise', () => {
    const sql = nodeSql();
    // A card as 0.8.2 kept it: no space, no name.
    const old = { id: 'inklog', title: 'inklog', colour: '#2f5bd3', createdBy: 'The Octocat', createdAt: 1, from: 'new', archived: false, updatedAt: 1 };
    const before = new Library(sql, { rooms: { create: async () => 'made', adopt: async () => '' } });
    sql.exec('INSERT INTO cards (id, card) VALUES (?, ?)', old.id, JSON.stringify(old));
    // Until the owner is known, nobody sees it.
    expect(before.cardsFor(OWNER)).toEqual([]);
    const library = new Library(sql, { rooms: { create: async () => 'made', adopt: async () => '' } });
    library.keepSettings(SETTINGS);
    expect(library.card('inklog')).toEqual({ ...old, space: { kind: 'person', id: OWNER }, name: 'inklog' });
    expect(library.cardsFor(OWNER)).toEqual([{ ...old, space: { kind: 'person', id: OWNER }, name: 'inklog', address: 'inklog', access: { level: 'full', people: 0 } }]);
    library.keepSettings(SETTINGS);
    expect(library.card('inklog')).toEqual({ ...old, space: { kind: 'person', id: OWNER }, name: 'inklog' });
    // 0.9.0 left the storage version at 2; 0.9.1 raised it to 3 when people could join (join.test.ts), 0.10.0 to 4 (access.test.ts), 0.10.2 to 5 (guests.test.ts), 0.11.0 to 6 (ai-rules.test.ts) and 0.13.0 to 7 (review.test.ts).
    expect(sql.exec("SELECT value FROM settings WHERE key = 'storage'").toArray()[0]?.value).toBe('7');
  });
});

describe('through the app’s calls', () => {
  it('make an organization, a notebook in it, reach it at its address, move it, and read the audit log', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const browser = await owner(c);
    expect(await (await browser.open(new URL('/api/orgs/address?slug=acme', ORIGIN))).json()).toEqual({ free: true });
    const org = await (await post(browser, '/api/orgs', { name: 'Acme', slug: 'acme', colour: '#0f8b8d' })).json();
    expect(org).toMatchObject({ slug: 'acme', name: 'Acme', role: 'owner', plan: { state: 'early-access' } });
    expect(await (await browser.open(new URL('/api/orgs/address?slug=acme', ORIGIN))).json()).toEqual({ free: false, problem: 'acme is taken.', suggestion: 'acme-2' });
    // Changes need Quillipi's own address, as every change the app makes.
    expect((await browser.open(new URL('/api/orgs', ORIGIN), { method: 'POST', body: '{}' })).status).toBe(403);
    const card = await (await post(browser, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    expect(card).toMatchObject({ id: 'acme-roadmap', name: 'roadmap', address: 'acme/roadmap', space: { kind: 'org', id: org.id } });
    const home = await (await browser.open(new URL('/api/home', ORIGIN))).json();
    expect(home.orgs).toEqual([expect.objectContaining({ id: org.id, slug: 'acme' })]);
    expect(home.cards.map((each: { address: string }) => each.address).sort()).toEqual(['acme/roadmap', 'inklog-notebook-test', 'other-notebook']);
    // Its room answers at its address, and at its room for links from before.
    const repo = await browser.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN));
    expect(repo.status).toBe(200);
    expect((await repo.json()).name).toBe('Roadmap');
    expect((await browser.open(new URL('/api/n/acme-roadmap/repo', ORIGIN))).status).toBe(200);
    expect((await browser.open(new URL('/api/o/beta/n/roadmap/repo', ORIGIN))).status).toBe(404);
    expect((await browser.open(new URL('/api/o/acme/n/nothing/repo', ORIGIN))).status).toBe(404);
    // Moved to the owner's own notebooks, then back.
    const mine = await (await post(browser, '/api/notebooks/acme-roadmap/move', { to: null })).json();
    expect(mine).toMatchObject({ id: 'acme-roadmap', address: 'roadmap', space: { kind: 'person', id: OWNER } });
    expect((await browser.open(new URL('/api/n/roadmap/repo', ORIGIN))).status).toBe(200);
    expect((await (await post(browser, '/api/notebooks/acme-roadmap/move', { to: org.id })).json()).address).toBe('acme/roadmap');
    const renamed = await (await post(browser, `/api/orgs/${org.id}`, { name: 'Acme Inc' })).json();
    expect(renamed).toMatchObject({ name: 'Acme Inc', slug: 'acme' });
    const { entries } = await (await browser.open(new URL(`/api/orgs/${org.id}/audit`, ORIGIN))).json();
    expect(entries.map((entry: { what: string }) => entry.what)).toEqual(['org renamed', 'notebook moved in', 'notebook moved out', 'notebook made', 'org made']);
    // Deleting it now takes its notebook with it, to Recently deleted (since 0.10.3; deleting.test.ts).
    const refused = await post(browser, `/api/orgs/${org.id}/delete`, { name: 'Acme' });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe('Type its name, Acme Inc, to delete it.');
    const deleted = await post(browser, `/api/orgs/${org.id}/delete`, { name: 'acme inc' });
    expect(await deleted.json()).toMatchObject({ id: `org:${org.id}`, kind: 'org', title: 'Acme Inc', notebooks: 1 });
    expect((await browser.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN))).status).toBe(410);
  });

  it('find the notebook in a call’s path, its own or an organization’s', () => {
    expect(notebookPath('/api/n/inklog/section')).toEqual({ address: 'inklog', rest: '/section' });
    expect(notebookPath('/api/n/inklog')).toEqual({ address: 'inklog', rest: '' });
    expect(notebookPath('/api/o/acme/n/roadmap/files/assets/a.png')).toEqual({ address: 'acme/roadmap', rest: '/files/assets/a.png' });
    expect(notebookPath('/api/o/acme/n/roadmap/ws')).toEqual({ address: 'acme/roadmap', rest: '/ws' });
    // An organization's own address names no notebook in it (0.13.1).
    expect(notebookPath('/api/o/acme')).toEqual({ address: 'acme/', rest: '' });
    expect(notebookPath('/api/o/acme/x')).toBeUndefined();
    expect(notebookPath('/api/n/%E0%A4%A')).toBeUndefined();
  });
});

describe('through the door', () => {
  it('names an organization’s notebooks for AIs, makes one there with `in`, and tells an AI a notebook’s new name', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const library = c.notebooks.library;
    library.makeOrg(OWNER, acme);
    const claude = { person: OWNER, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };
    const tool = (name: string, args: Record<string, unknown> = {}) => callTool(c.env, claude, name, args);
    const made = await tool('create_notebook', { title: 'Roadmap', in: 'acme' });
    expect(made).toMatch(/^Made notebook "Roadmap" as acme\/roadmap\. Pass notebook: "acme\/roadmap" to the other tools\. Its private GitHub repo octo-notebooks\/acme-roadmap is being made in the background\.\n\n/);
    expect(made).toMatch(/notebooks: acme\/roadmap \(this one/);
    expect(await tool('map', { notebook: 'acme/roadmap' })).toMatch(/^Roadmap · 1 sections/);
    await expect(tool('create_notebook', { title: 'Plan', in: 'beta' })).rejects.toThrow('No organization "beta" here. Yours are: acme.');
    // Moved to the owner's own notebooks, an AI that uses its old address or its room still reaches it, and is told the new one first
    // (its address since 0.9.1, which T2a's live check found missing).
    library.move(OWNER, 'acme-roadmap', { kind: 'person', id: OWNER });
    expect(await tool('map', { notebook: 'acme/roadmap' })).toMatch(/^Note: "acme\/roadmap" is now called "roadmap"\. Pass notebook: "roadmap" from now on\.\n\nRoadmap · 1 sections/);
    expect(await tool('map', { notebook: 'acme-roadmap' })).toMatch(/^Note: "acme-roadmap" is now called "roadmap"\. Pass notebook: "roadmap" from now on\.\n\nRoadmap · 1 sections/);
  });
});
