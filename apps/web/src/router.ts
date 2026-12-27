/**
 * Where the app is, from its address, so back, forward and reload work and an address can be shared:
 *
 *   /                            your Home: your own notebooks
 *   /agents                      Agents
 *   /inbox                       the Inbox (since 0.13.1), a tab by its hash, as #reviews
 *   /n/<name>                    one of your own notebooks' overview
 *   /n/<name>/f/<a>/<b>          the overview of the folder a/b in it
 *   /n/<name>/s/<section>        a section, in the editor
 *   /n/<name>/review/<id>        a commit that waits for review, with every change it makes (since 0.13.0)
 *   /n/<name>/settings           the notebook's settings (since 0.10.0), a tab by its hash, as #access
 *   /o/<org>                     an organization's Home (since 0.9.0)
 *   /o/<org>/settings            its settings
 *   /o/<org>/n/<name>…           one of its notebooks, its folders and sections, as above
 *   /deleted, /o/<org>/deleted   a space's Recently deleted (since 0.10.3)
 *
 * A notebook's `id` in a route is its address (spaces.ts in core): `inklog` among your own, or
 * `acme/roadmap` in an organization, the same name AIs use.
 */
import { useSyncExternalStore } from 'react';

export type Route =
  | { page: 'home'; org?: string }
  | { page: 'agents' }
  | { page: 'inbox' }
  | { page: 'settings'; org: string }
  /** A space's Recently deleted (since 0.10.3): an organization's, or your own. */
  | { page: 'deleted'; org?: string }
  | { page: 'notebook'; id: string; folder: string }
  | { page: 'section'; id: string; section: string }
  /** A commit that waits for review, by its ID, or was answered lately (since 0.13.0). */
  | { page: 'review'; id: string; review: string }
  /** A notebook's settings; `tab` only goes into the address, as its hash. */
  | { page: 'notebook-settings'; id: string; tab?: string }
  | { page: 'unknown' };

export function parseRoute(pathname: string): Route {
  const parts = pathname.split('/').filter(Boolean).map(decode);
  if (parts.some((part) => part === undefined || part.includes('/'))) return { page: 'unknown' };
  const [first, ...more] = parts as string[];
  if (!first) return { page: 'home' };
  if (first === 'agents' && !more.length) return { page: 'agents' };
  if (first === 'inbox' && !more.length) return { page: 'inbox' };
  if (first === 'deleted' && !more.length) return { page: 'deleted' };
  if (first === 'n') return notebookRoute(more);
  if (first !== 'o' || !more[0]) return { page: 'unknown' };
  const [org, what, ...rest] = more as [string, ...string[]];
  if (!what) return { page: 'home', org };
  if (what === 'settings' && !rest.length) return { page: 'settings', org };
  if (what === 'deleted' && !rest.length) return { page: 'deleted', org };
  if (what !== 'n') return { page: 'unknown' };
  const route = notebookRoute(rest);
  return inNotebook(route) ? { ...route, id: `${org}/${route.id}` } : route;
}

/** A notebook's part of an address: its name, then a folder, a section, or a commit to review. */
function notebookRoute([id, kind, ...rest]: string[]): Route {
  if (!id) return { page: 'unknown' };
  if (!kind) return { page: 'notebook', id, folder: '' };
  if (kind === 'f' && rest.length) return { page: 'notebook', id, folder: rest.join('/') };
  if (kind === 's' && rest.length === 1) return { page: 'section', id, section: rest[0]! };
  if (kind === 'review' && rest.length === 1) return { page: 'review', id, review: rest[0]! };
  if (kind === 'settings' && !rest.length) return { page: 'notebook-settings', id };
  return { page: 'unknown' };
}

export function href(route: Route): string {
  switch (route.page) {
    case 'home':
      return route.org ? `/o/${encodeURIComponent(route.org)}` : '/';
    case 'unknown':
      return '/';
    case 'agents':
      return '/agents';
    case 'inbox':
      return '/inbox';
    case 'settings':
      return `/o/${encodeURIComponent(route.org)}/settings`;
    case 'deleted':
      return route.org ? `/o/${encodeURIComponent(route.org)}/deleted` : '/deleted';
    case 'notebook':
      return `${notebookPath(route.id)}${route.folder ? `/f/${route.folder.split('/').map(encodeURIComponent).join('/')}` : ''}`;
    case 'section':
      return `${notebookPath(route.id)}/s/${encodeURIComponent(route.section)}`;
    case 'review':
      return `${notebookPath(route.id)}/review/${encodeURIComponent(route.review)}`;
    case 'notebook-settings':
      return `${notebookPath(route.id)}/settings${route.tab ? `#${route.tab}` : ''}`;
  }
}

/** Where a notebook is in the app, from its address: /n/inklog, or /o/acme/n/roadmap. */
function notebookPath(address: string): string {
  const at = address.indexOf('/');
  if (at < 0) return `/n/${encodeURIComponent(address)}`;
  return `/o/${encodeURIComponent(address.slice(0, at))}/n/${encodeURIComponent(address.slice(at + 1))}`;
}

/** Whether a route is a page inside a notebook, whose `id` is then the notebook's address. */
export function inNotebook(route: Route): route is Extract<Route, { page: 'notebook' | 'section' | 'review' | 'notebook-settings' }> {
  return route.page === 'notebook' || route.page === 'section' || route.page === 'review' || route.page === 'notebook-settings';
}

/** The notebook a route is in, by its address, if any. */
export function notebookOf(route: Route): string | undefined {
  return inNotebook(route) ? route.id : undefined;
}

/** The organization a route is in, by its address: its Home, its settings or one of its notebooks; undefined for your own. */
export function orgOf(route: Route): string | undefined {
  if (route.page === 'home' || route.page === 'settings' || route.page === 'deleted') return route.org;
  const notebook = notebookOf(route);
  const at = notebook?.indexOf('/') ?? -1;
  return notebook && at > 0 ? notebook.slice(0, at) : undefined;
}

// The browser's side: the address now, and telling the app when it changes. Guarded, so the
// functions above can be tested without a browser.
const listeners = new Set<() => void>();
let current: Route = typeof location === 'undefined' ? { page: 'home' } : parseRoute(location.pathname);

function changed(): void {
  current = parseRoute(location.pathname);
  for (const listener of listeners) listener();
}

if (typeof window !== 'undefined') window.addEventListener('popstate', changed);

/**
 * Something that may take over a move to load the page afresh instead: a newer Quillipi is ready
 * (installable.ts). It answers whether it took the move.
 */
let takeOver: ((target: string) => boolean) | undefined;

export function takeOverMoves(handler: (target: string) => boolean): void {
  takeOver = handler;
}

/** Goes somewhere in the app, without reloading the page unless a newer Quillipi is waiting. */
export function navigate(to: Route | string, { replace = false } = {}): void {
  const target = typeof to === 'string' ? to : href(to);
  if (target === location.pathname || target === location.pathname + location.hash) return;
  if (takeOver?.(target)) return;
  go(target, replace);
}

/**
 * Tells every page to look again at where it is, with the address unchanged: Agents, which spans
 * every space, once the space it shows is chosen (since 0.11.0).
 */
export function lookAgain(): void {
  changed();
}

/** Goes somewhere in the app without reloading the page. */
export function go(target: string, replace = false): void {
  if (replace) history.replaceState(null, '', target);
  else history.pushState(null, '', target);
  scrollTo(0, 0);
  changed();
}

export function useRoute(): Route {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

function decode(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch {
    return undefined;
  }
}
