/**
 * Organization keys in the app (0.11.2, step T4b of Design: Teams), which need no browser: a key of
 * the organization's own named "n8n (Acme)" wherever its work shows, for everyone; which of its
 * notebooks a key may use, as its row says it; the examples shown beside a new one; the audit log's
 * sentences for its keys, and a plain sentence for any entry a later release wrote.
 */
import type { AuditEntry, CommitSummary } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { auditText } from '../src/audit';
import { keyExamples } from '../src/keys';
import { aiCalled, aiParts, creditOf } from '../src/makers';
import { orgKeyReach } from '../src/rights';

const NOW = Date.UTC(2026, 11, 19, 6);
const ACME = { id: 'org:k3f9b2m4', name: 'Acme' };
const KARAN = '583231';
const SANA = { kind: 'person' as const, id: '9003', name: 'Sana Iyer' };

describe('an organization’s own key, as the app names it', () => {
  it('goes as "n8n (Acme)" for everyone, since it is no one’s own', () => {
    expect(aiCalled('n8n', ACME, KARAN)).toBe('n8n (Acme)');
    expect(aiCalled('n8n', ACME, '9003')).toBe('n8n (Acme)');
    // History's narrow rows: the key's name, then whose it is on a line of its own.
    expect(aiParts({ name: 'n8n (Acme)', of: ACME }, KARAN)).toEqual({ app: 'n8n', person: 'Acme' });
    // Its commits are Acme's, the Git author.
    const commit: CommitSummary = { oid: 'a', number: 7, message: 'Weekly numbers', author: 'Acme', agent: 'n8n', at: NOW };
    expect(creditOf(commit, 'Karan Bhutak')).toMatchObject({ who: 'n8n (Acme)', agent: true });
  });

  it('says which of the organization’s notebooks it may use', () => {
    const cards = [
      { id: 'acme-roadmap', title: 'Roadmap' },
      { id: 'acme-pricing', title: 'Pricing' },
      { id: 'acme-board', title: 'Board' },
    ];
    expect(orgKeyReach(undefined, 'Acme', cards)).toBe('All of Acme’s notebooks');
    expect(orgKeyReach(['acme-roadmap', 'acme-pricing'], 'Acme', cards)).toBe('Roadmap, Pricing');
    expect(orgKeyReach(['acme-roadmap', 'acme-pricing', 'acme-board'], 'Acme', cards)).toBe('Roadmap, Pricing and 1 more');
    // Those it had moved out or were deleted: none left.
    expect(orgKeyReach([], 'Acme', cards)).toBe('No notebook now: What it may do… adds some');
  });
});

describe('the examples beside a new key of the organization’s', () => {
  it('try a notebook it may use, since it has no person and so no person’s default', () => {
    const curl = keyExamples('https://acme.example/mcp', 'qpk_x', 'Acme').find((example) => example.id === 'curl')!;
    expect(curl.intro).toBe('Try it in a terminal: it asks for the map of one of Acme’s notebooks it may use.');
    expect(keyExamples('https://acme.example/mcp', 'qpk_x').find((example) => example.id === 'curl')!.intro).toBe('Try it in a terminal: it asks for the map of your default notebook.');
  });
});

describe('the audit log, for the organization’s keys', () => {
  const entry = (what: AuditEntry['what'], over: Partial<AuditEntry> = {}): AuditEntry => ({ id: 1, at: NOW, who: SANA, what, ...over });

  it('says who made, renamed, changed and deleted each, and where it may work', () => {
    expect(auditText(entry('org key made', { name: 'n8n', now: 'edit', notebooks: ['Roadmap', 'Pricing'] }), KARAN, 'Acme')).toBe('Sana Iyer made Acme’s key n8n: Read and write, in Roadmap and Pricing.');
    expect(auditText(entry('org key made', { name: 'ci', now: 'review' }), '9003', 'Acme')).toBe('You made Acme’s key ci: Commits wait for review, in all of Acme’s notebooks.');
    expect(auditText(entry('org key renamed', { name: 'release-bot', was: 'ci', now: 'release-bot' }), KARAN, 'Acme')).toBe('Sana Iyer renamed Acme’s key ci to release-bot.');
    expect(auditText(entry('org key mode', { name: 'n8n', was: 'edit', now: 'review' }), KARAN, 'Acme')).toBe('Sana Iyer changed what n8n may do to Commits wait for review, was Read and write.');
    expect(auditText(entry('org key notebooks', { name: 'n8n', notebooks: ['Roadmap'] }), KARAN, 'Acme')).toBe('Sana Iyer changed the notebooks n8n may use to Roadmap, was all of Acme’s notebooks.');
    expect(auditText(entry('org key deleted', { name: 'old-sync' }), KARAN, 'Acme')).toBe('Sana Iyer deleted Acme’s key old-sync; it stopped at once.');
    // Without the organization's name, as from a page that doesn't have it.
    expect(auditText(entry('org key deleted', { name: 'old-sync' }), KARAN)).toBe('Sana Iyer deleted the organization’s key old-sync; it stopped at once.');
  });

  it('words an entry a later Quillipi wrote plainly, as after going back to this one', () => {
    expect(auditText(entry('something new' as AuditEntry['what']), KARAN, 'Acme')).toBe('Sana Iyer made a change that this version of Quillipi can’t describe.');
  });
});
