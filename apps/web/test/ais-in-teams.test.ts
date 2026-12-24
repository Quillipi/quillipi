/**
 * AIs in teams in the app (0.11.0, step T4a of Design: Teams), which need no browser: someone else's
 * AI named with its person on Home, the bell and History; what one of your AIs may do in an
 * organization, as Agents says it there; and the audit log's sentences for the rules for AIs and the
 * organization's instructions.
 */
import type { AuditEntry, BackupState, CommitSummary, NotebookCard, NotebookSummary, Org } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { auditText } from '../src/audit';
import { aiCalled, commitAi, creditOf } from '../src/makers';
import { homeNews } from '../src/news';
import { aiInOrg, aiInOrgLines } from '../src/rights';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 18, 12);
const PRIYA = { id: '9001', name: 'Priya Shah' };
const RAVI = { id: '9002', name: 'Ravi Rao' };

const acme: Org = {
  id: 'k3f9b2m4',
  slug: 'acme',
  name: 'Acme',
  colour: '#0f8b8d',
  role: 'member',
  members: 3,
  guests: 0,
  plan: { name: 'teams', state: 'early-access', price: 29, currency: 'USD', members: 10, guests: 10, since: 1 },
  made: 1,
  rules: { makeNotebooks: true, invite: false, newNotebooks: 'edit' },
  ai: { mode: 'edit', keys: true },
};

function card(id: string, over: Partial<NotebookCard> = {}, summary: Partial<NotebookSummary> = {}): NotebookCard {
  return {
    id,
    title: id[0]!.toUpperCase() + id.slice(1),
    colour: '#2f5bd3',
    createdBy: 'Karan Bhutak',
    createdAt: 1,
    from: 'new',
    archived: false,
    updatedAt: 1,
    space: { kind: 'org', id: acme.id },
    access: { level: 'edit', people: 0 },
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
    ...over,
  };
}

describe('someone else’s AI, named with its person', () => {
  it('goes by its name and its person’s for anyone else, and by its name alone for its own person', () => {
    expect(aiCalled('Codex', RAVI, PRIYA.id)).toBe('Codex (Ravi Rao)');
    expect(aiCalled('Codex', RAVI, RAVI.id)).toBe('Codex');
    // A report from before 0.11.0 doesn't say whose, and a laptop knows no numbers: the name alone, as before.
    expect(aiCalled('Codex', undefined, PRIYA.id)).toBe('Codex');
    expect(aiCalled('Codex', null, PRIYA.id)).toBe('Codex');
    expect(aiCalled('Codex', RAVI, undefined)).toBe('Codex');
  });

  it('names an AI’s commit by its Git author, the person it works for', () => {
    expect(commitAi('Codex', 'Ravi Rao', 'Priya Shah')).toBe('Codex (Ravi Rao)');
    expect(commitAi('Codex', 'Priya Shah', 'Priya Shah')).toBe('Codex');
    expect(commitAi('Codex', undefined, 'Priya Shah')).toBe('Codex');
    const commit = (over: Partial<CommitSummary>): CommitSummary => ({ oid: 'a1', number: 3, message: 'Tighten', author: 'Ravi Rao', at: 0, ...over });
    expect(creditOf(commit({ agent: 'Codex' }), 'Priya Shah')).toEqual({ who: 'Codex (Ravi Rao)', agent: true, others: [], people: [] });
    expect(creditOf(commit({ agent: 'Codex', author: 'Priya Shah' }), 'Priya Shah')).toEqual({ who: 'Codex', agent: true, others: [], people: [] });
    expect(creditOf(commit({}), 'Priya Shah')).toEqual({ who: 'Ravi Rao', agent: false, others: [], people: [] });
  });

  it('tells two people’s Claudes apart in the bell, and names the AIs a hold keeps out', () => {
    const roadmap = card(
      'roadmap',
      {},
      {
        agentCommits: [
          { number: 7, agent: 'Claude via claude.ai', message: 'Plan', at: NOW - HOUR, author: 'Ravi Rao' },
          { number: 6, agent: 'Claude via claude.ai', message: 'Pricing', at: NOW - 2 * HOUR, author: 'Priya Shah' },
        ],
        holds: [{ section: 'plan', title: 'Plan', ais: ['Claude via claude.ai', 'ChatGPT'], until: NOW + HOUR, of: [RAVI, PRIYA] }],
      },
    );
    const { items } = homeNews([roadmap], NOW - 3 * HOUR, NOW, () => '13:30', [], [], PRIYA);
    expect(items.find((item) => item.key === 'commits')?.text).toBe('Claude via claude.ai (Ravi Rao), Claude via claude.ai committed 2 times in 1 notebook, last 1h ago');
    expect(items.find((item) => item.key.startsWith('hold:'))?.text).toContain('Claude via claude.ai (Ravi Rao) and ChatGPT');
    // Without a person signed in, as on a laptop, the names are as before.
    expect(homeNews([roadmap], NOW - 3 * HOUR, NOW).items.find((item) => item.key === 'commits')?.text).toBe('Claude via claude.ai committed 2 times in 1 notebook, last 1h ago');
  });
});

describe('one of your AIs in an organization', () => {
  const roadmap = card('roadmap');
  const plan = card('plan', { ai: 'read' });
  const pricing = card('pricing', { access: { level: 'view', people: 1 } });
  const mine = card('diary', { space: { kind: 'person', id: PRIYA.id } });
  const old = card('old', { archived: true });
  const cards = [roadmap, plan, pricing, mine, old];

  it('may do what its own mode says, in the organization’s notebooks it may use, less where a notebook says so', () => {
    const claude = { app: 'Claude via claude.ai', mode: 'edit' as const };
    const found = aiInOrg(claude, acme, cards);
    expect(found).toEqual({
      mode: 'edit',
      capped: false,
      lower: [
        { card: plan, mode: 'read', limits: ['notebook'] },
        { card: pricing, mode: 'read', limits: ['person'] },
      ],
    });
    expect(aiInOrgLines(claude, found, acme)).toEqual({ reach: 'All of Acme’s notebooks', lower: 'Plan: read only (its own rule for AIs) · Pricing: read only, since you can only view it' });
  });

  it('is capped by the organization’s rule, and says so', () => {
    const rules = { ...acme, ai: { mode: 'review' as const, keys: true } };
    const codex = { app: 'Codex', mode: 'edit' as const, notebooks: ['roadmap', 'diary'] };
    const found = aiInOrg(codex, rules, cards);
    expect(found).toEqual({ notebooks: [roadmap], mode: 'review', capped: true, lower: [] });
    expect(aiInOrgLines(codex, found, rules)).toEqual({ reach: 'Roadmap · in Acme: commits wait for review (Acme’s rule for AIs)' });
    // An AI whose own mode is already as low is not capped.
    expect(aiInOrg({ ...codex, mode: 'read' }, rules, cards)).toMatchObject({ mode: 'read', capped: false });
  });

  it('may use none of its notebooks, and says how to change that', () => {
    const ai = { app: 'Codex', mode: 'edit' as const, notebooks: ['diary'] };
    expect(aiInOrgLines(ai, aiInOrg(ai, acme, cards), acme)).toEqual({ reach: 'None of Acme’s notebooks: What it may do… adds them' });
  });

  it('is kept out by its app or as an access key, and says why and who changes it', () => {
    const rules = { ...acme, ai: { mode: 'edit' as const, apps: ['ChatGPT'], keys: false } };
    const cursor = { app: 'Cursor', mode: 'edit' as const };
    expect(aiInOrg(cursor, rules, cards)).toEqual({ out: 'app', mode: 'edit', capped: false, lower: [] });
    expect(aiInOrgLines(cursor, aiInOrg(cursor, rules, cards), rules).out).toBe('Acme doesn’t let Cursor work in its notebooks. Its Owners and Admins choose which AI apps may, in its Settings → AIs.');
    const n8n = { app: 'n8n', key: true, mode: 'edit' as const };
    expect(aiInOrgLines(n8n, aiInOrg(n8n, rules, cards), rules).out).toBe('Acme doesn’t let access keys work in its notebooks, so n8n can’t use them. Its Owners and Admins change that, in its Settings → AIs.');
    // An app on the list comes in, and a key is not judged by the list.
    expect(aiInOrg({ app: 'ChatGPT', mode: 'edit' }, rules, cards).out).toBeUndefined();
    expect(aiInOrg({ ...n8n, app: 'ChatGPT' }, { ...rules, ai: { ...rules.ai, keys: true } }, cards).out).toBeUndefined();
  });

  it('lists at most two notebooks that lower it, then how many more', () => {
    const many = ['a', 'b', 'c', 'd'].map((id) => card(id, { ai: 'review' }));
    const ai = { app: 'Codex', mode: 'edit' as const };
    expect(aiInOrgLines(ai, aiInOrg(ai, acme, many), acme).lower).toBe('A: commits wait for review (its own rule for AIs) · B: commits wait for review (its own rule for AIs) · and 2 more');
  });
});

describe('the audit log, for AIs (0.11.0)', () => {
  const entry = (over: Partial<AuditEntry>): AuditEntry => ({ id: 1, at: 1, who: { kind: 'person', id: '583231', name: 'Karan Bhutak' }, what: 'ai rules', ...over });

  it('says each change to the rules for AIs', () => {
    expect(auditText(entry({ rule: 'mode', was: 'edit', now: 'review' }), '583231')).toBe('You set what AIs may do here to Commits wait for review, was Read and write.');
    expect(auditText(entry({ rule: 'apps', was: 'every app', now: 'ChatGPT, Claude via claude.ai' }))).toBe('Karan Bhutak let only these AI apps in: ChatGPT, Claude via claude.ai.');
    expect(auditText(entry({ rule: 'apps', was: 'ChatGPT, Codex', now: 'ChatGPT' }))).toBe('Karan Bhutak let only these AI apps in: ChatGPT; was ChatGPT, Codex.');
    expect(auditText(entry({ rule: 'apps', was: 'ChatGPT', now: 'every app' }))).toBe('Karan Bhutak let every AI app in, was only ChatGPT.');
    expect(auditText(entry({ rule: 'keys', was: 'on', now: 'off' }))).toBe('Karan Bhutak stopped people’s access keys.');
    expect(auditText(entry({ rule: 'keys', was: 'off', now: 'on' }))).toBe('Karan Bhutak let people’s access keys in.');
  });

  it('names someone else’s AI with whom it worked for, and your own as for you', () => {
    const made = entry({ what: 'notebook made', name: 'Ideas', who: { kind: 'ai', name: 'Claude via claude.ai', person: '9001', personName: 'Priya Shah' } });
    expect(auditText(made, '583231')).toBe('Claude via claude.ai (Priya Shah) made the notebook Ideas.');
    expect(auditText(made, '9001')).toBe('Claude via claude.ai, for you, made the notebook Ideas.');
    // An entry the log couldn't name the person for keeps the AI's name alone.
    expect(auditText(entry({ what: 'notebook made', name: 'Ideas', who: { kind: 'ai', name: 'Claude via claude.ai', person: '9001' } }), '583231')).toBe('Claude via claude.ai made the notebook Ideas.');
  });

  it('says each change to a notebook’s own rule, and to the instructions', () => {
    const priya = { kind: 'person' as const, id: '9001', name: 'Priya Shah' };
    expect(auditText(entry({ what: 'notebook ai rule', who: priya, name: 'Roadmap', was: 'none', now: 'read' }))).toBe('Priya Shah set Roadmap’s own rule for AIs to Read only.');
    expect(auditText(entry({ what: 'notebook ai rule', who: priya, name: 'Roadmap', was: 'read', now: 'review' }))).toBe('Priya Shah set Roadmap’s own rule for AIs to Commits wait for review, was Read only.');
    expect(auditText(entry({ what: 'notebook ai rule', who: priya, name: 'Roadmap', was: 'review', now: 'none' }), '9001')).toBe('You took away Roadmap’s own rule for AIs, which was Commits wait for review; AIs follow the organization’s rule there again.');
    expect(auditText(entry({ what: 'org instructions' }), '583231')).toBe('You changed the instructions for every notebook in it, which every AI here gets.');
  });
});
