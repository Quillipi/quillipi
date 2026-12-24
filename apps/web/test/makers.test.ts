/**
 * Who made a change, in the words the app shows (0.6.0): each AI by the name its work is credited
 * by, the person as "you".
 */
import type { CommitSummary, Maker, PendingChange } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { aiNames, aiShort, aisIn, creditOf, isYou, lastAi, listed, madeBy, makerWord, othersThan, ownerOf } from '../src/makers.js';

const chatgpt: Maker = { kind: 'agent', name: 'ChatGPT' };
const codex: Maker = { kind: 'agent', name: 'Codex' };
const karan: Maker = { kind: 'person', name: 'Karan' };

describe('who made a change', () => {
  it('names everyone in order, the person as you', () => {
    expect(madeBy([chatgpt])).toBe('ChatGPT');
    expect(madeBy([chatgpt, karan])).toBe('ChatGPT, then you');
    expect(madeBy([codex, chatgpt])).toBe('Codex, then ChatGPT');
  });

  it('shows a change with the last AI to change it, which commits it', () => {
    expect(lastAi([codex, chatgpt, karan])).toBe('ChatGPT');
    expect(lastAi([karan])).toBeUndefined();
  });

  it('lists the AIs among the makers once each, across changes too', () => {
    expect(aiNames([chatgpt, karan, chatgpt, codex])).toEqual(['ChatGPT', 'Codex']);
    const changes = [{ makers: [chatgpt] }, { makers: [karan, codex] }, { makers: [karan] }] as PendingChange[];
    expect(aisIn(changes)).toEqual(['ChatGPT', 'Codex']);
  });

  it('names an AI in short where there is little room, still with whose it is (0.12.1)', () => {
    expect(aiShort('Claude via claude.ai')).toBe('Claude');
    expect(aiShort('Claude via claude.ai (Priya Shah)')).toBe('Claude (Priya Shah)');
    expect(aiShort('Claude via Claude Code (Priya Shah)')).toBe('Claude Code (Priya Shah)');
    expect(aiShort('Claude via Claude Desktop')).toBe('Claude Desktop');
    expect(aiShort('ChatGPT (Priya Shah)')).toBe('ChatGPT (Priya Shah)');
    expect(aiShort('n8n (Acme)')).toBe('n8n (Acme)');
  });

  it('joins names for a sentence', () => {
    expect(listed([])).toBe('');
    expect(listed(['ChatGPT'])).toBe('ChatGPT');
    expect(listed(['ChatGPT', 'Codex'])).toBe('ChatGPT and Codex');
    expect(listed(['ChatGPT', 'Codex', 'you'])).toBe('ChatGPT, Codex and you');
  });
});

describe('whose a change is, in Now (0.6.2)', () => {
  it('is its last maker’s, who would commit it, and the person’s when nobody is recorded', () => {
    expect(ownerOf({ makers: [codex, chatgpt] } as PendingChange)).toEqual(chatgpt);
    expect(ownerOf({ makers: [chatgpt, karan] } as PendingChange)).toEqual(karan);
    expect(ownerOf({ makers: [] as Maker[] } as PendingChange)).toEqual({ kind: 'person', name: 'you' });
  });

  it('names the others who changed it, the person as you', () => {
    expect(othersThan(chatgpt, [codex, karan, chatgpt])).toEqual(['Codex', 'you']);
    expect(othersThan(karan, [chatgpt, karan])).toEqual(['ChatGPT']);
    expect(othersThan(chatgpt, [chatgpt])).toEqual([]);
  });
});

describe('other people in a notebook (0.10.0)', () => {
  const me = '583231';
  const you: Maker = { kind: 'person', name: 'Karan Bhutak', id: me };
  const priya: Maker = { kind: 'person', name: 'Priya Shah', id: '9001' };
  const priyaToo: Maker = { kind: 'person', name: 'Priya Shah', id: '9004' };

  it('tells you from others by GitHub number; a laptop, with no numbers, has only you', () => {
    expect(isYou(you, me)).toBe(true);
    expect(isYou(priya, me)).toBe(false);
    expect(isYou(priya, undefined)).toBe(true);
    expect(isYou(karan, me)).toBe(true);
    expect(isYou(chatgpt, me)).toBe(false);
    expect(makerWord(priya, me)).toBe('Priya Shah');
    expect(makerWord(you, me)).toBe('you');
    expect(makerWord(chatgpt, me)).toBe('ChatGPT');
  });

  it('names everyone else by name, and two people with one name apart', () => {
    expect(madeBy([priya, chatgpt, you], me)).toBe('Priya Shah, then ChatGPT, then you');
    expect(othersThan(chatgpt, [priya, chatgpt, you], me)).toEqual(['Priya Shah', 'you']);
    expect(othersThan(priya, [priya, priyaToo, you], me)).toEqual(['Priya Shah', 'you']);
    expect(othersThan(priya, [priya], me)).toEqual([]);
  });
});

describe('who a commit credits (0.6.2)', () => {
  const commit = (over: Partial<CommitSummary>): CommitSummary => ({ oid: 'a1', number: 3, message: 'Tighten', author: 'Karan', at: 0, ...over });

  it('says who made it, and the other AIs whose changes it holds', () => {
    expect(creditOf(commit({ agent: 'ChatGPT', coAgents: ['Claude via claude.ai'] }), 'Karan')).toEqual({ who: 'ChatGPT', agent: true, others: ['Claude via claude.ai'], people: [] });
    expect(creditOf(commit({ coAgents: ['Codex'] }), 'Karan')).toEqual({ who: 'You', agent: false, others: ['Codex'], people: [] });
    expect(creditOf(commit({ author: 'Riya' }), 'Karan')).toEqual({ who: 'Riya', agent: false, others: [], people: [] });
  });

  it('names the other people whose work it holds, and who reviewed it, as "you" for the person looking (0.13.0)', () => {
    const held = commit({ author: 'Priya Shah', coAuthors: ['Ravi Rao', 'Karan'], reviewedBy: 'Karan' });
    expect(creditOf(held, 'Karan')).toEqual({ who: 'Priya Shah', agent: false, others: [], people: ['Ravi Rao', 'you'], reviewedBy: 'you' });
    expect(creditOf(held, 'Ravi Rao')).toMatchObject({ people: ['you', 'Karan'], reviewedBy: 'Karan' });
  });
});
