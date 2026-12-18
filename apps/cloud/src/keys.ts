/**
 * Access keys (0.6.3), for scripts and agents that can't open a browser to sign in, such as n8n,
 * an agent on OpenAI's or Anthropic's API, or a GitHub Action. They send a key in a header,
 * `Authorization: Bearer qpk_…`, to the door every app uses (door.ts), and work as a connection
 * the owner named (library.ts): credited by that name, with visits and commits of their own, and
 * with a mode and notebooks like any connection's (since 0.7.4; before, read only or read and write).
 *
 * - The owner makes a key on the Agents page (app-api.ts): `qpk_` and 43 characters, 32 random
 *   bytes, which can't be guessed. It is shown once; the library keeps only its SHA-256.
 * - workers-oauth-provider checks the tokens it issued itself. Any other bearer token comes here
 *   (resolveExternalToken), and one without two colons, as a key has none, comes without the
 *   provider reading Workers KV. A token not shaped like a key is refused without asking the
 *   library; a key the library doesn't know, never made or deleted, is refused with what to do.
 * - Deleting a key takes its fingerprint out of the library, so its next request is refused at
 *   once: nothing is cached, unlike an app's sign-in in Workers KV.
 * - Since 0.11.2 an organization's Owners and Admins make keys of its own, in its Settings → AIs, for
 *   bots that work for it rather than for a person. Such a key is checked here the same way; the
 *   library knows it by the organization it belongs to (`org:<id>` as its person) and lets it reach
 *   only that organization's notebooks.
 */
import { ExternalTokenError, type ResolveExternalTokenResult } from '@cloudflare/workers-oauth-provider';
import { type DoorProps, library } from './door.js';
import type { Env } from './env.js';
import { base64url } from './session.js';

/** What every key starts with, so a person, a log or a secret scanner can tell a Quillipi key. */
export const KEY_PREFIX = 'qpk_';
/** A key's shape: the prefix and 32 random bytes in base64url, 47 characters in all. */
const KEY_SHAPE = /^qpk_[A-Za-z0-9_-]{43}$/;

/** A new key, to be shown once. */
export function newKey(): string {
  return `${KEY_PREFIX}${base64url(crypto.getRandomValues(new Uint8Array(32)))}`;
}

/** A key's fingerprint, its SHA-256 in hex: all the library keeps of it. */
export async function fingerprint(key: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The props a request that sends a key gets (door.ts), or a refusal: null gives the provider's
 * plain "Invalid access token". `resource` is the door's address, which every token must be for.
 */
export async function resolveKey(token: string, env: Env, resource: string): Promise<ResolveExternalTokenResult | null> {
  if (!KEY_SHAPE.test(token)) return null;
  const key = await library(env).keyCaller(await fingerprint(token));
  if (!key) {
    throw new ExternalTokenError('invalid_token', {
      description: 'This access key isn’t known here: it was deleted, or it is mistyped. Make a new one on the Agents page of your Quillipi, or for an organization’s key in its Settings → AIs.',
      statusCode: 401,
    });
  }
  // What the key may do is asked of the library by the door on every request, as for an app (door.ts).
  const props: DoorProps = { agent: key.app, key: { person: key.person, client: key.client } };
  return { props, audience: resource };
}
