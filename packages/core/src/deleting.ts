/**
 * Deleting (since 0.10.3, step T3c of Design: Teams): a notebook, by anyone with Full access to it,
 * or an organization, by its Owners, each with its name typed. What is deleted leaves everyone's
 * sight at once and waits 30 days in Recently deleted, where the people who may restore it bring it
 * back exactly as it was. Then Quillipi erases its own copy, once GitHub has every commit that is on
 * its way there; the GitHub repo is never deleted, and the room's name is never used again.
 *
 * Like a register taken to the back room rather than the shredder: off every shelf at once, kept 30
 * days for anyone with its master key, then shredded, once GitHub's photocopy has every page.
 */
import type { BackupState, NotebookCard } from './protocol.js';
import { type Org, type Space, orgName } from './spaces.js';

/** How long something deleted waits in Recently deleted before Quillipi erases it. */
export const RECENTLY_DELETED_DAYS = 30;
/** How much longer erasing waits for a push to GitHub still on its way, before it erases anyway. */
export const ERASE_WAIT_DAYS = 7;

const DAY = 24 * 60 * 60 * 1000;

/** Something in Recently deleted, as one person who may restore it sees it. */
export interface DeletedItem {
  /** A notebook's room, or `org:<id>` for an organization. */
  id: string;
  kind: 'notebook' | 'org';
  /** The notebook's title, or the organization's name. */
  title: string;
  colour: string;
  /** Where a notebook lived: its person's own notebooks, or an organization. */
  space?: Space;
  /** The organization a notebook was in, as it is now. */
  org?: { id: string; slug: string; name: string; colour: string };
  /** The notebook's address when it was deleted: `inklog`, `acme/roadmap`. */
  address?: string;
  /** When it was deleted, and who by. */
  at: number;
  by: { id: string; name: string };
  /** When Quillipi erases it. */
  until: number;
  /** A notebook's sections and commits, and its work not committed, as its room last told. */
  sections?: number;
  commits?: number;
  uncommitted?: number;
  /** How a notebook's backup to GitHub stands, as its room last told. */
  backup?: BackupState;
  /** What comes back with an organization: its notebooks, its people and its Guests. */
  notebooks?: number;
  people?: number;
  guests?: number;
  /** An organization's notebooks that aren't backed up to GitHub, by title, as their rooms last told; none when all are. */
  notBackedUp?: string[];
  /** Past its day and not erased yet, while GitHub waits for a push on its way: why. */
  waiting?: string;
}

/** What the Delete dialog says of a notebook before it is deleted. */
export interface DeletePreview {
  /** Everyone who can see it now, the person deleting it included. */
  people: number;
  /** Its uncommitted changes, which go with it when it is erased. */
  uncommitted: number;
  /** How its backup to GitHub stands now. */
  backup?: BackupState;
}

/** What the Delete dialog says of an organization before it is deleted. */
export interface OrgDeletePreview {
  /** Its notebooks, archived ones included. */
  notebooks: number;
  /** The people in it, its Guests apart, and its Guests. */
  people: number;
  guests: number;
  /** Those in it who are in no other organization here and own none waiting to be restored: they can't come in until it is restored. */
  alone: number;
  /** Uncommitted changes in all its notebooks. */
  uncommitted: number;
  /** Its notebooks that aren't backed up to GitHub, by title. */
  notBackedUp: string[];
}

/** What Restore answers: the notebook back, with its address when its old name was taken; or the organization back. */
export interface Restored {
  card?: NotebookCard;
  /** The notebook's address now, when another notebook took its name while it waited. */
  renamed?: string;
  org?: Org;
}

/**
 * What a deleted notebook's address answers, to someone who could see it (the app's 410): what was
 * deleted, who by and when, until when it can be restored, and whether this person may.
 */
export interface DeletedNotice {
  kind: 'notebook' | 'org';
  /** The notebook's title, or the organization's name. */
  title: string;
  /** For a notebook in an organization that was deleted with it: the organization's name. */
  org?: string;
  by: string;
  at: number;
  until: number;
  restore: boolean;
}

/**
 * Whether GitHub has every commit of a notebook, as its backup says: `yes` once it is backed up (or
 * while it is imported from GitHub, where its commits come from); `coming` while a push or the repo
 * is on its way, which erasing waits for; `no` when it isn't backed up at all, or its backup stopped.
 */
export function onGitHub(backup: BackupState | undefined): 'yes' | 'coming' | 'no' {
  switch (backup?.state) {
    case 'backed-up':
    case 'importing':
      return 'yes';
    case 'pushing':
    case 'making':
    case 'retrying':
      return 'coming';
    default:
      return 'no';
  }
}

/**
 * Whether the name typed to confirm a deletion is the notebook's or the organization's, ignoring case
 * and spaces at the ends or doubled, as Delete asks for it.
 */
export function nameTyped(typed: string, name: string): boolean {
  const tidy = (text: string) => orgName(text).toLowerCase();
  return tidy(typed) !== '' && tidy(typed) === tidy(name);
}

/** Whole days left before `until`, counting a part of a day as a day, and never below 0. */
export function daysLeft(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / DAY));
}

/** "28 days left", "1 day left", or "Erased soon" on its last day and after. */
export function leftText(until: number, now: number): string {
  const days = daysLeft(until, now);
  if (days <= 0) return 'Erased soon';
  return days === 1 ? '1 day left' : `${days} days left`;
}

/** A date as AIs read it, unambiguous anywhere: 2026-12-16. */
export function isoDay(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}
