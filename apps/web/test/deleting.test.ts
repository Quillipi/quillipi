/**
 * Deleting in the app (0.10.3, step T3c): Recently deleted's addresses and what each space's lists,
 * the sentences of the Delete dialogs and of Recently deleted's rows, and the audit log's entries for
 * deleting, restoring and erasing.
 */
import type { AuditEntry, BackupState, DeletedItem, Org, OrgDeletePreview } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { auditText } from '../src/audit';
import {
  aloneLine,
  backupNote,
  deletedIn,
  deletedIntro,
  eraseLine,
  losesLine,
  notBackedUp,
  orgEraseLine,
  orgLosesLine,
  orgNotBackedUp,
  orgWaitsLine,
  rowWarning,
  settingsDeleteText,
  uncommittedLine,
  waitsLine,
} from '../src/deleting';
import { type Route, href, orgOf, parseRoute } from '../src/router';

const acme: Org = {
  id: 'k3f9b2m4',
  slug: 'acme',
  name: 'Acme',
  colour: '#0f8b8d',
  role: 'owner',
  members: 4,
  guests: 0,
  plan: { name: 'teams', state: 'early-access', price: 29, currency: 'USD', members: 10, guests: 10, since: 1 },
  made: 1,
  rules: { makeNotebooks: true, invite: false, newNotebooks: 'edit' },
  ai: { mode: 'edit', keys: true },
};

const backup = (state: BackupState['state']): BackupState => ({ state, at: 1 }) as BackupState;

function item(id: string, over: Partial<DeletedItem> = {}): DeletedItem {
  return { id, kind: 'notebook', title: id, colour: '#2f5bd3', at: 1, by: { id: '583231', name: 'Karan Bhutak' }, until: 2, ...over };
}

describe('Recently deleted’s addresses', () => {
  it('name your own and an organization’s, and read back as the same page', () => {
    const routes: Route[] = [{ page: 'deleted' }, { page: 'deleted', org: 'acme' }];
    for (const route of routes) expect(parseRoute(href(route))).toEqual(route);
    expect(href({ page: 'deleted' })).toBe('/deleted');
    expect(href({ page: 'deleted', org: 'acme' })).toBe('/o/acme/deleted');
    expect(orgOf({ page: 'deleted', org: 'acme' })).toBe('acme');
    for (const unknown of ['/deleted/x', '/o/acme/deleted/x']) expect(parseRoute(unknown)).toEqual({ page: 'unknown' });
  });
});

describe('what each space’s Recently deleted lists', () => {
  const items = [
    item('roadmap', { space: { kind: 'org', id: acme.id } }),
    item('pricing', { space: { kind: 'org', id: 'p7q2r9s4' } }),
    item('journal', { space: { kind: 'person', id: '583231' } }),
    item('org:p7q2r9s4', { kind: 'org', title: 'Beta' }),
  ];

  it('an organization’s: its own notebooks only', () => {
    expect(deletedIn(items, { kind: 'org', org: acme }).map((each) => each.id)).toEqual(['roadmap']);
  });

  it('your own: your notebooks, and the organizations you deleted as their Owner', () => {
    expect(deletedIn(items, { kind: 'person' }).map((each) => each.id)).toEqual(['journal', 'org:p7q2r9s4']);
  });
});

describe('the Delete dialog of a notebook', () => {
  it('says who loses it now', () => {
    expect(losesLine(4, 'Acme')).toBe('Everyone in Acme who can see it loses it now: 4 people and their AIs. Open pages close, and AIs are told why.');
    expect(losesLine(1, 'Acme')).toBe('You and your AIs lose it now. Open pages close, and AIs are told why.');
    expect(losesLine(1)).toBe('You and your AIs lose it now. Open pages close, and AIs are told why.');
  });

  it('says where it waits, and who restores it', () => {
    expect(waitsLine('Acme')).toBe('It waits in Acme’s Recently deleted for 30 days, where people with Full access restore it as it was.');
    expect(waitsLine()).toBe('It waits in your Recently deleted for 30 days, where you can restore it as it was.');
  });

  it('says what stays on GitHub, and what goes with it', () => {
    expect(eraseLine(backup('backed-up'), 3, 'Qi-notebooks/acme-roadmap')).toBe(
      'Then Quillipi erases its copy here. Its history stays on GitHub in Qi-notebooks/acme-roadmap. Its 3 uncommitted changes go with it.',
    );
    // A push on its way is waited for, so its history is on GitHub too.
    expect(eraseLine(backup('pushing'), 1)).toBe('Then Quillipi erases its copy here. Its history stays on GitHub. Its 1 uncommitted change goes with it.');
    // Not backed up: the red warning says what happens instead.
    expect(eraseLine(backup('stopped'), 0, 'Qi-notebooks/acme-roadmap')).toBe('Then Quillipi erases its copy here.');
    expect(eraseLine(undefined, 0)).toBe('Then Quillipi erases its copy here.');
  });

  it('warns, in red, of a notebook that isn’t backed up, and only then', () => {
    expect(notBackedUp('Roadmap', backup('stopped'))).toBe('Roadmap isn’t backed up to GitHub (its backup stopped). After 30 days nothing of it is left anywhere.');
    expect(notBackedUp('Roadmap', backup('off'))).toBe('Roadmap isn’t backed up to GitHub (it was never backed up). After 30 days nothing of it is left anywhere.');
    expect(notBackedUp('Roadmap', undefined)).toBe('Roadmap isn’t backed up to GitHub (it was never backed up). After 30 days nothing of it is left anywhere.');
    for (const state of ['backed-up', 'importing', 'pushing', 'making', 'retrying'] as const) expect(notBackedUp('Roadmap', backup(state)), state).toBeUndefined();
  });

  it('counts uncommitted changes for one notebook or many', () => {
    expect(uncommittedLine(0)).toBe('');
    expect(uncommittedLine(2, true)).toBe(' Their 2 uncommitted changes go with them.');
  });
});

describe('the Delete dialog of an organization', () => {
  const preview = (over: Partial<OrgDeletePreview> = {}): OrgDeletePreview => ({ notebooks: 3, people: 4, guests: 1, alone: 2, uncommitted: 5, notBackedUp: [], ...over });

  it('says who loses it now, and who can’t come in until it is restored', () => {
    expect(orgLosesLine(preview(), 'Acme')).toBe('Everyone in Acme loses it now: 4 people and 1 Guest, with their AIs. Open pages close, and AIs are told why.');
    expect(orgLosesLine(preview({ people: 1, guests: 2 }), 'Acme')).toBe('Everyone in Acme loses it now: 1 person and 2 Guests, with their AIs. Open pages close, and AIs are told why.');
    expect(orgLosesLine(preview({ people: 1, guests: 0 }), 'Acme')).toBe('You and your AIs lose it now. Open pages close, and AIs are told why.');
    expect(aloneLine(preview())).toBe('2 of them are in no other organization here, so they can’t come in until it is restored.');
    expect(aloneLine(preview({ alone: 1 }))).toBe('1 of them is in no other organization here, so they can’t come in until it is restored.');
    expect(aloneLine(preview({ alone: 0 }))).toBe('');
  });

  it('says what waits with it', () => {
    expect(orgWaitsLine(preview())).toBe('With its 3 notebooks, its people, invites and rules, it waits in Recently deleted for 30 days, where its Owners can restore it as it was.');
    expect(orgWaitsLine(preview({ notebooks: 1 }))).toBe('With its notebook, its people, invites and rules, it waits in Recently deleted for 30 days, where its Owners can restore it as it was.');
    expect(orgWaitsLine(preview({ notebooks: 0 }))).toBe('With its people, invites and rules, it waits in Recently deleted for 30 days, where its Owners can restore it as it was.');
  });

  it('says what is erased and what stays on GitHub', () => {
    expect(orgEraseLine(preview())).toBe('Then Quillipi erases its notebooks’ copies here; their histories stay on GitHub. Their 5 uncommitted changes go with them.');
    expect(orgEraseLine(preview({ notBackedUp: ['Pricing'], uncommitted: 0 }))).toBe('Then Quillipi erases its notebooks’ copies here; the histories of those backed up stay on GitHub.');
    expect(orgEraseLine(preview({ notebooks: 2, notBackedUp: ['Pricing', 'Plan'], uncommitted: 0 }))).toBe('Then Quillipi erases its notebooks’ copies here.');
    expect(orgEraseLine(preview({ notebooks: 1, uncommitted: 1 }))).toBe('Then Quillipi erases its notebook’s copy here; its history stays on GitHub. Its 1 uncommitted change goes with it.');
    expect(orgEraseLine(preview({ notebooks: 0, uncommitted: 0 }))).toBe('Then it goes for good.');
  });

  it('warns, in red, of its notebooks that aren’t backed up', () => {
    expect(orgNotBackedUp(preview())).toBe('');
    expect(orgNotBackedUp(preview({ notBackedUp: ['Pricing'] }))).toBe('Pricing isn’t backed up to GitHub. After 30 days nothing of it is left anywhere.');
    expect(orgNotBackedUp(preview({ notBackedUp: ['Pricing', 'Plan', 'Notes'] }))).toBe('Pricing, Plan and Notes aren’t backed up to GitHub. After 30 days nothing of them is left anywhere.');
    expect(orgNotBackedUp(preview({ notBackedUp: ['A', 'B', 'C', 'D'] }))).toBe('4 of its notebooks aren’t backed up to GitHub. After 30 days nothing of them is left anywhere.');
  });
});

describe('a notebook’s Settings', () => {
  it('says what deleting it does, from how its backup stands', () => {
    expect(settingsDeleteText(backup('backed-up'), 'Acme')).toBe(
      'Everyone in Acme who can see it loses it at once. It waits in Acme’s Recently deleted for 30 days, where people with Full access restore it as it was. Then Quillipi erases its copy here; its history stays on GitHub.',
    );
    expect(settingsDeleteText(backup('off'))).toBe(
      'It goes from your notebooks at once. It waits in your Recently deleted for 30 days, where you can restore it as it was. Then Quillipi erases it; it isn’t backed up to GitHub, so nothing of it is left.',
    );
  });
});

describe('Recently deleted’s page', () => {
  it('says what waits in each space’s, and what is left once erased', () => {
    expect(deletedIntro({ kind: 'org', org: acme })).toBe(
      'Notebooks deleted in Acme wait here for 30 days. Restore brings each back as it was: its words, its history, its AI instructions and who could see it. Then Quillipi erases its copy here; a notebook backed up to GitHub keeps its history there.',
    );
    expect(deletedIntro({ kind: 'person' })).toMatch(/^Your deleted notebooks, and the organizations you deleted as their Owner, wait here for 30 days\. /);
  });
});

describe('Recently deleted’s rows', () => {
  const now = Date.UTC(2026, 11, 16);
  const day = 24 * 60 * 60_000;

  it('warn, in red, of a notebook or an organization’s notebooks not backed up, with the days left', () => {
    expect(rowWarning(item('roadmap', { backup: backup('stopped'), until: now + 12 * day }), now)).toBe('It isn’t backed up to GitHub, so after 12 more days nothing of it is left anywhere.');
    expect(rowWarning(item('roadmap', { until: now + day - 1 }), now)).toBe('It isn’t backed up to GitHub, so after 1 more day nothing of it is left anywhere.');
    expect(rowWarning(item('roadmap', { backup: backup('pushing'), until: now + day }), now)).toBeUndefined();
    const org = (notBackedUp?: string[]) => item('org:k3f9b2m4', { kind: 'org', title: 'Acme', until: now + 30 * day, ...(notBackedUp ? { notBackedUp } : {}) });
    expect(rowWarning(org(['Pricing', 'Roadmap']), now)).toBe('Pricing and Roadmap aren’t backed up to GitHub, so after 30 more days nothing of them is left anywhere.');
    expect(rowWarning(org(['Pricing']), now)).toBe('Pricing isn’t backed up to GitHub, so after 30 more days nothing of it is left anywhere.');
    expect(rowWarning(org(), now)).toBeUndefined();
  });

  it('say how each one’s backup stands', () => {
    expect(backupNote(backup('backed-up'))).toEqual({ tone: 'good', text: 'Backed up' });
    expect(backupNote(backup('pushing'))).toEqual({ tone: 'plain', text: 'Backing up' });
    expect(backupNote(backup('stopped'))).toEqual({ tone: 'trouble', text: 'Not backed up' });
    expect(backupNote(undefined)).toEqual({ tone: 'trouble', text: 'Not backed up' });
  });
});

describe('the audit log', () => {
  const entry = (over: Partial<AuditEntry>): AuditEntry => ({ id: 1, at: 1, who: { kind: 'person', id: '583231', name: 'Karan Bhutak' }, what: 'notebook deleted', name: 'Roadmap', ...over });

  it('says who deleted and restored a notebook or the organization, and what Quillipi erased', () => {
    expect(auditText(entry({}), '583231')).toBe('You deleted Roadmap; it waits in Recently deleted for 30 days.');
    expect(auditText(entry({ what: 'notebook restored', who: { kind: 'person', id: '9001', name: 'Priya Shah' } }))).toBe('Priya Shah restored Roadmap.');
    expect(auditText(entry({ what: 'notebook restored', now: 'roadmap-2' }))).toBe('Karan Bhutak restored Roadmap, as roadmap-2, since another notebook had its name.');
    expect(auditText(entry({ what: 'notebook erased', who: { kind: 'quillipi' }, now: 'backed up' }))).toBe('Quillipi erased Roadmap’s copy here, 30 days after it was deleted; its history stays on GitHub.');
    expect(auditText(entry({ what: 'notebook erased', who: { kind: 'quillipi' }, now: 'not backed up' }))).toBe(
      'Quillipi erased Roadmap, 30 days after it was deleted; it wasn’t backed up to GitHub, so nothing of it is left.',
    );
    expect(auditText(entry({ what: 'org deleted', name: 'Acme' }))).toBe('Karan Bhutak deleted Acme, with its notebooks.');
    expect(auditText(entry({ what: 'org restored', name: 'Acme' }), '583231')).toBe('You restored Acme, with its notebooks and people.');
    // Quillipi also takes a Guest out who has nothing left here once a deleted notebook is erased.
    expect(auditText(entry({ what: 'guest out', name: 'Acme', who: { kind: 'quillipi' }, about: { id: '9003', name: 'Sana Iyer', login: 'sana' } }))).toBe(
      'Quillipi left Sana Iyer (@sana) with no notebook here, so they are no longer a Guest.',
    );
  });
});
