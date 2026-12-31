/**
 * Invites (since 0.9.1, step T2b of Design: Teams): the links Owners and Admins send, and the page
 * an invited person opens.
 *
 * An invite's link is its ID and a signature only this Quillipi can make: an HMAC, with the secret
 * that signs browsers' cookies, of the ID and the invite's version (orgs.ts). Nothing secret is
 * kept, so Owners and Admins can copy a link again whenever they like, and Reset, which raises the
 * version, stops every copy of the old link at once. A person's invite works only for the GitHub
 * account it waits for, whoever holds its link; the organization's link lets anyone in, as a
 * Member, until it ends after 7 days.
 *
 * Like a party's guest list at the door: a named invitation is checked against your ID, and the
 * plus-one card the host hands out lets in whoever carries it, until the host prints new ones.
 *
 * Since 0.10.2 a named invitation can also be a Guest's, for the notebooks someone shared with that
 * account: its page names them only to that account, signed in, and Join opens the first.
 *
 * - GET /invite/<id>.<signature> shows the invite: who sent it, to what, as what, which account
 *   would join; first Continue with GitHub, coming back here, for someone not signed in yet.
 * - POST /invite/<id>.<signature> joins, or says Not now. Only Quillipi's own pages may post it.
 * - GET /invite lists the invites waiting for the account signed in, for someone who signed in at
 *   Quillipi's address rather than from a link.
 *
 * These pages, like the sign-in page, run no scripts and can't be shown inside another site.
 */
import { library } from './door.js';
import type { Served } from './env.js';
import { type InviteView, mayEnter } from './library.js';
import type { InviteRecord } from './orgs.js';
import { AVATARS, invitePage, invitesPage, messagePage, pageHeaders } from './pages.js';
import { type Session, base64url, readSession } from './session.js';
import { githubWeb } from './sign-in.js';

/** Where invites are: /invite, and /invite/<id>.<signature>. */
export function isInvitePath(pathname: string): boolean {
  return pathname === '/invite' || pathname.startsWith('/invite/');
}

/** An invite's address, to send to whoever it is for. */
export async function inviteLink(env: Served, invite: Pick<InviteRecord, 'id' | 'version'>): Promise<string> {
  return new URL(`/invite/${await inviteToken(env, invite)}`, env.PUBLIC_URL).href;
}

/** `<id>.<signature>`: the part of an invite's address after /invite/. */
export async function inviteToken(env: Served, { id, version }: Pick<InviteRecord, 'id' | 'version'>): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await keyFor(env), message(id, version));
  return `${id}.${base64url(new Uint8Array(signature))}`;
}

/**
 * The invite an address names, while it lasts and only if its signature is this Quillipi's and for
 * its version now; undefined for anything else, so an ended, reset, cancelled or made-up link opens
 * nothing.
 */
export async function inviteAt(env: Served, path: string): Promise<{ view: InviteView; token: string } | undefined> {
  const token = path.startsWith('/invite/') ? path.slice('/invite/'.length) : '';
  const [id, signature, extra] = token.split('.');
  if (!id || !signature || extra !== undefined || !/^[a-z0-9]{1,16}$/.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return undefined;
  const view = await library(env).inviteView(id);
  if (!view) return undefined;
  // verify compares in constant time, so a signature can't be guessed byte by byte.
  const genuine = await crypto.subtle.verify('HMAC', await keyFor(env), fromBase64url(signature), message(id, view.invite.version));
  return genuine ? { view, token } : undefined;
}

/** Whether a sign-in coming back to `next` may let in this GitHub account for its invite: a link, or a person's invite for them. */
export async function inviteLetsIn(env: Served, next: string, person: string): Promise<boolean> {
  const found = await inviteAt(env, new URL(next, env.PUBLIC_URL).pathname);
  return Boolean(found && (found.view.invite.kind === 'link' || found.view.invite.person === person));
}

/** Answers /invite and /invite/<id>.<signature>. */
export async function invitePages(request: Request, env: Served, now = Date.now()): Promise<Response> {
  const url = new URL(request.url);
  const signedIn = await readSession(request, env, now);
  // Who is signed in, once the library says the session still stands: someone who signed out everywhere is no one.
  const check = signedIn && (await library(env).session(signedIn.session.user, signedIn.session.issued));
  const you = check && !check.ended ? signedIn.session : undefined;
  if (url.pathname === '/invite') return waitingPage(request, env, you, check ? mayEnter(check.standing) : false);
  const found = await inviteAt(env, url.pathname);
  if (!found) {
    return page(
      env,
      messagePage('This invite has ended', 'It was cancelled, replaced by a new link, or ended after 7 days. Ask whoever sent it for a new one.', [{ label: 'Open Quillipi', href: '/', primary: true }]),
      410,
    );
  }
  const { view, token } = found;
  const action = `/invite/${token}`;
  if (request.method === 'POST') return decide(request, env, you, view, action);
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { allow: 'GET, POST' } });
  if (you && (await library(env).orgsOf(you.user)).some((org) => org.id === view.org.id)) {
    return page(env, messagePage(`You’re in ${view.org.name}`, `You joined ${view.org.name} already, so this invite has nothing more to do.`, [{ label: `Open ${view.org.name}`, href: `/o/${encodeURIComponent(view.org.slug)}`, primary: true }]));
  }
  return page(
    env,
    invitePage({
      org: { name: view.org.name, colour: view.org.colour },
      by: view.by,
      role: view.invite.role,
      ...(view.notebooks ? { notebooks: view.notebooks.map(({ title, level }) => ({ title, level })) } : {}),
      action,
      owner: env.OWNER_NAME ?? env.GITHUB_USER_LOGIN ?? 'its owner',
      ...(you ? { you: { id: you.user, login: you.login } } : {}),
      ...(view.invite.kind === 'person' && view.invite.person ? { for: { id: view.invite.person, login: view.invite.login ?? 'someone else' } } : {}),
      github: githubWeb(env),
    }),
  );
}

/** Join or Not now, from the invite page itself, by the person signed in. */
async function decide(request: Request, env: Served, you: Session | undefined, view: InviteView, action: string): Promise<Response> {
  if (request.headers.get('origin') !== new URL(env.PUBLIC_URL).origin) return new Response('Answer an invite from Quillipi itself.', { status: 403 });
  if (!you) return redirect(action);
  const form = await request.formData().catch(() => new FormData());
  if (form.get('decision') !== 'join') {
    if (view.invite.kind === 'person') await library(env).decline(you.user, view.invite.id);
    return page(
      env,
      messagePage('Nothing changed', view.invite.kind === 'person' ? `You said no to joining ${view.org.name}. ${view.by} can invite you again.` : `You didn’t join ${view.org.name}. Open the link again within 7 days to join.`, [{ label: 'Open Quillipi', href: '/' }]),
    );
  }
  try {
    const org = await library(env).join(you.user, view.invite.id, view.invite.version);
    // A Guest goes straight to the notebook shared with them (since 0.10.2); anyone else to the organization's Home.
    if (org.opens) return redirect(appPath(org.opens));
    return redirect(`/o/${encodeURIComponent(org.slug)}?joined=1`);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return page(env, messagePage(`Couldn’t join ${view.org.name}`, error.message, [{ label: 'Open Quillipi', href: '/' }]), 409);
  }
}

/** GET /invite: the invites waiting for the account signed in. */
async function waitingPage(request: Request, env: Served, you: Session | undefined, member: boolean): Promise<Response> {
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { allow: 'GET' } });
  if (!you) return redirect('/signin?next=%2Finvite');
  const waiting = await library(env).waiting(you.user);
  if (waiting.length === 1) return redirect(`/invite/${await inviteToken(env, waiting[0]!.invite)}`);
  if (waiting.length > 1) {
    const invites = await Promise.all(waiting.map(async ({ invite, org, by }) => ({ org: org.name, by, ...(invite.role === 'guest' ? { guest: true } : {}), href: `/invite/${await inviteToken(env, invite)}` })));
    return page(env, invitesPage(invites));
  }
  return page(
    env,
    messagePage(
      'No invites wait for you',
      member ? `Nothing new waits for @${you.login} here.` : `Nothing waits for @${you.login} here now. Ask whoever invited you for a new link.`,
      member ? [{ label: 'Open Quillipi', href: '/', primary: true }] : [],
    ),
  );
}

/**
 * A page here, which may show GitHub's pictures of people; its forms post only here, and Continue
 * with GitHub's post to /signin goes on to GitHub, which a browser checks against the same list.
 */
function page(env: Served, html: string, status = 200): Response {
  return new Response(html, { status, headers: pageHeaders(new Headers(), [githubWeb(env)], [AVATARS]) });
}

/** A notebook's page in the app, from its address: `acme/roadmap` → /o/acme/n/roadmap. */
function appPath(address: string): string {
  const at = address.indexOf('/');
  if (at < 0) return `/n/${encodeURIComponent(address)}`;
  return `/o/${encodeURIComponent(address.slice(0, at))}/n/${encodeURIComponent(address.slice(at + 1))}`;
}

function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } });
}

/** What an invite's signature covers: its ID and its version, so a new version makes every older link stop. */
function message(id: string, version: number): Uint8Array {
  return new TextEncoder().encode(`quillipi invite\n${id}\n${version}`);
}

/** One key per secret, kept between requests, as session.ts keeps its own. */
const keys = new Map<string, Promise<CryptoKey>>();

function keyFor(env: Served): Promise<CryptoKey> {
  const secret = env.SESSION_SECRET;
  if (!secret) throw new Error('Quillipi has no secret to sign invites with yet: SESSION_SECRET is missing.');
  let key = keys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey('raw', new TextEncoder().encode(`invite:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    keys.clear();
    keys.set(secret, key);
  }
  return key;
}

function fromBase64url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
