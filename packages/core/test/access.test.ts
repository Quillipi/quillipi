/**
 * Who may do what in a notebook (0.10.0, T3a): the levels, case by case, as Design: Teams writes them
 * (TD6), so a mistake in one place shows here rather than as a notebook someone could open. Since
 * 0.10.2 (T3b) Guests too: at most Can review, and who may share a notebook with them.
 */
import { describe, expect, it } from 'vitest';
import {
  type Action,
  DEFAULT_RULES,
  GUEST_LEVELS,
  GUEST_MOST,
  LEVELS,
  type Level,
  MEMBERS_GET,
  type MembersGet,
  type OrgAction,
  type OrgRules,
  aiModeIn,
  can,
  canInOrg,
  higher,
  levelIn,
  lower,
  mayShareWithGuests,
  rulesOf,
  whyNot,
} from '../src/access.js';
import type { AiMode } from '../src/protocol.js';
import type { OrgRole } from '../src/spaces.js';

const GRANTS: (Level | undefined)[] = [undefined, ...LEVELS];
const SIGNS: (MembersGet | undefined)[] = [undefined, ...MEMBERS_GET];

describe('a person’s level in a notebook (TD6)', () => {
  it('gives Full access in your own space, whatever else is said', () => {
    for (const members of SIGNS) for (const grant of GRANTS) expect(levelIn({ own: true, members, grant })).toBe('full');
  });

  it('gives Owners and Admins Full access to every notebook of their organization, whatever it gives Members', () => {
    for (const role of ['owner', 'admin'] as const) {
      for (const members of SIGNS) for (const grant of GRANTS) expect(levelIn({ role, members, grant })).toBe('full');
    }
  });

  it('gives a Member the higher of what Members get and their own level, case by case', () => {
    const cases: [MembersGet | undefined, Level | undefined, Level | undefined][] = [
      // A card from before 0.10.0 says nothing: Members could edit then, and still can.
      [undefined, undefined, 'edit'],
      ['edit', undefined, 'edit'],
      ['view', undefined, 'view'],
      ['none', undefined, undefined],
      ['none', 'view', 'view'],
      ['none', 'edit', 'edit'],
      ['none', 'review', 'review'],
      ['none', 'full', 'full'],
      ['view', 'edit', 'edit'],
      ['view', 'review', 'review'],
      ['edit', 'view', 'edit'],
      ['edit', 'review', 'review'],
      ['edit', 'full', 'full'],
      ['view', 'view', 'view'],
    ];
    for (const [members, grant, level] of cases) expect(levelIn({ role: 'member', members, grant }), `${members} + ${grant}`).toBe(level);
  });

  it('gives a Guest only what is given to them, at most Can review, never what Members get', () => {
    for (const members of SIGNS) {
      for (const grant of GRANTS) expect(levelIn({ role: 'guest', members, grant }), `${members} + ${grant}`).toBe(grant === 'full' ? 'review' : grant);
    }
  });

  it('gives someone outside the organization nothing, even with a level left over from before they left', () => {
    for (const members of SIGNS) for (const grant of GRANTS) expect(levelIn({ members, grant })).toBeUndefined();
  });

  it('never gives a Member less than the sign on the cabinet, nor less than their own', () => {
    for (const members of SIGNS) {
      for (const grant of GRANTS) {
        const level = levelIn({ role: 'member', members, grant });
        expect(level).toBe(higher(members === 'none' ? undefined : (members ?? 'edit'), grant));
      }
    }
  });
});

describe('what each level may do', () => {
  const table: Record<Level | 'none', Record<Action, boolean>> = {
    none: { read: false, write: false, review: false, manage: false },
    view: { read: true, write: false, review: false, manage: false },
    edit: { read: true, write: true, review: false, manage: false },
    review: { read: true, write: true, review: true, manage: false },
    full: { read: true, write: true, review: true, manage: true },
  };

  it('answers every level and action as the design’s table does', () => {
    for (const [level, actions] of Object.entries(table)) {
      for (const [action, allowed] of Object.entries(actions)) {
        expect(can(level === 'none' ? undefined : (level as Level), action as Action), `${level} ${action}`).toBe(allowed);
      }
    }
  });

  it('says why in a sentence for each refusal', () => {
    expect(whyNot(undefined, 'read')).toBe('You can’t open this notebook.');
    expect(whyNot('view', 'write')).toBe('You can view this notebook only, so you can’t change it.');
    expect(whyNot('edit', 'review')).toContain('Only people who can review this notebook');
    expect(whyNot('review', 'manage')).toContain('Only people with Full access');
  });
});

describe('what an AI may do: never more than its person (Guarantee 3)', () => {
  const MODES: AiMode[] = ['edit', 'review', 'read'];

  it('only reads where its person can only view, whatever its own mode', () => {
    for (const mode of MODES) expect(aiModeIn('view', mode)).toBe('read');
  });

  it('keeps its own mode where its person can edit or more, since a level above edit gives an AI nothing more', () => {
    for (const level of ['edit', 'review', 'full'] as const) for (const mode of MODES) expect(aiModeIn(level, mode)).toBe(mode);
  });

  it('reaches nothing its person can’t see', () => {
    for (const mode of MODES) expect(aiModeIn(undefined, mode)).toBeUndefined();
  });
});

describe('who may do what in an organization', () => {
  const ROLES: (OrgRole | undefined)[] = ['owner', 'admin', 'member', 'guest', undefined];
  const table: Record<OrgAction, [boolean, boolean, boolean, boolean, boolean]> = {
    //                 owner  admin  member guest  outside
    'see people': [true, true, true, false, false],
    'make notebooks': [true, true, true, false, false],
    invite: [true, true, false, false, false],
    'manage people': [true, true, false, false, false],
    settings: [true, true, false, false, false],
    audit: [true, true, false, false, false],
    plan: [true, false, false, false, false],
    delete: [true, false, false, false, false],
  };

  it('answers every role and action as the design’s table does, under the default rules', () => {
    for (const [action, row] of Object.entries(table)) {
      ROLES.forEach((role, index) => expect(canInOrg(role, action as OrgAction), `${role} ${action}`).toBe(row[index]));
    }
  });

  it('lets Members make notebooks and invite only as the rules say, and never changes what Owners, Admins and Guests may', () => {
    const closed: OrgRules = { makeNotebooks: false, invite: false, newNotebooks: 'edit' };
    const open: OrgRules = { makeNotebooks: true, invite: true, newNotebooks: 'view' };
    expect(canInOrg('member', 'make notebooks', closed)).toBe(false);
    expect(canInOrg('member', 'invite', open)).toBe(true);
    for (const rules of [closed, open]) {
      for (const action of ['make notebooks', 'invite'] as const) {
        expect(canInOrg('owner', action, rules)).toBe(true);
        expect(canInOrg('admin', action, rules)).toBe(true);
        expect(canInOrg('guest', action, rules)).toBe(false);
        expect(canInOrg(undefined, action, rules)).toBe(false);
      }
      expect(canInOrg('member', 'manage people', rules)).toBe(false);
    }
  });

  it('reads kept rules, taking any that are missing or malformed from the defaults', () => {
    expect(rulesOf(undefined)).toEqual(DEFAULT_RULES);
    expect(rulesOf('nonsense')).toEqual(DEFAULT_RULES);
    expect(rulesOf({ invite: true })).toEqual({ ...DEFAULT_RULES, invite: true });
    expect(rulesOf({ makeNotebooks: 'yes', newNotebooks: 'everything', invite: 1 })).toEqual(DEFAULT_RULES);
    expect(rulesOf({ makeNotebooks: false, invite: true, newNotebooks: 'none' })).toEqual({ makeNotebooks: false, invite: true, newNotebooks: 'none' });
  });
});

describe('Guests (0.10.2)', () => {
  it('takes the lower of two levels, none when either is none, and keeps a Guest to Can review at most', () => {
    expect(lower('full', 'review')).toBe('review');
    expect(lower('view', 'review')).toBe('view');
    expect(lower('edit', 'edit')).toBe('edit');
    expect(lower(undefined, 'full')).toBeUndefined();
    expect(lower('full', undefined)).toBeUndefined();
    expect(GUEST_MOST).toBe('review');
    expect(GUEST_LEVELS).toEqual(['view', 'edit', 'review']);
  });

  it('lets someone share a notebook with Guests only with Full access to it and the right to invite people there', () => {
    const open: OrgRules = { ...DEFAULT_RULES, invite: true };
    for (const level of GRANTS) {
      for (const role of ['owner', 'admin', 'member', 'guest', undefined] as (OrgRole | undefined)[]) {
        for (const rules of [DEFAULT_RULES, open]) {
          const expected = level === 'full' && (role === 'owner' || role === 'admin' || (role === 'member' && rules.invite));
          expect(mayShareWithGuests(level, role, rules), `${level} ${role} invite ${rules.invite}`).toBe(expected);
        }
      }
    }
  });
});
