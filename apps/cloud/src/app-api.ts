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
 * - People (since 0.9.1): an organization's People, inviting GitHub accounts, its invite link,
 *   cancelling an invite, roles, removing someone, and leaving.
 * - Who may do what (since 0.10.0): a notebook's Share list, what everyone in its organization gets
 *   there and each person's own level, and an organization's Members' rules. A notebook's calls carry
 *   the person's level there to its room, which does nothing above it.
 * - Guests (since 0.10.2): Share takes a GitHub username, which invites someone outside the
 *   organization as a Guest of the notebook, and changes or takes back a Guest's invite there.
 * - AIs in teams (since 0.11.0): an organization's rules for AIs and the AIs at work in it, its
 *   instructions for every notebook in it, and a notebook's own rule for AIs. Since 0.11.2 its own
 *   keys, for bots that work for it: made, each sent this once, renamed, changed and deleted by its
 *   Owners and Admins.
 * - Deleting (since 0.10.3): what the Delete dialogs say, deleting a notebook or an organization with
 *   its name typed, Recently deleted and Restore, and retrying a notebook's backup to GitHub. A
 *   deleted notebook's calls answer 410, saying what happened, to those who could see it; and since
 *   0.13.1 so does a deleted organization's own address, to those who were in it.
 * - The Inbox (since 0.13.1): older letters than every open page has, letters marked read, and the
 *   invites that wait, whose links only the Worker can sign.
 *
 * Since 0.9.1 many people sign in, so every request first asks the library, in one call, whether
 * its session still stands and what its person may reach (library.ts, session): someone who signed
 * out everywhere signs in again, someone only invited is sent to their invite, and someone let in
 * no more is told so; for a notebook's call, the same call finds the notebook.
 *
 * Calls that change something, and live connections, must come from Quillipi's own address: the
 * cookie alone would let another site's form or script act for the person.
 */
import {
  type AccessKey,
  type AgentConnection,
  type AgentsData,
  type DeletedNotice,
  type HomeData,
  type Level,
  MAX_INVITES_AT_ONCE,
  type NotebookAccess,
  type Me,
  type OrgInvite,
  type OrgPeople,
  type OrgRole,
  type Person,
  type Space,
  type Updates,
  type WaitingInvite,
  canInOrg,
  daysLeft,
  estimateTokens,
  isAiMode,
  isGitHubLogin,
  isInboxTab,
  isInviteRole,
  isLevel,
  isMembersGet,
  isNotebookAiRule,
  isReviewRule,
} from '@inklog/core';
import { library } from './door.js';
import { withPerson } from './editor-door.js';
import type { Env, Served } from './env.js';
import { type Account, Budget, GitHubApp, appSettingsUrl, findAccount } from './github.js';
import { inviteLink } from './invite.js';
import { fingerprint, newKey } from './keys.js';
import { type AccessView, type InviteView, type SessionCheck, lastOrgText, mayEnter } from './library.js';
import type { InviteRecord, Invitee } from './orgs.js';
import type { SharedNotebook } from '@inklog/core';
import { SESSION_COOKIE, type Session, clearCookie, readSession } from './session.js';
import { githubWeb, grantsOf } from './sign-in.js';

const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };

export async function appApi(request: Request, env: Served): Promise<Response> {
  const signedIn = await readSession(request, env);
  if (!signedIn) return json({ error: 'Sign in to Quillipi first.', signIn: '/signin' }, 401);
  const url = new URL(request.url);
  const changing = !['GET', 'HEAD'].includes(request.method) || request.headers.get('upgrade') !== null;
  if (changing && request.headers.get('origin') !== new URL(env.PUBLIC_URL).origin) return json({ error: 'This call must come from Quillipi itself.' }, 403);
  // One library call: whether this session still stands, who it is, and a notebook's call's notebook.
  const check = await library(env).session(signedIn.session.user, signedIn.session.issued, notebookPath(url.pathname)?.address);
  if (check.ended) return signedOut(json({ error: 'You signed out everywhere. Sign in again.', signIn: '/signin' }, 401));
  if (check.standing === 'invited') return json({ error: 'Join the organization that invited you first.', invite: '/invite' }, 403);
  if (!mayEnter(check.standing)) {
    // Their last organization was deleted (since 0.10.3): it may come back, and with it they do.
    const why = check.lastOrg ? lastOrgText(check.lastOrg) : `This GitHub account isn’t in this Quillipi any more. Ask ${env.OWNER_NAME ?? 'its owner'} or an Admin of your organization to invite you again.`;
    return signedOut(json({ error: why, gone: true }, 403));
  }

  let response: Response;
  try {
    response = await route(request, url, env, signedIn.session, check);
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

/** Notebooks sent for a key as a list of IDs, or null for every one; undefined when none were sent. */
function notebookIds(value: unknown): string[] | null | undefined {
  if (value === undefined || value === null) return value;
  if (Array.isArray(value) && value.every((each) => typeof each === 'string')) return value;
  throw new Error('Send the notebooks as a list of IDs, or null for all of them.');
}

/** A response that also signs this browser out, for a session that has ended. */
function signedOut(response: Response): Response {
  response.headers.append('set-cookie', clearCookie(SESSION_COOKIE));
  return response;
}

/** `session` is someone let in (appApi checked it), the owner or a person in one of the organizations; `check` is what the library said of them. */
async function route(request: Request, url: URL, env: Served, { user, login, issued }: Session, check: SessionCheck): Promise<Response> {
  const path = url.pathname;
  const method = request.method;
  const owner = check.standing === 'owner';
  // The owner's name comes from Quillipi's settings, everyone else's from their GitHub profile, as the library keeps them.
  const me: Me = {
    login: check.person?.login ?? login,
    name: check.person?.name ?? (owner ? env.OWNER_NAME : undefined) ?? login,
    github: env.GITHUB_OWNER ?? '',
    id: user,
    owner,
    ...(env.OWNER_NAME ? { ownerName: env.OWNER_NAME } : {}),
    // Only a Guest here (since 0.10.2): the app takes them to what is shared with them.
    ...(check.guest ? { guest: true } : {}),
  };

  if (path.startsWith('/api/n/') || path.startsWith('/api/o/')) return notebookCall(request, path, env, check, issued);
  if (path === '/api/library/ws') {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'Open this as a WebSocket.' }, 426);
    // The library hears whose connection it is from the Worker, as a room does, whatever the browser sent.
    return library(env).fetch(withPerson(request, { person: signedInPerson(user, login, me.name), issued }));
  }
  switch (`${method} ${path}`) {
    case 'GET /api/me':
      return json(me);
    case 'GET /api/home': {
      const shelf = library(env);
      // Opening Home is a visit; its answer says when the one before was, for "since your last visit".
      // Get started, with its updates and first AI, is the owner's: it is about the Quillipi itself.
      const [cards, orgs, lastVisit, directory, aiConnected, firstAi, invites, inbox, ais, deleted] = await Promise.all([
        shelf.cardsFor(user),
        shelf.orgsOf(user),
        shelf.visit(user),
        shelf.directory(undefined, user),
        owner ? connected(env, user) : true,
        owner ? shelf.firstAi() : undefined,
        waitingInvites(env, user),
        shelf.inbox(user),
        shelf.aisOf(user),
        shelf.deletedFor(user),
      ]);
      const turnOn = owner ? updates(env) : undefined;
      return json({
        me,
        cards,
        orgs,
        ...(lastVisit ? { lastVisit } : {}),
        ...(directory.default ? { default: directory.default } : {}),
        aiConnected,
        ...(firstAi ? { firstAi } : {}),
        ...(turnOn ? { updates: turnOn } : {}),
        ...(invites.length ? { invites } : {}),
        inbox,
        ais,
        ...(deleted.length ? { deleted } : {}),
      } satisfies HomeData);
    }
    // The Inbox (since 0.13.1): older letters than those every page has, in one tab or all; a letter
    // read, or with none named all of them; and the invites, whose links only the Worker can sign.
    case 'GET /api/inbox': {
      const before = beforeOf(url);
      const tab = url.searchParams.get('tab');
      return json(await library(env).lettersOf(user, { ...(before ? { before } : {}), ...(isInboxTab(tab) ? { tab } : {}) }));
    }
    case 'POST /api/inbox/read': {
      const { id } = await body<{ id?: unknown }>(request);
      if (id !== undefined && !Number.isSafeInteger(id)) throw new Error('Send the letter’s number, or none for all of them.');
      await library(env).readLetters(user, id as number | undefined);
      return json({ ok: true });
    }
    case 'GET /api/invites':
      return json({ invites: await waitingInvites(env, user) });
    // Not a visit, so asking it again and again leaves "since your last visit" alone.
    case 'GET /api/updates': {
      const turnOn = owner ? updates(env) : undefined;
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
      // A notebook whose repo is already in the organization, imported in the background on first
      // use; answered as the person's cards say it, with their level (since 0.10.0).
      if (typeof github === 'string') {
        const { card } = await shelf.add({ repo: github, by: me.name, person: user });
        return json((await shelf.cardsFor(user)).find((each) => each.id === card.id) ?? card);
      }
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
      return json(await library(env).slugCheck(user, url.searchParams.get('slug') ?? ''));
    case 'POST /api/orgs': {
      const { name, slug, colour } = await body<{ name?: unknown; slug?: unknown; colour?: unknown }>(request);
      return json(await library(env).makeOrg(user, { name: String(name ?? ''), slug: String(slug ?? ''), ...(typeof colour === 'string' ? { colour } : {}) }));
    }
    // Your AI instructions for every notebook, which your own AIs get before a notebook's own (each person's since 0.9.1).
    case 'GET /api/instructions': {
      const text = await library(env).instructions(user);
      return json({ text, tokens: estimateTokens(text) });
    }
    case 'POST /api/instructions': {
      const { text } = await body<{ text?: unknown }>(request);
      if (typeof text !== 'string') throw new Error('Send the instructions as text.');
      await library(env).setInstructions(text, user);
      return json({ ok: true });
    }
    // Your AIs: their connections, keys and the log of changes to them; Workers KV is the owner's, whose Cloudflare plan it is.
    case 'GET /api/agents': {
      const shelf = library(env);
      const [apps, keys, rights, kv] = await Promise.all([connections(env, user), shelf.keys(user), shelf.rights(20, user), owner ? shelf.kvToday() : undefined]);
      return json({ connections: apps, keys, rights, ...(kv ? { kv } : {}) } satisfies AgentsData);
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
      const made: AccessKey = await library(env).makeKey(user, name, chosen, await fingerprint(key));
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
      await library(env).renameConnection(user, String(id ?? ''), name);
      return json({ ok: true });
    }
    case 'GET /api/settings':
      if (!owner) return json({ error: 'Only the owner of this Quillipi sees its settings.' }, 403);
      return json({ settings: await library(env).settingsView() });
    // Recently deleted (since 0.10.3): what you may restore, in every space.
    case 'GET /api/deleted':
      return json({ items: await library(env).deletedFor(user) });
  }
  // Restore (since 0.10.3): a notebook's room, or `org:<id>`.
  const restore = /^\/api\/deleted\/([^/]+)\/restore$/.exec(path);
  if (restore && method === 'POST') return json(await library(env).restore(user, decodeURIComponent(restore[1]!)));
  // Who may do what in a notebook (since 0.10.0): its Share list, for anyone who can see it; what
  // everyone in its organization gets, or one person's own level (null takes it back), for Full access.
  // Since 0.10.2 a GitHub username outside its organization invites a Guest of it, and `invite`
  // changes a Guest's invite there (a level, or null to take the notebook off it).
  const access = /^\/api\/notebooks\/([^/]+)\/access$/.exec(path);
  if (access && method === 'GET') return json(await shareList(env, check, await library(env).accessList(user, decodeURIComponent(access[1]!))));
  if (access && method === 'POST') {
    const room = decodeURIComponent(access[1]!);
    const { members, person: target, username, invite, level } = await body<{ members?: unknown; person?: unknown; username?: unknown; invite?: unknown; level?: unknown }>(request);
    if (members !== undefined) {
      if (!isMembersGet(members)) throw new Error('Send what everyone gets as edit, view or none.');
      await library(env).setMembers(user, room, members);
      return json(await shareList(env, check, await library(env).accessList(user, room)));
    }
    if (level !== null && !isLevel(level)) throw new Error('Send the level as view, edit, review or full, or null to take it back.');
    if (typeof invite === 'string' && invite) return json(await shareList(env, check, await library(env).shareInvite(user, room, invite, level)));
    if (typeof username === 'string') {
      const login = username.trim().replace(/^@/, '');
      if (!isGitHubLogin(login)) throw new Error(`“${username.trim()}” isn’t a GitHub username: those have only letters, digits and single hyphens.`);
      if (level === null) throw new Error('Choose their level.');
      // Asked first, so nobody who may not share it with Guests can make Quillipi look people up on GitHub.
      await library(env).mayShareWithGuestsIn(user, room);
      const invitee = await lookUp(env, login);
      const { access: list } = await library(env).shareWith(user, room, invitee, level as Level);
      return json(list ? await shareList(env, check, list) : { gone: true });
    }
    if (typeof target !== 'string' || !target) throw new Error('Say whose access to change.');
    const list = await library(env).grant(user, room, target, level);
    return json(list ? await shareList(env, check, list) : { gone: true });
  }
  // Deleting a notebook (since 0.10.3): what its dialog says, then deleting it with its name typed.
  const remove = /^\/api\/notebooks\/([^/]+)\/delete$/.exec(path);
  if (remove && method === 'GET') return json(await library(env).deletePreview(user, decodeURIComponent(remove[1]!)));
  if (remove && method === 'POST') {
    const { name } = await body<{ name?: unknown }>(request);
    return json(await library(env).deleteNotebook(user, decodeURIComponent(remove[1]!), String(name ?? '')));
  }
  // Its backup to GitHub tried again at once, for Full access (since 0.10.3), as the Delete dialog suggests for one that stopped.
  const retry = /^\/api\/notebooks\/([^/]+)\/backup\/retry$/.exec(path);
  if (retry && method === 'POST') {
    const room = decodeURIComponent(retry[1]!);
    await library(env).mayManage(user, room);
    return json({ text: await env.NOTEBOOK.get(env.NOTEBOOK.idFromName(room)).retryMirror(room) });
  }
  const archive = /^\/api\/notebooks\/([^/]+)\/archive$/.exec(path);
  if (archive && method === 'POST') {
    const { archived } = await body<{ archived?: unknown }>(request);
    const card = await library(env).archive(decodeURIComponent(archive[1]!), archived !== false, user);
    return json((await library(env).cardsFor(user)).find((each) => each.id === card.id) ?? card);
  }
  // A notebook's own rule for AIs (since 0.11.0): `review` or `read`, or null to follow its organization's.
  const aiRule = /^\/api\/notebooks\/([^/]+)\/ai$/.exec(path);
  if (aiRule && method === 'POST') {
    const { rule } = await body<{ rule?: unknown }>(request);
    if (rule !== null && !isNotebookAiRule(rule)) throw new Error('Send the rule as review or read, or null for none.');
    const card = await library(env).setNotebookAi(user, decodeURIComponent(aiRule[1]!), rule);
    return json((await library(env).cardsFor(user)).find((each) => each.id === card.id) ?? card);
  }
  // Whose commits need review in a notebook (since 0.13.0): `ais` or `everyone`, or null for nobody's.
  const review = /^\/api\/notebooks\/([^/]+)\/review$/.exec(path);
  if (review && method === 'POST') {
    const { rule } = await body<{ rule?: unknown }>(request);
    if (rule !== null && !isReviewRule(rule)) throw new Error('Send the rule as ais or everyone, or null for none.');
    const card = await library(env).setReview(user, decodeURIComponent(review[1]!), rule);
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
  const person = /^\/api\/orgs\/([^/]+)\/people\/([^/]+)(\/remove)?$/.exec(path);
  if (person && method === 'POST') {
    const [id, target] = [decodeURIComponent(person[1]!), decodeURIComponent(person[2]!)];
    if (person[3]) {
      await library(env).removePerson(user, id, target);
      return json({ ok: true });
    }
    const { role } = await body<{ role?: unknown }>(request);
    return json(await library(env).setRole(user, id, target, String(role ?? '') as OrgRole));
  }
  const cancel = /^\/api\/orgs\/([^/]+)\/invites\/([^/]+)\/cancel$/.exec(path);
  if (cancel && method === 'POST') {
    await library(env).cancelInvite(user, decodeURIComponent(cancel[1]!), decodeURIComponent(cancel[2]!));
    return json({ ok: true });
  }
  // One of an organization's own keys (since 0.11.2), for its Owners and Admins: its name, mode or notebooks changed, or deleted.
  const orgKey = /^\/api\/orgs\/([^/]+)\/keys\/([^/]+)(\/delete)?$/.exec(path);
  if (orgKey && method === 'POST') {
    const [id, key] = [decodeURIComponent(orgKey[1]!), decodeURIComponent(orgKey[2]!)];
    if (orgKey[3]) {
      await library(env).deleteOrgKey(user, id, key);
      return json({ ok: true });
    }
    const { name, mode, notebooks } = await body<{ name?: unknown; mode?: unknown; notebooks?: unknown }>(request);
    if (name !== undefined && typeof name !== 'string') throw new Error('Send the key’s name as text.');
    if (mode !== undefined && !isAiMode(mode)) throw new Error('Send the mode as edit, review or read.');
    const rooms = notebookIds(notebooks);
    return json(await library(env).changeOrgKey(user, id, key, { ...(name !== undefined ? { name } : {}), ...(mode !== undefined ? { mode } : {}), ...(rooms !== undefined ? { notebooks: rooms } : {}) }));
  }
  const org = /^\/api\/orgs\/([^/]+)(\/delete|\/audit|\/people|\/invites|\/link|\/leave|\/rules|\/ai|\/ais|\/instructions|\/keys)?$/.exec(path);
  if (org) {
    const id = decodeURIComponent(org[1]!);
    if (method === 'GET' && org[2] === '/audit') return json(await library(env).auditLog(user, id, beforeOf(url)));
    // People (since 0.9.1): who is in it, and for its Owners and Admins the invites waiting, each with its link.
    if (method === 'GET' && org[2] === '/people') {
      const { people, invites } = await library(env).orgPeople(user, id);
      // The owner hears while the GitHub App is private, since invited people can't sign in then (0.9.2).
      const app = invites && check.standing === 'owner' ? await privateApp(env) : undefined;
      return json({ people, ...(invites ? { invites: await Promise.all(invites.map((invite) => orgInvite(env, invite, invite.byName))) } : {}), ...(app ? { githubApp: app } : {}) } satisfies OrgPeople);
    }
    if (method === 'POST' && org[2] === '/invites') {
      const { usernames, role } = await body<{ usernames?: unknown; role?: unknown }>(request);
      if (!Array.isArray(usernames) || !usernames.every((each) => typeof each === 'string')) throw new Error('Send the GitHub usernames as a list.');
      if (!isInviteRole(role)) throw new Error('Invite people as Members or Admins.');
      const logins = [...new Map(usernames.map((each) => each.trim().replace(/^@/, '')).filter(Boolean).map((each) => [each.toLowerCase(), each])).values()];
      if (!logins.length) throw new Error('Give at least one GitHub username.');
      if (logins.length > MAX_INVITES_AT_ONCE) throw new Error(`Invite at most ${MAX_INVITES_AT_ONCE} people at once.`);
      const bad = logins.find((each) => !isGitHubLogin(each));
      if (bad !== undefined) throw new Error(`“${bad}” isn’t a GitHub username: those have only letters, digits and single hyphens.`);
      // Only Owners and Admins invite, and Members when its rules let them (since 0.10.0), which is
      // checked again where the invites are kept; asked here first, so nobody else can make Quillipi
      // look people up on GitHub.
      const mine = (await library(env).orgsOf(user)).find((each) => each.id === id);
      if (!mine) throw new Error('No such organization.');
      if (!canInOrg(mine.role, 'invite', mine.rules)) throw new Error(`Only Owners and Admins of ${mine.name} invite people.`);
      if (mine.role === 'member' && role !== 'member') throw new Error(`Members of ${mine.name} invite people as Members.`);
      const invitees = await Promise.all(logins.map((each) => lookUp(env, each)));
      const made = await library(env).invitePeople(user, id, invitees, role);
      return json({ invites: await Promise.all(made.map((invite) => orgInvite(env, invite, me.name))) });
    }
    if (method === 'POST' && org[2] === '/link') {
      const { reset } = await body<{ reset?: unknown }>(request);
      return json(await orgInvite(env, await library(env).inviteLink(user, id, reset === true), me.name));
    }
    // What its Members may do (since 0.10.0): make notebooks, invite people, and what everyone gets in a new notebook.
    if (method === 'POST' && org[2] === '/rules') {
      const { makeNotebooks, invite, newNotebooks } = await body<{ makeNotebooks?: unknown; invite?: unknown; newNotebooks?: unknown }>(request);
      if ((makeNotebooks !== undefined && typeof makeNotebooks !== 'boolean') || (invite !== undefined && typeof invite !== 'boolean')) throw new Error('Send each rule as true or false.');
      if (newNotebooks !== undefined && !isMembersGet(newNotebooks)) throw new Error('Send what new notebooks give as edit, view or none.');
      return json(
        await library(env).setRules(user, id, {
          ...(makeNotebooks !== undefined ? { makeNotebooks } : {}),
          ...(invite !== undefined ? { invite } : {}),
          ...(newNotebooks !== undefined ? { newNotebooks } : {}),
        }),
      );
    }
    // What AIs may do in its notebooks (since 0.11.0): `mode`, `apps` (a list of names, or null for every app) and `keys`, each optional.
    if (method === 'POST' && org[2] === '/ai') {
      const { mode, apps, keys } = await body<{ mode?: unknown; apps?: unknown; keys?: unknown }>(request);
      return json(await library(env).setAiRules(user, id, { ...(mode !== undefined ? { mode } : {}), ...(apps !== undefined ? { apps } : {}), ...(keys !== undefined ? { keys } : {}) }));
    }
    // The AIs at work in it, for its Owners and Admins (since 0.11.0), its own keys among them (since 0.11.2).
    if (method === 'GET' && org[2] === '/ais') return json(await library(env).orgAis(user, id));
    // A key of its own, for a bot that works for it (since 0.11.2): made here, kept by the library only
    // as its fingerprint, and sent this once. Its notebooks: a list of its notebooks' IDs, or null for all.
    if (method === 'POST' && org[2] === '/keys') {
      const { name, mode, notebooks } = await body<{ name?: unknown; mode?: unknown; notebooks?: unknown }>(request);
      if (typeof name !== 'string') throw new Error('Send the key’s name as text.');
      if (!isAiMode(mode)) throw new Error('Send the mode as edit, review or read.');
      const rooms = notebookIds(notebooks);
      if (rooms === undefined) throw new Error('Send the notebooks as a list of IDs, or null for all of them.');
      const key = newKey();
      const made = await library(env).makeOrgKey(user, id, { name, mode, notebooks: rooms }, await fingerprint(key));
      return json({ key: made, secret: key });
    }
    // Its instructions for every notebook in it (since 0.11.0): everyone in it reads them; its Owners and Admins change them.
    if (method === 'GET' && org[2] === '/instructions') return json(await library(env).orgInstructions(user, id));
    if (method === 'POST' && org[2] === '/instructions') {
      const { text } = await body<{ text?: unknown }>(request);
      if (typeof text !== 'string') throw new Error('Send the instructions as text.');
      return json(await library(env).setOrgInstructions(user, id, text));
    }
    if (method === 'POST' && org[2] === '/leave') {
      await library(env).leave(user, id);
      return json({ ok: true });
    }
    // Deleting it, whatever it holds (since 0.10.3): what its dialog says, then deleting it with its name typed.
    if (method === 'GET' && org[2] === '/delete') return json(await library(env).orgDeletePreview(user, id));
    if (method === 'POST' && org[2] === '/delete') {
      const { name } = await body<{ name?: unknown }>(request);
      return json(await library(env).deleteOrg(user, id, String(name ?? '')));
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
async function notebookCall(request: Request, path: string, env: Env, { opened, gone, deleted }: SessionCheck, issued: number): Promise<Response> {
  const parsed = notebookPath(path);
  if (!parsed) return json({ error: 'Not found.' }, 404);
  // Someone who left the organization, or was removed, is told so (since 0.9.1); anyone else, of a notebook they can't see, nothing.
  if (!opened && gone) return json({ error: gone.how === 'left' ? `You left ${gone.org}, so its notebooks are out of reach.` : `You’re no longer in ${gone.org}: an Owner or Admin removed you.`, gone: true }, 403);
  // Deleted, for someone who could see it (since 0.10.3): what happened, and until when it can come back.
  if (!opened && deleted) return json({ error: deletedError(deleted), deleted }, 410);
  if (!opened) return json({ error: parsed.address.endsWith('/') ? 'Nothing is here.' : `No notebook "${parsed.address}".` }, 404);
  const url = new URL(request.url);
  url.pathname = `/api/n/${encodeURIComponent(opened.room)}${parsed.rest}`;
  // The room hears who it is, their level there and whose commits need review from the Worker alone (since 0.10.0 the level, and since 0.13.0 the rule).
  const answer = await env.NOTEBOOK.get(env.NOTEBOOK.idFromName(opened.room)).fetch(withPerson(new Request(url, request), { person: opened.person, issued }, opened.level, opened.review));
  // The notebook's address now, so the app can put it in the address bar when it came by an older one (since 0.9.1).
  if (answer.status === 101 || opened.address === parsed.address) return answer;
  const moved = new Response(answer.body, answer);
  moved.headers.set(ADDRESS_HEADER, encodeURIComponent(opened.address));
  return moved;
}

/** The header that names a notebook's address now, on the answer to a call made by an older one. */
export const ADDRESS_HEADER = 'quillipi-address';

/** What a deleted notebook's address says, in a sentence, beside the notice the app words itself (since 0.10.3). */
function deletedError({ kind, title, org, by, until, restore }: DeletedNotice): string {
  const days = daysLeft(until, Date.now());
  const time = `from Recently deleted for ${days === 1 ? '1 more day' : `${days} more days`}`;
  if (kind === 'org') return `${by} deleted ${org ?? title}, with its notebooks. ${restore ? 'You can restore it' : 'Its Owners can restore it'} ${time}.`;
  return `${by} deleted ${title}. ${restore ? 'You can restore it' : 'People with Full access to it can restore it'} ${time}.`;
}

/**
 * A notebook's Share list as the app gets it (since 0.10.2): each Guest's invite with its signed
 * link, and for the owner, while the GitHub App is private and a Guest waits, where to make it public.
 */
async function shareList(env: Env, check: SessionCheck, view: AccessView): Promise<NotebookAccess> {
  const { invited, ...rest } = view;
  if (!invited?.length) return rest;
  const links = await Promise.all(invited.map(async ({ version, ...invite }) => ({ ...invite, link: await inviteLink(env as Served, { id: invite.id, version }) })));
  const app = check.standing === 'owner' ? await privateApp(env) : undefined;
  return { ...rest, invited: links, ...(app ? { githubApp: app } : {}) };
}

/** An invite as People shows it, with its signed link, and a Guest's notebooks that the person looking may see (since 0.10.2). */
async function orgInvite(env: Env, invite: InviteRecord & { shared?: SharedNotebook[] }, byName: string): Promise<OrgInvite> {
  return {
    id: invite.id,
    kind: invite.kind,
    ...(invite.kind === 'person' && invite.person && invite.login ? { for: { id: invite.person, login: invite.login, ...(invite.name ? { name: invite.name } : {}) } } : {}),
    role: invite.role,
    ...(invite.shared?.length ? { notebooks: invite.shared } : {}),
    made: invite.made,
    ends: invite.ends,
    by: { id: invite.by, name: byName },
    link: await inviteLink(env as Served, invite),
    ...(invite.kind === 'link' ? { joined: invite.joined } : {}),
  };
}

/** The invites waiting for the person signed in, for Home and the Inbox. */
async function waitingInvites(env: Env, user: string): Promise<WaitingInvite[]> {
  const views: InviteView[] = await library(env).waiting(user);
  return Promise.all(views.map((view) => waitingInvite(env, view)));
}

/** One of them: a Guest's with its notebooks, which the invite names to them (since 0.10.2). */
async function waitingInvite(env: Env, { invite, org, by, notebooks }: InviteView): Promise<WaitingInvite> {
  return {
    id: invite.id,
    org: { id: org.id, slug: org.slug, name: org.name, colour: org.colour },
    role: invite.role,
    ...(notebooks?.length ? { notebooks: notebooks.map(({ title, level }) => ({ title, level })) } : {}),
    by,
    ends: invite.ends,
    link: await inviteLink(env as Served, invite),
  };
}

/** How long what GitHub said of the App's visibility holds: a private one is asked again soon, since its owner is about to change it. */
const PRIVATE_APP_RECHECK_MS = 60_000;
const PUBLIC_APP_RECHECK_MS = 24 * 60 * 60_000;

/**
 * Where the owner makes the GitHub App public, while it is private (since 0.9.2): GitHub lets only
 * the members of the account that owns a private App sign in to it, so the people invited would get
 * GitHub's 404. Asked of GitHub at most once a minute while private and once a day once public; when
 * GitHub can't be asked, nothing is said.
 */
async function privateApp(env: Env): Promise<OrgPeople['githubApp']> {
  const { GITHUB_APP_ID: appId, GITHUB_APP_PRIVATE_KEY: privateKey, GITHUB_OWNER: owner } = env;
  if (!appId || !privateKey || !owner) return undefined;
  const lib = library(env);
  let known = await lib.appVisibility();
  const stale = !known || Date.now() - known.at > (known.public ? PUBLIC_APP_RECHECK_MS : PRIVATE_APP_RECHECK_MS);
  if (stale) {
    try {
      const seen = await new GitHubApp({ appId, privateKey, owner, api: env.GITHUB_API }).visibility(new Budget(3));
      if (seen) {
        await lib.keepAppVisibility(seen);
        known = { ...seen, at: Date.now() };
      }
    } catch (error) {
      console.warn('Could not ask GitHub whether the GitHub App is public:', error);
    }
  }
  return known && !known.public ? { private: true, settings: appSettingsUrl(githubWeb(env), known) } : undefined;
}

/**
 * A GitHub account to invite, by its username, or why it can't be: none by that name, an
 * organization rather than a person, or GitHub not answering. Asked with the GitHub App's token
 * when it is set up, else with no key, which GitHub allows only a few times an hour.
 */
async function lookUp(env: Env, login: string): Promise<Invitee> {
  const found = await findPerson(env, login);
  if (found.kind === 'missing') throw new Error(`There is no GitHub account @${login}. Check the spelling.`);
  if (found.kind === 'unknown') throw new Error(`GitHub couldn’t be asked about @${login} just now (${found.reason}). Try again in a minute.`);
  if (found.kind === 'organization') throw new Error(`@${found.login} is a GitHub organization. Invite people by their own usernames.`);
  return { id: String(found.id), login: found.login, ...(found.name ? { name: found.name } : {}) };
}

async function findPerson(env: Env, login: string): Promise<Account> {
  const { GITHUB_APP_ID: appId, GITHUB_APP_PRIVATE_KEY: privateKey, GITHUB_OWNER: owner } = env;
  if (appId && privateKey && owner) {
    try {
      return (await new GitHubApp({ appId, privateKey, owner, api: env.GITHUB_API }).user(login, new Budget(4))) ?? { kind: 'missing' };
    } catch (error) {
      console.warn('Could not look a GitHub account up with the GitHub App; asking without a key:', error);
    }
  }
  return findAccount(login, env.GITHUB_API ? { api: env.GITHUB_API } : {});
}

/**
 * A notebook's address and the rest of the path in a call to it: `/api/o/acme/n/roadmap/section` →
 * acme/roadmap, /section. An organization's own address, `/api/o/acme`, names no notebook in it
 * (`acme/`): the app asks there what became of an organization that is none of yours (since 0.13.1).
 */
export function notebookPath(path: string): { address: string; rest: string } | undefined {
  const parts = path.split('/');
  try {
    if (parts[2] === 'n' && parts[3]) return { address: decodeURIComponent(parts[3]), rest: rest(parts, 4) };
    if (parts[2] === 'o' && parts[3] && parts.length === 4) return { address: `${decodeURIComponent(parts[3])}/`, rest: '' };
    if (parts[2] === 'o' && parts[3] && parts[4] === 'n' && parts[5]) return { address: `${decodeURIComponent(parts[3])}/${decodeURIComponent(parts[5])}`, rest: rest(parts, 6) };
  } catch {
    // a malformed escape names no notebook
  }
  return undefined;
}

function rest(parts: string[], from: number): string {
  return parts.length > from ? `/${parts.slice(from).join('/')}` : '';
}

/** The number a list's older page starts before (`?before=`), or undefined for its newest. */
function beforeOf(url: URL): number | undefined {
  const before = Number(url.searchParams.get('before') ?? '');
  return Number.isSafeInteger(before) && before > 0 ? before : undefined;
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
