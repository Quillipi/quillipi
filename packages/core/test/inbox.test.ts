/** Which letter stands in for one not read yet, what it then tells, and the tab each is in (inbox.ts, 0.13.1). */
import { describe, expect, it } from 'vitest';
import { type LetterText, type LetterWhat, inPlaceOf, isStanding, levelLetter, sameThing, tabOf } from '../src/index.js';

const ORG = { id: 'o1', name: 'Acme' };
const ROADMAP = { id: 'roadmap', title: 'Roadmap' };
const letter = (over: Partial<LetterText> & Pick<LetterText, 'what'>): LetterText => ({ org: ORG, notebook: ROADMAP, ...over });

describe('a letter about something that changed again before its reader looked', () => {
  it('is about the same thing only in the same organization, notebook and paragraph', () => {
    const shared = letter({ what: 'notebook shared' });
    expect(sameThing(shared, letter({ what: 'notebook unshared' }))).toBe(true);
    expect(sameThing(shared, letter({ what: 'notebook unshared', notebook: { id: 'pricing', title: 'Pricing' } }))).toBe(false);
    expect(sameThing(shared, letter({ what: 'notebook deleted' }))).toBe(false);
    const role = (org: typeof ORG): LetterText => ({ what: 'role changed', org, role: { now: 'admin' } });
    expect([sameThing(role(ORG), role(ORG)), sameThing(role(ORG), role({ id: 'o2', name: 'Beta' }))]).toEqual([true, false]);
    const kept = (block: string) => letter({ what: 'words kept', section: { id: 'plan', title: 'Plan', block } });
    expect([sameThing(kept('b1'), kept('b1')), sameThing(kept('b1'), kept('b2'))]).toEqual([true, false]);
    // Two answers to commits, or two people who joined, are two pieces of news.
    expect([isStanding('commit approved'), isStanding('person joined'), isStanding('org restored')]).toEqual([false, false, true]);
    expect(sameThing(letter({ what: 'commit approved' }), letter({ what: 'commit approved' }))).toBe(false);
  });

  it('is told from where the unread one found it, or not at all when it is back there', () => {
    const level = (now: Parameters<typeof levelLetter>[0], was: Parameters<typeof levelLetter>[1]) => letter(levelLetter(now, was));
    expect(inPlaceOf(level('edit', undefined), level('view', 'edit'))).toEqual(level('view', undefined));
    expect(inPlaceOf(level(undefined, 'edit'), level('view', undefined))).toEqual(level('view', 'edit'));
    expect(inPlaceOf(level('review', 'edit'), level('edit', 'review'))).toBeUndefined();
    expect(inPlaceOf(level('edit', undefined), level(undefined, 'edit'))).toBeUndefined();
    expect([level('edit', undefined).what, level('edit', 'view').what, level(undefined, 'edit').what]).toEqual(['notebook shared', 'level changed', 'notebook unshared']);
    const role = (now: 'member' | 'admin' | 'owner', was: 'member' | 'admin' | 'owner') => ({ what: 'role changed' as const, org: ORG, role: { now, was } });
    expect(inPlaceOf(role('admin', 'member'), role('owner', 'admin'))).toEqual(role('owner', 'member'));
    expect(inPlaceOf(role('admin', 'member'), role('member', 'admin'))).toBeUndefined();
    expect(inPlaceOf(letter({ what: 'notebook deleted', until: 1 }), letter({ what: 'notebook restored' }))).toEqual(letter({ what: 'notebook restored' }));
  });
});

describe('the Inbox’s tabs', () => {
  it('have a letter by what it is about, and one about something that went or came back is in All alone', () => {
    const tabs = (...whats: LetterWhat[]) => [...new Set(whats.map(tabOf))];
    expect(tabs('commit approved', 'commit sent back', 'words kept')).toEqual(['reviews']);
    expect(tabs('person joined', 'person left', 'person removed', 'invite declined', 'role changed', 'you were removed', 'notebook shared', 'level changed', 'notebook unshared')).toEqual(['invites']);
    expect(tabs('ai connected', 'key made', 'org ai', 'org key made')).toEqual(['ais']);
    expect(tabs('notebook moved out', 'notebook deleted', 'notebook restored', 'org deleted', 'org restored')).toEqual([undefined]);
  });
});
