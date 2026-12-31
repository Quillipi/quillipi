/**
 * What the page you are on is called, from its address (since 0.14.0): for the browser's tab and its
 * history, where every page was only "Quillipi", and for screen readers as you come to it (aloud.tsx).
 */
import type { RepoInfo } from '@inklog/core';
import type { Route } from './router';
import { folderName } from './tree/model';

/** What the names come from: the open notebook, once it has loaded, and your organizations. */
export interface Known {
  info?: Pick<RepoInfo, 'name' | 'sections' | 'tree'>;
  orgs: readonly { slug: string; name: string }[];
}

/** The page's own name, and what it is part of: its notebook or organization. */
export function pageName(route: Route, { info, orgs }: Known): { name: string; within?: string } {
  const orgNamed = (slug: string | undefined) => orgs.find((org) => org.slug === slug)?.name ?? slug;
  switch (route.page) {
    case 'home':
      return { name: 'Home', within: orgNamed(route.org) };
    case 'agents':
      return { name: 'Agents' };
    case 'inbox':
      return { name: 'Inbox' };
    case 'deleted':
      return { name: 'Recently deleted', within: orgNamed(route.org) };
    case 'settings':
      return { name: 'Settings', within: orgNamed(route.org) };
    case 'unknown':
      return { name: 'Nothing is here' };
  }
  // In a notebook: by its address until it has loaded.
  const notebook = info?.name ?? route.id;
  switch (route.page) {
    case 'notebook':
      return route.folder ? { name: folderName(info?.tree ?? [], route.folder), within: notebook } : { name: notebook };
    case 'section':
      return { name: info?.sections.find((section) => section.id === route.section)?.title ?? route.section, within: notebook };
    case 'review':
      return { name: 'Review', within: notebook };
    case 'notebook-settings':
      return { name: 'Settings', within: notebook };
  }
}
