/**
 * Review in an organization's notebooks (0.13.0, Design: Teams, T6a): people with Full access choose
 * whose commits need review, on the notebook's card; every call to its room carries the rule, from the
 * Worker alone; what waits is on the card for Home and the bell, and each answer is in the audit log.
 * And the library's storage 7. Tested on the library, and through the Worker as Karan, Priya, Ravi and
 * their AIs, with real rooms.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callTool } from '../src/door.js';
import { claimStorage } from '../src/durable-store.js';
import { REVIEW_HEADER, reviewFrom, withPerson } from '../src/editor-door.js';
import { LIBRARY_STORAGE, Library, type LibraryChange } from '../src/library.js';
import { Browser, type Cloud, ORIGIN, cloud, owner, post } from './apps.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const PRIYA = { id: '9001', login: 'priya', name: 'Priya Shah' };
const RAVI = { id: '9002', login: 'ravi', name: 'Ravi Rao' };
const acme = { name: 'Acme', slug: 'acme' };
const CLAUDE = 'https://claude.ai/oauth/client.json';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Acme with Priya a Member, its Roadmap, and a diary of Priya's own. */
async function acmeWithRoadmap() {
  const heard: LibraryChange[] = [];
  const library = new Library(nodeSql(), { rooms: { create: async () => 'made', adopt: async () => '', close: async () => undefined, access: async () => undefined }, onChange: (change) => void heard.push(change) });
  library.keepSettings(SETTINGS);
  const org = library.makeOrg(OWNER, acme);
  library.keepPerson(PRIYA);
  const link = library.inviteLink(OWNER, org.id);
  library.join(PRIYA.id, link.id, link.version);
  const roadmap = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
  const diary = await library.create({ title: 'Diary', by: 'Priya Shah', person: PRIYA.id });
  return { library, org, roadmap, diary, heard };
}

describe('whose commits need review in a notebook', () => {
  it('is for people with Full access to choose, in an organization’s notebooks only, and everyone who sees it learns it', async () => {
    const { library, org, roadmap, diary, heard } = await acmeWithRoadmap();
    expect(library.openFor(PRIYA.id, 'acme/roadmap')).not.toHaveProperty('review');
    expect(() => library.setReview(PRIYA.id, roadmap.id, 'everyone')).toThrow('Only people with Full access to Roadmap change whose commits need review.');
    heard.length = 0;
    expect(library.setReview(OWNER, roadmap.id, 'ais')).toMatchObject({ id: roadmap.id, review: 'ais' });
    // Open pages hear of the card at once, and the room with the very next call, a person's or an AI's.
    expect(heard).toEqual([{ type: 'card', card: expect.objectContaining({ id: roadmap.id, review: 'ais' }) }]);
    expect(library.cardsFor(PRIYA.id).find((card) => card.id === roadmap.id)).toMatchObject({ review: 'ais' });
    expect(library.openFor(PRIYA.id, 'acme/roadmap')).toMatchObject({ level: 'edit', review: 'ais' });
    const claude = { person: PRIYA.id, client: CLAUDE, app: 'Claude via claude.ai' };
    library.signedIn(claude, 'web', [CLAUDE]);
    expect(library.route('acme/roadmap', false, claude)).toMatchObject({ mode: 'edit', review: 'ais', org: 'Acme' });
    // The same choice again changes nothing, and logs nothing.
    library.setReview(OWNER, roadmap.id, 'ais');
    expect(heard).toHaveLength(1);
    library.setReview(OWNER, roadmap.id, 'everyone');
    expect(library.setReview(OWNER, roadmap.id, null)).not.toHaveProperty('review');
    expect(library.route('acme/roadmap', false, claude)).not.toHaveProperty('review');
    expect(library.auditLog(OWNER, org.id).entries.filter((entry) => entry.what === 'notebook review rule').map(({ name, was, now }) => `${name}: ${was} → ${now}`)).toEqual(['Roadmap: everyone → none', 'Roadmap: ais → everyone', 'Roadmap: none → ais']);
    expect(() => library.setReview(OWNER, roadmap.id, 'some' as never)).toThrow('Choose whose commits need review: AIs’, everyone’s, or nobody’s.');
    expect(() => library.setReview(PRIYA.id, diary.id, 'everyone')).toThrow('A notebook of your own is yours alone, so there is nobody else to review it. Its rule for AIs can have their commits wait for you.');
    expect(() => library.setReview('4242', roadmap.id, 'ais')).toThrow(`No notebook "${roadmap.id}".`);
  });

  it('stays where it was chosen: a notebook moved to one’s own, or to another organization, starts again without one', async () => {
    const { library, roadmap } = await acmeWithRoadmap();
    const beta = library.makeOrg(OWNER, { name: 'Beta', slug: 'beta' });
    library.setReview(OWNER, roadmap.id, 'everyone');
    expect(await library.move(OWNER, roadmap.id, { kind: 'org', id: beta.id })).not.toHaveProperty('review');
    library.setReview(OWNER, roadmap.id, 'ais');
    expect(await library.move(OWNER, roadmap.id, { kind: 'person', id: OWNER })).not.toHaveProperty('review');
    expect(library.openFor(OWNER, 'roadmap')).not.toHaveProperty('review');
  });

  it('is in the audit log with each commit a person approved or sent back, by its first line, and only an organization’s', async () => {
    const { library, org, roadmap, diary } = await acmeWithRoadmap();
    library.reviewed(roadmap.id, OWNER, { id: 'r7k2qa', how: 'approved', message: 'Set the Team price\n\nWith why.', by: 'Claude via claude.ai (Priya Shah)', number: 12 });
    library.reviewed(roadmap.id, OWNER, { id: 'r7k2qb', how: 'sent-back', message: 'Rewrite the FAQ', by: 'Priya Shah', note: `Use rupees, not dollars. ${'And why. '.repeat(60)}` });
    library.reviewed(diary.id, PRIYA.id, { id: 'r7k2qc', how: 'approved', message: 'Mine', by: 'Claude via claude.ai (Priya Shah)', number: 2 });
    library.reviewed('no-such-room', OWNER, { id: 'r7k2qd', how: 'approved', message: 'Gone', by: 'Priya Shah', number: 2 });
    const [back, approved] = library.auditLog(OWNER, org.id).entries;
    expect(approved).toMatchObject({ what: 'commit approved', name: 'Roadmap', who: { kind: 'person', id: OWNER, name: 'The Octocat' }, commit: { message: 'Set the Team price', by: 'Claude via claude.ai (Priya Shah)', number: 12 } });
    expect(back).toMatchObject({ what: 'commit sent back', name: 'Roadmap', commit: { message: 'Rewrite the FAQ', by: 'Priya Shah' } });
    expect(back!.commit!.note).toMatch(/^Use rupees, not dollars\. And why\. .*…$/);
    expect(back!.commit!.note!.length).toBeLessThanOrEqual(200);
    expect(library.auditLog(OWNER, org.id).entries.some((entry) => entry.commit?.message === 'Mine')).toBe(false);
  });
});

describe('the rule on its way to a room', () => {
  const at = new URL('/api/n/acme-roadmap/commit', ORIGIN);

  it('is the Worker’s to say: whatever a browser sent is replaced, and a rule the room can’t read has every commit wait', () => {
    const sent = new Request(at, { method: 'POST', headers: { [REVIEW_HEADER]: 'none' } });
    expect(reviewFrom(withPerson(sent, { person: PRIYA as never, issued: Date.now() }, 'edit', 'everyone'))).toBe('everyone');
    expect(reviewFrom(withPerson(sent, { person: PRIYA as never, issued: Date.now() }, 'edit', 'ais'))).toBe('ais');
    expect(reviewFrom(withPerson(new Request(at, { headers: { [REVIEW_HEADER]: 'everyone' } }), { person: PRIYA as never, issued: Date.now() }, 'edit'))).toBeUndefined();
    expect(withPerson(sent, { person: PRIYA as never, issued: Date.now() }).headers.has(REVIEW_HEADER)).toBe(false);
    expect(reviewFrom(new Request(at))).toBe('everyone');
    expect(reviewFrom(new Request(at, { headers: { [REVIEW_HEADER]: 'sometimes' } }))).toBe('everyone');
  });
});

describe('a review, through the Worker', () => {
  /** Signs someone in with GitHub, as the stand-in GitHub says they are. */
  async function signIn(c: Cloud, account: { id: string; login: string; name: string }): Promise<Browser> {
    c.github.addAccount(account.login, Number(account.id), 'User');
    c.github.signedIn = { id: Number(account.id), login: account.login, name: account.name };
    const browser = new Browser(c);
    const toGitHub = await browser.open(new URL('/signin', ORIGIN), { method: 'POST', body: new URLSearchParams({ next: '/' }) });
    await browser.open(c.github.authorize(new URL(toGitHub.headers.get('location')!)));
    return browser;
  }

  /** Acme's Roadmap with a Plan of two lines, committed; Priya Can edit it, Ravi Can review it. */
  async function roadmap() {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', acme)).json();
    const card = await (await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    const library = c.notebooks.library;
    for (const person of [PRIYA, RAVI]) {
      library.keepPerson(person);
      const link = library.inviteLink(OWNER, org.id);
      library.join(person.id, link.id, link.version);
    }
    await library.grant(OWNER, card.id, RAVI.id, 'review');
    const [priya, ravi] = [await signIn(c, PRIYA), await signIn(c, RAVI)];
    const at = '/api/o/acme/n/roadmap';
    const claude = { person: PRIYA.id, client: CLAUDE, app: 'Claude via claude.ai' };
    const tool = (name: string, args: Record<string, unknown>) => callTool(c.env, claude, name, { notebook: 'acme/roadmap', ...args });
    await tool('organize', { ops: [{ op: 'section', name: 'Plan' }] });
    await tool('patch', { path: 'plan', ops: [{ op: 'insert', after: null, type: 'p', text: 'Price: 999 a month.' }], commit: 'Start the plan' });
    const get = async (browser: Browser, path: string) => (await browser.open(new URL(`${at}/${path}`, ORIGIN))).json();
    // Home's cards, once the room has had its next look at whether it has something to report.
    const home = async (browser: Browser) => {
      c.notebooks.clock.now += 60_000;
      await c.notebooks.room(card.id).host.reportSoon();
      const { cards } = (await (await browser.open(new URL('/api/home', ORIGIN))).json()) as { cards: { id: string; review?: string; summary?: { held: number; waiting?: unknown[] } }[] };
      return cards.find((each) => each.id === card.id)!;
    };
    return { c, karan, priya, ravi, org, card, at, tool, get, home, library };
  }

  it('has an AI’s commit wait under the rule, shows who may answer what waits, approves it once, and logs who did', async () => {
    const { karan, priya, ravi, org, card, at, tool, get, home, library } = await roadmap();
    expect((await post(priya, `/api/notebooks/${card.id}/review`, { rule: 'ais' })).status).toBe(400);
    expect((await post(karan, `/api/notebooks/${card.id}/review`, { rule: 'sometimes' })).status).toBe(400);
    expect(await (await post(karan, `/api/notebooks/${card.id}/review`, { rule: 'ais' })).json()).toMatchObject({ id: card.id, review: 'ais' });
    const said = await tool('patch', { path: 'plan', ops: [{ op: 'insert', after: null, type: 'p', text: 'Launch in March.' }], commit: 'Set the date' });
    expect(said).toContain('⏸ held the changes to plan for review: every AI commit here waits until someone who can review it approves');
    const { waiting, review } = (await get(priya, 'repo')) as { waiting: { id: string; version: number; message: string }[]; review?: string };
    // Her page knows the rule from its first call, before the library's cards are in.
    expect(review).toBe('ais');
    expect(waiting).toEqual([expect.objectContaining({ message: 'Set the date', version: 1, yours: true, by: expect.objectContaining({ kind: 'agent', name: 'Claude via claude.ai' }) })]);
    // Home's card says what waits, with whose AI asked, so each person's bell counts what they may answer.
    expect((await home(karan)).summary).toMatchObject({ held: 1, waiting: [{ id: waiting[0]!.id, message: 'Set the date', by: { kind: 'agent', of: { id: PRIYA.id, name: 'Priya Shah' } }, ai: true, count: 1, sections: ['Plan'] }], recent: [{ title: 'Plan', waits: true }] });
    const page = (await get(priya, `review?id=${waiting[0]!.id}`)) as { sections: { title: string; changes: { kind: string }[] }[] };
    expect(page.sections.map(({ title, changes }) => [title, changes.map((change) => change.kind)])).toEqual([['Plan', ['added']]]);
    // Priya, with Can edit, no longer approves her own AI here; Ravi, who Can review, does.
    const answer = { id: waiting[0]!.id, version: 1, answer: 'approve' };
    const refused = await post(priya, `${at}/review`, answer);
    expect(refused.status).toBe(403);
    const approved = await post(ravi, `${at}/review`, answer);
    expect(approved.status).toBe(200);
    const again = await post(karan, `${at}/review`, answer);
    expect(again.status).toBe(400);
    expect((await again.json()).error).toContain('Ravi Rao');
    const { commits, waiting: left } = (await get(priya, 'repo')) as { commits: { message: string; reviewedBy?: string }[]; waiting?: unknown[] };
    expect(left ?? []).toEqual([]);
    expect(commits[0]).toMatchObject({ message: 'Set the date', author: 'Priya Shah', reviewedBy: 'Ravi Rao' });
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'commit approved', name: 'Roadmap', who: { kind: 'person', id: RAVI.id }, commit: { message: 'Set the date', by: 'Claude via claude.ai (Priya Shah)', number: 3 } });
  });

  it('has everyone’s commit wait but a reviewer’s, and sends it back with a note its writer, or their AI, reads next', async () => {
    const { karan, priya, ravi, org, card, at, tool, get, library } = await roadmap();
    await post(karan, `/api/notebooks/${card.id}/review`, { rule: 'everyone' });
    // Priya's own words wait too.
    expect((await post(priya, `${at}/sections`, { title: 'FAQ' })).status).toBe(200);
    const asked = await (await post(priya, `${at}/commit`, { message: 'Start the FAQ' })).json();
    expect(asked).toEqual({ commit: null, asked: expect.stringMatching(/^r[0-9a-z]{5}$/) });
    // Ravi, who can review, never waits.
    expect((await post(ravi, `${at}/sections`, { title: 'Ravi’s notes' })).status).toBe(200);
    const went = await (await post(ravi, `${at}/commit`, { message: 'Start my notes' })).json();
    expect(went).toMatchObject({ commit: { message: 'Start my notes' } });
    // An AI's waits as well, and hears why it came back on its next call.
    await tool('patch', { path: 'plan', ops: [{ op: 'insert', after: null, type: 'p', text: 'Price: $29 a month.' }], commit: 'Set the Team price' });
    const { waiting } = (await get(ravi, 'repo')) as { waiting: { id: string; version: number; message: string }[] };
    const [mine, ais] = [waiting.find((each) => each.id === asked.asked)!, waiting.find((each) => each.message === 'Set the Team price')!];
    expect(mine).toMatchObject({ message: 'Start the FAQ', version: 1, by: { kind: 'person', id: PRIYA.id, name: 'Priya Shah' } });
    expect((await post(ravi, `${at}/review`, { id: ais.id, version: ais.version, answer: 'send-back', note: 'Use rupees, not dollars.' })).status).toBe(200);
    expect(await tool('read', { path: 'plan' })).toContain('Ravi Rao sent back your commit "Set the Team price": "Use rupees, not dollars."');
    expect((await get(priya, 'repo')) as { sentBack?: unknown[] }).toMatchObject({ sentBack: [{ message: 'Set the Team price', note: 'Use rupees, not dollars.', from: { name: 'Ravi Rao' } }] });
    // Taking back one's own is nobody's answer, so the log says nothing of it.
    expect((await post(priya, `${at}/review`, { id: mine.id, version: mine.version, answer: 'take-back' })).status).toBe(200);
    expect(library.auditLog(OWNER, org.id).entries.filter((entry) => entry.commit).map(({ what, commit }) => [what, commit!.message, commit!.note])).toEqual([['commit sent back', 'Set the Team price', 'Use rupees, not dollars.']]);
  });

  it('lets commits in again once the rule is gone, and what waited still waits for a person’s answer', async () => {
    const { karan, card, at, tool, get } = await roadmap();
    await post(karan, `/api/notebooks/${card.id}/review`, { rule: 'ais' });
    await tool('patch', { path: 'plan', ops: [{ op: 'insert', after: null, type: 'p', text: 'Launch in March.' }], commit: 'Set the date' });
    expect(await (await post(karan, `/api/notebooks/${card.id}/review`, { rule: null })).json()).not.toHaveProperty('review');
    expect(await tool('patch', { path: 'about', ops: [{ op: 'insert', after: null, type: 'p', text: 'What we build.' }], commit: 'Say what it is' })).toContain('✓ committed #3: Say what it is');
    const { waiting } = (await get(karan, 'repo')) as { waiting: { id: string; version: number }[] };
    expect(waiting).toHaveLength(1);
    expect((await post(karan, `${at}/review`, { ...waiting[0], answer: 'approve' })).status).toBe(200);
  });
});

describe('the library’s storage 7 (0.13.0)', () => {
  it('opens a library 0.12.2 kept, changing nothing in it, and 0.12.2 then refuses it', async () => {
    expect(LIBRARY_STORAGE).toBe(7);
    const sql = nodeSql();
    const make = () => new Library(sql, { rooms: { create: async () => 'made', adopt: async () => '' } });
    const before = make();
    before.keepSettings(SETTINGS);
    const org = before.makeOrg(OWNER, acme);
    await before.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    // As 0.12.2 left it: storage 6, and no notebook with a review rule.
    sql.exec("UPDATE settings SET value = '6' WHERE key = 'storage'");
    const library = make();
    library.keepSettings(SETTINGS);
    expect(sql.exec("SELECT value FROM settings WHERE key = 'storage'").toArray()[0]?.value).toBe('7');
    expect(library.cards().map(({ id, review }) => ({ id, review }))).toEqual([{ id: 'acme-roadmap', review: undefined }]);
    // 0.12.2 reads up to 6, so it changes nothing in this library, and lets no commit past a review.
    expect(() => claimStorage(sql, 'settings', 6, 'Quillipi’s library')).toThrow('Quillipi’s library was saved by a newer Quillipi (storage version 7; this one reads up to 6).');
  });
});
