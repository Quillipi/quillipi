/**
 * What AIs may do in a notebook (0.11.0, T4a): the lowest of an AI's own mode, its person's level, its
 * organization's rule and the notebook's own, case by case, with what limited it; the apps and keys an
 * organization lets in; and the sentences the door, the rooms and the app say. And the instructions
 * in layers, each signed, as Karan chose on 2026-12-18.
 */
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/access.js';
import {
  DEFAULT_AI_RULES,
  type AiRules,
  MAX_AI_APPS,
  aiAccess,
  aiRulesOf,
  limitLine,
  limitRefusal,
  lowerMode,
  outText,
  ruleName,
} from '../src/ai-rules.js';
import { INSTRUCTIONS_END, renderInstructions, renderLayers } from '../src/instructions.js';
import { AI_MODES, type AiMode } from '../src/protocol.js';

const names = { person: 'Priya Shah', address: 'acme/roadmap', org: 'Acme' };

describe('an AI’s mode in a notebook (TD9)', () => {
  it('is nothing where its person can’t see the notebook', () => {
    expect(aiAccess({ level: undefined, mode: 'edit', app: 'ChatGPT' })).toBeUndefined();
  });

  it('is its own mode where nothing limits it', () => {
    for (const mode of AI_MODES) expect(aiAccess({ level: 'full', mode, app: 'ChatGPT', rules: DEFAULT_AI_RULES })).toEqual({ mode, limits: [] });
  });

  it('never goes above its own mode, its person’s level, its organization’s rule or the notebook’s own', () => {
    for (const level of LEVELS)
      for (const mode of AI_MODES)
        for (const rule of AI_MODES)
          for (const notebook of [undefined, 'review', 'read'] as const) {
            const access = aiAccess({ level, mode, rules: { mode: rule, keys: true }, notebook, app: 'Codex' });
            if (!access || 'out' in access) throw new Error('expected a mode');
            const caps: AiMode[] = [mode, rule, ...(notebook ? [notebook] : []), ...(level === 'view' ? (['read'] as const) : [])];
            expect(access.mode).toBe(caps.reduce(lowerMode));
          }
  });

  it('says what limited it, every one as low as the mode, and nothing when its own mode is as low', () => {
    expect(aiAccess({ level: 'view', mode: 'edit', app: 'Codex' })).toEqual({ mode: 'read', limits: ['person'] });
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'Codex', rules: { mode: 'review', keys: true } })).toEqual({ mode: 'review', limits: ['org'] });
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'Codex', rules: { mode: 'read', keys: true }, notebook: 'read' })).toEqual({ mode: 'read', limits: ['org', 'notebook'] });
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'Codex', rules: { mode: 'review', keys: true }, notebook: 'read' })).toEqual({ mode: 'read', limits: ['notebook'] });
    expect(aiAccess({ level: 'view', mode: 'read', app: 'Codex', rules: { mode: 'read', keys: true } })).toEqual({ mode: 'read', limits: [] });
    // A person's own notebook has no organization, and its own rule still counts.
    expect(aiAccess({ level: 'full', mode: 'edit', app: 'Codex', notebook: 'review' })).toEqual({ mode: 'review', limits: ['notebook'] });
  });

  it('keeps out an app the organization doesn’t list, and access keys when it says so, but never by a key’s name', () => {
    const rules: AiRules = { mode: 'edit', apps: ['Claude via claude.ai'], keys: false };
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'Cursor', rules })).toEqual({ out: 'app' });
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'Claude via claude.ai', rules })).toEqual({ mode: 'edit', limits: [] });
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'Claude via claude.ai', rules, key: true })).toEqual({ out: 'key' });
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'n8n', rules: { mode: 'edit', apps: [], keys: true }, key: true })).toEqual({ mode: 'edit', limits: [] });
    // Outside an organization, no list applies.
    expect(aiAccess({ level: 'full', mode: 'edit', app: 'Cursor' })).toEqual({ mode: 'edit', limits: [] });
  });

  it('lets the organization’s own key in whatever its rule for people’s keys says, and caps it by its rule for AIs (since 0.11.2)', () => {
    const rules: AiRules = { mode: 'review', apps: [], keys: false };
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'n8n', rules, key: true, own: true })).toEqual({ mode: 'review', limits: ['org'] });
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'n8n', rules, key: true, own: true, notebook: 'read' })).toEqual({ mode: 'read', limits: ['notebook'] });
    expect(aiAccess({ level: 'edit', mode: 'edit', app: 'n8n', rules, key: true })).toEqual({ out: 'key' });
  });
});

describe('rules as kept', () => {
  it('read an older or partial record with the defaults', () => {
    expect(aiRulesOf(undefined)).toEqual(DEFAULT_AI_RULES);
    expect(aiRulesOf({ mode: 'sideways', keys: 'yes' })).toEqual(DEFAULT_AI_RULES);
    expect(aiRulesOf({ mode: 'read' })).toEqual({ mode: 'read', keys: true });
  });

  it('keep an app list tidy: each once, one line, at most the limit', () => {
    expect(aiRulesOf({ apps: ['ChatGPT', ' ChatGPT ', 'Claude\nvia  claude.ai', 3, ''], keys: false })).toEqual({ mode: 'edit', apps: ['ChatGPT', 'Claude via claude.ai'], keys: false });
    expect(aiRulesOf({ apps: Array.from({ length: 50 }, (_, n) => `App ${n}`) }).apps).toHaveLength(MAX_AI_APPS);
    expect(aiRulesOf({ apps: [] })).toEqual({ mode: 'edit', apps: [], keys: true });
  });
});

describe('the sentences', () => {
  it('say why in the you: line', () => {
    expect(limitLine(['person'], names)).toBe('since Priya Shah can only view acme/roadmap');
    expect(limitLine(['org'], names)).toBe('(Acme’s rule for AIs)');
    expect(limitLine(['notebook'], names)).toBe('(acme/roadmap’s own rule for AIs)');
    expect(limitLine(['org', 'notebook'], names)).toBe('(Acme’s rule for AIs and acme/roadmap’s own)');
    expect(limitLine([], names)).toBe('');
  });

  it('refuse a tool that writes, naming who changes it', () => {
    expect(limitRefusal(['person'], names, 'patch', 'you')).toBe(
      'Priya Shah can only view acme/roadmap, so you may only read it, and can’t use patch. Someone with Full access to it can change that, in its Share.',
    );
    expect(limitRefusal(['org'], names, 'commit', 'Codex')).toBe('Acme’s rule for AIs lets them only read its notebooks, so Codex can’t use commit. Acme’s Owners and Admins change that, in its Settings → AIs.');
    expect(limitRefusal(['notebook'], names, 'patch', 'you')).toBe('acme/roadmap’s own rule for AIs lets them only read it, so you can’t use patch. People with Full access to it change that, in its Settings → AIs.');
    expect(limitRefusal(['org', 'notebook'], names, 'patch', 'you')).toContain('Acme’s rule for AIs and acme/roadmap’s own let AIs only read it');
  });

  it('name the rule that holds a commit, and say why an AI is kept out', () => {
    expect(ruleName(['org'], names)).toBe('Acme’s rule for AIs');
    expect(ruleName(['notebook'], names)).toBe('acme/roadmap’s own rule for AIs');
    expect(ruleName(['person'], names)).toBe('');
    expect(outText('app', { org: 'Acme', app: 'Cursor' })).toBe('Acme doesn’t let Cursor work in its notebooks. Its Owners and Admins choose which AI apps may, in its Settings → AIs.');
    expect(outText('key', { org: 'Acme', app: 'n8n' })).toBe('Acme doesn’t let access keys work in its notebooks, so n8n can’t use them. Its Owners and Admins change that, in its Settings → AIs.');
  });
});

describe('instructions in layers (TD13, as chosen on 2026-12-18)', () => {
  it('sign each part, from the person’s own to the notebook’s, the later winning', () => {
    const text = renderLayers({
      address: 'acme/roadmap',
      person: { name: 'Priya Shah', text: 'Write completely and correctly.' },
      org: { name: 'Acme', text: 'Write in British English.' },
      notebook: 'Every item needs an owner and a date.',
    });
    expect(text).toBe(
      [
        'Instructions for acme/roadmap. Follow them in everything you do here; where they differ, the later ones win.',
        'From Priya Shah, whom you work for, for every notebook:\nWrite completely and correctly.',
        'From Acme, for every notebook in it (set by its Owners and Admins):\nWrite in British English.',
        'For this notebook (set by people with Full access):\nEvery item needs an owner and a date.',
        INSTRUCTIONS_END,
      ].join('\n\n'),
    );
  });

  it('leave out what is empty, and say nothing of order for one part', () => {
    expect(renderLayers({ address: 'inklog', person: { name: 'Karan Bhutak', text: ' ' } })).toBe('');
    expect(renderLayers({ address: 'inklog', person: { name: 'Karan Bhutak' }, notebook: 'Be brief.' })).toBe(
      `Instructions for inklog. Follow them in everything you do here.\n\nFor this notebook:\nBe brief.\n\n${INSTRUCTIONS_END}`,
    );
    // In an organization's notebook its own say who set them, even when the organization has none.
    expect(renderLayers({ address: 'acme/plan', org: { name: 'Acme' }, notebook: 'Be brief.' })).toContain('For this notebook (set by people with Full access):\nBe brief.');
  });

  it('keep the laptop’s one owner’s form as it was', () => {
    expect(renderInstructions({ owner: 'Karan', notebook: 'Be brief.' })).toBe(`Instructions from Karan, who owns this notebook. Follow them in everything you do here.\n\nFor this notebook:\nBe brief.\n\n${INSTRUCTIONS_END}`);
  });
});
