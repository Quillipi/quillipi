/**
 * Counting Workers KV's operations (0.7.4). Quillipi keeps only sign-in's records there
 * (workers-oauth-provider: apps, grants and tokens), and Cloudflare's free plan allows 100,000
 * reads and 1,000 each of writes, deletes and lists a day, after which operations of that kind fail
 * until 00:00 UTC: apps can't sign in or renew their sign-in, about hourly for an app in use. So
 * every request's operations are counted, and the library adds them up by day, for the Agents page
 * to warn before a limit. The count is this Quillipi's alone: other Workers in the same account
 * share the limits, and Cloudflare's dashboard shows the account's.
 */

/** One request's operations, by kind. */
export interface KvCounts {
  reads: number;
  writes: number;
  deletes: number;
  lists: number;
}

export function kvCounts(): KvCounts {
  return { reads: 0, writes: 0, deletes: 0, lists: 0 };
}

/** Which counter each of KV's methods adds to; anything else KV offers isn't an operation Cloudflare counts. */
const KINDS: Record<string, keyof KvCounts> = { get: 'reads', getWithMetadata: 'reads', put: 'writes', delete: 'deletes', list: 'lists' };

/**
 * The namespace as the request uses it, counting each operation as it starts, whether it then
 * succeeds or not, as Cloudflare counts them. A get of several keys at once counts each key.
 */
export function countedKv(kv: KVNamespace, counts: KvCounts): KVNamespace {
  return new Proxy(kv, {
    // Read from the namespace itself: a binding's methods must be called on it, not on the proxy.
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      const kind = typeof property === 'string' ? KINDS[property] : undefined;
      if (typeof value !== 'function' || !kind) return value;
      return (...args: unknown[]) => {
        counts[kind] += kind === 'reads' && Array.isArray(args[0]) ? args[0].length : 1;
        return (value as (...rest: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

/**
 * Adds a request's operations to the day's in the library, after the answer has gone, when there
 * were any. A failure is only logged: counting must never stop a sign-in.
 */
export function noteKv(counts: KvCounts, ctx: ExecutionContext, add: (used: KvCounts) => Promise<void>): void {
  if (!counts.reads && !counts.writes && !counts.deletes && !counts.lists) return;
  const used = { ...counts };
  ctx.waitUntil(
    Promise.resolve()
      .then(() => add(used))
      .catch((error: unknown) => console.error('Could not count Workers KV’s operations:', error)),
  );
}
