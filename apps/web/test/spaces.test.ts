/**
 * Spaces in the app (0.9.0): addresses for an organization's pages and notebooks, the space you are
 * in, which notebooks are in it, how they are named, and the audit log's sentences; since 0.10.2 a
 * Guest's lines and spaces, and moving out of an organization for its Owners and Admins.
 */
import type { AuditEntry, NotebookCard, Org } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { calls } from '../src/api';
import { auditText } from '../src/audit';
import { type Route, href, notebookOf, orgOf, parseRoute } from '../src/router';
import { addressOf, avatarUrl, cardAt, homeOf, inSpace, initialsOf, notebookLabel, orgLine, orgRoleLine, placesToMove, spaceHere, spaceName, spaceOfCard, spacesToMakeIn } from '../src/spaces';

const acme: Org = {
  id: 'k3f9b2m4',
  slug: 'acme',
  name: 'Acme',
  colour: '#0f8b8d',
  role: 'owner',
  members: 1,
  guests: 0,
  plan: { name: 'teams', state: 'early-access', price: 29, currency: 'USD', members: 10, guests: 10, since: 1 },
  made: 1,
  rules: { makeNotebooks: true, invite: false, newNotebooks: 'edit' },
  ai: { mode: 'edit', keys: true },
};
const beta: Org = { ...acme, id: 'p7q2r9s4', slug: 'beta', name: 'Beta', role: 'guest', members: 4 };

function card(id: string, over: Partial<NotebookCard> = {}): NotebookCard {
  return { id, title: id, colour: '#2f5bd3', createdBy: 'The Octocat', createdAt: 1, from: 'new', archived: false, updatedAt: 1, ...over };
}

describe('addresses', () => {
  it('read and write an organization’s Home, settings and notebooks, and round-trip', () => {
    const routes: Route[] = [
      { page: 'home', org: 'acme' },
      { page: 'settings', org: 'acme' },
      { page: 'notebook', id: 'acme/roadmap', folder: '' },
      { page: 'notebook', id: 'acme/roadmap', folder: 'plans/later' },
      { page: 'section', id: 'acme/roadmap', section: 'pricing' },
      { page: 'notebook', id: 'inklog', folder: '' },
    ];
    for (const route of routes) expect(parseRoute(href(route))).toEqual(route);
    expect(href({ page: 'notebook', id: 'acme/roadmap', folder: '' })).toBe('/o/acme/n/roadmap');
    expect(href({ page: 'section', id: 'acme/roadmap', section: 'plan' })).toBe('/o/acme/n/roadmap/s/plan');
    expect(href({ page: 'home', org: 'acme' })).toBe('/o/acme');
    expect(href({ page: 'home' })).toBe('/');
    for (const unknown of ['/o', '/o/acme/x', '/o/acme/n', '/o/acme/settings/x', '/n/a%2Fb', '/o/a%2Fb/n/c']) expect(parseRoute(unknown)).toEqual({ page: 'unknown' });
    expect(notebookOf(parseRoute('/o/acme/n/roadmap/s/plan'))).toBe('acme/roadmap');
    expect(orgOf(parseRoute('/o/acme/n/roadmap/s/plan'))).toBe('acme');
    expect(orgOf(parseRoute('/o/acme/settings'))).toBe('acme');
    expect(orgOf(parseRoute('/n/inklog'))).toBeUndefined();
    expect(orgOf({ page: 'agents' })).toBeUndefined();
  });

  it('reach a notebook’s calls by its address', () => {
    expect(calls('inklog')).toBe('/api/n/inklog');
    expect(calls('acme/roadmap')).toBe('/api/o/acme/n/roadmap');
    expect(calls('acme/a b')).toBe('/api/o/acme/n/a%20b');
  });
});

describe('the space you are in', () => {
  it('follows the address, and on Agents the one you were in last', () => {
    const orgs = [acme, beta];
    expect(spaceHere(parseRoute('/o/acme/n/roadmap'), orgs)).toEqual({ kind: 'org', org: acme });
    expect(spaceHere(parseRoute('/n/inklog'), orgs)).toEqual({ kind: 'person' });
    expect(spaceHere(parseRoute('/agents'), orgs, 'beta')).toEqual({ kind: 'org', org: beta });
    expect(spaceHere(parseRoute('/agents'), orgs)).toEqual({ kind: 'person' });
    // An organization you aren't in, or no longer, is no space of yours.
    expect(spaceHere(parseRoute('/o/gone'), orgs)).toEqual({ kind: 'person' });
    expect(homeOf({ kind: 'org', org: acme })).toEqual({ page: 'home', org: 'acme' });
    expect(spaceName({ kind: 'person' })).toBe('Your notebooks');
  });

  it('holds its own notebooks: an organization’s by its ID, yours every other', () => {
    const roadmap = card('acme-roadmap', { space: { kind: 'org', id: acme.id }, name: 'roadmap', address: 'acme/roadmap' });
    const inklog = card('inklog', { space: { kind: 'person', id: '583231' }, name: 'inklog', address: 'inklog' });
    const old = card('old'); // a card from before 0.9.0, before the library wrote its space
    expect([roadmap, inklog, old].filter((each) => inSpace(each, { kind: 'person' })).map((each) => each.id)).toEqual(['inklog', 'old']);
    expect([roadmap, inklog, old].filter((each) => inSpace(each, { kind: 'org', org: acme })).map((each) => each.id)).toEqual(['acme-roadmap']);
    expect(addressOf(roadmap)).toBe('acme/roadmap');
    expect(addressOf(old)).toBe('old');
    expect(cardAt([roadmap, inklog], 'acme/roadmap')).toBe(roadmap);
    expect(cardAt([roadmap, inklog], 'acme-roadmap')).toBe(roadmap); // a link from before it moved
    expect(notebookLabel(roadmap, [acme])).toBe('Acme / acme-roadmap');
    expect(notebookLabel(inklog, [acme])).toBe('inklog');
    expect(spaceOfCard(roadmap, [acme])).toEqual({ kind: 'org', org: acme });
    expect(spaceOfCard(roadmap, [])).toEqual({ kind: 'person' });
  });

  it('says where notebooks can be made and moved', () => {
    expect(spacesToMakeIn([acme, beta])).toEqual([{ kind: 'person' }, { kind: 'org', org: acme }]);
    // Since 0.10.0 Members make notebooks only where its Owners and Admins let them; they always do.
    const members = { ...acme, role: 'member' as const };
    const closed = { ...members, rules: { ...members.rules, makeNotebooks: false } };
    expect(spacesToMakeIn([members])).toEqual([{ kind: 'person' }, { kind: 'org', org: members }]);
    expect(spacesToMakeIn([closed])).toEqual([{ kind: 'person' }]);
    expect(spacesToMakeIn([{ ...closed, role: 'admin' }])).toHaveLength(2);
    // A notebook moves to the spaces you make notebooks in, apart from its own; out of an organization
    // only by its Owners and Admins (since 0.10.2), so a Member, even with Full access, moves none out.
    const roadmap = card('acme-roadmap', { space: { kind: 'org', id: acme.id } });
    expect(placesToMove(roadmap, [members])).toEqual([]);
    expect(placesToMove(roadmap, [{ ...closed, role: 'admin' }])).toEqual([{ kind: 'person' }]);
    expect(placesToMove(roadmap, [acme])).toEqual([{ kind: 'person' }]);
    expect(placesToMove(card('inklog'), [closed])).toEqual([]);
    expect(placesToMove(card('inklog'), [acme])).toEqual([{ kind: 'org', org: acme }]);
    // Someone who is only a Guest here has no space of their own to make notebooks in or move them to (since 0.10.2).
    expect(spacesToMakeIn([beta], { guest: true })).toEqual([]);
    expect(spacesToMakeIn([acme, beta], { guest: false })).toEqual([{ kind: 'person' }, { kind: 'org', org: acme }]);
  });

  it('says what an organization’s band says, and your face', () => {
    expect(orgLine(acme)).toBe('Teams, early access · Just you');
    // Its Guests apart from its people (since 0.10.2), and a Guest's own line.
    expect(orgLine({ ...beta, role: 'member' })).toBe('Teams, early access · 4 people');
    expect(orgLine({ ...beta, role: 'member', guests: 1 })).toBe('Teams, early access · 4 people · 1 guest');
    expect(orgLine({ ...acme, members: 3, guests: 2 })).toBe('Teams, early access · 3 people · 2 guests');
    expect(orgLine(beta, 2)).toBe('You’re a Guest · 2 notebooks shared with you');
    expect(orgLine(beta, 1)).toBe('You’re a Guest · 1 notebook shared with you');
    expect(orgLine(beta)).toBe('You’re a Guest');
    expect(orgRoleLine(beta)).toBe('Guest');
    expect(orgRoleLine({ ...beta, role: 'admin' })).toBe('Admin · 4 people');
    expect(orgRoleLine(acme)).toBe('Owner · just you');
    expect(initialsOf({ name: 'Karan Bhutak', login: 'Ki-karan' })).toBe('KB');
    expect(initialsOf({ name: '', login: 'octocat' })).toBe('O');
    expect(avatarUrl({ id: '583231' })).toBe('https://avatars.githubusercontent.com/u/583231?s=64&v=4');
    expect(avatarUrl({ id: '../x' })).toBeUndefined();
  });
});

describe('the audit log', () => {
  it('says each entry in a sentence, you first', () => {
    const entry = (over: Partial<AuditEntry>): AuditEntry => ({ id: 1, at: 1, who: { kind: 'person', id: '583231', name: 'Karan Bhutak' }, what: 'org made', ...over });
    expect(auditText(entry({ name: 'Acme', now: 'Teams, free during early access' }), '583231')).toBe('You made Acme, on Teams (free during early access).');
    expect(auditText(entry({ what: 'org renamed', was: 'Acme', now: 'Acme Inc' }), '1')).toBe('Karan Bhutak renamed it from Acme to Acme Inc.');
    expect(auditText(entry({ what: 'org address', was: 'acme', now: 'acme-inc' }))).toBe('Karan Bhutak changed its address from acme to acme-inc.');
    expect(auditText(entry({ what: 'notebook moved in', name: 'Pricing', was: 'Karan Bhutak’s notebooks' }), '583231')).toBe('You moved Pricing in, from Karan Bhutak’s notebooks.');
    expect(auditText(entry({ what: 'notebook made', name: 'Roadmap', who: { kind: 'ai', name: 'Claude via claude.ai', person: '583231' } }), '583231')).toBe('Claude via claude.ai, for you, made the notebook Roadmap.');
  });

  it('says who was invited, joined, left, was removed and changed roles (0.9.1)', () => {
    const entry = (over: Partial<AuditEntry>): AuditEntry => ({ id: 1, at: 1, who: { kind: 'person', id: '583231', name: 'Karan Bhutak' }, what: 'org made', ...over });
    const priya = { id: '9001', name: 'Priya Shah', login: 'priya' };
    const ravi = { kind: 'person' as const, id: '9002', name: 'Ravi Rao' };
    expect(auditText(entry({ what: 'person invited', about: priya, now: 'member' }), '583231')).toBe('You invited Priya Shah (@priya) as a Member.');
    expect(auditText(entry({ what: 'person invited', about: { id: '9003', name: 'sana', login: 'sana' }, now: 'admin' }))).toBe('Karan Bhutak invited sana as an Admin.');
    expect(auditText(entry({ what: 'invite cancelled', about: priya }), '583231')).toBe('You cancelled the invite for Priya Shah (@priya).');
    expect(auditText(entry({ what: 'invite declined', who: ravi }))).toBe('Ravi Rao said no to an invite.');
    expect(auditText(entry({ what: 'invite link made' }))).toBe('Karan Bhutak made an invite link, for Members.');
    expect(auditText(entry({ what: 'invite link reset' }), '583231')).toBe('You reset the invite link; the old one stopped.');
    expect(auditText(entry({ what: 'joined', who: ravi, how: 'link', by: 'Karan Bhutak', now: 'member' }))).toBe('Ravi Rao joined as a Member, with the invite link from Karan Bhutak.');
    expect(auditText(entry({ what: 'joined', who: ravi, how: 'invite', by: 'Karan Bhutak', now: 'admin' }), '9002')).toBe('You joined as an Admin, invited by Karan Bhutak.');
    expect(auditText(entry({ what: 'left', who: ravi }))).toBe('Ravi Rao left.');
    expect(auditText(entry({ what: 'removed', about: priya, was: 'member' }), '9001')).toBe('Karan Bhutak removed you.');
    expect(auditText(entry({ what: 'role changed', about: priya, was: 'member', now: 'admin' }))).toBe('Karan Bhutak made Priya Shah (@priya) an Admin, was Member.');
    expect(auditText(entry({ what: 'role changed', about: { id: '583231', name: 'Karan Bhutak' }, was: 'owner', now: 'admin', who: { kind: 'person', id: '9001', name: 'Priya Shah' } }), '583231')).toBe('Priya Shah made you an Admin, was Owner.');
  });

  it('says who was invited as a Guest, and a Guest left with no notebook (0.10.2)', () => {
    const entry = (over: Partial<AuditEntry>): AuditEntry => ({ id: 1, at: 1, who: { kind: 'person', id: '583231', name: 'Karan Bhutak' }, what: 'org made', ...over });
    const sana = { id: '9003', name: 'Sana Iyer', login: 'sana' };
    expect(auditText(entry({ what: 'guest invited', name: 'Roadmap', about: sana, now: 'edit' }), '583231')).toBe('You invited Sana Iyer (@sana) as a Guest of Roadmap, with Can edit.');
    expect(auditText(entry({ what: 'guest out', name: 'Acme', about: sana }))).toBe('Karan Bhutak left Sana Iyer (@sana) with no notebook here, so they are no longer a Guest.');
    expect(auditText(entry({ what: 'joined', who: { kind: 'person', id: '9003', name: 'Sana Iyer' }, how: 'invite', by: 'Karan Bhutak', now: 'guest' }))).toBe('Sana Iyer joined as a Guest, invited by Karan Bhutak.');
    expect(auditText(entry({ what: 'role changed', about: sana, was: 'guest', now: 'member' }))).toBe('Karan Bhutak made Sana Iyer (@sana) a Member, was Guest.');
  });

  it('says who can see each notebook, the Members’ rules and archiving (0.10.0)', () => {
    const entry = (over: Partial<AuditEntry>): AuditEntry => ({ id: 1, at: 1, who: { kind: 'person', id: '583231', name: 'Karan Bhutak' }, what: 'org made', ...over });
    const priya = { id: '9001', name: 'Priya Shah', login: 'priya' };
    expect(auditText(entry({ what: 'notebook access', name: 'Roadmap', was: 'edit', now: 'none' }), '583231')).toBe('You changed what everyone gets in Roadmap to No access, was Can edit.');
    expect(auditText(entry({ what: 'notebook shared', name: 'Roadmap', about: priya, now: 'review' }))).toBe('Karan Bhutak gave Priya Shah (@priya) Can review in Roadmap.');
    expect(auditText(entry({ what: 'notebook shared', name: 'Roadmap', about: priya, was: 'review', now: 'full' }), '9001')).toBe('Karan Bhutak changed you to Full access in Roadmap, was Can review.');
    expect(auditText(entry({ what: 'notebook unshared', name: 'Roadmap', about: priya, was: 'view' }))).toBe('Karan Bhutak took back Can view in Roadmap from Priya Shah (@priya).');
    expect(auditText(entry({ what: 'org rules', rule: 'makeNotebooks', was: 'on', now: 'off' }))).toBe('Karan Bhutak stopped Members making notebooks.');
    expect(auditText(entry({ what: 'org rules', rule: 'invite', was: 'off', now: 'on' }), '583231')).toBe('You let Members invite people.');
    expect(auditText(entry({ what: 'org rules', rule: 'newNotebooks', was: 'edit', now: 'view' }))).toBe('Karan Bhutak set what everyone gets in new notebooks to Can view, was Can edit.');
    expect(auditText(entry({ what: 'notebook archived', name: 'Roadmap' }))).toBe('Karan Bhutak archived Roadmap.');
    expect(auditText(entry({ what: 'notebook unarchived', name: 'Roadmap', who: { kind: 'person', id: '9001', name: 'Priya Shah' } }))).toBe('Priya Shah brought Roadmap back from the archive.');
  });
});
