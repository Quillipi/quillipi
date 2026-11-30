/**
 * Who made a change, in the words the app shows (0.6.0): each AI by the name its work is credited
 * by, the person as "you".
 */
import type { Maker, PendingChange } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { aiNames, aisIn, lastAi, listed, madeBy } from '../src/makers.js';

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

  it('joins names for a sentence', () => {
    expect(listed([])).toBe('');
    expect(listed(['ChatGPT'])).toBe('ChatGPT');
    expect(listed(['ChatGPT', 'Codex'])).toBe('ChatGPT and Codex');
    expect(listed(['ChatGPT', 'Codex', 'you'])).toBe('ChatGPT, Codex and you');
  });
});
