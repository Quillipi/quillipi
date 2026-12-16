/**
 * What the app shows for each level (0.10.0, step T3a of Design: Teams): the choices Share offers,
 * the calm line above a notebook you can only view, who can be added, what Share's button says, and
 * who manages a notebook. The room refuses anything above a level anyway (engine/test/levels.test.ts);
 * these are the words and choices around that. Since 0.10.2 Share's one box: who matches what is
 * typed, and when it is a GitHub username to invite as a Guest.
 */
import type { AccessPerson, NotebookAccess, NotebookCard, OrgPerson } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { GUEST_LEVEL_CHOICES, LEVEL_CHOICES, MEMBERS_CHOICES, addable, guestUsername, matching, mayManage, shareText, viewOnlyLine, whoCanGive } from '../src/levels';

const ME = '583231';
const karan: AccessPerson = { id: ME, name: 'Karan Bhutak', login: 'Ki-karan', level: 'full', role: 'owner' };
const sana: AccessPerson = { id: '9003', name: 'Sana Iyer', login: 'sana', level: 'full', role: 'admin' };
const priya: AccessPerson = { id: '9001', name: 'Priya Shah', login: 'priya', level: 'full', role: 'member', grant: 'full', maker: true };
const ravi: AccessPerson = { id: '9002', name: 'Ravi Rao', level: 'view', role: 'member', grant: 'view' };

function access(people: AccessPerson[], over: Partial<NotebookAccess> = {}): NotebookAccess {
  return { room: 'acme-roadmap', address: 'acme/roadmap', title: 'Roadmap', org: { id: 'k3f9b2m4', slug: 'acme', name: 'Acme', colour: '#0f8b8d' }, members: 'edit', level: 'view', people, ...over };
}

function card(over: Partial<NotebookCard> = {}): NotebookCard {
  return { id: 'acme-roadmap', title: 'Roadmap', colour: '#2f5bd3', createdBy: 'Karan Bhutak', createdAt: 1, from: 'new', archived: false, updatedAt: 1, ...over };
}

describe('the choices Share offers', () => {
  it('lists the four levels in order, each with what it lets someone do', () => {
    expect(LEVEL_CHOICES.map((choice) => choice.name)).toEqual(['Can view', 'Can edit', 'Can review', 'Full access']);
    expect(LEVEL_CHOICES.every((choice) => choice.text.endsWith('.'))).toBe(true);
    expect(MEMBERS_CHOICES.map((choice) => `${choice.members}: ${choice.name}`)).toEqual(['edit: Can edit', 'view: Can view', 'none: No access']);
  });

  it('adds only Members and Guests not listed yet, by name; Owners and Admins have Full access already', () => {
    const people: OrgPerson[] = [
      { id: '9010', name: 'zara', role: 'member', joined: 1, ais: 0 },
      { id: ME, name: 'Karan Bhutak', role: 'owner', joined: 1, ais: 1 },
      { id: '9001', name: 'Priya Shah', role: 'member', joined: 1, ais: 0 },
      { id: '9011', name: 'Anil Kumar', role: 'member', joined: 1, ais: 2 },
      { id: '9003', name: 'Sana Iyer', role: 'admin', joined: 1, ais: 0 },
      { id: '9012', name: 'Gita', role: 'guest', joined: 1, ais: 0 },
    ];
    expect(addable(people, access([karan, sana, priya])).map((person) => person.name)).toEqual(['Anil Kumar', 'Gita', 'zara']);
    // A Guest's levels stop at Can review (since 0.10.2).
    expect(GUEST_LEVEL_CHOICES.map((choice) => choice.name)).toEqual(['Can view', 'Can edit', 'Can review']);
  });
});

describe('Share’s one box (0.10.2)', () => {
  const people: OrgPerson[] = [
    { id: '9011', name: 'Anil Kumar', login: 'anil-k', role: 'member', joined: 1, ais: 0 },
    { id: '9012', name: 'Gita Rao', login: 'gita', role: 'guest', joined: 1, ais: 0 },
    { id: '9013', name: 'Kumar Das', login: 'kdas', role: 'member', joined: 1, ais: 0 },
  ];

  it('matches names and usernames as they are typed, the closest first, everyone when nothing is', () => {
    expect(matching(people, '').map((person) => person.name)).toEqual(['Anil Kumar', 'Gita Rao', 'Kumar Das']);
    expect(matching(people, 'kumar').map((person) => person.name)).toEqual(['Kumar Das', 'Anil Kumar']);
    expect(matching(people, '@gita').map((person) => person.name)).toEqual(['Gita Rao']);
    expect(matching(people, 'anil-k').map((person) => person.name)).toEqual(['Anil Kumar']);
    expect(matching(people, 'zzz')).toEqual([]);
  });

  it('offers to invite a GitHub username as a Guest only when nobody listed, to add or invited has it', () => {
    const invited = { id: 'k2m4p6q8', for: { id: '9020', login: 'lee-m' }, level: 'view' as const, ends: 1, by: { id: ME, name: 'Karan Bhutak' }, link: 'https://x/invite/k2m4p6q8.sig' };
    const list = access([karan, priya], { invited: [invited] });
    expect(guestUsername('@sana-k', people, list)).toBe('sana-k');
    expect(guestUsername('  sana-k ', people, list)).toBe('sana-k');
    expect(guestUsername('Gita', people, list)).toBeUndefined();
    expect(guestUsername('PRIYA', people, list)).toBeUndefined();
    expect(guestUsername('lee-m', people, list)).toBeUndefined();
    expect(guestUsername('not a name', people, list)).toBeUndefined();
    expect(guestUsername('-bad', people, list)).toBeUndefined();
    expect(guestUsername('', people, list)).toBeUndefined();
  });
});

describe('the line above a notebook you can only view', () => {
  it('names up to two people with Full access who can give you edit access, never you', () => {
    expect(whoCanGive(access([karan, ravi]), '9002')).toBe('Karan Bhutak');
    expect(whoCanGive(access([karan, sana, priya]), '9002')).toBe('Karan Bhutak or Sana Iyer');
    expect(whoCanGive(access([karan, ravi]), ME)).toBeUndefined();
    expect(whoCanGive(undefined, ME)).toBeUndefined();
  });

  it('says so in one calm sentence, falling back to its Owners and Admins', () => {
    expect(viewOnlyLine(access([karan, sana, ravi]), '9002', 'Acme')).toBe('You can view this notebook. Karan Bhutak or Sana Iyer can give you edit access.');
    expect(viewOnlyLine(undefined, '9002', 'Acme')).toBe('You can view this notebook. An Owner or Admin of Acme can give you edit access.');
    expect(viewOnlyLine(undefined, '9002')).toBe('You can view this notebook. An Owner or Admin can give you edit access.');
  });
});

describe('Share’s button and who manages a notebook', () => {
  it('says who can see it: everyone in its organization at a level, only its Owners and Admins, or only you', () => {
    const org = { space: { kind: 'org' as const, id: 'k3f9b2m4' } };
    expect(shareText(card({ ...org, members: 'edit', access: { level: 'full', people: 0 } }), 'Acme')).toBe('Everyone in Acme can edit it');
    expect(shareText(card({ ...org, members: 'view', access: { level: 'full', people: 2 } }), 'Acme')).toBe('Everyone in Acme can view it · 2 people added');
    expect(shareText(card({ ...org, members: 'none', access: { level: 'full', people: 1 } }), 'Acme')).toBe('Only Acme’s Owners and Admins can see it · 1 person added');
    expect(shareText(card({ space: { kind: 'person', id: ME } }), undefined)).toBe('Only you can see this notebook');
    expect(shareText(undefined, undefined)).toBe('Only you can see this notebook');
  });

  it('lets only someone with Full access manage it, as the library says on each card', () => {
    expect(mayManage(card({ access: { level: 'full', people: 0 } }))).toBe(true);
    for (const level of ['view', 'edit', 'review'] as const) expect(mayManage(card({ access: { level, people: 0 } }))).toBe(false);
    expect(mayManage(card())).toBe(false);
  });
});
