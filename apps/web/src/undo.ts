/**
 * The words on the History panel's card for undoing one AI's uncommitted changes (since 0.7.3):
 * what goes back, what comes out and what stays, one line per block, as Quillipi worked it out
 * (UndoPlan in core's protocol). Kept apart from the panel, so it is tested in Node.
 */
import type { UndoLine, UndoPlan } from '@inklog/core';
import { listed } from './makers';
import { plural } from './news';

export interface UndoWords {
  /** The card's question, or what it says when nothing can be undone. */
  title: string;
  /** One sentence per block, or for the folders and order. */
  lines: string[];
  /** How many blocks it changes: those not left as they are. */
  changes: number;
  /** The AI is told in its next reply. */
  told: string;
}

/**
 * The card's words. `title` gives a section's title by its ID; `person` is the owner's name, who
 * reads themselves as "you".
 */
export function undoWords(plan: UndoPlan, title: (section: string) => string, person: string): UndoWords {
  const { name } = plan;
  const changes = plan.lines.filter((line) => line.how !== 'left').length;
  return {
    title: changes ? `Undo ${name}’s ${plural(changes, 'change')}?` : `Nothing of ${name}’s can be undone`,
    lines: plan.lines.map((line) => sentence(line, name, title, person)),
    changes,
    told: `${name} is told in its next reply.`,
  };
}

/** What happens to one block, in a sentence. */
function sentence(line: UndoLine, name: string, title: (section: string) => string, person: string): string {
  const others = listed((line.others ?? []).map((other) => (other === person ? 'you' : other)));
  if (!line.section) {
    return line.how === 'left' ? `The folders and order stay as they are: ${others} changed them too.` : 'The folders and order go back to how they were committed.';
  }
  if (line.change === 'section') return `The section “${line.words}”, which ${name} made, goes.`;
  const what = `${title(line.section)}, “${short(line.words)}”`;
  switch (line.how) {
    case 'back':
      switch (line.change) {
        case 'added':
          return `${what} goes: ${name} added it.`;
        case 'deleted':
          return `${what} comes back: ${name} deleted it.`;
        case 'moved':
          return `${what} goes back to its place.`;
        default:
          return `${what} goes back to how it was committed.`;
      }
    case 'own':
      return `${what}: ${others} ${line.after ? `wrote in it after ${name}` : 'also wrote in it'}, so only ${name}’s own words come out.`;
    case 'restored':
      return `${what}, which ${others} wrote and ${name} deleted, comes back.`;
    case 'left':
      switch (line.why) {
        case 'same-words':
          return `${what} stays as it is: ${others} changed the same words${line.after ? ` after ${name}` : ''}.`;
        case 'made-by-it':
          return `${what} stays: ${name} made it, and ${others} wrote in it after.`;
        case 'deleted-by-other':
          return `${what} stays deleted: ${others} deleted it after ${name} changed it.`;
        case 'moved':
          return `${what} stays where it is: ${others} also changed it, and ${name} only moved it.`;
        default:
          return `${what} stays as it is: its version from before ${name}’s change is no longer kept.`;
      }
  }
}

/** A block's first words, short enough for one line of the card. */
function short(words: string): string {
  return words.length > 48 ? `${words.slice(0, 47).trimEnd()}…` : words;
}

/** What the panel says once it is done: how many changes went, and how many stay. */
export function undoneNote(plan: UndoPlan): string {
  const done = plan.lines.filter((line) => line.how !== 'left').length;
  const left = plan.lines.length - done;
  if (!done) return `Nothing of ${plan.name}’s changed.`;
  return `Undid ${plan.name}’s ${plural(done, 'change')}.${left ? ` ${plural(left, 'block')} ${left === 1 ? 'stays' : 'stay'} as ${left === 1 ? 'it is' : 'they are'}.` : ''} ${plan.name} is told in its next reply.`;
}
