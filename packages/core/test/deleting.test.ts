/**
 * Deleting (0.10.3, Design: Teams, T3c): whether GitHub has a notebook's every commit, as its backup
 * says, and the days left in Recently deleted.
 */
import { describe, expect, it } from 'vitest';
import { ERASE_WAIT_DAYS, RECENTLY_DELETED_DAYS, type BackupState, daysLeft, isoDay, leftText, nameTyped, onGitHub } from '../src/index.js';

const DAY = 24 * 60 * 60 * 1000;
const backup = (state: BackupState['state']): BackupState => ({ state, text: state });

describe('whether GitHub has every commit', () => {
  it('says yes once backed up, and while a notebook is imported from GitHub, where its commits come from', () => {
    expect(onGitHub(backup('backed-up'))).toBe('yes');
    expect(onGitHub(backup('importing'))).toBe('yes');
  });

  it('says coming while a push or the repo is on its way, which erasing waits for', () => {
    expect(onGitHub(backup('pushing'))).toBe('coming');
    expect(onGitHub(backup('making'))).toBe('coming');
    expect(onGitHub(backup('retrying'))).toBe('coming');
  });

  it('says no when the backup is off or stopped, or nothing is known', () => {
    expect(onGitHub(backup('off'))).toBe('no');
    expect(onGitHub(backup('stopped'))).toBe('no');
    expect(onGitHub(undefined)).toBe('no');
  });
});

describe('the name typed to confirm a deletion', () => {
  it('matches the name whatever its case and spaces at the ends or doubled', () => {
    expect(nameTyped('roadmap', 'Roadmap')).toBe(true);
    expect(nameTyped('  Krishna   Stationers ', 'Krishna Stationers')).toBe(true);
  });

  it('refuses anything else, and nothing at all', () => {
    expect(nameTyped('Roadmaps', 'Roadmap')).toBe(false);
    expect(nameTyped('', '')).toBe(false);
    expect(nameTyped('   ', 'Roadmap')).toBe(false);
  });
});

describe('the days left in Recently deleted', () => {
  const now = Date.UTC(2026, 11, 16, 4, 0);

  it('counts a part of a day as a day, and never goes below nothing', () => {
    expect(daysLeft(now + RECENTLY_DELETED_DAYS * DAY, now)).toBe(30);
    expect(daysLeft(now + 29 * DAY + 1, now)).toBe(30);
    expect(daysLeft(now + 1, now)).toBe(1);
    expect(daysLeft(now, now)).toBe(0);
    expect(daysLeft(now - 3 * DAY, now)).toBe(0);
  });

  it('says it in words', () => {
    expect(leftText(now + 28 * DAY, now)).toBe('28 days left');
    expect(leftText(now + DAY, now)).toBe('1 day left');
    expect(leftText(now - DAY, now)).toBe('Erased soon');
  });

  it('gives AIs the day plainly, and erasing a week more for a push on its way', () => {
    expect(isoDay(now)).toBe('2026-12-16');
    expect(ERASE_WAIT_DAYS).toBe(7);
  });
});
