/** What each AI may do (0.7.4), as the Agents page and the bell say it (rights.ts, news.ts), which need no browser. */
import type { NotebookCard, RightsChange } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { homeNews } from '../src/news';
import { byYou, kvWarning, modeName, notebooksText, reconnectsFor, rightsNews, rightsText } from '../src/rights';

const TITLES: Record<string, string> = { 'kimet-docs': 'KiMet Docs', aiva: 'AIVA', plan: 'Plan', pricing: 'Pricing' };
const titleOf = (id: string) => TITLES[id] ?? id;
const NOW = Date.UTC(2026, 11, 10, 12);
const change = (parts: Partial<RightsChange> & Pick<RightsChange, 'what'>): RightsChange => ({ id: 1, at: NOW, connection: 'c1', ai: 'ChatGPT', ...parts });

describe('what an AI may do, in words', () => {
  it('names the modes and the notebooks', () => {
    expect([modeName('edit'), modeName('review'), modeName('read')]).toEqual(['Read and write', 'Commits wait for you', 'Read only']);
    expect(notebooksText(undefined, titleOf)).toBe('All notebooks');
    expect(notebooksText(['kimet-docs', 'aiva'], titleOf)).toBe('KiMet Docs, AIVA');
    expect(notebooksText(['kimet-docs', 'aiva', 'plan', 'pricing'], titleOf)).toBe('KiMet Docs, AIVA and 2 more');
    expect(notebooksText(['gone'], titleOf)).toBe('gone');
  });

  it('says each change as the log lists it, and which were the owner’s own on the Agents page', () => {
    const lines = [
      change({ what: 'mode', mode: 'read', was: 'edit' }),
      change({ what: 'notebooks', notebooks: ['kimet-docs', 'aiva'] }),
      change({ what: 'notebooks', wasNotebooks: ['plan'] }),
      change({ what: 'connected', ai: 'Codex', mode: 'edit' }),
      change({ what: 'connected', ai: 'Codex', mode: 'review', notebooks: ['plan'], again: true }),
      change({ what: 'disconnected' }),
      change({ what: 'key made', ai: 'n8n', key: true, mode: 'read' }),
      change({ what: 'mode', ai: 'n8n', key: true, mode: 'edit', was: 'read' }),
      change({ what: 'key deleted', ai: 'n8n', key: true }),
    ];
    expect(lines.map((line) => rightsText(line, titleOf))).toEqual([
      'ChatGPT: Read and write → Read only',
      'ChatGPT: all notebooks → KiMet Docs, AIVA',
      'ChatGPT: Plan → all notebooks',
      'Codex connected, Read and write, all notebooks',
      'Codex connected again, Commits wait for you, Plan',
      'ChatGPT disconnected',
      'Key “n8n” made, Read only',
      'Key “n8n”: Read only → Read and write',
      'Key “n8n” deleted',
    ]);
    expect(lines.map(byYou)).toEqual([true, true, true, false, false, true, true, true, true]);
  });

  it('warns that an app must connect again only when it leaves Read only', () => {
    expect(reconnectsFor('read', 'edit')).toBe(true);
    expect(reconnectsFor('read', 'review')).toBe(true);
    expect(reconnectsFor('edit', 'read')).toBe(false);
    expect(reconnectsFor('review', 'edit')).toBe(false);
  });
});

describe('Workers KV’s free daily operations', () => {
  const clock = (at: number) => new Date(at).toISOString().slice(11, 16);
  const day = { day: '2026-12-10', reads: 0, writes: 0, deletes: 0, lists: 0 };

  it('says nothing below 80% of every kind', () => {
    expect(kvWarning(undefined)).toBeUndefined();
    expect(kvWarning({ ...day, reads: 79_999, writes: 799, deletes: 799, lists: 799 }, clock)).toBeUndefined();
  });

  it('warns of the kind nearest its limit, with when the limits end and what to do', () => {
    expect(kvWarning({ ...day, writes: 812, lists: 805 }, clock)).toEqual({
      kind: 'writes',
      used: 812,
      limit: 1000,
      text: 'Today Quillipi has used 812 of the 1,000 Workers KV writes Cloudflare’s free plan allows a day. Your AIs’ sign-ins use them: signing in, renewing about every hour, and checking each call. Past the limit, on the free plan, apps can’t sign in or renew until 00:00 (00:00 UTC). Disconnect apps you don’t use, or move to Workers Paid.',
    });
    expect(kvWarning({ ...day, reads: 95_000, writes: 900 }, clock)).toMatchObject({ kind: 'reads', used: 95_000, limit: 100_000 });
    expect(kvWarning({ ...day, writes: 1_000 }, clock)?.text).toContain('On the free plan, apps can’t sign in or renew until 00:00 (00:00 UTC).');
  });
});

describe('the bell', () => {
  const card: NotebookCard = { id: 'plan', title: 'Plan', colour: '#c4413b', createdBy: 'Karan', createdAt: 0, from: 'new', archived: false, updatedAt: 0 };

  it('rings for an AI that connected and a key made while you were away, and offers the Agents page', () => {
    const rights = [change({ id: 2, what: 'key made', ai: 'n8n', key: true, mode: 'read' }), change({ id: 1, what: 'connected', ai: 'Codex', mode: 'review', notebooks: ['plan'] })];
    expect(rightsNews(rights[1]!, titleOf)).toBe('Codex connected: Commits wait for you, Plan');
    const news = homeNews([card], NOW - 60_000, NOW, () => '12:00', rights);
    expect(news.items).toEqual([
      { key: 'rights:2', agent: true, ring: true, text: 'Key “n8n” made: Read only' },
      { key: 'rights:1', agent: true, ring: true, text: 'Codex connected: Commits wait for you, Plan' },
    ]);
    expect(news.actions).toEqual([{ label: 'Open Agents', to: { page: 'agents' } }]);
    expect(homeNews([card], NOW - 60_000, NOW, () => '12:00').items).toEqual([]);
  });
});
