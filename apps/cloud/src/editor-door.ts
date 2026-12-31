/**
 * The editor's calls to a notebook's room, /api/n/<id>/…, turned into EditorApi calls and back
 * into responses. The room's Durable Object (notebook-object.ts) uses it, and so do the tests in
 * Node, so both run the same code. The Worker has already checked the browser's sign-in.
 *
 * Since 0.8.0 the Worker also tells the room who is signed in, in the header PERSON_HEADER, which it
 * sets itself on every request it passes on (app-api.ts), so a browser can't choose it: only the
 * Worker reaches a room. Every call and live connection is then that person's. Since 0.10.0 it also
 * tells the room their level there, in LEVEL_HEADER, the same way, and the room does nothing above
 * it (Design: Teams, TD19: checked where the data is). And since 0.13.0 whose commits need review
 * there, in REVIEW_HEADER, so the room has a commit that rule covers wait. Since 0.14.0 also when
 * their browser signed in, in SESSION_HEADER, so a live connection's keeper can ask whether that
 * sign-in still stands.
 */
import { type HostInstructions, type Level, type Person, type ReviewRule, isLevel, isReviewRule } from '@inklog/core';
import { type EditorCall, MAX_IMAGE_BYTES, UserError } from '@inklog/engine';
import type { NotebookHost } from './notebook-host.js';

/** The header that says whose request it is, from the Worker to a room. */
export const PERSON_HEADER = 'quillipi-person';
/** The header that says what they may do there (since 0.10.0), from the Worker to a room. */
export const LEVEL_HEADER = 'quillipi-level';
/** The header that says whose commits need review there, `ais`, `everyone` or `none` (since 0.13.0), from the Worker to a room. */
export const REVIEW_HEADER = 'quillipi-review';
/** The header that says when their browser signed in (since 0.14.0), from the Worker to a room and the library. */
export const SESSION_HEADER = 'quillipi-session';

/** The person signed in, as the Worker passes them on: who they are, and when their browser signed in. */
export interface SignedIn {
  person: Person;
  issued: number;
}

/**
 * The request as the Worker passes it on: the same, saying whose it is, and to a room their `level`
 * there and the notebook's `review` rule, whatever the browser sent in those headers.
 */
export function withPerson(request: Request, { person, issued }: SignedIn, level?: Level, review?: ReviewRule): Request {
  const headers = new Headers(request.headers);
  // Encoded, since a header holds only Latin-1, and a name may not be.
  headers.set(PERSON_HEADER, encodeURIComponent(JSON.stringify({ id: person.id, login: person.login, name: person.name, email: person.email })));
  headers.set(SESSION_HEADER, String(issued));
  if (level) headers.set(LEVEL_HEADER, level);
  else headers.delete(LEVEL_HEADER);
  if (level) headers.set(REVIEW_HEADER, review ?? 'none');
  else headers.delete(REVIEW_HEADER);
  return new Request(request, { headers });
}

/** The notebook's review rule, as the Worker said; none when it has none. Anything else it can't say, so then everyone's commits wait, and a slip never lets one past. */
export function reviewFrom(request: Request): ReviewRule | undefined {
  const rule = request.headers.get(REVIEW_HEADER);
  if (rule === 'none') return undefined;
  return isReviewRule(rule) ? rule : 'everyone';
}

/** When their browser signed in, as the Worker said; else long ago, so a slip is taken for a sign-in that has ended. */
export function issuedFrom(request: Request): number {
  return Number(request.headers.get(SESSION_HEADER)) || 0;
}

/** What the Worker said they may do; with nothing a level could be, only reading, so a slip never gives more. */
export function levelFrom(request: Request): Level {
  const level = request.headers.get(LEVEL_HEADER);
  return isLevel(level) ? level : 'view';
}

/** Whose request this is, as the Worker said; undefined when it said nothing a person could be. */
export function personFrom(request: Request): Person | undefined {
  const raw = request.headers.get(PERSON_HEADER);
  if (!raw) return undefined;
  try {
    return asPerson(JSON.parse(decodeURIComponent(raw)));
  } catch {
    return undefined;
  }
}

/** A person from stored or sent JSON, keeping only what a person has; undefined when it isn't one. */
export function asPerson(value: unknown): Person | undefined {
  const { id, login, name, email } = (value ?? {}) as Record<string, unknown>;
  if (typeof name !== 'string' || !name || typeof email !== 'string' || !email) return undefined;
  return { name, email, ...(typeof id === 'string' && id ? { id } : {}), ...(typeof login === 'string' && login ? { login } : {}) };
}

/** The path after `/api/n/<id>/`, such as `section` or `files/assets/9f2c41d0.png`, still URL-encoded. */
export function editorPath(pathname: string): string {
  return pathname.slice('/api/n/'.length).split('/').slice(1).join('/');
}

/**
 * Answers one call, by `by` at `level`, under the notebook's review rule, which came with it.
 * `shared` gives the person's instructions for every notebook, which only the calls that show what an
 * AI gets need, so the library is asked only for those.
 */
export async function answerEditor(host: NotebookHost, request: Request, by: Person, level: Level, shared: () => Promise<string | HostInstructions | undefined>): Promise<Response> {
  const url = new URL(request.url);
  const path = editorPath(url.pathname);
  // The body is read before answering, even by calls that don't use it: the Worker streams it
  // here, and a stream left unread when the answer goes back is reported as an error.
  let bytes: Uint8Array;
  try {
    bytes = await readBody(request, MAX_IMAGE_BYTES);
  } catch (error) {
    if (error instanceof UserError) return Response.json({ error: error.message }, { status: 413 });
    throw error;
  }
  const call: EditorCall = {
    method: request.method,
    path,
    query: url.searchParams,
    contentType: request.headers.get('content-type') ?? undefined,
    body: async (limit) => {
      if (bytes.length > limit) throw tooLarge(limit);
      return bytes;
    },
  };
  const instructions = path === 'agent-view' || path === 'instructions' ? await shared() : undefined;
  const reply = await host.editorCall(call, by, level, instructions || undefined, reviewFrom(request));
  if ('json' in reply) return Response.json(reply.json, { status: reply.status, headers: { 'cache-control': 'no-store' } });
  return new Response(reply.bytes, { status: reply.status, headers: reply.headers });
}

/** The request's body, refusing more than `limit` bytes, before reading any of it when the size is known. */
async function readBody(request: Request, limit: number): Promise<Uint8Array> {
  if (Number(request.headers.get('content-length') ?? 0) > limit) throw tooLarge(limit);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > limit) throw tooLarge(limit);
  return bytes;
}

function tooLarge(limit: number): UserError {
  return new UserError(`That is too large; the limit is ${Math.round(limit / 1024 / 1024)} MB.`);
}
