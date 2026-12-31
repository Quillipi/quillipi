/**
 * The pages a person sees outside the app: the first-time setup, the app's sign-in, the consent
 * page an AI app's sign-in shows, and short messages. They run no scripts and can't be shown
 * inside another site. They wear the app's look (its desk, white paper, violet accent and drop of
 * ink), so the first page a newcomer sees is already Quillipi.
 */
import type { ConsentDescription } from '@cloudflare/workers-oauth-provider';
import { AI_MODES, type InviteAs, LEVEL_WORDS, type Level, MODE_WORDS, orgInitials, tileGround, whereKept } from '@inklog/core';

/** Browsers reach this address over HTTPS alone for a year from each visit (since 0.14.0), as the app's files say too (apps/web/public/_headers). */
const HTTPS_ONLY = 'max-age=31536000';

/** Where GitHub serves people's pictures, which the invite page shows (since 0.9.1). */
export const AVATARS = 'https://avatars.githubusercontent.com';

/**
 * Headers for every page. A form may submit only here, and the redirect after it may go only to
 * GitHub or back to the app that asked, so `formTargets` lists those addresses. `images` are the
 * only places a page's pictures may come from, such as GitHub's for people's faces; none otherwise.
 */
export function pageHeaders(headers = new Headers(), formTargets: string[] = [], images: string[] = []): Headers {
  const formAction = ["'self'", ...formTargets.map(formSource)].join(' ');
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-store');
  const img = images.length ? `; img-src ${images.join(' ')}` : '';
  headers.set('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'${img}; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`);
  headers.set('x-frame-options', 'DENY');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('strict-transport-security', HTTPS_ONLY);
  // No address is sent to other sites. Within Quillipi it is, because a browser sends a form's Origin
  // only then: with no-referrer, Chrome sends "Origin: null", and the setup's forms check it.
  headers.set('referrer-policy', 'same-origin');
  return headers;
}

/**
 * How a page names an address in `form-action`: by its origin, or, for an app link such as
 * cursor://…, whose origin is "null" and would match nothing, by its scheme.
 */
function formSource(target: string): string {
  const url = new URL(target);
  return isAppLink(url) ? url.protocol : url.origin;
}

/** An address that opens an app on this computer by its own scheme (RFC 8252's private-use URI), such as cursor://…. */
export function isAppLink(url: URL): boolean {
  return url.protocol !== 'https:' && url.protocol !== 'http:';
}

/**
 * Asks whether this app may use the notebooks, and what it may do (since 0.7.4): Read and write,
 * picked first, Commits wait for you, or Read only. It names no notebook, since it is shown before
 * GitHub says who is signing in; an app already connected keeps what was chosen for it. Everything
 * about the app comes from the app, so it is escaped.
 */
export function consentPage(app: ConsentDescription, handle: string, owner: string): string {
  const name = escapeHtml(app.clientName);
  const origin = app.clientDomain
    ? `It is published by <strong>${escapeHtml(app.clientDomain)}</strong>.`
    : 'The app gave this name itself, so Quillipi can’t check it.';
  const redirect = new URL(app.redirectUri);
  const appLink = isAppLink(redirect);
  // An app link's host names no website, so it is shown with its scheme, such as cursor://anysphere.cursor-mcp.
  const target = appLink && redirect.host ? `${redirect.protocol}//${redirect.host}` : app.redirectHost;
  // Any program on the computer could be listening there, whatever name the app gave.
  const local =
    app.redirectIsLoopback || appLink
      ? '<p class="warning">Access goes to an app on this computer, such as Claude Code, Codex or Cursor. Continue only if you just started connecting from it.</p>'
      : '';
  return page(
    `Connect ${app.clientName} to Quillipi`,
    `<p><strong>${name}</strong> wants to use your Quillipi notebooks.</p>
    <p>${origin} Access will be sent to <strong>${escapeHtml(target)}</strong>.</p>
    ${local}
    <form method="post" action="/authorize">
      <input type="hidden" name="handle" value="${escapeHtml(handle)}">
      <fieldset class="choices">
        <legend>What it may do</legend>
        ${AI_MODES.map(
          (mode, index) => `<label class="choice"><input type="radio" name="mode" value="${mode}"${index === 0 ? ' checked' : ''}><span><strong>${MODE_WORDS[mode].name}</strong> <span>${MODE_WORDS[mode].text}</span></span></label>`,
        ).join('\n        ')}
      </fieldset>
      <p class="note">It can use every notebook you can; choose which on the Agents page. Already connected? It keeps what you chose for it there. Large deletions always wait for your review.</p>
      <div class="actions">
        <button type="submit" name="decision" value="approve" class="primary">Continue with GitHub</button>
        <button type="submit" name="decision" value="deny">Cancel</button>
      </div>
    </form>
    <p class="note">Only continue if you just added Quillipi as a connector yourself. GitHub then checks who you are: ${escapeHtml(owner)}, or someone in one of this Quillipi’s organizations.</p>`,
  );
}

export interface PageAction {
  label: string;
  href: string;
  primary?: boolean;
}

export function messagePage(title: string, text: string, actions: PageAction[] = []): string {
  const links = actions.length
    ? `<div class="actions">${actions.map((action) => `<a href="${escapeHtml(action.href)}"${action.primary ? ' class="primary"' : ''}>${escapeHtml(action.label)}</a>`).join('')}</div>`
    : '';
  return page(title, `<p>${escapeHtml(text)}</p>${links}`);
}

/** The app's sign-in: one card on the desk. `next` is where the browser goes afterwards, a path on this site. */
export function signInPage(next: string, owner: string): string {
  return page(
    'Sign in to Quillipi',
    `<form method="post" action="/signin">
      <input type="hidden" name="next" value="${escapeHtml(next)}">
      <div class="actions"><button type="submit" class="primary">Continue with GitHub</button></div>
    </form>
    <p class="note">This Quillipi belongs to ${escapeHtml(owner)}.</p>`,
  );
}

/**
 * Someone signed in to GitHub with an account that isn't let in: not the owner, in none of the
 * organizations here, and with no invite waiting (since 0.9.1; before, anyone but the owner).
 */
export function wrongAccountPage(login: string, owner: string, github: string): string {
  return messagePage(
    'This GitHub account isn’t in this Quillipi',
    `You’re signed in to GitHub as ${login}. Only ${owner} and the people invited to one of this Quillipi’s organizations can come in. Ask ${owner} or an Admin to invite @${login}, then open the invite link.`,
    [
      { label: 'Use another GitHub account', href: new URL('/logout', github).href },
      { label: 'Try again', href: '/signin', primary: true },
    ],
  );
}

/** For someone whose last organization here was deleted, and waits in Recently deleted (since 0.10.3): what happened, and that it may come back. */
export function orgDeletedPage(login: string, why: string): string {
  return messagePage('Your organization here was deleted', `You’re signed in to GitHub as ${login}. ${why}`, [{ label: 'Try again', href: '/signin', primary: true }]);
}

// Invites (since 0.9.1) ---------------------------------------------------------------------------

/** What the invite page shows (invite.ts works it out). */
export interface InviteCard {
  org: { name: string; colour: string };
  /** Who sent it, by name. */
  by: string;
  /** Member or Admin; or a Guest of `notebooks` (since 0.10.2). */
  role: InviteAs;
  /** A Guest's notebooks and their levels, named only to the account the invite waits for, once signed in. */
  notebooks?: readonly { title: string; level: Level }[];
  /** Where its forms post: /invite/<id>.<signature>. */
  action: string;
  /** The Quillipi's owner, whose Cloudflare and GitHub keep everything here. */
  owner: string;
  /** Who is signed in, if anyone. */
  you?: { id: string; login: string };
  /** For a person's invite: the GitHub account it waits for, by its number and its username when invited. */
  for?: { id: string; login: string };
  github: string;
}

/**
 * The invite page, as Karan chose it from previews on 2026-12-12: who invited you, to what, the role
 * in one sentence and which account joins, then Join; and what stays yours. Nothing about the
 * organization's notebooks or people shows before joining, so a forwarded link reveals nothing.
 * Not signed in yet, the same card offers Continue with GitHub, coming back here; signed in with
 * another account than a person's invite waits for, it says so.
 *
 * A Guest's invite (since 0.10.2) names the notebooks shared and the level only once the account it
 * waits for is signed in, so a forwarded link says no more than who invited whom, to what organization.
 */
export function invitePage(card: InviteCard): string {
  const org = escapeHtml(card.org.name);
  const guest = card.role === 'guest';
  // By their account's number (since 0.14.0): a username changes hands when its account is renamed.
  const theirs = Boolean(card.you && card.for?.id === card.you.id);
  // What the role gives, as Share and People say it (since 0.10.0, when each notebook says what Members get).
  const can =
    card.role === 'admin'
      ? `you have Full access to every one of ${org}’s notebooks and manage its people and settings, and your AIs can work there too.`
      : guest
        ? `you see only the notebooks shared with you in ${org}, and so do your AIs.`
        : `you can work in the notebooks open to everyone in ${org}, and in those shared with you, and so can your AIs.`;
  const tile = `<span class="org-tile" style="background: ${tileGround(card.org.colour)}" aria-hidden="true">${escapeHtml(orgInitials(card.org.name))}</span>`;
  const as = card.role === 'admin' ? 'an <strong>Admin</strong>' : guest ? 'a <strong>Guest</strong>' : 'a <strong>Member</strong>';
  const lead = `<div class="invite">${tile}<p><strong>${escapeHtml(card.by)}</strong> invited you ${guest && theirs && card.notebooks?.length ? guestTo(card.notebooks, org) : `as ${as}`}: ${can}</p></div>`;
  // A Guest has no notebooks of their own here (since 0.10.2), so only where everything is kept.
  const keep = `<p class="note">${guest ? '' : `Your own notebooks here stay yours: Quillipi shows them to nobody in ${org}. `}${escapeHtml(whereKept(card.owner))}</p>`;
  const signOut = (label: string, quiet = true) =>
    `<form method="post" action="/signout"><input type="hidden" name="next" value="${escapeHtml(card.action)}"><button type="submit"${quiet ? ' class="quiet"' : ''}>${label}</button></form>`;
  if (!card.you) {
    return page(
      `Join ${card.org.name}`,
      `${lead}
      ${card.for ? `<p class="note">This invite is for the GitHub account <strong>@${escapeHtml(card.for.login)}</strong>.</p>` : ''}
      <form method="post" action="/signin">
        <input type="hidden" name="next" value="${escapeHtml(card.action)}">
        ${card.for ? `<input type="hidden" name="login" value="${escapeHtml(card.for.login)}">` : ''}
        <div class="actions"><button type="submit" class="primary">Continue with GitHub</button></div>
      </form>
      <p class="note">Signed in to GitHub as someone else? <a href="${escapeHtml(new URL('/logout', card.github).href)}">Sign out of GitHub</a> first.</p>
      ${keep}`,
    );
  }
  // Their GitHub picture over their initial, which shows when the picture can't load: a page with no script can't swap a broken image.
  const face = `<span class="avatar" aria-hidden="true">${escapeHtml(card.you.login.charAt(0).toUpperCase() || '?')}<span style="background-image: url('${AVATARS}/u/${encodeURIComponent(card.you.id)}?s=64&amp;v=4')"></span></span>`;
  if (card.for && !theirs) {
    const [to, you] = [escapeHtml(card.for.login), escapeHtml(card.you.login)];
    const why =
      to.toLowerCase() === you.toLowerCase()
        ? `This invite is for another GitHub account, which was called <strong>@${to}</strong> when it was sent. Ask ${escapeHtml(card.by)} to invite you again.`
        : `This invite is for <strong>@${to}</strong>, and you’re signed in as <strong>@${you}</strong>. Sign in with @${to} to join.`;
    return page(
      `Join ${card.org.name}`,
      `${lead}
      <div class="problem" role="alert"><p>${why}</p></div>
      <div class="actions"><a href="${escapeHtml(new URL('/logout', card.github).href)}">Use another GitHub account</a>${signOut('Sign out of Quillipi', false)}</div>`,
    );
  }
  return page(
    `Join ${card.org.name}`,
    `${lead}
    <div class="account">${face}<span>Joining as <strong>@${escapeHtml(card.you.login)}</strong></span><span class="grow"></span>${signOut('Not you?')}</div>
    <form method="post" action="${escapeHtml(card.action)}">
      <div class="actions stack">
        <button type="submit" name="decision" value="join" class="primary">${guest ? 'Join as a Guest' : `Join ${org}`}</button>
        <button type="submit" name="decision" value="decline">Not now</button>
      </div>
    </form>
    ${keep}`,
  );
}

/**
 * Where a Guest's invite takes them, in its lead: one notebook with what they can do there ("to
 * Roadmap in Acme, as a Guest who can edit it"), or several, each with its level.
 */
function guestTo(notebooks: readonly { title: string; level: Level }[], org: string): string {
  if (notebooks.length === 1) {
    const [only] = notebooks;
    return `to <strong>${escapeHtml(only!.title)}</strong> in ${org}, as a <strong>Guest</strong> who ${LEVEL_WORDS[only!.level].name.toLowerCase()} it`;
  }
  const named = notebooks.map((each) => `<strong>${escapeHtml(each.title)}</strong> (${LEVEL_WORDS[each.level].name})`);
  return `to ${named.slice(0, -1).join(', ')} and ${named[named.length - 1]} in ${org}, as a <strong>Guest</strong>`;
}

/** Several invites waiting for the account signed in, each to open (GET /invite). */
export function invitesPage(invites: readonly { org: string; by: string; href: string; guest?: boolean }[]): string {
  return page(
    'Your invites',
    `<p>These organizations invited you. Open one to join it.</p>
    <div class="actions stack">${invites.map((invite) => `<a href="${escapeHtml(invite.href)}">${escapeHtml(invite.org)} <span class="muted">${invite.guest ? 'as a Guest, ' : ''}from ${escapeHtml(invite.by)}</span></a>`).join('')}</div>`,
  );
}

// The first-time setup -------------------------------------------------------------------------

/** What a step offers when it can't go on: a link (GitHub's pages open beside the setup), or a button that posts to the setup. */
export interface SetupAction {
  label: string;
  href?: string;
  form?: string;
  primary?: boolean;
  external?: boolean;
}

/** Everything the setup page shows (setup.ts works it out). */
export interface SetupView {
  /** The GitHub account named at deploy, the only one that can finish. */
  owner: string;
  /** Quillipi's address, the one the setup is done at. */
  address: string;
  /** GitHub's website. */
  github: string;
  /** Whether this browser has a setup in progress, which Start again throws away. */
  started: boolean;
  /** A name to suggest for the organization. */
  suggestion: string;
  organization?: string;
  /** The step that is open now; the ones before it are done. */
  step: 2 | 3 | 4;
  app?: { name: string; url: string };
  /** The form that takes the manifest to GitHub, while the App isn't made. */
  manifest?: { action: string; json: string };
  installUrl?: string;
  /** Installed and checked; only signing in is left. */
  installed?: boolean;
  /** What stopped the open step, shown in it. */
  problem?: { step: 2 | 3 | 4; text: string; actions: SetupAction[] };
}

/** The setup: one card with every step, the done ones ticked, the current one open. */
export function setupPage(view: SetupView): string {
  const host = new URL(view.address).host;
  const org = view.organization ? escapeHtml(view.organization) : '';
  const owner = escapeHtml(view.owner);
  const problem = (step: number) => (view.problem?.step === step ? problemBox(view.problem.text, view.problem.actions) : '');
  const steps: Step[] = [
    {
      title: 'Its address',
      done: `<code>${escapeHtml(host)}</code> · Claude and your browsers reach Quillipi here.`,
    },
    {
      title: 'An organization for your notebooks',
      done: `<a href="${escapeHtml(`${view.github}/${view.organization ?? ''}`)}" target="_blank" rel="noopener noreferrer">github.com/${org}</a>`,
      body: `<p>Each notebook gets a private GitHub repo there, with its whole history. Keep the organization for notebooks only: Quillipi’s App can reach every repo in it.</p>
        <p>GitHub makes one for free in about 30 seconds.</p>
        ${how([
          'The button opens GitHub’s page for a new organization, in a new tab.',
          'There, type a name for it and your email, choose <em>My personal account</em>, and press <em>Next</em>. If GitHub then asks you to add people, skip it.',
          'Come back to this tab and type the same name below.',
        ])}
        <div class="actions"><a class="button" href="${escapeHtml(`${view.github}/account/organizations/new?plan=free`)}" target="_blank" rel="noopener noreferrer">Make one on GitHub ${ARROW}</a></div>
        ${problem(2)}
        <form method="post" action="/setup/organization" class="field">
          <label for="organization">Its name</label>
          <div class="row">
            <input id="organization" name="organization" required maxlength="39" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${escapeHtml(view.suggestion)}" value="${org}">
            <button type="submit" class="primary">Continue</button>
          </div>
        </form>`,
    },
    {
      title: 'Quillipi’s GitHub App',
      done: view.app ? `<a href="${escapeHtml(view.app.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(view.app.name)}</a>, made in your organization` : '',
      body: view.manifest
        ? `<p>Quillipi reaches your notebooks’ repos through a GitHub App of its own, in ${org}. GitHub shows it filled in, and hands Quillipi its keys by itself. There is nothing to copy.</p>
          ${how([
            'The button takes you to GitHub, in this tab, with Quillipi’s App already filled in.',
            'There, press the green <em>Create GitHub App</em> button at the bottom.',
            'GitHub brings you back here by itself, to the last step.',
          ])}
          ${problem(3)}
          <form method="post" action="${escapeHtml(view.manifest.action)}">
            <input type="hidden" name="manifest" value="${escapeHtml(view.manifest.json)}">
            <div class="actions"><button type="submit" class="primary">Create the App on GitHub</button></div>
          </form>
          <p class="note">You need to be an owner of ${org}. If GitHub says <em>Page not found</em>, check that you are signed in to GitHub as ${owner}.</p>`
        : problem(3),
    },
    {
      title: 'Install it and sign in',
      body: `<p>Install the App on ${org} with <em>All repositories</em>, so it can reach each notebook’s repo. Then GitHub checks that you are ${owner}, and Quillipi opens.</p>
        ${how([
          'The button takes you to GitHub’s page for installing the App, in this tab.',
          'There, choose <em>All repositories</em> and press <em>Install</em>.',
          'GitHub brings you back, and Quillipi signs you in with GitHub by itself; if GitHub asks, press <em>Authorize</em>. Then your Quillipi opens.',
        ])}
        ${problem(4)}
        ${
          // A problem that offers its own way on replaces the step's button.
          view.problem?.step === 4 && view.problem.actions.length
            ? ''
            : view.installed
              ? `<form method="post" action="/setup/signin"><div class="actions"><button type="submit" class="primary">Sign in with GitHub</button></div></form>`
              : `<div class="actions"><a class="button primary" href="${escapeHtml(view.installUrl ?? '/setup')}">Install on ${org}</a></div>`
        }`,
    },
  ];

  const list = steps
    .map((step, index) => {
      const number = index + 1;
      const state = number < view.step ? 'done' : number === view.step ? 'current' : 'waiting';
      const mark = state === 'done' ? CHECK : String(number);
      const detail = state === 'done' ? `<p class="summary">${step.done ?? ''}</p>` : state === 'current' ? `<div class="body">${step.body ?? ''}</div>` : '';
      return `<li class="${state}"${state === 'current' ? ' aria-current="step"' : ''}>
        <span class="mark" aria-hidden="true">${mark}</span>
        <div class="step"><h2>${step.title}<span class="sr"> (${state === 'done' ? 'done' : state === 'current' ? 'now' : 'later'})</span></h2>${detail}</div>
      </li>`;
    })
    .join('');

  return page(
    'Set up your Quillipi',
    `<p class="lead">For the GitHub account <strong>${owner}</strong> · about 3 minutes</p>
    <p class="owner">That is the GitHub username given when this Quillipi was deployed (<code>GITHUB_USER_LOGIN</code>). Only that account can finish the setup, and this Quillipi is then theirs: they invite everyone else. Not yours? Change it in your Quillipi’s <code>wrangler.jsonc</code> and deploy again.</p>
    <ol class="steps">${list}</ol>
    <div class="foot">
      <p>${LOCK}<span>Your keys stay in your Cloudflare account and on GitHub. Nothing is sent anywhere else.</span></p>
      ${view.started ? '<form method="post" action="/setup/restart"><button type="submit" class="quiet">Start again</button></form>' : ''}
    </div>`,
    { wide: true },
  );
}

/** What a step's button does, said plainly before it: where it goes, what to press there, how it comes back. */
function how(lines: string[]): string {
  return `<div class="how"><p class="how-title">What happens</p><ol>${lines.map((line) => `<li>${line}</li>`).join('')}</ol></div>`;
}

interface Step {
  title: string;
  /** What a done step shows, one line. */
  done?: string;
  /** What the open step shows. */
  body?: string;
}

function problemBox(text: string, actions: SetupAction[]): string {
  const buttons = actions
    .map((action) =>
      action.form
        ? `<form method="post" action="${escapeHtml(action.form)}"><button type="submit"${action.primary ? ' class="primary"' : ''}>${escapeHtml(action.label)}</button></form>`
        : `<a class="button${action.primary ? ' primary' : ''}" href="${escapeHtml(action.href ?? '/setup')}"${action.external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(action.label)}${action.external ? ` ${ARROW}` : ''}</a>`,
    )
    .join('');
  return `<div class="problem" role="alert"><p>${escapeHtml(text)}</p>${buttons ? `<div class="actions">${buttons}</div>` : ''}</div>`;
}

const CHECK = '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ARROW = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 3.5h6.5V10M12.5 3.5l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="sr"> (opens in a new tab)</span>';
const LOCK = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

/**
 * Every page is one paper card on the desk, in the app's colours (apps/web/src/index.css): the
 * desk, white paper, violet for the main action, and Quillipi's drop of ink. The system's own font
 * stands in for the app's Inter, which these pages, sent by the Worker, don't load.
 *
 * `title` is plain text, such as an app's own name, and is escaped here for both the tab and the
 * heading (since 0.8.1). Before, callers escaped it and the tab's copy had its tags taken out by a
 * pattern, which a title with a `<` and no `>` after it could slip past.
 */
function page(title: string, body: string, { wide = false } = {}): string {
  const heading = escapeHtml(title);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#edecf2">
<title>${heading}</title>
<style>
  :root { --desk: #edecf2; --paper: #ffffff; --surface: #f6f5fa; --ink: #1b1826; --muted: #6a677d; --faint: #6e6b82; --line: #eceaf2; --line-strong: #dcd9e6; --field: #8a879d; --accent: #7350f2; --accent-strong: #6340e6; --accent-soft: #f4f1fe; --on-accent: #ffffff; --warning: #a5590b; --problem: #b42318; --problem-soft: #fef1f0; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom)); background: var(--desk); color: var(--ink); font: 15px/1.55 system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased; }
  main { width: min(${wide ? 560 : 420}px, 100%); margin: 24px 0; padding: 32px; background: var(--paper); border-radius: 24px; box-shadow: 0 18px 50px -12px rgb(27 24 38 / 22%), 0 0 0 1px rgb(27 24 38 / 6%); }
  .brand { display: flex; align-items: center; gap: 8px; color: var(--accent); font-weight: 650; letter-spacing: -0.01em; }
  .brand span { color: var(--ink); }
  h1 { font-size: 1.45rem; line-height: 1.25; margin: 18px 0 4px; letter-spacing: -0.02em; font-weight: 650; }
  p { margin: 10px 0; }
  a { color: var(--accent); text-underline-offset: 3px; }
  code { font: 13px ui-monospace, 'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 1px 6px; }
  em { font-style: normal; font-weight: 600; }
  .lead { color: var(--muted); margin: 0 0 6px; }
  .lead strong { color: var(--ink); font-weight: 650; }
  .owner { color: var(--muted); font-size: 0.875rem; margin: 0 0 18px; }
  .how { margin-top: 12px; padding: 12px 14px; border-radius: 12px; background: var(--surface); font-size: 0.875rem; }
  .how-title { margin: 0 0 4px; color: var(--ink); font-weight: 600; }
  .how ol { margin: 0; padding-left: 20px; }
  .how li + li { margin-top: 2px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
  .actions form { display: contents; }
  button, .actions a, a.button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: 1; min-height: 44px; padding: 10px 16px; border: 1px solid var(--line-strong); border-radius: 12px; background: var(--paper); color: var(--ink); font: inherit; font-weight: 550; text-align: center; text-decoration: none; cursor: pointer; transition: background-color 150ms, border-color 150ms; }
  button:hover, .actions a:hover, a.button:hover { background: var(--surface); }
  button.primary, .actions a.primary, a.button.primary { flex: 2; border-color: var(--accent); background: var(--accent); color: var(--on-accent); box-shadow: 0 6px 16px -8px rgb(115 80 242 / 70%); }
  button.primary:hover, .actions a.primary:hover, a.button.primary:hover { background: var(--accent-strong); }
  button:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  button.quiet { flex: none; white-space: nowrap; min-height: 36px; padding: 6px 10px; border-color: transparent; background: none; color: var(--muted); font-weight: 500; }
  button.quiet:hover { color: var(--ink); background: var(--surface); }
  .warning { color: var(--warning); }
  .choices { margin: 16px 0 0; padding: 0; border: 0; display: grid; gap: 8px; }
  .choices legend { padding: 0; margin-bottom: 8px; font-size: 0.875rem; font-weight: 600; }
  .choice { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border: 1px solid var(--line-strong); border-radius: 12px; cursor: pointer; font-size: 0.9375rem; line-height: 1.4; }
  .choice:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
  .choice input { flex: none; width: 18px; height: 18px; min-height: 0; margin: 1px 0 0; padding: 0; accent-color: var(--accent); }
  .choice strong { font-weight: 600; }
  .choice span span { color: var(--muted); }
  .note { color: var(--muted); font-size: 0.875rem; margin-top: 16px; }
  .steps { list-style: none; margin: 0; padding: 0; }
  .steps > li { position: relative; display: flex; gap: 14px; padding: 0 0 22px; }
  .steps > li:not(:last-child)::before { content: ''; position: absolute; left: 13px; top: 32px; bottom: 4px; width: 2px; border-radius: 1px; background: var(--line); }
  .steps > li.done:not(:last-child)::before { background: var(--accent); opacity: 0.35; }
  .mark { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; font-size: 13px; font-weight: 650; color: var(--faint); border: 2px solid var(--line-strong); background: var(--paper); }
  .done .mark { color: var(--on-accent); background: var(--accent); border-color: var(--accent); }
  .current .mark { color: var(--accent); border-color: var(--accent); background: var(--accent-soft); box-shadow: 0 0 0 4px rgb(115 80 242 / 12%); }
  .step { flex: 1; min-width: 0; padding-top: 3px; }
  .step h2 { margin: 0; font-size: 1rem; line-height: 1.4; font-weight: 600; letter-spacing: -0.005em; }
  .waiting h2 { color: var(--muted); font-weight: 500; }
  .summary { margin: 2px 0 0; color: var(--muted); font-size: 0.875rem; overflow-wrap: anywhere; }
  .body { color: #3b3850; font-size: 0.9375rem; }
  .body .actions a, .body a.button { flex: none; }
  .field { margin-top: 18px; }
  .field label { display: block; font-size: 0.875rem; font-weight: 600; margin-bottom: 6px; }
  .row { display: flex; gap: 8px; }
  .row button { flex: none; }
  input { flex: 1; min-width: 0; min-height: 44px; padding: 10px 12px; border: 1px solid var(--field); border-radius: 12px; font: inherit; font-size: 16px; color: var(--ink); background: var(--paper); }
  input::placeholder { color: var(--faint); }
  .problem { margin: 14px 0 0; padding: 12px 14px; border-radius: 12px; background: var(--problem-soft); color: var(--problem); font-size: 0.875rem; border: 1px solid rgb(180 35 24 / 14%); }
  .problem p { margin: 0; }
  .problem .actions { margin-top: 10px; }
  .problem .actions a, .problem button { min-height: 40px; flex: none; }
  @media (pointer: coarse) { button.quiet, .problem .actions a, .problem button { min-height: 44px; } }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 4px; padding-top: 16px; border-top: 1px solid var(--line); color: var(--muted); font-size: 0.8125rem; }
  .foot p { display: flex; gap: 8px; align-items: flex-start; margin: 0; }
  .foot svg { flex: none; margin-top: 2px; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .invite { display: flex; gap: 14px; align-items: flex-start; margin-top: 6px; }
  .invite p { margin: 2px 0 0; }
  .org-tile { flex: none; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 13px; color: #fff; font-weight: 650; font-size: 17px; letter-spacing: -0.02em; box-shadow: inset 0 1px 0 rgb(255 255 255 / 28%), 0 1px 2px rgb(27 24 38 / 18%); }
  .account { display: flex; align-items: center; gap: 10px; margin-top: 18px; padding: 10px 12px; border-radius: 12px; background: var(--surface); font-size: 0.9375rem; }
  .account form { display: contents; }
  .avatar { position: relative; flex: none; display: grid; place-items: center; width: 32px; height: 32px; overflow: hidden; border-radius: 50%; background: linear-gradient(135deg, #8468ec, #5f3ce0); color: #fff; font-weight: 600; font-size: 13px; }
  .avatar span { position: absolute; inset: 0; background-position: center; background-size: cover; }
  .grow { flex: 1; }
  .actions.stack { flex-direction: column; }
  .actions.stack > * { flex: none; }
  .muted { color: var(--muted); font-weight: 450; }
  @media (max-width: 480px) { main { padding: 24px 20px; border-radius: 20px; } .row { flex-direction: column; } .foot { flex-direction: column; align-items: flex-start; } }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>
</head>
<body>
<main>
  <div class="brand"><svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path d="M16 3c5 7 9 11.5 9 16.5a9 9 0 0 1-18 0C7 14.5 11 10 16 3z" fill="currentColor"/></svg><span>Quillipi</span></div>
  <h1>${heading}</h1>
  ${body}
</main>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}
