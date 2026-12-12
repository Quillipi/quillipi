/**
 * The app's calls under /api, for a browser signed in with its session cookie (session.ts):
 *
 * - Home and the library: GET /api/home (everything Home draws, in one request, with whether
 *   an AI app has connected yet and whether a copy's updates are on), GET /api/updates (only the
 *   latter, which Get started asks while it waits for Cloudflare to deploy the owner's commit), POST
 *   /api/notebooks (New notebook), archiving, the default notebook, and /api/library/ws, Home's
 *   live connection to the library.
 * - Agents: the AI apps connected to the door, each a connection with its name (library.ts),
 *   renaming and disconnecting one; the access keys (keys.ts), making one, which is the only time
 *   the key itself is ever sent, and deleting one; what each may do, its mode and notebooks, with
 *   the log of every change to them, and today's Workers KV operations (since 0.7.4); and the
 *   owner's AI instructions for every notebook (GET and POST /api/instructions). No agent tool can
 *   change any of these.
 * - Quillipi's settings, as the owner may see them (GET /api/settings): where each comes from, and
 *   no secret's value.
 * - A notebook's own calls, files and live editor connection, /api/n/<name>/… for the person's own
 *   notebook and /api/o/<org>/n/<name>/… for an organization's (since 0.9.0), which go to its room
 *   (notebook-object.ts), where the same EditorApi as on the laptop answers them, as the person
 *   signed in, whom the library names and the Worker tells the room (since 0.8.0).
 * - Organizations (since 0.9.0): an address checked as it is typed, one made with the Teams plan's
 *   early access, its name, address and colour changed, one deleted when it holds no notebooks, its
 *   audit log; and a notebook moved between the person's spaces.
 *
 * Calls that change something, and live connections, must come from Quillipi's own address: the
 * cookie alone would let another site's form or script act for the owner.
 */
import { type AccessKey, type AgentConnection, type AgentsData, type HomeData, type Me, type Person, type Space, type Updates, estimateTokens, isAiMode } from '@inklog/core';
import { library } from './door.js';
import { withPerson } from './editor-door.js';
import type { Env, Served } from './env.js';
import { fingerprint, newKey } from './keys.js';
import { type Session, readSession } from './session.js';
import { grantsOf } from './sign-in.js';

const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };

export async function appApi(request: Request, env: Served): Promise<Response> {
  const signedIn = await readSession(request, env);
  if (!signedIn) return json({ error: 'Sign in to Quillipi first.', signIn: '/signin' }, 401);
  const url = new URL(request.url);
  const changing = !['GET', 'HEAD'].includes(request.method) || request.headers.get('upgrade') !== null;
  if (changing && request.headers.get('origin') !== new URL(env.PUBLIC_URL).origin) return json({ error: 'This call must come from Quillipi itself.' }, 403);

  let response: Response;
  try {
    response = await route(request, url, env, signedIn.session);
  } catch (error) {
    // Refusals from the library (a taken title, the daily limit) are the person's to fix.
    response = json({ error: errorText(error) }, 400);
  }
  // A session in use stays signed in: its cookie is renewed at most once a day. A live connection's answer can't carry it.
  if (signedIn.renew && response.status !== 101) {
    response = new Response(response.body, response);
    response.headers.append('set-cookie', signedIn.renew);
  }
  return response;
}

/** `session` is the one account let in: its ID is the owner's (readSession checked it). */
async function route(request: Request, url: URL, env: Env, { user, login }: Session): Promise<Response> {
  const path = url.pathname;
  const method = request.method;
  // Both are set once Quillipi is set up; until then the GitHub name stands in for the owner's.
  const me: Me = { login, name: env.OWNER_NAME ?? login, github: env.GITHUB_OWNER ?? '', id: user };

  if (path.startsWith('/api/n/') || path.startsWith('/api/o/')) return notebookCall(request, path, env, user);
  if (path === '/api/library/ws') {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'Open this as a WebSocket.' }, 426);
    // The library hears whose connection it is from the Worker, as a room does, whatever the browser sent.
    return library(env).fetch(withPerson(request, signedInPerson(user, login, me.name)));
  }
  switch (`${method} ${path}`) {
    case 'GET /api/me':
      return json(me);
    case 'GET /api/home': {
      const shelf = library(env);
      // Opening Home is a visit; its answer says when the one before was, for "since your last visit".
      const [cards, orgs, lastVisit, directory, aiConnected, firstAi] = await Promise.all([
        shelf.cardsFor(user),
        shelf.orgsOf(user),
        shelf.visit(login),
        shelf.directory(undefined, user),
        connected(env, user),
        shelf.firstAi(),
      ]);
      const turnOn = updates(env);
      // An AI connected or a key made while the owner was away rings the bell (since 0.7.4).
      const rights = await shelf.rightsSince(lastVisit);
      return json({
        me,
        cards,
        orgs,
        ...(lastVisit ? { lastVisit } : {}),
        ...(rights.length ? { rights } : {}),
        ...(directory.default ? { default: directory.default } : {}),
        aiConnected,
        ...(firstAi ? { firstAi } : {}),
        ...(turnOn ? { updates: turnOn } : {}),
      } satisfies HomeData);
    }
    // Not a visit, so asking it again and again leaves "since your last visit" alone.
    case 'GET /api/updates': {
      const turnOn = updates(env);
      return json(turnOn ? { updates: turnOn } : {});
    }
    case 'GET /api/notebooks': {
      const cards = await library(env).cardsFor(user);
      return json({ notebooks: cards.filter((card) => !card.archived).map((card) => ({ id: card.address ?? card.id, name: card.title })) });
    }
    // New notebook: in the person's own notebooks, or in an organization they are in (`org`, its ID; since 0.9.0).
    case 'POST /api/notebooks': {
      const { title, about, colour, github, org } = await body<{ title?: unknown; about?: unknown; colour?: unknown; github?: unknown; org?: unknown }>(request);
      const shelf = library(env);
      // A notebook whose repo is already in the organization, imported in the background on first use.
      if (typeof github === 'string') return json((await shelf.add({ repo: github, by: me.name, person: user })).card);
      const space: Space = typeof org === 'string' && org ? { kind: 'org', id: org } : { kind: 'person', id: user };
      const card = await shelf.create({
        title: String(title ?? ''),
        ...(typeof about === 'string' && about.trim() ? { about } : {}),
        ...(typeof colour === 'string' ? { colour } : {}),
        by: me.name,
        person: user,
        space,
      });
      return json((await shelf.cardsFor(user)).find((each) => each.id === card.id) ?? card);
    }
    case 'POST /api/default': {
      const { id } = await body<{ id?: unknown }>(request);
      await library(env).setDefault(String(id ?? ''), user);
      return json({ ok: true });
    }
    // Organizations (since 0.9.0): whether an address is free, as it is typed; making one, with the Teams plan's early access.
    case 'GET /api/orgs/address':
      return json(await library(env).slugCheck(url.searchParams.get('slug') ?? ''));
    case 'POST /api/orgs': {
      const { name, slug, colour } = await body<{ name?: unknown; slug?: unknown; colour?: unknown }>(request);
      return json(await library(env).makeOrg(user, { name: String(name ?? ''), slug: String(slug ?? ''), ...(typeof colour === 'string' ? { colour } : {}) }));
    }
    // The owner's AI instructions for every notebook, which every AI gets before a notebook's own.
    case 'GET /api/instructions': {
      const text = await library(env).instructions();
      return json({ text, tokens: estimateTokens(text) });
    }
    case 'POST /api/instructions': {
      const { text } = await body<{ text?: unknown }>(request);
      if (typeof text !== 'string') throw new Error('Send the instructions as text.');
      await library(env).setInstructions(text);
      return json({ ok: true });
    }
    case 'GET /api/agents': {
      const shelf = library(env);
      const [apps, keys, rights, kv] = await Promise.all([connections(env, user), shelf.keys(user), shelf.rights(), shelf.kvToday()]);
      return json({ connections: apps, keys, rights, kv } satisfies AgentsData);
    }
    // What an AI or a key may do (since 0.7.4): its mode, its notebooks (a list of IDs, or null for every one), or both.
    case 'POST /api/agents/rights': {
      const { id, mode, notebooks } = await body<{ id?: unknown; mode?: unknown; notebooks?: unknown }>(request);
      if (mode !== undefined && !isAiMode(mode)) throw new Error('Send the mode as edit, review or read.');
      if (notebooks !== undefined && notebooks !== null && !(Array.isArray(notebooks) && notebooks.every((notebook) => typeof notebook === 'string'))) {
        throw new Error('Send the notebooks as a list of IDs, or null for every notebook.');
      }
      await library(env).setRights(user, String(id ?? ''), { ...(mode !== undefined ? { mode } : {}), ...(notebooks !== undefined ? { notebooks: notebooks as string[] | null } : {}) });
      return json({ ok: true });
    }
    // A new access key: made here, kept by the library only as its fingerprint, and sent this once.
    // Its mode, or, from an app opened before 0.7.4, whether it may only read.
    case 'POST /api/keys': {
      const { name, mode, readOnly } = await body<{ name?: unknown; mode?: unknown; readOnly?: unknown }>(request);
      if (typeof name !== 'string') throw new Error('Send the key’s name as text.');
      const key = newKey();
      const chosen = isAiMode(mode) ? mode : readOnly === true ? 'read' : 'edit';
      const made: AccessKey = await library(env).makeKey(user, name, chosen, await fingerprint(key), [me.name, me.login]);
      return json({ key: made, secret: key });
    }
    case 'POST /api/keys/delete': {
      const { id } = await body<{ id?: unknown }>(request);
      await library(env).deleteKey(user, String(id ?? ''));
      return json({ ok: true });
    }
    case 'POST /api/agents/disconnect': {
      const { id } = await body<{ id?: unknown }>(request);
      await disconnect(env, user, String(id ?? ''));
      return json({ ok: true });
    }
    // A name of the owner's, by their GitHub account or the name Quillipi knows them by, can't be an AI's.
    case 'POST /api/agents/rename': {
      const { id, name } = await body<{ id?: unknown; name?: unknown }>(request);
      if (typeof name !== 'string') throw new Error('Send the new name as text.');
      await library(env).renameConnection(user, String(id ?? ''), name, [me.name, me.login]);
      return json({ ok: true });
    }
    case 'GET /api/settings':
      return json({ settings: await library(env).settingsView() });
  }
  const archive = /^\/api\/notebooks\/([^/]+)\/archive$/.exec(path);
  if (archive && method === 'POST') {
    const { archived } = await body<{ archived?: unknown }>(request);
    const card = await library(env).archive(decodeURIComponent(archive[1]!), archived !== false, user);
    return json((await library(env).cardsFor(user)).find((each) => each.id === card.id) ?? card);
  }
  // Moving a notebook between the person's spaces (since 0.9.0): `to` is an organization's ID, or null for their own notebooks.
  const move = /^\/api\/notebooks\/([^/]+)\/move$/.exec(path);
  if (move && method === 'POST') {
    const { to } = await body<{ to?: unknown }>(request);
    if (to !== null && typeof to !== 'string') throw new Error('Send `to` as an organization’s ID, or null for your own notebooks.');
    const space: Space = to ? { kind: 'org', id: to } : { kind: 'person', id: user };
    return json(await library(env).move(user, decodeURIComponent(move[1]!), space));
  }
  const org = /^\/api\/orgs\/([^/]+)(\/delete|\/audit)?$/.exec(path);
  if (org) {
    const id = decodeURIComponent(org[1]!);
    if (method === 'GET' && org[2] === '/audit') return json({ entries: await library(env).auditLog(user, id) });
    if (method === 'POST' && org[2] === '/delete') {
      const { name } = await body<{ name?: unknown }>(request);
      await library(env).deleteOrg(user, id, String(name ?? ''));
      return json({ ok: true });
    }
    if (method === 'POST' && org[2] === undefined) {
      const { name, slug, colour } = await body<{ name?: unknown; slug?: unknown; colour?: unknown }>(request);
      return json(
        await library(env).changeOrg(user, id, {
          ...(typeof name === 'string' ? { name } : {}),
          ...(typeof slug === 'string' ? { slug } : {}),
          ...(typeof colour === 'string' ? { colour } : {}),
        }),
      );
    }
  }
  return json({ error: 'Not found.' }, 404);
}

/**
 * A call to one notebook goes to its room, only when the library has it and the person signed in,
 * `user`, may see it, so an unknown name makes nothing and another person's notebook answers as one
 * that doesn't exist; and as that person (since 0.8.0): the library says who they are in the same
 * call, and the room is told, whatever the browser sent. The app names a notebook by its address
 * (since 0.9.0): /api/n/<name>/… for the person's own, /api/o/<org>/n/<name>/… for an
 * organization's, or by its room, as links from before it moved do. The room hears its own name.
 */
async function notebookCall(request: Request, path: string, env: Env, user: string): Promise<Response> {
  const parsed = notebookPath(path);
  if (!parsed) return json({ error: 'Not found.' }, 404);
  const opened = await library(env).openFor(user, parsed.address);
  if (!opened) return json({ error: `No notebook "${parsed.address}".` }, 404);
  const url = new URL(request.url);
  url.pathname = `/api/n/${encodeURIComponent(opened.room)}${parsed.rest}`;
  return env.NOTEBOOK.get(env.NOTEBOOK.idFromName(opened.room)).fetch(withPerson(new Request(url, request), opened.person));
}

/** A notebook's address and the rest of the path in a call to it: `/api/o/acme/n/roadmap/section` → acme/roadmap, /section. */
export function notebookPath(path: string): { address: string; rest: string } | undefined {
  const parts = path.split('/');
  try {
    if (parts[2] === 'n' && parts[3]) return { address: decodeURIComponent(parts[3]), rest: rest(parts, 4) };
    if (parts[2] === 'o' && parts[3] && parts[4] === 'n' && parts[5]) return { address: `${decodeURIComponent(parts[3])}/${decodeURIComponent(parts[5])}`, rest: rest(parts, 6) };
  } catch {
    // a malformed escape names no notebook
  }
  return undefined;
}

function rest(parts: string[], from: number): string {
  return parts.length > from ? `/${parts.slice(from).join('/')}` : '';
}

/** The signed-in person as the library's live connection needs them: only their number counts there. */
function signedInPerson(user: string, login: string, name: string): Person {
  return { id: user, login, name, email: `${user}+${login}@users.noreply.github.com` };
}

/**
 * A copy's update check, as its build found it (deploy/build.mjs): only for a repository named
 * plainly, since the app puts it in a link to GitHub. The build runs again after every push, so
 * once the owner commits the workflow, the next deploy says it is on.
 */
export function updates(env: Env): Updates | undefined {
  const repository = env.REPOSITORY?.trim() ?? '';
  if (!/^[A-Za-z0-9-]+\/[\w.-]+$/.test(repository) || /\/\.{1,2}$/.test(repository)) return undefined;
  return { repository, on: env.UPDATE_WORKFLOW === 'found' };
}

/**
 * Whether an AI app has connected at least once, for Home's Get started card. Sign-in notes it in
 * the library (sign-in.ts); a Quillipi whose Claude connected before that note existed is found once
 * by its grants, then noted, so Workers KV's daily list requests are spent only until an app connects.
 */
async function connected(env: Env, user: string): Promise<boolean> {
  const shelf = library(env);
  if (await shelf.aiConnected()) return true;
  const { items } = await env.OAUTH_PROVIDER.listUserGrants(user, { limit: 1 });
  if (!items.length) return false;
  await shelf.noteAiConnected();
  return true;
}

/**
 * The AI apps connected to the door: the owner's connections (library.ts), the one used most
 * recently first, each saying whether it can still sign in. The library is given each sign-in with
 * its app's name, so an app that signed in before 0.6.0 is listed before it calls: the name was kept
 * with each grant since step 3.4a; for an older grant the app's record names it, or the site its
 * published identity is on.
 */
async function connections(env: Env, user: string): Promise<AgentConnection[]> {
  const grants = await Promise.all(
    (await grantsOf(env, user)).map(async (grant) => {
      const kept = (grant.metadata as { agent?: unknown } | undefined)?.agent;
      return { client: grant.clientId, app: typeof kept === 'string' ? kept : await appName(env, grant.clientId) };
    }),
  );
  return library(env).agents(user, grants);
}

/**
 * Signs a connection out: every sign-in its app has here ends, at once in this location and within
 * about a minute everywhere (Workers KV). Its uncommitted work stays in the notebooks, credited to it.
 */
async function disconnect(env: Env, user: string, id: string): Promise<void> {
  const connection = await library(env).connection(user, id);
  if (!connection) throw new Error('That AI isn’t connected any more.');
  for (const grant of await grantsOf(env, user)) {
    if (grant.clientId === connection.client) await env.OAUTH_PROVIDER.revokeGrant(grant.id, user);
  }
  await library(env).disconnected(user, id);
}

async function appName(env: Env, clientId: string): Promise<string> {
  if (/^https:\/\//.test(clientId)) return new URL(clientId).hostname;
  try {
    return (await env.OAUTH_PROVIDER.lookupClient(clientId))?.clientName || 'An app';
  } catch {
    return 'An app';
  }
}

async function body<T>(request: Request): Promise<T> {
  const value: unknown = await request.json().catch(() => undefined);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Send a JSON object.');
  return value as T;
}

/**
 * What the app is told when a call fails: an Error's message, which says what went wrong in words
 * the app shows, and never the thrown value itself, whose text could hold a stack trace and the
 * code's insides (since 0.8.1).
 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Quillipi couldn’t do that. Try again.';
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'content-type': 'application/json; charset=utf-8' } });
}
