/**
 * Who a commit credits, kept in its message as Git trailers, so the credit travels with the
 * notebook's history to GitHub and anywhere else (since 0.6.2):
 *
 *     Tighten the plan's intro
 *
 *     InkLog-Agent: ChatGPT
 *     InkLog-Co-Agent: Claude via claude.ai
 *     Co-authored-by: Priya Shah <1234+priya@users.noreply.github.com>
 *     Reviewed-by: Karan Bhutak <5678+karan@users.noreply.github.com>
 *
 * `InkLog-Agent` names the AI that made the commit; each `InkLog-Co-Agent` names another AI whose
 * changes it holds. A person's commit that holds AIs' work has only the co-agent lines. Commits
 * from before 0.6.2 have one InkLog-Agent line, which reads the same way.
 *
 * `Co-authored-by` names each other person whose work the commit holds, their own or their AIs'
 * (since 0.8.0): the commit's Git author is whoever made it, and GitHub shows these people beside
 * them, as it does for any commit with these lines.
 *
 * `Reviewed-by` names the person who approved a commit that waited for review (since 0.13.0,
 * review.ts), as Git's own projects write it. The commit stays its writer's.
 */
import type { Person } from './protocol.js';

export interface Credit {
  /** The AI that made the commit; none when a person made it. */
  agent?: string;
  /** Other AIs whose changes the commit holds, the first to change first. */
  coAgents: string[];
  /** Other people whose work the commit holds, the first to change first (since 0.8.0). */
  coAuthors?: Person[];
  /** Who approved it, when it waited for review (since 0.13.0). */
  reviewedBy?: Person;
}

const AGENT = 'InkLog-Agent';
const CO_AGENT = 'InkLog-Co-Agent';
/** GitHub's own trailer for a commit's other authors; Git reads a trailer's key in any case. */
const CO_AUTHOR = 'Co-authored-by';
/** Git's usual trailer for who reviewed a commit (since 0.13.0). */
const REVIEWER = 'Reviewed-by';
/** A trailer line: a key of letters, digits and dashes, then ": " and its value. */
const TRAILER = /^([A-Za-z0-9][A-Za-z0-9-]*): (.+)$/;
/** One or more blank lines, which end a paragraph. */
const PARAGRAPH_BREAK = /\r?\n(?:[ \t]*\r?\n)+/g;
/** An email as a trailer can hold it, or either side of its @: no spaces and no angle brackets. */
const EMAIL_CHARS = /^[^<>\s]+$/;

/** The message with its credit as the last paragraph; the message alone when there is none. */
export function withCredit(message: string, credit: Credit): string {
  const lines = [
    ...(credit.agent && oneName(credit.agent) ? [`${AGENT}: ${oneName(credit.agent)}`] : []),
    ...credit.coAgents.filter((name) => oneName(name)).map((name) => `${CO_AGENT}: ${oneName(name)}`),
    ...(credit.coAuthors ?? []).flatMap((person) => {
      const line = personLine(CO_AUTHOR, person);
      return line ? [line] : [];
    }),
    ...(credit.reviewedBy ? [personLine(REVIEWER, credit.reviewedBy)].filter((line) => line !== undefined) : []),
  ];
  const text = message.trimEnd();
  return lines.length ? `${text}\n\n${lines.join('\n')}` : text;
}

/**
 * A commit message's credit, and the message without the lines that carry it. Only a last paragraph
 * made wholly of trailer lines is read, as Git reads trailers, so the same words inside a message
 * credit nobody. Co-authored-by lines, and the first Reviewed-by, leave the message since 0.13.0, when
 * History began to show a commit's people by name (before, it showed those lines); other trailers, and
 * lines that name nobody, stay in it. The commit itself, here and on GitHub, keeps every line.
 */
export function readCredit(text: string): { message: string } & Credit {
  const trimmed = text.trimEnd();
  let start = -1;
  for (const found of trimmed.matchAll(PARAGRAPH_BREAK)) start = found.index + found[0].length;
  if (start < 0) return { message: trimmed, coAgents: [] };
  const lines = trimmed.slice(start).split(/\r?\n/);
  const trailers = lines.map((line) => TRAILER.exec(line));
  if (!trailers.every(Boolean)) return { message: trimmed, coAgents: [] };

  let agent: string | undefined;
  const coAgents: string[] = [];
  const coAuthors: Person[] = [];
  let reviewedBy: Person | undefined;
  const kept: string[] = [];
  trailers.forEach((trailer, index) => {
    const [, key, value] = trailer!;
    const named = (trailerKey: string) => (key!.toLowerCase() === trailerKey.toLowerCase() ? personOf(value!) : undefined);
    const author = named(CO_AUTHOR);
    const reviewer = reviewedBy ? undefined : named(REVIEWER);
    if (key === AGENT && agent === undefined) agent = value!.trim();
    else if (key === CO_AGENT) coAgents.push(value!.trim());
    else if (author) coAuthors.push(author);
    else if (reviewer) reviewedBy = reviewer;
    else kept.push(lines[index]!);
  });
  const people = { ...(coAuthors.length ? { coAuthors } : {}), ...(reviewedBy ? { reviewedBy } : {}) };
  if (kept.length === lines.length) return { message: trimmed, coAgents: [] };
  const body = trimmed.slice(0, start).trimEnd();
  return { message: kept.length ? `${body}\n\n${kept.join('\n')}` : body, ...(agent ? { agent } : {}), coAgents, ...people };
}

/**
 * A person as a trailer names them: a name, then their email in angle brackets at the end.
 * Read by walking the line, since 0.8.1: the pattern it replaced, /^(.+?)\s*<([^<>\s]+)>$/, tried
 * every length of name against the spaces after it, so one long line could keep Quillipi busy.
 */
function personOf(value: string): Person | undefined {
  const text = value.trim();
  const open = text.lastIndexOf('<');
  if (open < 1 || !text.endsWith('>')) return undefined;
  const email = text.slice(open + 1, -1);
  return EMAIL_CHARS.test(email) ? { name: text.slice(0, open).trim(), email } : undefined;
}

/** A trailer that names a person, or nothing for one whose name or email can't go on one line. */
function personLine(key: string, { name, email }: Person): string | undefined {
  const who = oneName(name).replace(/[<>]/g, '');
  const address = email.trim();
  if (!who || !isEmail(address)) return undefined;
  return `${key}: ${who} <${address}>`;
}

/**
 * An email a trailer can hold: no spaces or angle brackets, and an @ with something on each side.
 * Checked in two steps since 0.8.1: one pattern for both sides, /^[^<>\s]+@[^<>\s]+$/, could
 * split the address at any of its @s, and on a long run of them tried every one.
 */
function isEmail(address: string): boolean {
  return EMAIL_CHARS.test(address) && address.slice(1, -1).includes('@');
}

/** A name on one line, as a trailer needs. */
function oneName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}
