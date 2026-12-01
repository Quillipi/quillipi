/**
 * Who a commit credits, kept in its message as Git trailers, so the credit travels with the
 * notebook's history to GitHub and anywhere else (since 0.6.2):
 *
 *     Tighten the plan's intro
 *
 *     InkLog-Agent: ChatGPT
 *     InkLog-Co-Agent: Claude via claude.ai
 *
 * `InkLog-Agent` names the AI that made the commit; each `InkLog-Co-Agent` names another AI whose
 * changes it holds. A person's commit that holds AIs' work has only the co-agent lines. Commits
 * from before 0.6.2 have one InkLog-Agent line, which reads the same way.
 */

export interface Credit {
  /** The AI that made the commit; none when a person made it. */
  agent?: string;
  /** Other AIs whose changes the commit holds, the first to change first. */
  coAgents: string[];
}

const AGENT = 'InkLog-Agent';
const CO_AGENT = 'InkLog-Co-Agent';
/** A trailer line: a key of letters, digits and dashes, then ": " and its value. */
const TRAILER = /^([A-Za-z0-9][A-Za-z0-9-]*): (.+)$/;
/** One or more blank lines, which end a paragraph. */
const PARAGRAPH_BREAK = /\r?\n(?:[ \t]*\r?\n)+/g;

/** The message with its credit as the last paragraph; the message alone when there is none. */
export function withCredit(message: string, credit: Credit): string {
  const lines = [
    ...(credit.agent && oneName(credit.agent) ? [`${AGENT}: ${oneName(credit.agent)}`] : []),
    ...credit.coAgents.filter((name) => oneName(name)).map((name) => `${CO_AGENT}: ${oneName(name)}`),
  ];
  const text = message.trimEnd();
  return lines.length ? `${text}\n\n${lines.join('\n')}` : text;
}

/**
 * A commit message's credit, and the message without it. Only a last paragraph made wholly of
 * trailer lines is read, as Git reads trailers, so the same words inside a message credit nobody.
 * Other trailers there, such as GitHub's Co-authored-by, stay in the message.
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
  const kept: string[] = [];
  trailers.forEach((trailer, index) => {
    const [, key, value] = trailer!;
    if (key === AGENT && agent === undefined) agent = value!.trim();
    else if (key === CO_AGENT) coAgents.push(value!.trim());
    else kept.push(lines[index]!);
  });
  if (agent === undefined && !coAgents.length) return { message: trimmed, coAgents: [] };
  const body = trimmed.slice(0, start).trimEnd();
  return { message: kept.length ? `${body}\n\n${kept.join('\n')}` : body, ...(agent ? { agent } : {}), coAgents };
}

/** A name on one line, as a trailer needs. */
function oneName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}
