/**
 * Deleting in the app (since 0.10.3, step T3c of Design: Teams, its screens chosen from previews on
 * 2026-12-16): what each space's Recently deleted lists, and what the Delete dialogs and Recently
 * deleted's rows say. Pure, so it is tested without a browser.
 */
import { type BackupState, type DeletedItem, type OrgDeletePreview, daysLeft, onGitHub } from '@inklog/core';
import type { Here } from './spaces';

/**
 * What waits in a space's Recently deleted: an organization's notebooks; for your own space, your
 * own notebooks and the organizations you deleted as their Owner, whose space is gone with them.
 */
export function deletedIn(items: readonly DeletedItem[], here: Here): DeletedItem[] {
  if (here.kind === 'org') return items.filter((item) => item.kind === 'notebook' && item.space?.kind === 'org' && item.space.id === here.org.id);
  return items.filter((item) => item.kind === 'org' || item.space?.kind === 'person');
}

/**
 * What a space's Recently deleted says at its top: what waits there, how Restore brings it back, and
 * what is left once Quillipi erases it.
 */
export function deletedIntro(here: Here): string {
  const what = here.kind === 'org' ? `Notebooks deleted in ${here.org.name} wait here for 30 days.` : 'Your deleted notebooks, and the organizations you deleted as their Owner, wait here for 30 days.';
  return `${what} Restore brings each back as it was: its words, its history, its AI instructions and who could see it. Then Quillipi erases its copy here; a notebook backed up to GitHub keeps its history there.`;
}

/** What a notebook's Settings says of deleting it, before its dialog does: who loses it, where it waits, and what is left after. */
export function settingsDeleteText(backup: BackupState | undefined, org?: string): string {
  const who = org ? `Everyone in ${org} who can see it loses it at once.` : 'It goes from your notebooks at once.';
  const after = onGitHub(backup) === 'no' ? 'Then Quillipi erases it; it isn’t backed up to GitHub, so nothing of it is left.' : 'Then Quillipi erases its copy here; its history stays on GitHub.';
  return `${who} ${waitsLine(org)} ${after}`;
}

/** How a deleted notebook's backup to GitHub stands, as its row in Recently deleted says it. */
export function backupNote(backup: BackupState | undefined): { tone: 'good' | 'plain' | 'trouble'; text: string } {
  const github = onGitHub(backup);
  if (github === 'yes') return { tone: 'good', text: 'Backed up' };
  if (github === 'coming') return { tone: 'plain', text: 'Backing up' };
  return { tone: 'trouble', text: 'Not backed up' };
}

/**
 * The warning, in red, for a notebook that isn't backed up to GitHub, in its Delete dialog and on its
 * row: after its 30 days nothing of it is left anywhere. Undefined once GitHub has, or will have,
 * every commit.
 */
export function notBackedUp(title: string, backup: BackupState | undefined): string | undefined {
  if (onGitHub(backup) !== 'no') return undefined;
  const why = backup?.state === 'stopped' ? 'its backup stopped' : 'it was never backed up';
  return `${title} isn’t backed up to GitHub (${why}). After 30 days nothing of it is left anywhere.`;
}

/**
 * The warning, in red, on a row of Recently deleted that isn't backed up to GitHub: a notebook, or an
 * organization's notebooks, with the days left before nothing of it is left anywhere. Undefined when
 * GitHub has, or will have, all of it.
 */
export function rowWarning(item: DeletedItem, now: number): string | undefined {
  const days = daysLeft(item.until, now);
  const after = days === 1 ? 'after 1 more day' : `after ${days} more days`;
  if (item.kind === 'notebook') return onGitHub(item.backup) === 'no' ? `It isn’t backed up to GitHub, so ${after} nothing of it is left anywhere.` : undefined;
  const titles = item.notBackedUp ?? [];
  if (!titles.length) return undefined;
  return `${notebooksNamed(titles)} ${titles.length === 1 ? 'isn’t' : 'aren’t'} backed up to GitHub, so ${after} nothing of ${titles.length === 1 ? 'it' : 'them'} is left anywhere.`;
}

/** Who loses a notebook as soon as it is deleted, in its Delete dialog: everyone who can see it. */
export function losesLine(people: number, org?: string): string {
  if (!org || people <= 1) return 'You and your AIs lose it now. Open pages close, and AIs are told why.';
  return `Everyone in ${org} who can see it loses it now: ${people} people and their AIs. Open pages close, and AIs are told why.`;
}

/** Where a deleted notebook waits, and who can restore it. */
export function waitsLine(org?: string): string {
  return org
    ? `It waits in ${org}’s Recently deleted for 30 days, where people with Full access restore it as it was.`
    : 'It waits in your Recently deleted for 30 days, where you can restore it as it was.';
}

/**
 * What happens after a notebook's 30 days: Quillipi erases its copy; its history stays on GitHub, in
 * its repo there, unless it isn't backed up (the red warning says so instead); and its uncommitted
 * changes, which no commit holds, go with it.
 */
export function eraseLine(backup: BackupState | undefined, uncommitted: number, repo?: string): string {
  const history = onGitHub(backup) === 'no' ? '' : ` Its history stays on GitHub${repo ? ` in ${repo}` : ''}.`;
  return `Then Quillipi erases its copy here.${history}${uncommittedLine(uncommitted)}`;
}

/** The uncommitted changes that go with a notebook, or an organization's notebooks, when erased; nothing when there are none. */
export function uncommittedLine(count: number, many = false): string {
  if (count <= 0) return '';
  const whose = many ? 'Their' : 'Its';
  return ` ${whose} ${count === 1 ? '1 uncommitted change goes' : `${count} uncommitted changes go`} with ${many ? 'them' : 'it'}.`;
}

/** Who loses an organization as soon as it is deleted, in its Delete dialog. */
export function orgLosesLine(preview: OrgDeletePreview, name: string): string {
  if (preview.people + preview.guests <= 1) return 'You and your AIs lose it now. Open pages close, and AIs are told why.';
  const people = preview.people === 1 ? '1 person' : `${preview.people} people`;
  const guests = preview.guests ? ` and ${preview.guests === 1 ? '1 Guest' : `${preview.guests} Guests`}` : '';
  return `Everyone in ${name} loses it now: ${people}${guests}, with their AIs. Open pages close, and AIs are told why.`;
}

/** Those in an organization who can't come in at all until it is restored, or nothing when there are none. */
export function aloneLine(preview: OrgDeletePreview): string {
  if (!preview.alone) return '';
  return `${preview.alone === 1 ? '1 of them is' : `${preview.alone} of them are`} in no other organization here, so they can’t come in until it is restored.`;
}

/** What waits with an organization in Recently deleted, and who can restore it. */
export function orgWaitsLine(preview: OrgDeletePreview): string {
  const notebooks = preview.notebooks ? `its ${preview.notebooks === 1 ? 'notebook' : `${preview.notebooks} notebooks`}, ` : '';
  return `With ${notebooks}its people, invites and rules, it waits in Recently deleted for 30 days, where its Owners can restore it as it was.`;
}

/** What happens after an organization's 30 days: its notebooks' copies are erased; the histories of those backed up stay on GitHub. */
export function orgEraseLine(preview: OrgDeletePreview): string {
  if (!preview.notebooks) return 'Then it goes for good.';
  const one = preview.notebooks === 1;
  const missing = preview.notBackedUp.length;
  const history = missing === 0 ? (one ? '; its history stays on GitHub' : '; their histories stay on GitHub') : missing < preview.notebooks ? '; the histories of those backed up stay on GitHub' : '';
  return `Then Quillipi erases ${one ? 'its notebook’s copy' : 'its notebooks’ copies'} here${history}.${uncommittedLine(preview.uncommitted, !one)}`;
}

/** The warning, in red, for an organization's notebooks that aren't backed up to GitHub, or nothing when all are. */
export function orgNotBackedUp(preview: OrgDeletePreview): string {
  const titles = preview.notBackedUp;
  if (!titles.length) return '';
  return `${notebooksNamed(titles)} ${titles.length === 1 ? 'isn’t' : 'aren’t'} backed up to GitHub. After 30 days nothing of ${titles.length === 1 ? 'it' : 'them'} is left anywhere.`;
}

/** Up to 3 notebooks by title, "Plan, Ideas and Notes"; more, by how many. */
function notebooksNamed(titles: readonly string[]): string {
  if (titles.length > 3) return `${titles.length} of its notebooks`;
  return titles.length < 2 ? (titles[0] ?? '') : `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`;
}
