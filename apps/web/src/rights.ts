/**
 * What each AI may do (0.7.4), as the Agents page and the bell say it: a connection's mode and
 * notebooks, each change to them, and a warning when Workers KV's free daily operations run low.
 * Kept apart from the components, so it is tested in Node.
 */
import { type AiMode, KV_FREE_A_DAY, type KvUsage, MODE_WORDS, type RightsChange } from '@inklog/core';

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
