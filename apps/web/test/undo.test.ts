/** The words on the card for undoing one AI's changes (undo.ts, since 0.7.3), which need no browser. */
import type { UndoPlan } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { undoneNote, undoWords } from '../src/undo';

const titles: Record<string, string> = { plan: 'Plan', pricing: 'Pricing' };
const title = (section: string) => titles[section] ?? section;

describe('the undo card', () => {
  it('asks about the changes that go, one line per block, and says the AI is told', () => {
    const plan: UndoPlan = {
      name: 'ChatGPT',
      lines: [
        { section: 'pricing', block: 'p1', how: 'back', change: 'edited', words: 'Price: 1,099 a month.' },
        { section: 'plan', block: 'p2', how: 'back', change: 'added', words: 'Rent a place near the station.' },
        { section: 'plan', block: 'p3', how: 'back', change: 'deleted', words: 'Hire two trainers.' },
        { section: 'plan', block: 'p4', how: 'back', change: 'moved', words: 'Open in Mumbai first.' },
        { section: 'plan', block: 'p5', how: 'own', words: 'Quillipi is quick and cheap for solo founders, and every change it keeps.', others: ['Claude'], after: true },
        { section: 'plan', block: 'p6', how: 'own', words: 'Gyms pay monthly.', others: ['Karan', 'Codex'] },
        { section: 'plan', block: 'p7', how: 'restored', words: 'Ask the landlord.', others: ['Claude'] },
        { section: 'marketing', block: '', how: 'back', change: 'section', words: 'Marketing' },
        { section: '', block: '', how: 'back', change: 'moved', words: '' },
      ],
    };
    expect(undoWords(plan, title, 'Karan')).toEqual({
      title: 'Undo ChatGPT’s 9 changes?',
      changes: 9,
      told: 'ChatGPT is told in its next reply.',
      lines: [
        'Pricing, “Price: 1,099 a month.” goes back to how it was committed.',
        'Plan, “Rent a place near the station.” goes: ChatGPT added it.',
        'Plan, “Hire two trainers.” comes back: ChatGPT deleted it.',
        'Plan, “Open in Mumbai first.” goes back to its place.',
        'Plan, “Quillipi is quick and cheap for solo founders,…”: Claude wrote in it after ChatGPT, so only ChatGPT’s own words come out.',
        'Plan, “Gyms pay monthly.”: you and Codex also wrote in it, so only ChatGPT’s own words come out.',
        'Plan, “Ask the landlord.”, which Claude wrote and ChatGPT deleted, comes back.',
        'The section “Marketing”, which ChatGPT made, goes.',
        'The folders and order go back to how they were committed.',
      ],
    });
  });

  it('says why a block stays, and has nothing to ask when everything stays', () => {
    const plan: UndoPlan = {
      name: 'ChatGPT',
      lines: [
        { section: 'plan', block: 'p1', how: 'left', words: 'Quillipi is swift.', why: 'same-words', others: ['Claude'], after: true },
        { section: 'plan', block: 'p2', how: 'left', words: 'Buy twenty mats.', why: 'made-by-it', others: ['Claude'], after: true },
        { section: 'plan', block: 'p3', how: 'left', words: 'Open in Mumbai first.', why: 'deleted-by-other', others: ['Karan'], after: true },
        { section: 'plan', block: 'p4', how: 'left', words: 'Hire two trainers.', why: 'moved', others: ['Codex'] },
        { section: 'plan', block: 'p5', how: 'left', words: 'Gym, by two AIs', why: 'not-kept', others: ['Claude'] },
        { section: '', block: '', how: 'left', words: '', why: 'others', others: ['Karan'] },
      ],
    };
    expect(undoWords(plan, title, 'Karan')).toMatchObject({
      title: 'Nothing of ChatGPT’s can be undone',
      changes: 0,
      lines: [
        'Plan, “Quillipi is swift.” stays as it is: Claude changed the same words after ChatGPT.',
        'Plan, “Buy twenty mats.” stays: ChatGPT made it, and Claude wrote in it after.',
        'Plan, “Open in Mumbai first.” stays deleted: you deleted it after ChatGPT changed it.',
        'Plan, “Hire two trainers.” stays where it is: Codex also changed it, and ChatGPT only moved it.',
        'Plan, “Gym, by two AIs” stays as it is: its version from before ChatGPT’s change is no longer kept.',
        'The folders and order stay as they are: you changed them too.',
      ],
    });
  });

  it('says what was done once it is', () => {
    const back = { section: 'plan', block: 'p1', how: 'back' as const, change: 'edited' as const, words: 'x' };
    const left = { section: 'plan', block: 'p2', how: 'left' as const, why: 'same-words' as const, words: 'y', others: ['Claude'] };
    expect(undoneNote({ name: 'ChatGPT', lines: [back, back] })).toBe('Undid ChatGPT’s 2 changes. ChatGPT is told in its next reply.');
    expect(undoneNote({ name: 'ChatGPT', lines: [back, left] })).toBe('Undid ChatGPT’s 1 change. 1 block stays as it is. ChatGPT is told in its next reply.');
    expect(undoneNote({ name: 'ChatGPT', lines: [left] })).toBe('Nothing of ChatGPT’s changed.');
  });
});
