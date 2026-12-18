/**
 * What each AI may do (0.7.4), as the Agents page and the bell say it: a connection's mode and
 * notebooks, each change to them, and a warning when Workers KV's free daily operations run low.
 * Since 0.11.0 (step T4a of Design: Teams) also what one of your AIs may do in an organization, under
 * its rules for AIs and each notebook's own (aiInOrg), as the Agents page says it there; and since
 * 0.11.2 which notebooks an organization's own key may use (orgKeyReach).
 * Kept apart from the components, so it is tested in Node.
 */
import { type AiLimit, type AiMode, KV_FREE_A_DAY, type KvUsage, MODE_WORDS, type NotebookCard, type Org, type RightsChange, aiAccess, lowerMode, outText } from '@inklog/core';

/** A time of day as the device says it, such as 05:30 (news.ts has the same, and imports this file). */
type Clock = (at: number) => string;
const localClock: Clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function modeName(mode: AiMode): string {
  return MODE_WORDS[mode].name;
}

/**
 * Which notebooks a connection may use, as its row says it: "All notebooks", or their titles,
 * "KiMet Docs, AIVA", and "and 3 more" past `shown`. `all` is how every notebook is said, which a
 * sentence writes in lower case.
 */
export function notebooksText(ids: readonly string[] | undefined, titleOf: (id: string) => string, { shown = 2, all = 'All notebooks' } = {}): string {
  if (!ids) return all;
  const titles = ids.map(titleOf);
  const more = titles.length - shown;
  return more > 0 ? `${titles.slice(0, shown).join(', ')} and ${more} more` : titles.join(', ');
}

/**
 * Which of an organization's notebooks one of its own keys may use, as its row says it (since 0.11.2):
 * "All of Acme’s notebooks", or their titles; none left once those it had moved out or were deleted.
 */
export function orgKeyReach(notebooks: readonly string[] | undefined, org: string, cards: readonly Pick<NotebookCard, 'id' | 'title'>[]): string {
  if (notebooks && !notebooks.length) return 'No notebook now: What it may do… adds some';
  return notebooksText(notebooks, (id) => cards.find((card) => card.id === id)?.title ?? id, { all: `All of ${org}’s notebooks` });
}

/** One change, as "Changes to what AIs may do" lists it: "ChatGPT: Read and write → Read only". */
export function rightsText(change: RightsChange, titleOf: (id: string) => string): string {
  const who = change.key ? `Key “${change.ai}”` : change.ai;
  const notebooks = (ids: readonly string[] | undefined) => notebooksText(ids, titleOf, { shown: 3, all: 'all notebooks' });
  switch (change.what) {
    case 'connected':
      return `${who} connected${change.again ? ' again' : ''}, ${modeName(change.mode ?? 'edit')}, ${notebooks(change.notebooks)}`;
    case 'mode':
      return `${who}: ${modeName(change.was ?? 'edit')} → ${modeName(change.mode ?? 'edit')}`;
    case 'notebooks':
      return `${who}: ${notebooks(change.wasNotebooks)} → ${notebooks(change.notebooks)}`;
    case 'disconnected':
      return `${who} disconnected`;
    case 'key made':
      return `${who} made, ${modeName(change.mode ?? 'edit')}`;
    case 'key deleted':
      return `${who} deleted`;
  }
}

/** What the bell says of an AI that connected or a key made while you were away: "Codex connected: Read and write, all notebooks". */
export function rightsNews(change: RightsChange, titleOf: (id: string) => string): string {
  const notebooks = notebooksText(change.notebooks, titleOf, { shown: 3, all: 'all notebooks' });
  if (change.what === 'key made') return `Key “${change.ai}” made: ${modeName(change.mode ?? 'edit')}`;
  return `${change.ai} connected${change.again ? ' again' : ''}: ${modeName(change.mode ?? 'edit')}, ${notebooks}`;
}

/** Whether a change was the owner's own, on this page, rather than an app's sign-in, which the owner approved elsewhere. */
export function byYou(change: RightsChange): boolean {
  return change.what !== 'connected';
}

/** Whether an app has to connect again to be shown the tools that write: some apps, such as claude.ai, keep the tools they listed first. */
export function reconnectsFor(from: AiMode, to: AiMode): boolean {
  return from === 'read' && to !== 'read';
}

/** Past this share of a day's free operations of a kind, Connected AIs warns. */
export const KV_WARN_AT = 0.8;

const KV_NOUNS: Record<keyof typeof KV_FREE_A_DAY, string> = { reads: 'reads', writes: 'writes', deletes: 'deletes', lists: 'lists' };

/**
 * A warning when today's Workers KV operations of a kind near the free plan's daily limit: the kind
 * nearest it, with what it means and what to do; undefined while every kind is below 80%. The
 * limits end at 00:00 UTC, said in the device's own time.
 */
export function kvWarning(kv: KvUsage | undefined, clock: Clock = localClock): { kind: keyof typeof KV_FREE_A_DAY; used: number; limit: number; text: string } | undefined {
  if (!kv) return undefined;
  const kinds = (Object.keys(KV_FREE_A_DAY) as (keyof typeof KV_FREE_A_DAY)[])
    .map((kind) => ({ kind, used: kv[kind], limit: KV_FREE_A_DAY[kind] }))
    .filter(({ used, limit }) => used >= limit * KV_WARN_AT)
    .sort((a, b) => b.used / b.limit - a.used / a.limit);
  const top = kinds[0];
  if (!top) return undefined;
  const [year, month, day] = kv.day.split('-').map(Number) as [number, number, number];
  const reset = clock(Date.UTC(year, month - 1, day + 1));
  const past = top.used >= top.limit;
  const text = [
    `Today Quillipi has used ${top.used.toLocaleString('en')} of the ${top.limit.toLocaleString('en')} Workers KV ${KV_NOUNS[top.kind]} Cloudflare’s free plan allows a day.`,
    'Your AIs’ sign-ins use them: signing in, renewing about every hour, and checking each call.',
    past
      ? `On the free plan, apps can’t sign in or renew until ${reset} (00:00 UTC).`
      : `Past the limit, on the free plan, apps can’t sign in or renew until ${reset} (00:00 UTC).`,
    'Disconnect apps you don’t use, or move to Workers Paid.',
  ].join(' ');
  return { ...top, text };
}

/**
 * One of your AIs as it works in an organization (since 0.11.0; Design: Teams, T4a): whether the
 * organization lets it in at all, its notebooks there that the AI may use, what it may do in them
 * under the organization's rule for AIs, and the notebooks where it may do less still, by your level
 * there or the notebook's own rule. The same sums as the door's (core's aiAccess), from the cards.
 */
export interface AiInOrg {
  /** The organization keeps it out: its app isn't on its list, or it lets no access keys in. */
  out?: 'app' | 'key';
  /** Its notebooks in the organization that the AI may use; undefined for every one, new ones too. */
  notebooks?: NotebookCard[];
  /** What it may do in them under the organization's rule: its own mode, lowered by the rule. */
  mode: AiMode;
  /** The organization's rule lowered its own mode. */
  capped: boolean;
  /** Notebooks where it may do less still, and why: your level there, or the notebook's own rule. */
  lower: { card: NotebookCard; mode: AiMode; limits: AiLimit[] }[];
}

/** One of your AIs, as aiInOrg needs it: `app` is the app's own name, as it signs in (a key's, its name). */
export interface YourAi {
  app: string;
  key?: boolean;
  mode: AiMode;
  notebooks?: readonly string[];
}

export function aiInOrg(ai: YourAi, org: Pick<Org, 'id' | 'ai'>, cards: readonly NotebookCard[]): AiInOrg {
  const here = cards.filter((card) => card.space?.kind === 'org' && card.space.id === org.id && !card.archived);
  const out = ai.key ? (org.ai.keys ? undefined : 'key') : org.ai.apps && !org.ai.apps.includes(ai.app) ? 'app' : undefined;
  const mode = lowerMode(ai.mode, org.ai.mode);
  const reach = ai.notebooks ? here.filter((card) => ai.notebooks!.includes(card.id)) : undefined;
  const lower: AiInOrg['lower'] = [];
  if (!out) {
    for (const card of reach ?? here) {
      const access = aiAccess({ level: card.access?.level, mode: ai.mode, rules: org.ai, ...(card.ai ? { notebook: card.ai } : {}), app: ai.app, ...(ai.key ? { key: true } : {}) });
      if (access && 'mode' in access && access.mode !== mode) lower.push({ card, mode: access.mode, limits: access.limits.filter((limit) => limit !== 'org') });
    }
  }
  return { ...(out ? { out } : {}), ...(reach ? { notebooks: reach } : {}), mode, capped: mode !== ai.mode, lower };
}

/** What a mode lets an AI do, as a line says it. */
const MODE_LINE: Record<AiMode, string> = { edit: 'reads and writes', review: 'commits wait for review', read: 'read only' };

/**
 * What an AI's row on Agents says of it in an organization: the notebooks it may use there and what
 * it may do in them, "All of Acme’s notebooks · in Acme: commits wait for review (Acme’s rule for AIs)";
 * then the notebooks where it may do less, "Roadmap: read only, since you can only view it"; or why it
 * can't work there at all.
 */
export function aiInOrgLines(ai: YourAi, found: AiInOrg, org: Pick<Org, 'name'>, { shown = 2 } = {}): { reach: string; lower?: string; out?: string } {
  if (found.out) return { reach: '', out: outText(found.out, { org: org.name, app: ai.app }) };
  if (found.notebooks && !found.notebooks.length) return { reach: `None of ${org.name}’s notebooks: What it may do… adds them` };
  const where = found.notebooks ? notebooksText(found.notebooks.map((card) => card.id), (id) => found.notebooks!.find((card) => card.id === id)!.title, { shown: 3 }) : `All of ${org.name}’s notebooks`;
  const reach = found.capped ? `${where} · in ${org.name}: ${MODE_LINE[found.mode]} (${org.name}’s rule for AIs)` : where;
  if (!found.lower.length) return { reach };
  const said = found.lower.slice(0, shown).map(({ card, mode, limits }) => `${card.title}: ${MODE_LINE[mode]}${lowerWhy(limits)}`);
  const more = found.lower.length - shown;
  return { reach, lower: `${said.join(' · ')}${more > 0 ? ` · and ${more} more` : ''}` };
}

/** Why a notebook lowers an AI further, after its mode: your level there, its own rule, or both. */
function lowerWhy(limits: readonly AiLimit[]): string {
  const person = limits.includes('person');
  const notebook = limits.includes('notebook');
  if (person && notebook) return ', since you can only view it, and its own rule for AIs';
  if (person) return ', since you can only view it';
  return notebook ? ' (its own rule for AIs)' : '';
}
