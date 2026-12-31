/**
 * Deleting (0.10.3, Design: Teams, T3c): a notebook, by people with Full access, or an organization,
 * by its Owners, with its name typed; everyone loses it at once, their pages close and their AIs are
 * told what happened and until when; it waits 30 days in Recently deleted, where those who may
 * restore it as it was; then Quillipi erases its rooms, each once GitHub has every commit, or a week
 * later whatever its backup, and a room erased never holds another notebook. Tested on the library,
 * on the rooms, and through the Worker as browsers and AIs use it.
 */
import { CLOSE_NO_ACCESS, type NotebookSummary, isoDay } from '@inklog/core';
import { initNotebook } from '@inklog/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DurableStore, ROOM_STORAGE } from '../src/durable-store.js';
import { withPerson } from '../src/editor-door.js';
import type { Env } from '../src/env.js';
import { ERASE_PER_RUN, ERASE_RETRY_MS, type EraseResult, LIBRARY_STORAGE, Library, type LibraryChange } from '../src/library.js';
import { ERASED_KEY, NotebookHost } from '../src/notebook-host.js';
import { NotebookObject } from '../src/notebook-object.js';
import { Browser, MCP, ORIGIN, cloud, owner, post } from './apps.js';
import { FakeCloud } from './fake-cloud.js';
import { FakeGitHub } from './fake-github.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const PRIYA = { id: '9001', login: 'priya', name: 'Priya Shah' };
const RAVI = { id: '9002', login: 'ravi', name: 'Ravi Rao' };
const SANA = { id: '9003', login: 'sana', name: 'Sana Iyer' };
const DAY = 24 * 60 * 60_000;
const T0 = Date.UTC(2026, 11, 16, 9);
const acme = { name: 'Acme', slug: 'acme' };
const priyasClaude = { person: PRIYA.id, client: 'https://claude.ai/oauth/client.json', app: 'Claude via claude.ai' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/**
 * A library with what it told the rooms, Home's connections and its alarm. Each room erases when
 * asked, as GitHub had all of it, unless `answers` says otherwise for that room.
 */
function shelf(clock = { now: T0 }) {
  const changes: LibraryChange[] = [];
  const closed: { room: string; person: string; code: number; reason: string }[] = [];
  const closedAll: { room: string; code: number; reason: string }[] = [];
  const asked: { room: string; force: boolean }[] = [];
  const answers = new Map<string, EraseResult | Error>();
  const alarms: number[] = [];
  const library = new Library(nodeSql(), {
    rooms: {
      create: async () => 'made',
      adopt: async () => 'Imported.',
      close: async (room, person, code, reason) => void closed.push({ room, person, code, reason }),
      access: async () => {},
      closeAll: async (room, code, reason) => void closedAll.push({ room, code, reason }),
      erase: async (room, force) => {
        asked.push({ room, force });
        const answer = answers.get(room) ?? { erased: true, onGitHub: true };
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
    now: () => clock.now,
    // Letters and invites have tests of their own (inbox.test.ts).
    onChange: (change) => change.type !== 'inbox' && change.type !== 'invites' && changes.push(change),
    schedule: async (time) => void alarms.push(time),
  });
  library.keepSettings(SETTINGS);
  const reset = () => {
    for (const list of [changes, closed, closedAll, asked, alarms] as unknown[][]) list.length = 0;
  };
  return { library, clock, changes, closed, closedAll, asked, answers, alarms, reset };
}

/** Acme with Priya as a Member and Ravi as an Admin, and Acme's Roadmap and Pricing, made by the owner. */
async function acmeWithPeople(clock?: { now: number }) {
  const all = shelf(clock);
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
  all.reset();
  return { ...all, org, space, roadmap, pricing };
}

/** Someone outside Acme, shared a notebook with, signs in and joins as its Guest. */
async function guestOf(library: Library, room: string, person: { id: string; login: string; name: string }, level: 'view' | 'edit' | 'review' = 'edit') {
  await library.shareWith(OWNER, room, { id: person.id, login: person.login, name: person.name }, level);
  library.keepPerson(person);
  const [view] = library.waiting(person.id);
  return library.join(person.id, view!.invite.id);
}

const summary = (over: Partial<NotebookSummary> = {}): NotebookSummary =>
  ({ title: 'Roadmap', sections: 3, commits: 7, uncommitted: 2, backup: { state: 'backed-up', text: 'Backed up to GitHub.' }, ...over }) as NotebookSummary;

describe('deleting a notebook', () => {
  it('is for people with Full access, with its title typed, and everyone who could see it loses it at once', async () => {
    const { library, org, roadmap, changes, closedAll, alarms } = await acmeWithPeople();
    await expect(library.deleteNotebook(PRIYA.id, roadmap.id, 'Roadmap')).rejects.toThrow('Only people with Full access to Roadmap can delete it.');
    expect(() => library.deletePreview(PRIYA.id, roadmap.id)).toThrow('Only people with Full access to Roadmap can delete it.');
    library.update(roadmap.id, summary());
    expect(library.deletePreview(RAVI.id, roadmap.id)).toEqual({ people: 3, uncommitted: 2, backup: { state: 'backed-up', text: 'Backed up to GitHub.' } });
    await expect(library.deleteNotebook(OWNER, roadmap.id, 'Roadmp')).rejects.toThrow('Type its name, Roadmap, to delete it.');
    changes.length = 0;

    // Its name is typed as GitHub asks for a repo's: spaces and case aside.
    const item = await library.deleteNotebook(OWNER, roadmap.id, '  roadmap ');
    expect(item).toEqual({
      id: roadmap.id,
      kind: 'notebook',
      title: 'Roadmap',
      colour: roadmap.colour,
      space: { kind: 'org', id: org.id },
      org: { id: org.id, slug: 'acme', name: 'Acme', colour: org.colour },
      address: 'acme/roadmap',
      at: T0,
      by: { id: OWNER, name: 'The Octocat' },
      until: T0 + 30 * DAY,
      sections: 3,
      commits: 7,
      uncommitted: 2,
      backup: { state: 'backed-up', text: 'Backed up to GitHub.' },
    });
    expect(library.card(roadmap.id)).toBeUndefined();
    for (const person of [OWNER, PRIYA.id, RAVI.id]) expect(library.cardsFor(person).map((card) => card.title)).toEqual(['Pricing']);
    // Home hears it went, for those who could see it; Recently deleted, for those who may restore it.
    expect(changes).toEqual([
      { type: 'removed', id: roadmap.id, lost: [OWNER, PRIYA.id, RAVI.id] },
      { type: 'trash', people: [OWNER, RAVI.id] },
    ]);
    expect(library.messageFor(RAVI.id, changes[1]!)).toEqual({ type: 'deleted', items: [item] });
    expect(library.messageFor(PRIYA.id, changes[1]!)).toBeUndefined();
    // Every page open in it closes, saying why.
    expect(closedAll).toEqual([{ room: roadmap.id, code: CLOSE_NO_ACCESS, reason: 'The Octocat deleted Roadmap. People with Full access to it can restore it within 30 days.' }]);
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ who: { kind: 'person', id: OWNER }, what: 'notebook deleted', name: 'Roadmap' });
    // Erasing is asked for on its day.
    expect(alarms).toEqual([T0 + 30 * DAY]);
  });

  it('lists it in Recently deleted only for those who may restore it: its own person, or Full access in its organization', async () => {
    const { library, clock, roadmap, space } = await acmeWithPeople();
    const diary = await library.create({ title: 'Diary', by: 'The Octocat', person: OWNER });
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'full');
    // A Member with Full access deletes it, and may restore it.
    await library.deleteNotebook(PRIYA.id, roadmap.id, 'Roadmap');
    clock.now += 60_000;
    await library.deleteNotebook(OWNER, diary.id, 'Diary');
    // The latest deleted first.
    expect(library.deletedFor(OWNER).map((each) => each.title)).toEqual(['Diary', 'Roadmap']);
    expect(library.deletedFor(PRIYA.id)).toEqual([expect.objectContaining({ title: 'Roadmap', by: { id: PRIYA.id, name: 'Priya Shah' }, space })]);
    expect(library.deletedFor(RAVI.id).map((each) => each.title)).toEqual(['Roadmap']);
    // Someone whose person's notebook it isn't learns nothing of it.
    await expect(library.restore(RAVI.id, diary.id)).rejects.toThrow('That isn’t in your Recently deleted any more.');
  });

  it('frees its name in its space at once, and never gives its room to another notebook', async () => {
    const { library, roadmap, space } = await acmeWithPeople();
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    const again = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space });
    expect(again).toMatchObject({ name: 'roadmap', id: 'acme-roadmap-2' });
    await expect(library.add({ repo: 'octo-notebooks/acme-roadmap', by: 'The Octocat' })).rejects.toThrow('The notebook acme-roadmap was deleted and waits in Recently deleted: restore it there instead.');
  });

  it('tells those who could see it what happened, by whom and until when, at its address, its room and its title, and nobody else', async () => {
    const { library, roadmap } = await acmeWithPeople();
    library.keepPerson(SANA);
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    const said = 'Roadmap (acme/roadmap) was deleted by The Octocat on 2026-12-16. People with Full access to it can restore it from Recently deleted until 2027-01-15 (UTC); after that Quillipi erases its copy here.';
    for (const name of ['acme/roadmap', 'acme-roadmap', 'Roadmap']) {
      expect(() => library.route(name, false, priyasClaude), name).toThrow(said);
    }
    expect(library.session(PRIYA.id, T0, 'acme/roadmap').deleted).toEqual({ kind: 'notebook', title: 'Roadmap', by: 'The Octocat', at: T0, until: T0 + 30 * DAY, restore: false, address: 'acme/roadmap' });
    expect(library.session(RAVI.id, T0, 'acme/roadmap').deleted).toMatchObject({ restore: true });
    // Someone outside Acme is told nothing is there.
    expect(library.session(SANA.id, T0, 'acme/roadmap').deleted).toBeUndefined();
  });

  it('keeps a Guest whose only notebook it was, and gives it back to them with Restore', async () => {
    const { library, org, roadmap, closed } = await acmeWithPeople();
    await guestOf(library, roadmap.id, SANA, 'review');
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    expect(library.orgs.role(SANA.id, org.id)).toBe('guest');
    expect(closed.filter((close) => close.person === SANA.id)).toEqual([]);
    const restored = await library.restore(RAVI.id, roadmap.id);
    expect(restored.card).toMatchObject({ id: roadmap.id, address: 'acme/roadmap', access: { level: 'full' } });
    expect(library.levelOf(SANA.id, library.card(roadmap.id)!)).toBe('review');
  });
});

describe('restoring', () => {
  it('brings a notebook back as it was, with its people’s own levels, under another name when one took its own', async () => {
    const { library, org, roadmap, space, changes } = await acmeWithPeople();
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'full');
    library.update(roadmap.id, summary());
    await library.deleteNotebook(PRIYA.id, roadmap.id, 'Roadmap');
    await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space });
    changes.length = 0;
    const restored = await library.restore(RAVI.id, roadmap.id);
    expect(restored).toEqual({ card: expect.objectContaining({ id: roadmap.id, title: 'Roadmap', name: 'roadmap-2', address: 'acme/roadmap-2', summary: summary() }), renamed: 'acme/roadmap-2' });
    expect(library.levelOf(PRIYA.id, library.card(roadmap.id)!)).toBe('full');
    expect(changes.map((change) => change.type)).toEqual(['card', 'trash']);
    expect(library.deletedFor(OWNER)).toEqual([]);
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ who: { kind: 'person', id: RAVI.id }, what: 'notebook restored', name: 'Roadmap', now: 'roadmap-2' });
    // It is gone from Recently deleted, so a second Restore finds nothing.
    await expect(library.restore(RAVI.id, roadmap.id)).rejects.toThrow('That isn’t in your Recently deleted any more.');
  });

  it('gives levels back only to those still in its organization, a Guest’s at most Can review', async () => {
    const { library, org, roadmap, pricing } = await acmeWithPeople();
    await library.setRole(OWNER, org.id, RAVI.id, 'member');
    await library.grant(OWNER, pricing.id, PRIYA.id, 'view');
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'full');
    await library.grant(OWNER, roadmap.id, RAVI.id, 'full');
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    // While it waits, Ravi leaves and Priya becomes a Guest, who keeps what is shared with her there.
    await library.leave(RAVI.id, org.id);
    await library.setRole(OWNER, org.id, PRIYA.id, 'guest');
    expect(library.orgs.role(PRIYA.id, org.id)).toBe('guest');
    await library.restore(OWNER, roadmap.id);
    // Ravi, gone from Acme, gets nothing back; Priya, now a Guest, Can review.
    expect(library.accessList(OWNER, roadmap.id).people.map((person) => `${person.id} ${person.level}`)).toEqual([`${OWNER} full`, `${PRIYA.id} review`]);
  });

  it('is refused to anyone who may not restore it', async () => {
    const { library, roadmap } = await acmeWithPeople();
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    await expect(library.restore(PRIYA.id, roadmap.id)).rejects.toThrow('That isn’t in your Recently deleted any more.');
    await expect(library.restore(OWNER, 'nothing-here')).rejects.toThrow('That isn’t in your Recently deleted any more.');
  });
});

describe('erasing', () => {
  it('erases a notebook on its day, keeps its room from ever holding another, and forgets it', async () => {
    const { library, clock, org, roadmap, space, asked, changes, alarms } = await acmeWithPeople();
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    // Nobody may name it again until it is erased.
    expect(() => library.route('acme/roadmap', false, priyasClaude)).toThrow('Roadmap (acme/roadmap) was deleted by The Octocat on 2026-12-16.');
    clock.now = T0 + 30 * DAY - 1;
    await library.eraseDue();
    expect(asked).toEqual([]);
    changes.length = 0;
    clock.now = T0 + 30 * DAY;
    await library.eraseDue();
    expect(asked).toEqual([{ room: roadmap.id, force: false }]);
    expect(library.deletedFor(OWNER)).toEqual([]);
    expect(changes).toEqual([{ type: 'trash', people: [OWNER, RAVI.id] }]);
    expect(library.auditLog(OWNER, org.id).entries[0]).toEqual(expect.objectContaining({ who: { kind: 'quillipi' }, what: 'notebook erased', name: 'Roadmap', now: 'backed up' }));
    expect(alarms.at(-1)).toBe(T0 + 30 * DAY); // asked for nothing more: nothing waits
    // An AI naming it now hears only what exists.
    expect(() => library.route('acme/roadmap', false, priyasClaude)).toThrow('No notebook "acme/roadmap". The notebooks here are: acme/pricing.');
    expect((await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space })).id).toBe('acme-roadmap-2');
    await expect(library.add({ repo: 'acme-roadmap', by: 'The Octocat' })).rejects.toThrow(
      'A notebook here called acme-roadmap was deleted, and its copy erased; its room is never used again. To bring its history back from GitHub, rename the repo there, then add it by its new name.',
    );
  });

  it('then takes out, as Quillipi, a Guest it leaves with no notebook here', async () => {
    const { library, clock, org, roadmap, changes } = await acmeWithPeople();
    await guestOf(library, roadmap.id, SANA);
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    expect(library.standing(SANA.id)).toBe('member');
    clock.now = T0 + 30 * DAY;
    changes.length = 0;
    await library.eraseDue();
    expect(library.orgs.role(SANA.id, org.id)).toBeUndefined();
    expect(library.standing(SANA.id)).toBe('none');
    expect(library.auditLog(OWNER, org.id).entries.slice(0, 2)).toEqual([
      expect.objectContaining({ who: { kind: 'quillipi' }, what: 'guest out', about: expect.objectContaining({ id: SANA.id }) }),
      expect.objectContaining({ who: { kind: 'quillipi' }, what: 'notebook erased', name: 'Roadmap' }),
    ]);
    expect(changes).toContainEqual({ type: 'closed', person: SANA.id, code: CLOSE_NO_ACCESS, reason: 'No notebook in Acme is shared with you any more, and it was your last organization here.' });
  });

  it('waits for a push on its way, an hour at a time, and after a week erases it whatever its backup', async () => {
    const { library, clock, roadmap, asked, answers, changes, alarms } = await acmeWithPeople();
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    answers.set(roadmap.id, { waiting: 'Pushing 2 commits to GitHub.' });
    clock.now = T0 + 30 * DAY;
    changes.length = 0;
    await library.eraseDue();
    expect(library.deletedFor(OWNER)).toEqual([expect.objectContaining({ waiting: 'Pushing 2 commits to GitHub.' })]);
    expect(changes).toEqual([{ type: 'trash', people: [OWNER, RAVI.id] }]);
    expect(alarms.at(-1)).toBe(clock.now + ERASE_RETRY_MS);
    // Not before its hour.
    clock.now += ERASE_RETRY_MS - 1;
    await library.eraseDue();
    expect(asked).toHaveLength(1);
    // An hour later it asks again; still waiting for the same push, so Recently deleted hears nothing new.
    clock.now += 1;
    changes.length = 0;
    await library.eraseDue();
    expect(asked).toHaveLength(2);
    expect(changes).toEqual([]);
    // A week after its day: whatever its backup.
    answers.set(roadmap.id, { erased: true, onGitHub: false });
    clock.now = T0 + 37 * DAY;
    await library.eraseDue();
    expect(asked.at(-1)).toEqual({ room: roadmap.id, force: true });
    expect(library.deletedFor(OWNER)).toEqual([]);
    expect(library.auditLog(OWNER, library.orgsOf(OWNER)[0]!.id).entries[0]).toMatchObject({ what: 'notebook erased', now: 'not backed up' });
  });

  it('tries a room it couldn’t reach an hour later, and one that fails stops none of the others', async () => {
    const { library, clock, roadmap, pricing, asked, answers } = await acmeWithPeople();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    clock.now += 60_000;
    await library.deleteNotebook(OWNER, pricing.id, 'Pricing');
    answers.set(roadmap.id, new Error('Durable Object reset'));
    clock.now = T0 + 30 * DAY + 60_000;
    await library.eraseDue();
    expect(asked.map((ask) => ask.room)).toEqual([roadmap.id, pricing.id]);
    expect(library.deletedFor(OWNER)).toEqual([expect.objectContaining({ id: roadmap.id, waiting: 'Its room couldn’t be reached. Quillipi tries again in an hour.' })]);
    answers.delete(roadmap.id);
    clock.now += ERASE_RETRY_MS;
    await library.eraseDue();
    expect(library.deletedFor(OWNER)).toEqual([]);
  });

  it('erases at most 20 rooms a run and carries on soon after, and an organization goes for good once all its rooms are', async () => {
    const clock = { now: T0 };
    const { library, org, space, asked, changes, alarms } = await acmeWithPeople(clock);
    // Roadmap and Pricing, and 19 more, over two days: a person makes at most 20 notebooks a day.
    for (let n = 0; n < 19; n++) {
      if (n === 10) clock.now += DAY;
      await library.create({ title: `Notes ${n}`, by: 'The Octocat', person: OWNER, space });
    }
    await library.setRole(OWNER, org.id, RAVI.id, 'owner');
    clock.now = T0 + 2 * DAY;
    await library.deleteOrg(RAVI.id, org.id, 'Acme');
    expect(library.slugCheck(OWNER, 'acme').free).toBe(false);
    clock.now = T0 + 32 * DAY;
    await library.eraseDue();
    expect(asked).toHaveLength(ERASE_PER_RUN);
    expect(alarms.at(-1)).toBe(clock.now + 10_000);
    // Still waiting, so its Owners still come in.
    expect(library.standing(RAVI.id)).toBe('member');
    await library.eraseDue(clock.now + 10_000);
    expect(asked).toHaveLength(21);
    expect(new Set(asked.map((ask) => ask.room)).size).toBe(21);
    // Gone for good: its address is free, and an Owner with nowhere else can't come in any more, and is told why.
    expect(library.deletedFor(RAVI.id)).toEqual([]);
    expect(library.slugCheck(OWNER, 'acme')).toEqual({ free: true });
    expect(library.standing(RAVI.id)).toBe('none');
    expect(library.standing(PRIYA.id)).toBe('none');
    expect(changes).toContainEqual({ type: 'closed', person: RAVI.id, code: CLOSE_NO_ACCESS, reason: 'Acme was erased after 30 days in Recently deleted, and it was your last organization here.' });
    // The owner of this Quillipi is never closed out.
    expect(changes.filter((change) => change.type === 'closed' && change.person === OWNER)).toEqual([]);
  });
});

describe('deleting an organization', () => {
  it('says what goes with it and who can’t come in until it is restored, for its Owners only', async () => {
    const { library, org, roadmap } = await acmeWithPeople();
    await guestOf(library, roadmap.id, SANA);
    library.update(roadmap.id, summary({ uncommitted: 3, backup: { state: 'stopped', text: 'Stopped.' } as NotebookSummary['backup'] }));
    expect(() => library.orgDeletePreview(RAVI.id, org.id)).toThrow('Only an Owner of Acme can delete it.');
    // Priya, Ravi and Sana are in no other organization; the owner of this Quillipi always comes in.
    expect(library.orgDeletePreview(OWNER, org.id)).toEqual({ notebooks: 2, people: 3, guests: 1, alone: 3, uncommitted: 3, notBackedUp: ['Pricing', 'Roadmap'] });
    // An Owner who isn't the owner of this Quillipi may still come in while it waits, so isn't counted.
    await library.setRole(OWNER, org.id, RAVI.id, 'owner');
    expect(library.orgDeletePreview(RAVI.id, org.id).alone).toBe(2);
  });

  it('takes its people out at once, closes out those with nowhere else, and keeps its Owners able to come in to restore it', async () => {
    const { library, org, roadmap, pricing, changes, closedAll } = await acmeWithPeople();
    await library.setRole(OWNER, org.id, RAVI.id, 'owner');
    const beta = library.makeOrg(OWNER, { name: 'Beta', slug: 'beta' });
    const link = library.inviteLink(OWNER, beta.id);
    library.join(RAVI.id, link.id, link.version);
    changes.length = 0;
    const item = await library.deleteOrg(RAVI.id, org.id, 'ACME');
    // Neither notebook has told of a backup, so its row warns of both.
    expect(item).toMatchObject({ id: `org:${org.id}`, kind: 'org', title: 'Acme', notebooks: 2, people: 3, guests: 0, notBackedUp: ['Pricing', 'Roadmap'], by: { id: RAVI.id, name: 'Ravi Rao' }, until: T0 + 30 * DAY });
    expect(changes.slice(0, 2)).toEqual([
      { type: 'org-removed', id: org.id, members: [OWNER, PRIYA.id, RAVI.id] },
      { type: 'trash', people: [OWNER, RAVI.id] },
    ]);
    expect(changes).toContainEqual({ type: 'closed', person: PRIYA.id, code: CLOSE_NO_ACCESS, reason: 'Ravi Rao deleted Acme, your last organization here. Its Owners can restore it within 30 days.' });
    expect(closedAll.map((close) => close.room).sort()).toEqual([pricing.id, roadmap.id].sort());
    expect(closedAll[0]!.reason).toBe('Ravi Rao deleted Acme. Its Owners can restore it within 30 days.');
    expect(library.standing(PRIYA.id)).toBe('none');
    expect(library.standing(RAVI.id)).toBe('member');
    expect(library.orgsOf(RAVI.id).map((each) => each.id)).toEqual([beta.id]);
    // Priya's AI hears why.
    expect(() => library.access(priyasClaude)).toThrow(
      'Acme, Priya Shah’s last organization here, was deleted by Ravi Rao on 2026-12-16, so Claude via claude.ai can’t use its notebooks. Its Owners can restore it from Recently deleted until 2027-01-15 (UTC).',
    );
    // The app says the same when she opens it.
    expect(library.session(PRIYA.id, T0)).toMatchObject({ standing: 'none', lastOrg: { org: 'Acme', by: 'Ravi Rao', at: T0, until: T0 + 30 * DAY } });
    // An Owner with nowhere else still comes in, to restore it.
    await library.leave(RAVI.id, beta.id);
    expect(library.standing(RAVI.id)).toBe('member');
    expect(library.deletedFor(RAVI.id)).toEqual([expect.objectContaining({ id: `org:${org.id}` })]);
    expect(library.deletedFor(PRIYA.id)).toEqual([]);
  });

  it('names it as why someone can’t come in only while it is: not once they left another organization after it was deleted', async () => {
    const { library, clock, org } = await acmeWithPeople();
    const beta = library.makeOrg(OWNER, { name: 'Beta', slug: 'beta' });
    const link = library.inviteLink(OWNER, beta.id);
    library.join(PRIYA.id, link.id, link.version);
    await library.deleteOrg(OWNER, org.id, 'Acme');
    expect(library.standing(PRIYA.id)).toBe('member');
    clock.now += 60_000;
    await library.leave(PRIYA.id, beta.id);
    expect(library.standing(PRIYA.id)).toBe('none');
    expect(library.lastOrgDeleted(PRIYA.id)).toBeUndefined();
    expect(() => library.access(priyasClaude)).toThrow('Priya Shah isn’t in this Quillipi any more, so Claude via claude.ai can’t use its notebooks. Someone in it can invite them again.');
  });

  it('restores it with its notebooks, people in their roles, invites that haven’t ended, and audit log', async () => {
    const { library, org, roadmap, changes } = await acmeWithPeople();
    await library.grant(OWNER, roadmap.id, PRIYA.id, 'full');
    const link = library.inviteLink(OWNER, org.id);
    await library.deleteOrg(OWNER, org.id, 'Acme');
    changes.length = 0;
    const restored = await library.restore(OWNER, `org:${org.id}`);
    expect(restored.org).toMatchObject({ id: org.id, slug: 'acme', name: 'Acme', role: 'owner', members: 3 });
    expect(changes[0]).toEqual({ type: 'org-restored', id: org.id, members: [OWNER, PRIYA.id, RAVI.id] });
    expect(library.cardsFor(PRIYA.id).map((card) => `${card.address} ${card.access.level}`).sort()).toEqual(['acme/pricing edit', 'acme/roadmap full']);
    expect(library.standing(PRIYA.id)).toBe('member');
    expect(library.inviteView(link.id)?.invite.id).toBe(link.id);
    expect(library.auditLog(OWNER, org.id).entries.slice(0, 2)).toEqual([
      expect.objectContaining({ what: 'org restored', name: 'Acme' }),
      expect.objectContaining({ what: 'org deleted', name: 'Acme' }),
    ]);
    expect(library.slugCheck(OWNER, 'acme').free).toBe(false);
    // Everyone's Home hears of it again.
    expect(library.messagesFor(PRIYA.id, changes[0]!).map((message) => message.type)).toEqual(['orgs', 'cards']);
  });
});

describe('a deleted notebook’s room, while it waits', () => {
  it('keeps telling an organization’s row which of its notebooks aren’t backed up', async () => {
    const { library, org, roadmap, pricing } = await acmeWithPeople();
    library.update(pricing.id, summary({ title: 'Pricing' }));
    await library.deleteOrg(OWNER, org.id, 'Acme');
    expect(library.deletedFor(OWNER)[0]?.notBackedUp).toEqual(['Roadmap']);
    library.update(roadmap.id, summary());
    expect(library.deletedFor(OWNER)[0]?.notBackedUp).toBeUndefined();
  });

  it('keeps telling Recently deleted how its backup stands', async () => {
    const { library, roadmap, changes } = await acmeWithPeople();
    library.update(roadmap.id, summary({ backup: { state: 'pushing', text: 'Pushing 2 commits.' } as NotebookSummary['backup'] }));
    await library.deleteNotebook(OWNER, roadmap.id, 'Roadmap');
    changes.length = 0;
    library.update(roadmap.id, summary());
    expect(library.deletedFor(OWNER)[0]).toMatchObject({ backup: { state: 'backed-up' } });
    expect(changes).toEqual([{ type: 'trash', people: [OWNER, RAVI.id] }]);
    // The same again tells nobody.
    library.update(roadmap.id, summary({ commits: 8 }));
    expect(changes).toHaveLength(1);
  });
});

describe('the rooms', () => {
  it('erase only once GitHub has every commit, or with force, and never serve, start or import a notebook again', async () => {
    const github = new FakeGitHub({ owner: 'octo-notebooks' });
    const clock = { now: T0 };
    github.now = () => clock.now;
    const notebooks = new FakeCloud({ github, clock, worker: SETTINGS });
    const card = await notebooks.library.create({ title: 'Roadmap', by: 'The Octocat' });
    await notebooks.runAlarms();
    const host = () => notebooks.room(card.id).host;
    await host().runTool({ kind: 'agent', agent: 'Claude' } as never, 'organize', { ops: [{ op: 'section', name: 'Plan' }], commit: 'Add a plan' });
    // Its push is on its way: erasing waits, unless forced.
    expect(host().eraseCheck(false)).toEqual({ waiting: expect.stringMatching(/./) });
    await notebooks.runAlarms();
    expect(host().eraseCheck(false)).toEqual({ erase: true, onGitHub: true });
    const item = await notebooks.library.deleteNotebook(OWNER, card.id, 'Roadmap');
    expect(notebooks.closedAll).toEqual([{ room: card.id, code: CLOSE_NO_ACCESS, reason: 'The Octocat deleted Roadmap. People with Full access to it can restore it within 30 days.' }]);
    // The alarms moved the clock along: its day is 30 days after it was deleted.
    clock.now = item.until;
    await notebooks.library.eraseDue();
    expect(notebooks.erased).toEqual([card.id]);
    expect(await host().status()).toEqual({ exists: false, erased: true });
    await expect(host().runTool({ kind: 'agent', agent: 'Claude' } as never, 'map', {})).rejects.toThrow('roadmap was deleted, and its copy here erased. Its history stays in its GitHub repo.');
    expect(await host().create({ title: 'Roadmap' })).toBe('taken');
    await expect(host().adopt()).rejects.toThrow('was deleted, and its copy here erased');
    // Its repo on GitHub is never deleted.
    expect(github.repos.has(card.id)).toBe(true);
    // Asked again, it answers as before.
    expect(await notebooks.eraseRoom(card.id, false)).toEqual({ erased: true, onGitHub: true });
  });

  it('serve a notebook that a release from before 0.10.3, rolled back to, started in a room after its erase', async () => {
    const person = { name: 'The Octocat', email: 'k@example.com' };
    const store = new DurableStore(nodeSql(), person);
    store.setMeta(ERASED_KEY, JSON.stringify({ at: T0, onGitHub: true }));
    const host = new NotebookHost(store, 'roadmap', person);
    expect(host.erased()).toEqual({ at: T0, onGitHub: true });
    // 0.10.2 knows no mark: it sees an empty room, and starts a notebook there.
    await initNotebook(store, { name: 'Roadmap', person, starter: 'about' });
    expect(host.erased()).toBeUndefined();
    expect(await host.runTool({ kind: 'agent', agent: 'Claude' } as never, 'map', {})).toContain('Roadmap · 1 sections');
  });

  it('as Cloudflare runs them, close every page and take every byte with them, their alarm too, keeping one mark', async () => {
    const sql = nodeSql();
    let alarm: number | null = T0 + DAY;
    const deleted: string[] = [];
    const sockets = [new FakeSocket(['roadmap', 'person:583231']), new FakeSocket(['roadmap', 'person:9001'])];
    const ctx = {
      storage: {
        sql: { exec: (query: string, ...bindings: never[]) => sql.exec(query, ...bindings) },
        transactionSync: <T>(body: () => T) => sql.transaction(body),
        getAlarm: async () => alarm,
        setAlarm: async (time: number) => void (alarm = time),
        deleteAlarm: async () => void ((alarm = null), deleted.push('alarm')),
        deleteAll: async () => {
          for (const { name } of sql.exec("SELECT name FROM sqlite_master WHERE type = 'table'").toArray() as { name: string }[]) sql.exec(`DROP TABLE "${name}"`);
          deleted.push('all');
        },
      },
      acceptWebSocket: () => {},
      getWebSockets: () => sockets,
      getTags: (socket: FakeSocket) => socket.tags,
    };
    const env = { COMMIT: 'abc1234', ...SETTINGS, LIBRARY: { idFromName: (name: string) => name, get: () => ({ settings: async () => ({}), update: async () => {} }) } } as unknown as Env;
    const object = new NotebookObject(ctx as never, env);
    expect(await object.runTool('roadmap', 'Claude', 'map', {})).toContain('roadmap · 1 sections');
    await object.closeAll(CLOSE_NO_ACCESS, 'The Octocat deleted Roadmap. People with Full access to it can restore it within 30 days.');
    expect(sockets.map((socket) => socket.closed)).toEqual(sockets.map(() => ({ code: CLOSE_NO_ACCESS, reason: 'The Octocat deleted Roadmap. People with Full access to it can restore it within 30 days.' })));
    // No GitHub here, so nothing is on its way: it goes at once, and says GitHub doesn't have it.
    expect(await object.erase('roadmap', false)).toEqual({ erased: true, onGitHub: false });
    expect(deleted).toEqual(['alarm', 'all']);
    expect(alarm).toBeNull();
    expect(sql.exec('SELECT COUNT(*) AS n FROM commits').toArray()[0]?.n).toBe(0);
    expect(await object.status('roadmap')).toEqual({ exists: false, erased: true });
    await expect(object.runTool('roadmap', 'Claude', 'map', {})).rejects.toThrow('roadmap was deleted, and its copy here erased.');
    const editor = await object.fetch(withPerson(new Request('https://quillipi.example.workers.dev/api/n/roadmap/repo'), { person: { id: OWNER, name: 'The Octocat', email: 'k@example.com' }, issued: Date.now() }, 'full'));
    expect(editor.status).toBe(410);
    expect(await object.erase('roadmap', false)).toEqual({ erased: true, onGitHub: false });
    expect(deleted).toEqual(['alarm', 'all']);
    // Its alarm, if it rang anyway, does nothing.
    await expect(object.alarm()).resolves.toBeUndefined();
  });
});

describe('storage', () => {
  it('raises neither the library’s nor the rooms’: a release before 0.10.3 never reads what is deleted', () => {
    // 0.11.0 raised the library's to 6, for the rules for AIs (ai-rules.test.ts in this folder).
    // The library went to 6 with rules for AIs (0.11.0) and to 7 with review rules (0.13.0), the rooms to 4 then; neither for deleting.
    expect(LIBRARY_STORAGE).toBe(7);
    expect(ROOM_STORAGE).toBe(4);
  });
});

describe('through the Worker', () => {
  it('deletes a notebook from the app, says why to its pages and AIs, lists it in Recently deleted, and restores it', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const roadmap = await (await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    expect(await (await karan.open(new URL(`/api/notebooks/${roadmap.id}/delete`, ORIGIN))).json()).toMatchObject({ people: 1 });
    const wrong = await post(karan, `/api/notebooks/${roadmap.id}/delete`, { name: 'Roadmp' });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ error: 'Type its name, Roadmap, to delete it.' });
    const item = await (await post(karan, `/api/notebooks/${roadmap.id}/delete`, { name: 'Roadmap' })).json();
    expect(item).toMatchObject({ id: roadmap.id, kind: 'notebook', title: 'Roadmap', address: 'acme/roadmap' });

    // Its page answers with what happened.
    const page = await karan.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN));
    expect(page.status).toBe(410);
    expect(await page.json()).toEqual({
      error: 'The Octocat deleted Roadmap. You can restore it from Recently deleted for 30 more days.',
      deleted: { kind: 'notebook', title: 'Roadmap', by: 'The Octocat', at: item.at, until: item.until, restore: true, address: 'acme/roadmap' },
    });
    const home = await (await karan.open(new URL('/api/home', ORIGIN))).json();
    expect(home.deleted).toEqual([item]);
    expect(home.cards.map((card: { title: string }) => card.title)).not.toContain('Roadmap');
    expect(await (await karan.open(new URL('/api/deleted', ORIGIN))).json()).toEqual({ items: [item] });

    const back = await (await post(karan, `/api/deleted/${roadmap.id}/restore`, {})).json();
    expect(back.card).toMatchObject({ id: roadmap.id, address: 'acme/roadmap' });
    expect((await karan.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN))).status).toBe(200);
    expect(await (await karan.open(new URL('/api/deleted', ORIGIN))).json()).toEqual({ items: [] });
  });

  it('erases under wrangler dev without waiting a month, and tries a stopped backup again for Full access only', async () => {
    const c = await cloud({ DEV_ROUTES: 'on' } as never, { rooms: 'real' });
    const karan = await owner(c);
    const notebook = await (await post(karan, '/api/notebooks', { title: 'Scratch' })).json();
    const retried = await post(karan, `/api/notebooks/${notebook.id}/backup/retry`, {});
    expect(retried.status).toBe(200);
    expect(await retried.json()).toEqual({ text: expect.any(String) });
    await post(karan, `/api/notebooks/${notebook.id}/delete`, { name: 'Scratch' });
    const ran = await c.fetch(new URL('/dev/erase', ORIGIN), { method: 'POST', body: JSON.stringify({ days: 31 }) });
    expect(await ran.json()).toEqual({ ok: true });
    expect(c.notebooks.erased).toEqual([notebook.id]);
    expect(await (await karan.open(new URL('/api/deleted', ORIGIN))).json()).toEqual({ items: [] });
    const page = await karan.open(new URL(`/api/n/${notebook.id}/repo`, ORIGIN));
    expect(page.status).toBe(404);
  });

  it('answers an AI with what happened to a notebook it names', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const roadmap = await (await post(karan, '/api/notebooks', { title: 'Roadmap' })).json();
    const { secret } = await (await post(karan, '/api/keys', { name: 'Laptop' })).json();
    await post(karan, `/api/notebooks/${roadmap.id}/delete`, { name: 'Roadmap' });
    const reply = await c.fetch(MCP, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'map', arguments: { notebook: 'roadmap' } } }),
    });
    const body = await reply.text();
    expect(body).toContain('Roadmap (roadmap) was deleted by The Octocat on');
    expect(body).toContain('People with Full access to it can restore it from Recently deleted until');
  });

  it('tells someone whose last organization was deleted what happened, in the app and when they sign in again', async () => {
    const c = await cloud({}, { rooms: 'real' });
    c.github.addAccount('priya', Number(PRIYA.id), 'User');
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const { invites } = await (await post(karan, `/api/orgs/${org.id}/invites`, { usernames: ['priya'], role: 'member' })).json();
    c.github.signedIn = { id: Number(PRIYA.id), login: 'priya', name: 'Priya Shah' };
    const priya = new Browser(c);
    await signIn(c, priya, new URL(invites[0].link).pathname, 'priya');
    await priya.open(new URL(invites[0].link), form('decision=join'));
    expect((await priya.open(new URL('/api/home', ORIGIN))).status).toBe(200);
    const item = await (await post(karan, `/api/orgs/${org.id}/delete`, { name: 'Acme' })).json();
    const why = `Acme, your last organization in this Quillipi, was deleted by The Octocat on ${isoDay(item.at)}. Its Owners can restore it from Recently deleted until ${isoDay(item.until)} (UTC); then you can come in again.`;
    const home = await priya.open(new URL('/api/home', ORIGIN));
    expect(home.status).toBe(403);
    expect(await home.json()).toEqual({ error: why, gone: true });
    const again = await signIn(c, new Browser(c), '/', 'priya');
    expect(again.status).toBe(403);
    const page = await again.text();
    expect(page).toContain('Your organization here was deleted');
    expect(page).toContain(`was deleted by The Octocat on ${isoDay(item.at)}`);
    // Restored, she comes in again.
    await post(karan, `/api/deleted/${encodeURIComponent(item.id)}/restore`, {});
    const back = new Browser(c);
    await signIn(c, back, '/', 'priya');
    expect((await back.open(new URL('/api/home', ORIGIN))).status).toBe(200);
  });

  it('says what became of an organization at its own address, to those who were in it (0.13.1)', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    const other = await (await post(karan, '/api/orgs', { name: 'Beta', slug: 'beta' })).json();
    c.github.addAccount('priya', Number(PRIYA.id), 'User');
    c.github.signedIn = { id: Number(PRIYA.id), login: 'priya', name: 'Priya Shah' };
    const priya = new Browser(c);
    for (const id of [org.id, other.id]) {
      const { invites } = await (await post(karan, `/api/orgs/${id}/invites`, { usernames: ['priya'], role: 'member' })).json();
      const link = new URL(invites[0].link);
      if (id === org.id) await signIn(c, priya, link.pathname, 'priya');
      await priya.open(link, form('decision=join'));
    }
    const at = (browser: Browser, slug: string) => browser.open(new URL(`/api/o/${slug}`, ORIGIN));

    // In it, or never in it, nothing is said to be there.
    for (const slug of ['acme', 'nobody']) {
      const answer = await at(priya, slug);
      expect([answer.status, await answer.json()]).toEqual([404, { error: 'Nothing is here.' }]);
    }
    const item = await (await post(karan, `/api/orgs/${org.id}/delete`, { name: 'Acme' })).json();
    const hers = await at(priya, 'acme');
    expect(hers.status).toBe(410);
    expect(await hers.json()).toEqual({
      error: 'The Octocat deleted Acme, with its notebooks. Its Owners can restore it from Recently deleted for 30 more days.',
      deleted: { kind: 'org', title: 'Acme', org: 'Acme', by: 'The Octocat', at: item.at, until: item.until, restore: false, address: 'acme' },
    });
    expect((await (await at(karan, 'acme')).json()).deleted.restore).toBe(true);
    // Out of the other since: she is told that. She keeps a third, so she still comes in here.
    const third = await (await post(karan, '/api/orgs', { name: 'Gamma', slug: 'gamma' })).json();
    const { invites } = await (await post(karan, `/api/orgs/${third.id}/invites`, { usernames: ['priya'], role: 'member' })).json();
    await priya.open(new URL(invites[0].link), form('decision=join'));
    expect((await post(karan, `/api/orgs/${other.id}/people/${PRIYA.id}/remove`, {})).status).toBe(200);
    const out = await at(priya, 'beta');
    expect([out.status, await out.json()]).toEqual([403, { error: 'You’re no longer in Beta: an Owner or Admin removed you.', gone: true }]);
  });

  it('lets only an organization’s Owners delete it, with its name typed, and gives it back', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', { name: 'Acme', slug: 'acme' })).json();
    await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id });
    expect(await (await karan.open(new URL(`/api/orgs/${org.id}/delete`, ORIGIN))).json()).toEqual({ notebooks: 1, people: 1, guests: 0, alone: 0, uncommitted: 0, notBackedUp: ['Roadmap'] });
    const item = await (await post(karan, `/api/orgs/${org.id}/delete`, { name: 'Acme' })).json();
    expect(item).toMatchObject({ id: `org:${org.id}`, kind: 'org', title: 'Acme', notebooks: 1 });
    expect((await karan.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN))).status).toBe(410);
    const back = await (await post(karan, `/api/deleted/${encodeURIComponent(`org:${org.id}`)}/restore`, {})).json();
    expect(back.org).toMatchObject({ id: org.id, slug: 'acme' });
    expect((await karan.open(new URL('/api/o/acme/n/roadmap/repo', ORIGIN))).status).toBe(200);
  });
});

/** Signs a browser in through the stand-in GitHub as `login`, with `next` where to go after. */
async function signIn(c: Awaited<ReturnType<typeof cloud>>, browser: Browser, next: string, login?: string): Promise<Response> {
  const toGitHub = await browser.open(new URL('/signin', ORIGIN), { method: 'POST', body: new URLSearchParams({ next, ...(login ? { login } : {}) }) });
  return browser.open(c.github.authorize(new URL(toGitHub.headers.get('location')!)));
}

const form = (body: string) => ({ method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' }, body });

/** A hibernating WebSocket as a room sees it: its tags, and how it was closed. */
class FakeSocket {
  closed?: { code: number; reason: string };
  constructor(readonly tags: string[]) {}
  deserializeAttachment(): unknown {
    return null;
  }
  serializeAttachment(): void {}
  send(): void {}
  close(code: number, reason: string): void {
    this.closed = { code, reason };
  }
}

