/**
 * The Inbox in the app (0.13.1, step T6b): what waits for you, from the cards and your invites; each
 * letter's sentence and the place it opens, for someone who may still open it and someone who may not;
 * the days they are under; the addresses; and one paragraph shown once its section has opened.
 */
import type { Letter, LetterWhat, NotebookCard, NotebookSummary, Org, RepoInfo, WaitingBrief, WaitingInvite } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_LETTERS, byDay, countOf, letterItem, lettersIn, waitsForYou, waitsHere, withNewest, withOlder, withRead } from '../src/inbox';
import { href, parseRoute } from '../src/router';
import { spaceHere } from '../src/spaces';

const KARAN = '583231';
const PRIYA = { id: '9001', name: 'Priya Shah' };
const NOW = Date.UTC(2026, 11, 28, 12);
const DAY = 24 * 60 * 60_000;
const ACME = { id: 'o1', slug: 'acme', name: 'Acme', colour: '#0f766e' };
const ORGS = [{ ...ACME, role: 'owner', members: 3 }] as unknown as Org[];

const brief = (id: string, over: Partial<WaitingBrief> = {}): WaitingBrief => ({ id, message: 'Set the Team price\n\nWith why.', at: NOW - DAY, by: { kind: 'agent', name: 'Claude', of: PRIYA }, ai: true, count: 3, sections: ['Pricing', 'Plan', 'FAQ'], ...over });
const card = (id: string, summary: Partial<NotebookSummary>, over: Partial<NotebookCard> = {}) =>
  ({ id, address: `acme/${id}`, title: id[0]!.toUpperCase() + id.slice(1), archived: false, access: { level: 'full', people: 3 }, space: { kind: 'org', id: ACME.id }, summary: { held: 0, ...summary }, ...over }) as unknown as NotebookCard;
const invite = (over: Partial<WaitingInvite> = {}): WaitingInvite => ({ id: 'i1', org: { ...ACME, id: 'o2', slug: 'northwind', name: 'Northwind' }, role: 'member', by: 'Lee Min', ends: NOW + 6 * DAY, link: 'https://quillipi.example/invite/i1.sig', ...over });

describe('what waits for you', () => {
  it('is each commit you may answer, the longest waiting first, then your invites', () => {
    const cards = [
      card('roadmap', { held: 2, waiting: [brief('raaaaa', { at: NOW - 1000 }), brief('rbbbbb', { by: { kind: 'person', ...PRIYA }, ai: undefined, message: 'Rewrite the FAQ', count: 1, sections: ['FAQ'] })] }),
      card('old', { held: 1, waiting: [brief('rccccc')] }, { archived: true }),
      card('seen', { held: 1, waiting: [brief('rddddd')] }, { access: { level: 'view', people: 3 } } as Partial<NotebookCard>),
    ];
    const items = waitsForYou(cards, ORGS, [invite(), invite({ id: 'i0', ends: NOW - 1 })], KARAN, NOW);
    expect(items).toEqual([
      { key: 'review:roadmap:rbbbbb', face: { kind: 'person', name: 'Priya Shah', id: PRIYA.id }, name: 'Priya Shah', text: 'asks to commit “Rewrite the FAQ”', detail: 'Roadmap in Acme', more: '1 change in FAQ', at: NOW - DAY, tab: 'reviews', to: '/o/acme/n/roadmap/review/rbbbbb', button: 'Review' },
      { key: 'review:roadmap:raaaaa', face: { kind: 'ai', name: 'Claude (Priya Shah)' }, name: 'Claude (Priya Shah)', text: 'asks to commit “Set the Team price”', detail: 'Roadmap in Acme', more: '3 changes in Pricing and Plan…', at: NOW - 1000, tab: 'reviews', to: '/o/acme/n/roadmap/review/raaaaa', button: 'Review' },
      { key: 'invite:i1', face: { kind: 'org', name: 'Northwind', colour: ACME.colour }, name: 'Lee Min', text: 'invites you to Northwind, as a Member', detail: 'Ends in 6 days', tab: 'invites', to: 'https://quillipi.example/invite/i1.sig', button: 'Open' },
    ]);
    expect(countOf(items)).toBe(3);
  });

  it('counts the commits a card doesn’t name, and says what is shared with a Guest', () => {
    const many = card('roadmap', { held: 24, waiting: [brief('raaaaa')] });
    const items = waitsForYou([many], ORGS, [], KARAN, NOW);
    expect(items[1]).toMatchObject({ face: { kind: 'notebook' }, name: '23 more commits', text: 'wait for your review', detail: 'Roadmap in Acme', to: '/o/acme/n/roadmap', button: 'Open' });
    expect([countOf(items), countOf(items.slice(1))]).toEqual([24, 23]);
    // A card from before its room updated says only how many.
    expect(waitsForYou([card('roadmap', { held: 1 })], ORGS, [], KARAN, NOW)[0]).toMatchObject({ name: '1 commit', text: 'waits for your review' });
    const guest = invite({ role: 'guest', notebooks: [{ title: 'Pricing', level: 'edit' }, { title: 'Plan', level: 'view' }], ends: NOW + 1000 });
    expect(waitsForYou([], ORGS, [guest], KARAN, NOW)[0]).toMatchObject({ text: 'shared Pricing (Can edit) and Plan (Can view) with you, in Northwind, as a Guest', detail: 'Ends in 1 day' });
  });

  it('is what waits in its one notebook on a laptop', () => {
    const waiting = [{ id: 'raaaaa', version: 1, message: 'Trim', by: { kind: 'agent', name: 'Claude' }, yours: true, ai: true, at: NOW, reasons: [], count: 1, sections: [{ id: 'plan', title: 'Plan', count: 1 }] }];
    const info = { person: { name: 'Karan', email: '' }, waiting } as unknown as RepoInfo;
    expect(waitsHere(info, 'plan')).toEqual([{ key: 'review:raaaaa', face: { kind: 'ai', name: 'Claude' }, name: 'Claude', text: 'asks to commit “Trim”', detail: '1 change in Plan', at: NOW, tab: 'reviews', to: '/n/plan/review/raaaaa', button: 'Review' }]);
  });
});

describe('a letter', () => {
  const ROADMAP = { id: 'acme-roadmap', title: 'Roadmap', address: 'acme/roadmap', colour: '#c4413b' };
  const letter = (what: LetterWhat, over: Partial<Letter> = {}): Letter => ({ id: 7, at: NOW, what, by: { kind: 'person', ...PRIYA }, ...over });
  const row = (what: LetterWhat, over: Partial<Letter> = {}) => {
    const { name, text, detail, to } = letterItem(letter(what, over), KARAN, NOW);
    return [`${name} ${text}`, detail, to];
  };
  const inAcme = { org: ACME };
  const there = { org: ACME, notebook: ROADMAP };

  it('says in one sentence who did what, and opens its place', () => {
    const commit = { id: 'r7k2qa', message: 'Set the Team price' };
    expect(row('commit approved', { ...there, commit: { ...commit, agent: 'Claude', number: 13 } })).toEqual(['Priya Shah approved Claude’s commit “Set the Team price” as #13', 'Roadmap in Acme', '/o/acme/n/roadmap/review/r7k2qa']);
    expect(row('commit sent back', { ...there, commit: { ...commit, note: 'Use rupees.' } })).toEqual(['Priya Shah sent back your commit “Set the Team price”: “Use rupees.”', 'Roadmap in Acme', '/o/acme/n/roadmap/review/r7k2qa']);
    expect(row('words kept', { ...there, section: { id: 'plan', title: 'Plan', block: 'b1' } })).toEqual(['Priya Shah saved over your words in Plan. Yours are kept for you there', 'Roadmap in Acme', '/o/acme/n/roadmap/s/plan']);
    expect(row('person joined', { ...inAcme, role: { now: 'admin' } })).toEqual(['Priya Shah joined Acme, as an Admin', undefined, '/o/acme/settings#people']);
    expect(row('person left', inAcme)).toEqual(['Priya Shah left Acme', undefined, '/o/acme/settings#people']);
    expect(row('person removed', { ...inAcme, about: { kind: 'person', name: 'Ravi Rao', id: '9002' } })).toEqual(['Priya Shah removed Ravi Rao from Acme', undefined, '/o/acme/settings#people']);
    expect(row('invite declined', inAcme)).toEqual(['Priya Shah declined the invite to Acme', undefined, '/o/acme/settings#people']);
    expect(row('role changed', { ...inAcme, role: { now: 'owner', was: 'member' } })).toEqual(['Priya Shah made you an Owner of Acme', 'Was Member', '/o/acme']);
    expect(row('notebook shared', { ...there, level: { now: 'edit' } })).toEqual(['Priya Shah shared Roadmap with you: Can edit', 'Acme', '/o/acme/n/roadmap']);
    expect(row('level changed', { ...there, level: { now: 'review', was: 'edit' } })).toEqual(['Priya Shah changed what you can do in Roadmap to Can review', 'Was Can edit, Acme', '/o/acme/n/roadmap']);
    expect(row('notebook restored', there)).toEqual(['Priya Shah restored Roadmap', 'Acme', '/o/acme/n/roadmap']);
    expect(row('org restored', inAcme)).toEqual(['Priya Shah restored Acme, with its notebooks and people', undefined, '/o/acme']);
    expect(row('org key made', { ...inAcme, about: { kind: 'ai', name: 'n8n' }, mode: 'review' })).toEqual(['Priya Shah made an access key for Acme, n8n', 'Commits wait for review', '/o/acme/settings#ais']);
  });

  it('names an AI with whom it works for, but your own by its name alone', () => {
    const codex = { kind: 'ai' as const, name: 'Codex', id: PRIYA.id, of: PRIYA.name };
    expect(row('org ai', { ...inAcme, by: codex, mode: 'edit' })).toEqual(['Codex (Priya Shah) started working in Acme', 'Read and write', '/o/acme/settings#ais']);
    expect(row('ai connected', { by: { kind: 'ai', name: 'ChatGPT' }, mode: 'review' })).toEqual(['ChatGPT connected, and works as you', 'Commits wait for you', '/agents']);
    expect(row('key made', { by: { kind: 'ai', name: 'n8n' }, mode: 'read' })).toEqual(['n8n has a new access key, and works as you', 'Read only', '/agents']);
    expect(letterItem(letter('org ai', { by: codex }), PRIYA.id, NOW).name).toBe('Codex');
  });

  it('about something you lost opens nothing, unless you may restore it or have it back', () => {
    const lost = { org: { id: ACME.id, name: 'Acme' }, notebook: { id: ROADMAP.id, title: 'Roadmap' } };
    const until = NOW + 29 * DAY;
    expect(row('you were removed', { org: lost.org })).toEqual(['Priya Shah removed you from Acme', undefined, undefined]);
    expect(row('notebook unshared', lost)).toEqual(['Priya Shah stopped sharing Roadmap with you', 'Acme', undefined]);
    expect(row('notebook moved out', lost)).toEqual(['Priya Shah moved Roadmap out of Acme, so you can’t open it any more', undefined, undefined]);
    expect(row('notebook deleted', { ...lost, until })).toEqual(['Priya Shah deleted Roadmap', 'Acme, 29 days left to restore it', undefined]);
    expect(row('notebook deleted', { ...lost, org: ACME, until, restore: true })[2]).toBe('/o/acme/deleted');
    expect(row('notebook deleted', { ...there, until })).toEqual(['Priya Shah deleted Roadmap', 'Acme, restored since', '/o/acme/n/roadmap']);
    expect(row('org deleted', { org: lost.org, until: NOW - 1 })).toEqual(['Priya Shah deleted Acme, with its notebooks', 'Erased since', undefined]);
    expect(row('org deleted', { org: lost.org, until, restore: true })[2]).toBe('/deleted');
  });

  it('is new until you read it, and a later release’s is told plainly', () => {
    expect(letterItem(letter('person left', inAcme), KARAN, NOW)).toMatchObject({ key: 'letter:7', letter: 7, unread: true, tab: 'invites', face: { kind: 'person', id: PRIYA.id } });
    expect(letterItem(letter('person left', { ...inAcme, read: true }), KARAN, NOW)).not.toHaveProperty('unread');
    expect(letterItem(letter('words kept', { ...there, section: { id: 'plan', title: 'Plan', block: 'b1' } }), KARAN, NOW).block).toEqual({ notebook: 'acme/roadmap', section: 'plan', block: 'b1' });
    const { text, tab, to } = letterItem(letter('comment added' as LetterWhat, inAcme), KARAN, NOW);
    expect([text, tab, to]).toEqual(['did something this version of Quillipi has no words for', undefined, undefined]);
  });
});

describe('the letters the Inbox’s page has', () => {
  const at = (id: number, what: LetterWhat = 'person left', over: Partial<Letter> = {}): Letter => ({ id, at: NOW + id, what, ...over });
  const ids = (...args: Parameters<typeof lettersIn>) => {
    const { letters, to, more } = lettersIn(...args);
    return [letters.map(({ id }) => id), to, more];
  };

  it('are the newest, then older ones as they are asked for, with none missing between', () => {
    const live = { letters: [at(9), at(8, 'commit approved'), at(7)], older: true };
    let page = withNewest(NO_LETTERS, live.letters);
    expect(ids('all', page, live)).toEqual([[9, 8, 7], 7, true]);
    // Reviews asks for its own older ones, which All doesn't show, since others are missing between them.
    page = withOlder(page, 'reviews', 7, { letters: [at(5, 'commit approved'), at(2, 'commit sent back')], older: true });
    expect(ids('reviews', page, live)).toEqual([[8, 5, 2], 2, true]);
    expect(ids('all', page, live)).toEqual([[9, 8, 7], 7, true]);
    page = withOlder(page, 'all', 7, { letters: [at(6), at(5, 'commit approved')], older: true });
    expect(ids('all', page, live)).toEqual([[9, 8, 7, 6, 5], 5, true]);
    expect(ids('invites', page, live)).toEqual([[9, 7, 6], 5, true]);
    // None left before the oldest here.
    expect(ids('all', withOlder(page, 'all', 5, { letters: [] }), live)).toEqual([[9, 8, 7, 6, 5], 5, false]);
    expect(ids('reviews', withOlder(withOlder(page, 'all', 5, { letters: [at(2, 'commit sent back')], older: true }), 'reviews', 2, { letters: [] }), live)).toEqual([[8, 5, 2], 2, false]);
  });

  it('keeps those a new one pushed out of the newest, and starts over when it missed some', () => {
    const page = withOlder(withNewest(NO_LETTERS, [at(9), at(8)]), 'all', 8, { letters: [at(7)] });
    const pushed = { letters: [at(10), at(9)], older: true };
    expect(ids('all', withNewest(page, pushed.letters), pushed)).toEqual([[10, 9, 8, 7], 7, false]);
    const jumped = { letters: [at(40), at(39)], older: true };
    expect(ids('all', withNewest(page, jumped.letters), jumped)).toEqual([[40, 39], 39, true]);
    // The library's word is the last one: letters it doesn't tell of any more are gone here.
    expect(lettersIn('all', withNewest(page, [at(9)]), { letters: [at(9)] })).toMatchObject({ letters: [{ id: 9 }], more: false });
    expect(lettersIn('all', withNewest(page, []), { letters: [] })).toMatchObject({ letters: [], more: false });
  });

  it('marks one read, or every one here', () => {
    const live = { letters: [at(9)], older: true };
    const page = withOlder(withNewest(NO_LETTERS, live.letters), 'all', 9, { letters: [at(8), at(7)] });
    const unread = (of: typeof page) => lettersIn('all', of, live).letters.flatMap(({ id, read }) => (read ? [] : [id]));
    expect(unread(withRead(page, 8))).toEqual([9, 7]);
    // The newest are read when the library says so.
    expect(unread(withRead(page))).toEqual([9]);
  });
});

describe('the Inbox’s page', () => {
  it('puts letters under their days, on this device’s clock', () => {
    const noon = new Date(2026, 11, 28, 12).getTime();
    const at = (when: Date) => letterItem({ id: when.getTime(), at: when.getTime(), what: 'person left' }, KARAN, noon);
    const items = [at(new Date(2026, 11, 28, 0, 1)), at(new Date(2026, 11, 27, 23, 59)), at(new Date(2026, 11, 27, 0, 0)), at(new Date(2026, 11, 26, 23, 59)), at(new Date(2026, 11, 21, 8)), at(new Date(2026, 11, 20, 8))];
    expect(byDay(items, noon).map(({ day, items: of }) => [day, of.length])).toEqual([['Today', 1], ['Yesterday', 2], ['Last 7 days', 2], ['Earlier', 1]]);
    expect(byDay([], noon)).toEqual([]);
  });

  it('is at /inbox, and keeps the space you were in', () => {
    expect(parseRoute('/inbox')).toEqual({ page: 'inbox' });
    expect(parseRoute('/inbox/x')).toEqual({ page: 'unknown' });
    expect(href({ page: 'inbox' })).toBe('/inbox');
    expect(spaceHere({ page: 'inbox' }, ORGS, 'acme')).toMatchObject({ kind: 'org', org: { slug: 'acme' } });
  });
});

describe('reading letters', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows at once, one or all, and tells the library', async () => {
    const asked: [string, unknown][] = [];
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      asked.push([path, JSON.parse(String(init.body))]);
      return Response.json({ ok: true });
    });
    // The store asks the window's width as it loads.
    vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 390 }));
    const { readLetters, useShelf } = await import('../src/store');
    const letters: Letter[] = [9, 8, 7].map((id) => ({ id, at: NOW, what: 'person left' }));
    useShelf.setState({ inbox: { letters, unread: 5, older: true } });
    const now = () => {
      const { letters: here, unread } = useShelf.getState().inbox!;
      return [here.flatMap(({ id, read }) => (read ? [id] : [])), unread];
    };
    readLetters(8);
    expect(now()).toEqual([[8], 4]);
    readLetters();
    expect(now()).toEqual([[9, 8, 7], 0]);
    expect(asked).toEqual([['/api/inbox/read', { id: 8 }], ['/api/inbox/read', {}]]);
  });
});

describe('a letter that an AI of yours connected', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('counts it at once, for Connect your AI, and only once (0.14.0)', async () => {
    // The store asks the window's width as it loads.
    vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 390 }));
    const { useShelf } = await import('../src/store');
    const letter = (id: number, what: LetterWhat): Letter => ({ id, at: NOW, what, by: { kind: 'ai', name: 'Claude' } });
    const come = (...letters: Letter[]) => {
      useShelf.getState().setInbox({ letters, unread: letters.length });
      return useShelf.getState().ais;
    };
    // What came with the page was counted by the library itself.
    useShelf.setState({ inbox: undefined, ais: 0 });
    expect(come(letter(3, 'ai connected'))).toBe(0);
    expect(come(letter(4, 'ai connected'), letter(3, 'ai connected'))).toBe(1);
    expect(come(letter(4, 'ai connected'), letter(3, 'ai connected'))).toBe(1);
    expect(come(letter(6, 'role changed'), letter(5, 'key made'), letter(4, 'ai connected'))).toBe(2);
    // The first letter of all, for someone who just joined.
    useShelf.setState({ inbox: { letters: [], unread: 0 }, ais: 0 });
    expect(come(letter(1, 'ai connected'))).toBe(1);
  });
});

describe('opening a section at a paragraph', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows it once the section’s page is there, once, and not if that took too long', async () => {
    vi.useFakeTimers({ now: NOW });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('scrollTo', () => {});
    vi.stubGlobal('location', new URL('https://quillipi.example/'));
    vi.stubGlobal('history', { pushState: () => {}, replaceState: () => {} });
    vi.resetModules();
    const { openAtBlock, showsBlocks } = await import('../src/show-block');
    const shown: string[] = [];
    const watch = (section: string) => showsBlocks(section, (block) => shown.push(`${section} ${block}`));
    // Its page is open: at once; and another section's hears nothing of it.
    const stop = watch('plan');
    watch('pricing');
    openAtBlock('roadmap', 'plan', 'b1');
    expect(shown).toEqual(['plan b1']);
    stop();
    // Its page opens after.
    openAtBlock('roadmap', 'plan', 'b2');
    watch('plan')();
    watch('plan')();
    expect(shown).toEqual(['plan b1', 'plan b2']);
    openAtBlock('roadmap', 'plan', 'b3');
    vi.advanceTimersByTime(11_000);
    watch('plan');
    expect(shown).toEqual(['plan b1', 'plan b2']);
    vi.useRealTimers();
  });
});
