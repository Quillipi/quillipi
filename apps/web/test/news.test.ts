/** The bell's "since your last visit", Home's backup meter, the notebooks' order and the Get started card (news.ts), which need no browser. */
import type { BackupState, Maker, NotebookCard, NotebookSummary, RepoInfo } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { backupDetail, backups, getStarted, holdSentence, holdWords, homeNews, madeByAgent, nextHoldEnd, notebookNews, sortNotebooks } from '../src/news';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 15, 12);

function card(id: string, summary: Partial<NotebookSummary> = {}, extra: Partial<NotebookCard> = {}): NotebookCard {
  return {
    id,
    title: id[0]!.toUpperCase() + id.slice(1),
    colour: '#c4413b',
    createdBy: 'Karan',
    createdAt: NOW - 30 * 24 * HOUR,
    from: 'new',
    archived: false,
    updatedAt: NOW - HOUR,
    summary: {
      title: id,
      sections: 3,
      folders: 0,
      commits: 2,
      uncommitted: 0,
      agentUncommitted: 0,
      held: 0,
      recent: [],
      agentCommits: [],
      backup: { state: 'backed-up', text: 'Backed up' } as BackupState,
      ...summary,
    },
    ...extra,
  };
}

function info(parts: Partial<RepoInfo>): RepoInfo {
  return {
    name: 'Gym rollup',
    person: { name: 'Karan', email: 'karan@example.com' },
    sections: [
      { id: 'plan', title: 'Plan', folder: '', depth: 0 },
      { id: 'pricing', title: 'Pricing', folder: 'research', depth: 1 },
    ],
    tree: [],
    commits: [],
    pending: [],
    held: [],
    activity: [],
    agents: [],
    ...parts,
  } as RepoInfo;
}

describe("Home's bell", () => {
  it('rings for AI commits since the last visit, and lists uncommitted work without ringing', () => {
    const cards = [
      card('gym', { agentCommits: [{ number: 4, agent: 'Claude via claude.ai', message: 'Add pricing', at: NOW - HOUR }, { number: 3, agent: 'Claude via claude.ai', message: 'Old', at: NOW - 30 * HOUR }], uncommitted: 2 }),
      card('kimet'),
    ];
    const gym = { page: 'notebook', id: 'gym', folder: '' };
    expect(homeNews(cards, NOW - 2 * HOUR, NOW)).toEqual([
      { key: 'commits', text: 'Claude via claude.ai committed once in Gym, last 1h ago', ring: true, agent: true, to: gym },
      { key: 'wet:gym', text: '2 uncommitted changes in Gym', ring: false, agent: false, to: gym },
    ]);
  });

  it('on the first visit counts every AI commit, and leaves what waits for you to the Inbox above it', () => {
    const waiting = [{ id: 'raaaaa', message: 'Set the price', at: NOW - HOUR, by: { kind: 'agent' as const, name: 'Claude' }, ai: true as const, count: 3, sections: ['Plan'] }];
    const start = { agent: 'Claude', message: 'Start', at: NOW - 100 * HOUR };
    const cards = [card('gym', { held: 1, waiting, uncommitted: 5, agentCommits: [{ number: 1, ...start }] }), card('kimet', { agentCommits: [{ number: 2, ...start }] })];
    // Changes that wait are told as their commit, and only the rest as uncommitted.
    expect(homeNews(cards, undefined, NOW).map((item) => item.text)).toEqual(['Claude committed 2 times in 2 notebooks, last 4d ago', '2 uncommitted changes in Gym']);
    expect(homeNews([card('gym', { held: 1, waiting, uncommitted: 3 })], NOW, NOW)).toEqual([]);
  });

  it('says nothing about archived notebooks, and folds uncommitted work in many notebooks into one line', () => {
    const cards = ['a', 'b', 'c', 'd'].map((id) => card(id, { uncommitted: 1 }));
    cards.push(card('old', { agentCommits: [{ number: 9, agent: 'Claude', message: 'x', at: NOW }] }, { archived: true }));
    const news = homeNews(cards, NOW - HOUR, NOW);
    expect(news.map((item) => item.text)).toEqual(['4 uncommitted changes in 4 notebooks']);
    expect(news.some((item) => item.ring)).toBe(false);
  });
});

describe("a notebook's bell", () => {
  it('knows nothing until the visit is recorded, then counts AI commits after it', () => {
    const commits = [
      { oid: 'c', number: 3, message: 'Add pricing\n\nAs we agreed on Monday.', author: 'Karan', agent: 'Claude via claude.ai', at: NOW - HOUR },
      { oid: 'b', number: 2, message: 'Fix the plan', author: 'Karan', at: NOW - 2 * HOUR },
      { oid: 'a', number: 1, message: 'Start', author: 'Karan', agent: 'Claude via claude.ai', at: NOW - 50 * HOUR },
    ];
    expect(notebookNews(info({ commits }), 'gym', undefined)).toEqual([]);
    expect(notebookNews(info({ commits }), 'gym', NOW - 3 * HOUR)).toEqual([{ key: 'commits', agent: true, ring: true, text: 'Claude via claude.ai committed once: #3 Add pricing', to: 'history' }]);
    expect(notebookNews(info({ commits }), 'gym', null).map((item) => item.text)).toEqual(['Claude via claude.ai committed 2 times: #3 Add pricing; #1 Start']);
  });

  it("names the sections an AI changed, and the AIs by name, and leads to the first of them", () => {
    const chatgpt = { kind: 'agent', name: 'ChatGPT' };
    const codex = { kind: 'agent', name: 'Codex' };
    const karan = { kind: 'person', name: 'Karan' };
    const pending = [
      { section: 'pricing', key: 'k1', change: 'edited', makers: [chatgpt], by: ['agent'], included: true, held: false },
      { section: 'pricing', key: 'k3', change: 'edited', makers: [codex, karan], by: ['agent', 'person'], included: true, held: false },
      { section: '', key: 'layout', change: 'edited', makers: [codex], by: ['agent'], included: true, held: false },
      { section: 'plan', key: 'k2', change: 'edited', makers: [karan], by: ['person'], included: true, held: false },
      // What waits is in the Inbox as the commit it is, unless it changed again since.
      { section: 'plan', key: 'k4', change: 'edited', makers: [{ kind: 'agent', name: 'Claude' }], by: ['agent'], included: false, held: true, waits: 'raaaaa' },
    ] as unknown as RepoInfo['pending'];
    const waiting = [{ id: 'raaaaa', version: 1, message: 'Trim', by: { kind: 'agent', name: 'Claude' }, yours: true, ai: true, at: NOW - HOUR, reasons: ['cuts ^k4 from 60 to 20 words'], count: 1, sections: [{ id: 'plan', title: 'Plan', count: 1 }] }] as RepoInfo['waiting'];
    expect(notebookNews(info({ pending, waiting }), 'gym', NOW)).toEqual([{ key: 'changed', agent: true, ring: true, text: 'ChatGPT and Codex changed Pricing, not committed yet', to: { page: 'section', id: 'gym', section: 'pricing' } }]);
  });

  it('rings for a version kept for you, naming whose it is and where, and leads to it', () => {
    const kept = (section: string, by: Maker, savedBy?: Maker) => ({ id: `k${section}`, section, block: 'b1', after: null, how: 'replaced' as const, by, ...(savedBy ? { savedBy } : {}), at: NOW - HOUR });
    const [karan, priya] = [{ kind: 'person' as const, name: 'Karan', id: '1' }, { kind: 'person' as const, name: 'Priya', id: '2' }];
    const news = (...conflicts: ReturnType<typeof kept>[]) => notebookNews(info({ conflicts }), 'gym', NOW);
    const at = (section: string) => ({ page: 'section', id: 'gym', section });
    expect(news(kept('pricing', { kind: 'agent', name: 'ChatGPT' }))).toEqual([{ key: 'kept', agent: true, ring: true, text: 'ChatGPT’s version is kept for you in Pricing', to: at('pricing') }]);
    expect(news(kept('plan', karan, karan))).toEqual([{ key: 'kept', agent: false, ring: true, text: 'Your other version is kept for you in Plan', to: at('plan') }]);
    expect(news(kept('plan', karan), kept('pricing', { kind: 'agent', name: 'Codex' })).map((item) => item.text)).toEqual(['2 versions kept for you in Plan and Pricing']);
    // Someone else saved over yours: that has a letter in the Inbox.
    expect(news(kept('plan', karan, priya))).toEqual([]);
  });
});

describe("Home's bell and kept versions", () => {
  it('rings for versions kept for you in any notebook', () => {
    const cards = [card('gym', { kept: 2 }), card('kimet', { kept: 1 }), card('old', { kept: 3 }, { archived: true })];
    expect(homeNews(cards, NOW - HOUR, NOW)).toEqual([{ key: 'kept', agent: false, ring: true, text: '3 versions kept for you in Gym and Kimet', to: { page: 'notebook', id: 'gym', folder: '' } }]);
  });
});

describe('the bell and a paragraph held for AIs after an edit war (0.7.3)', () => {
  const clock = (at: number) => `${new Date(at).getUTCHours()}:${String(new Date(at).getUTCMinutes()).padStart(2, '0')}`;
  const hold = (until: number, ais: [string, string] = ['Claude', 'ChatGPT']) => ({ section: 'plan', block: 'b1', until, ais });

  it('rings in the notebook while the hold lasts, saying who, where and until when, and leads to it', () => {
    const news = notebookNews(info({ holds: [hold(NOW + 10 * 60_000)] }), 'gym', NOW, NOW, clock);
    expect(news).toEqual([{ key: 'hold:plan:b1', agent: true, ring: true, text: 'Claude and ChatGPT keep undoing each other in a paragraph of Plan. AIs can’t change it until 12:10; you still can.', to: { page: 'section', id: 'gym', section: 'plan' } }]);
    // Once it ends, it isn't news.
    expect(notebookNews(info({ holds: [hold(NOW)] }), 'gym', NOW, NOW, clock)).toEqual([]);
    expect(notebookNews(info({ holds: [hold(NOW + 60_000, ['Codex', 'Codex'])] }), 'gym', NOW, NOW, clock)[0]!.text).toMatch(/^Two chats of Codex keep undoing each other/);
  });

  it('rings on Home too, naming the notebook, and leads to the section', () => {
    const cards = [card('gym', { holds: [{ section: 'plan', title: 'Plan', ais: ['Claude', 'ChatGPT'], until: NOW + 5 * 60_000 }] }), card('kimet', { holds: [{ section: 'x', title: 'X', ais: ['A', 'B'], until: NOW - 1 }] })];
    const news = homeNews(cards, NOW - HOUR, NOW, clock);
    expect(news.map(({ text, ring, to }) => ({ text, ring, to }))).toEqual([{ text: 'Claude and ChatGPT keep undoing each other in a paragraph of Plan, in Gym. AIs can’t change it until 12:05; you still can.', ring: true, to: { page: 'section', id: 'gym', section: 'plan' } }]);
  });

  it('says in the margin when AIs may change it again and why, and knows when the next hold ends', () => {
    expect(holdSentence(hold(NOW + 10 * 60_000), clock)).toBe('Held for AIs until 12:10: Claude and ChatGPT kept undoing each other here. You can edit it.');
    expect(holdSentence(hold(NOW + 10 * 60_000, ['Codex', 'Codex']), clock)).toBe('Held for AIs until 12:10: two chats of Codex kept undoing each other here. You can edit it.');
    // The card says the time once, in its title.
    expect(holdWords(hold(NOW + 10 * 60_000), clock)).toEqual({ title: 'Held for AIs until 12:10', line: 'Claude and ChatGPT kept undoing each other here. You can edit it.' });
    expect(nextHoldEnd([hold(NOW - 1), hold(NOW + 20), hold(NOW + 10)], NOW)).toBe(NOW + 10);
    expect(nextHoldEnd([hold(NOW - 1)], NOW)).toBeUndefined();
  });
});

describe("Home's backup meter", () => {
  it('counts the notebooks safe on GitHub, and those in trouble, leaving out archived ones and ones not reported yet', () => {
    const state = (value: BackupState['state']) => ({ backup: { state: value, text: '' } as BackupState });
    const cards = [card('a', state('backed-up')), card('b', state('pushing')), card('c', state('making')), card('d', state('stopped')), card('e', state('backed-up'), { archived: true }), { ...card('f'), summary: undefined }];
    expect(backups(cards)).toEqual({ safe: 2, total: 4, trouble: 1 });
  });
});

describe("the backup card's sentence", () => {
  it("drops its first words when they say the card's title again", () => {
    expect(backupDetail('Not backed up: the GitHub App is not set up here.', 'Not backed up')).toBe('The GitHub App is not set up here.');
    expect(backupDetail('owner/gym: 2 commit(s) waiting to be pushed.', 'Backing up…')).toBe('owner/gym: 2 commit(s) waiting to be pushed.');
  });
});

describe("Home's notebooks", () => {
  it('sort by last change, by title ignoring case, or newest made', () => {
    const cards = [card('beta', {}, { updatedAt: 3, createdAt: 1 }), card('alpha', {}, { updatedAt: 1, createdAt: 3, title: 'alpha' }), card('gamma', {}, { updatedAt: 2, createdAt: 2 })];
    expect(sortNotebooks(cards, 'changed').map((each) => each.id)).toEqual(['beta', 'gamma', 'alpha']);
    expect(sortNotebooks(cards, 'title').map((each) => each.id)).toEqual(['alpha', 'beta', 'gamma']);
    expect(sortNotebooks(cards, 'made').map((each) => each.id)).toEqual(['alpha', 'gamma', 'beta']);
    expect(cards.map((each) => each.id)).toEqual(['beta', 'alpha', 'gamma']);
  });
});

describe("Home's Get started card", () => {
  it('ticks an AI app and a notebook that isn’t archived, and goes once both are done', () => {
    expect(getStarted([], false)).toEqual({ ai: false, notebook: false, done: 0, total: 2, show: true });
    expect(getStarted([card('gym', {}, { archived: true })], true)).toEqual({ ai: true, notebook: false, done: 1, total: 2, show: true });
    expect(getStarted([card('gym')], false)).toEqual({ ai: false, notebook: true, done: 1, total: 2, show: true });
    expect(getStarted([card('gym'), card('plan', {}, { archived: true })], true)).toEqual({ ai: true, notebook: true, done: 2, total: 2, show: false });
  });

  it("has Turn on updates first in a copy, and comes back for it in a copy that was set up before it existed", () => {
    const off = { repository: 'Ki-met/quillipi', on: false };
    expect(getStarted([], false, off)).toEqual({ updates: false, ai: false, notebook: false, done: 0, total: 3, show: true });
    // Like the copy from the newcomer test: Claude and a notebook done, the workflow never added.
    expect(getStarted([card('kimet-plan')], true, off)).toEqual({ updates: false, ai: true, notebook: true, done: 2, total: 3, show: true });
    expect(getStarted([card('kimet-plan')], true, { ...off, on: true })).toMatchObject({ updates: true, done: 3, total: 3, show: false });
  });
});

describe('who made a notebook', () => {
  it('is any AI the card says made it, and for a card from before 0.5.0 anyone but the owner', () => {
    expect(madeByAgent(card('gym', {}, { createdBy: 'ChatGPT', byAgent: true }), 'Karan')).toBe(true);
    expect(madeByAgent(card('gym', {}, { createdBy: 'Karan', byAgent: false }), 'Karan')).toBe(false);
    // Older cards don't say, so their name decides: Codex is no Claude, but it is an AI.
    expect(madeByAgent(card('gym', {}, { createdBy: 'Codex' }), 'Karan')).toBe(true);
    expect(madeByAgent(card('gym', {}, { createdBy: 'Claude via claude.ai' }), 'Karan')).toBe(true);
    expect(madeByAgent(card('gym'), 'Karan')).toBe(false);
    // Before Home knows who you are, an older card isn't marked.
    expect(madeByAgent(card('gym', {}, { createdBy: 'Codex' }), undefined)).toBe(false);
  });
});
