/**
 * App-wide state. `useApp` is the open notebook: what it looks like, which sections are open and
 * what is shown; it starts afresh whenever another notebook opens. `useShelf` is everything around
 * the notebooks: who is signed in and, in the cloud, the library's cards, kept live.
 */
import {
  type Action,
  type DeletedItem,
  type HomeData,
  type Level,
  type Me,
  type NotebookCard,
  type Org,
  type RepoInfo,
  type ReviewRule,
  type Updates,
  type WaitingCommit,
  type WaitingInvite,
  can,
  type InboxNow,
  type Letter,
} from '@inklog/core';
import type { Closed } from './api';
import { useMemo } from 'react';
import { create } from 'zustand';
import { api } from './api';
import type { SaveState } from './editor/sync';
import { type InboxItem, countOf, waitsForYou } from './inbox';
import { keepRule, ruleHere, waitingForYou } from './review';
import { cardAt } from './spaces';
import { type Heading, moveTab } from './tree/model';

export type View = 'doc' | 'file' | 'agent';

interface AppState {
  /** The notebook open now, and its info once it has loaded. */
  notebook?: string;
  info?: RepoInfo;
  /** Quillipi closed the notebook open now on purpose (since 0.10.2), or it was deleted (since 0.10.3): its info is gone, and the side panel lists its space's notebooks. */
  ended?: boolean;
  /** When `info` arrived, by this device's clock: its times in milliseconds, such as an AI's time still at work, count from then. */
  infoAt: number;
  online: boolean;
  tabs: string[];
  active?: string;
  view: View;
  /** A commit shown read-only instead of the live section. */
  viewing?: string;
  /** A commit the margin compares against, instead of the last commit. */
  compareWith?: string;
  /** Whether the History panel shows, remembered; and a count that rises each time its commit message should take focus. */
  historyOpen: boolean;
  commitFocus: number;
  /** A new section or folder being named, and the folder it goes in ("" for the top). */
  naming?: Naming;
  /** The open section's save state, shown beside the tabs. */
  saveState: SaveState;
  /** The open section's headings, for its row in the tree, and the one being read now. */
  outline?: { section: string; headings: Heading[] };
  reading?: string;
  /** Tabs closed lately, newest last, so one can be opened again. */
  closed: string[];
  /**
   * When you opened this notebook before this time, for the bell's "since your last visit": null
   * the first time, undefined until the visit has been recorded.
   */
  visitedBefore?: number | null;
  /** The folders open in the tree, by path, remembered per notebook. */
  expanded: string[];
  /** Opens another notebook: its saved tabs come back, everything else starts afresh. */
  openNotebook(id: string | undefined): void;
  setInfo(info: RepoInfo): void;
  setOnline(online: boolean): void;
  open(id: string): void;
  close(id: string): void;
  setView(view: View): void;
  viewCommit(commit?: string): void;
  compare(commit?: string): void;
  /** Shows or hides the History panel; with `focus`, the caret goes to the commit message. */
  setHistoryOpen(open: boolean, focus?: boolean): void;
  setNaming(naming?: Naming): void;
  setSaveState(saveState: SaveState): void;
  setOutline(outline?: { section: string; headings: Heading[] }): void;
  setReading(reading?: string): void;
  moveTab(id: string, to: number): void;
  /** The tab closed most recently, if its section still exists. */
  reopen(): string | undefined;
  setExpanded(path: string, open: boolean): void;
}

export type Naming = { kind: 'section' | 'folder'; folder: string } | { kind: 'rename'; folder: string; name: string };

/** The open tabs are remembered per notebook, because one address serves several notebooks. */
const tabsKey = (id: string) => `inklog:${id}`;

function read(key: string): { tabs?: string[]; active?: string; expanded?: string[] } {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}');
  } catch {
    return {};
  }
}

const HISTORY_KEY = 'inklog:history';
/** From this width the History panel sits beside the page; below it, it lies over the page (Tailwind's `lg`). */
const HISTORY_BESIDE = 1024;

/**
 * The History panel starts open where there is room for it beside the page and the panel (1440 px),
 * and after that as it was left. Where it lies over the page it always starts closed.
 */
function historyStartsOpen(): boolean {
  if (window.innerWidth < HISTORY_BESIDE) return false;
  const saved = localStorage.getItem(HISTORY_KEY);
  return saved ? saved === 'open' : window.innerWidth >= 1440;
}

export const useApp = create<AppState>()((set, get) => ({
  online: false,
  infoAt: 0,
  tabs: [],
  view: 'doc',
  historyOpen: historyStartsOpen(),
  commitFocus: 0,
  saveState: 'saved',
  closed: [],
  expanded: [],
  openNotebook: (id) => {
    const saved = id ? read(tabsKey(id)) : {};
    set({
      notebook: id,
      info: undefined,
      ended: undefined,
      online: false,
      tabs: saved.tabs ?? [],
      active: saved.active,
      expanded: saved.expanded ?? [],
      closed: [],
      view: 'doc',
      viewing: undefined,
      compareWith: undefined,
      naming: undefined,
      saveState: 'saved',
      outline: undefined,
      reading: undefined,
      visitedBefore: undefined,
    });
  },
  setInfo: (info) =>
    set((state) => {
      // Drop tabs for sections that no longer exist.
      const ids = new Set(info.sections.map((section) => section.id));
      const tabs = state.tabs.filter((id) => ids.has(id));
      const active = state.active && ids.has(state.active) ? state.active : tabs[0];
      return { info: keepRule(info, state.info), infoAt: Date.now(), tabs, active };
    }),
  setOnline: (online) => set({ online }),
  open: (id) => set((state) => ({ active: id, tabs: state.tabs.includes(id) ? state.tabs : [...state.tabs, id], viewing: undefined })),
  close: (id) =>
    set((state) => {
      const tabs = state.tabs.filter((tab) => tab !== id);
      const index = state.tabs.indexOf(id);
      return {
        tabs,
        active: state.active === id ? (tabs[Math.max(0, index - 1)] ?? undefined) : state.active,
        closed: [...state.closed.filter((tab) => tab !== id), id].slice(-20),
      };
    }),
  setView: (view) => set({ view }),
  viewCommit: (viewing) => set({ viewing }),
  compare: (compareWith) => set({ compareWith, viewing: undefined }),
  setHistoryOpen: (historyOpen, focus = false) => {
    // Only a choice made beside the page is remembered: over the page, it is open just while it is used.
    if (window.innerWidth >= HISTORY_BESIDE) localStorage.setItem(HISTORY_KEY, historyOpen ? 'open' : 'closed');
    set((state) => ({ historyOpen, commitFocus: focus ? state.commitFocus + 1 : state.commitFocus }));
  },
  setNaming: (naming) => set({ naming }),
  setSaveState: (saveState) => set({ saveState }),
  setOutline: (outline) => set({ outline }),
  setReading: (reading) => set({ reading }),
  moveTab: (id, to) => set((state) => ({ tabs: moveTab(state.tabs, id, to) })),
  reopen: () => {
    const { closed, info } = get();
    const exists = new Set(info?.sections.map((section) => section.id));
    const id = [...closed].reverse().find((tab) => exists.has(tab));
    if (id) set((state) => ({ closed: state.closed.filter((tab) => tab !== id) }));
    return id;
  },
  setExpanded: (path, open) => set((state) => ({ expanded: open ? [...new Set([...state.expanded, path])] : state.expanded.filter((other) => other !== path) })),
}));

/**
 * Your level in the notebook open now (since 0.10.0), as its room says in its info: Full access
 * where there are no levels (a laptop). The app shows only what it lets you do (levels.ts).
 */
export function useLevel(): Level {
  return useApp((state) => state.info?.level ?? 'full');
}

/** Whether you may do this in the notebook open now. */
export function useCan(action: Action): boolean {
  return can(useLevel(), action);
}

/** Whose commits need review in the notebook open now (since 0.13.0, ruleHere in review.ts); none in a notebook of your own, or on a laptop. */
export function useReviewRule(): ReviewRule | undefined {
  const notebook = useApp((state) => state.notebook);
  const info = useApp((state) => state.info);
  const card = useShelf((state) => (notebook === undefined ? undefined : cardAt(state.cards, notebook)));
  return ruleHere(card, info);
}

/** The commits in the notebook open now that wait for you to answer them, the longest waiting first (since 0.13.0). */
export function useWaitingForYou(): WaitingCommit[] {
  const info = useApp((state) => state.info);
  const rule = useReviewRule();
  return useMemo(() => (info ? waitingForYou(info, rule) : []), [info, rule]);
}

// Written only when what is remembered changed, not on every keystroke's save state or scroll.
useApp.subscribe((state, before) => {
  if (!state.notebook) return;
  if (state.notebook === before.notebook && state.tabs === before.tabs && state.active === before.active && state.expanded === before.expanded) return;
  localStorage.setItem(tabsKey(state.notebook), JSON.stringify({ tabs: state.tabs, active: state.active, expanded: state.expanded }));
});

/** The notebook last open, for the rail's Notebook button. */
const LAST_KEY = 'inklog:last';

export function lastNotebook(): string | undefined {
  return localStorage.getItem(LAST_KEY) ?? undefined;
}

export function rememberNotebook(id: string): void {
  localStorage.setItem(LAST_KEY, id);
}

interface ShelfState {
  /** Which Quillipi this is: the cloud, with many notebooks, or the laptop, with one. */
  host?: 'cloud' | 'laptop';
  me?: Me;
  /** In the cloud, every notebook's card, kept live by the library's connection. */
  cards: NotebookCard[];
  /** Whether the cards have come in at least once, and whether Home's own data (with the last visit) has. */
  loaded: boolean;
  homeLoaded: boolean;
  /** Home's "since your last visit": the visit before this time the app was opened. */
  lastVisit?: number;
  default?: string;
  /** Whether an AI app has connected at least once: Home's Get started card asks until one has. */
  aiConnected: boolean;
  /** The AI that connected first, for Get started to name it. */
  firstAi?: string;
  /** A copy's update check, for Get started's Turn on updates; missing where there is no step. */
  updates?: Updates;
  /** The New notebook dialog, opened from the rail, Home, the switcher and the New tile. */
  creating: boolean;
  /** The organizations you are in (since 0.9.0), by name, kept live by the library's connection. */
  orgs: Org[];
  /** Make an organization's dialog, opened from the space switcher; and a notebook being moved to another space. */
  makingOrg: boolean;
  moving?: NotebookCard;
  /** Invites waiting for you to organizations you aren't in yet (since 0.9.1), kept live since 0.13.1. */
  invites: WaitingInvite[];
  /** Your Inbox's newest letters (since 0.13.1), kept live by the library's connection; missing until it has told of them. */
  inbox?: InboxNow;
  /** How many of your AI apps and keys can use the notebooks, for an organization's Connect your AI card (since 0.9.1); one that connects counts at once (since 0.14.0). */
  ais?: number;
  /** The organization whose Invite dialog is open, from its Home or People (since 0.9.1). */
  inviting?: Org;
  /** Quillipi closed Home's connection on purpose: you signed out everywhere, or may not come in any more (since 0.9.1). */
  closed?: Closed;
  /** What you may restore from Recently deleted, in every space, kept live by the library's connection (since 0.10.3). */
  deleted: DeletedItem[];
  /** The notebook whose Delete dialog is open, from its Settings, its overview's ··· or its card's on Home (since 0.10.3). */
  deleting?: NotebookCard;
  /** What you deleted just now, for the Undo line on the Home it leads to, by that Home's address (since 0.10.3). */
  justDeleted?: { item: DeletedItem; home: string };
  setHome(home: HomeData): void;
  setCards(cards: NotebookCard[]): void;
  putCard(card: NotebookCard): void;
  removeCard(id: string): void;
  setAiConnected(name?: string): void;
  setUpdates(updates: Updates | undefined): void;
  setCreating(creating: boolean): void;
  setOrgs(orgs: Org[]): void;
  putOrg(org: Org): void;
  removeOrg(id: string): void;
  setMakingOrg(making: boolean): void;
  setMoving(card?: NotebookCard): void;
  setInviting(org?: Org): void;
  setClosed(closed?: Closed): void;
  setDeleted(items: DeletedItem[]): void;
  setInbox(inbox: InboxNow): void;
  setInvites(invites: WaitingInvite[]): void;
  /** One item gone from Recently deleted, restored or erased, or one more come into it. */
  dropDeleted(id: string): void;
  addDeleted(item: DeletedItem): void;
  setDeleting(card?: NotebookCard): void;
  setJustDeleted(just?: { item: DeletedItem; home: string }): void;
}

export const useShelf = create<ShelfState>()((set) => ({
  cards: [],
  loaded: false,
  homeLoaded: false,
  aiConnected: false,
  creating: false,
  orgs: [],
  makingOrg: false,
  invites: [],
  deleted: [],
  setHome: ({ me, cards, lastVisit, default: fallback, aiConnected, firstAi, updates, orgs, invites, inbox, ais, deleted }) =>
    set({
      me,
      cards: sortCards(cards),
      loaded: true,
      homeLoaded: true,
      lastVisit,
      default: fallback,
      aiConnected,
      firstAi,
      updates,
      ...(orgs ? { orgs: sortOrgs(orgs) } : {}),
      invites: invites ?? [],
      inbox,
      ais,
      deleted: deleted ?? [],
    }),
  setCards: (cards) => set({ cards: sortCards(cards), loaded: true }),
  putCard: (card) => set((state) => ({ cards: sortCards([card, ...state.cards.filter((other) => other.id !== card.id)]) })),
  removeCard: (id) => set((state) => ({ cards: state.cards.filter((card) => card.id !== id) })),
  setAiConnected: (name) => set((state) => ({ aiConnected: true, firstAi: state.firstAi ?? name })),
  setUpdates: (updates) => set({ updates }),
  setCreating: (creating) => set({ creating }),
  setOrgs: (orgs) => set({ orgs: sortOrgs(orgs) }),
  putOrg: (org) => set((state) => ({ orgs: sortOrgs([org, ...state.orgs.filter((other) => other.id !== org.id)]) })),
  // Leaving or being removed takes its notebooks out of your sight with it (since 0.9.1).
  removeOrg: (id) => set((state) => ({ orgs: state.orgs.filter((org) => org.id !== id), cards: state.cards.filter((card) => !(card.space?.kind === 'org' && card.space.id === id)) })),
  setMakingOrg: (makingOrg) => set({ makingOrg }),
  setMoving: (moving) => set({ moving }),
  setInviting: (inviting) => set({ inviting }),
  setClosed: (closed) => set({ closed }),
  setDeleted: (deleted) => set({ deleted }),
  setInbox: (inbox) =>
    set((state) => {
      // An AI of yours that connected, or a key you made, since the letters this page had counts at once (since 0.14.0).
      const last = state.inbox ? (state.inbox.letters[0]?.id ?? 0) : Infinity;
      const more = inbox.letters.filter((letter) => letter.id > last && (letter.what === 'ai connected' || letter.what === 'key made')).length;
      return { inbox, ...(more && state.ais !== undefined ? { ais: state.ais + more } : {}) };
    }),
  setInvites: (invites) => set({ invites }),
  dropDeleted: (id) => set((state) => ({ deleted: state.deleted.filter((item) => item.id !== id) })),
  addDeleted: (item) => set((state) => ({ deleted: [item, ...state.deleted.filter((other) => other.id !== item.id)] })),
  setDeleting: (deleting) => set({ deleting }),
  setJustDeleted: (justDeleted) => set({ justDeleted }),
}));

/** Organizations by name, as the library lists them. */
function sortOrgs(orgs: Org[]): Org[] {
  return [...orgs].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
}

/**
 * Home's data, asked for once per app load, by Home or by Agents (for the default notebook):
 * the answer records a visit, so asking again would move "since your last visit" to now.
 */
let homeLoad: Promise<void> | undefined;

export function loadHome(): Promise<void> {
  homeLoad ??= api.home().then((home) => useShelf.getState().setHome(home));
  homeLoad.catch(() => {
    homeLoad = undefined;
  });
  return homeLoad;
}

const EMPTY_INBOX: InboxNow = { letters: [], unread: 0 };

/**
 * Your Inbox as the bell and its page draw it (since 0.13.1): what waits for you, from the cards and
 * your invites, and how much; the newest letters, and how many of all of them are new.
 */
export function useInbox(): { waits: InboxItem[]; count: number; letters: Letter[]; unread: number; older: boolean; known: boolean } {
  const cards = useShelf((state) => state.cards);
  const orgs = useShelf((state) => state.orgs);
  const invites = useShelf((state) => state.invites);
  const me = useShelf((state) => state.me?.id);
  const inbox = useShelf((state) => state.inbox);
  const loaded = useShelf((state) => state.loaded);
  const { letters, unread, older } = inbox ?? EMPTY_INBOX;
  return useMemo(() => {
    const waits = waitsForYou(cards, orgs, invites, me, Date.now());
    return { waits, count: countOf(waits), letters, unread, older: older === true, known: loaded && inbox !== undefined };
  }, [cards, orgs, invites, me, inbox, loaded]);
}

/** Marks one of your letters read, or with none named all of them: here at once, and on your other pages when the library has it. */
export function readLetters(id?: number): void {
  const { inbox, setInbox } = useShelf.getState();
  if (inbox) {
    const letters = inbox.letters.map((letter) => (id === undefined || letter.id === id ? { ...letter, read: true as const } : letter));
    setInbox({ ...inbox, letters, unread: id === undefined ? 0 : Math.max(0, inbox.unread - 1) });
  }
  // Not reached just now: the letter is new again on the next page that opens.
  api.readLetters(id).catch(() => {});
}

/** The notebook changed most recently first, as the library sends them. */
function sortCards(cards: NotebookCard[]): NotebookCard[] {
  return [...cards].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}
