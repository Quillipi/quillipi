/**
 * Who has the open notebook open, and where (since 0.12.0, step T5a): every page the room says is
 * here (core/live.ts), kept apart from the notebook's info since it changes far more often. The
 * faces in the tab bar and on the tree, the cursors in the page and following someone all read it.
 * Your own pages are left out wherever people are shown: you see only other people.
 */
import { type HereEntry, type HerePerson, PEOPLE_COLOURS, type Person, personKey } from '@inklog/core';
import { create } from 'zustand';

/**
 * How long the page you follow may be gone before you stop following it: long enough for that page
 * to load again or its connection to come back, when it is the same page again (core/live.ts).
 */
export const FOLLOW_BACK_MS = 10_000;

interface HereState {
  /** Every page with the notebook open that has said where it is, as the room last said. */
  entries: HereEntry[];
  /** The page you follow: your view goes where it goes, until you move yourself. */
  following?: string;
  /** A line that says what just happened to following, such as "You stopped following Priya Shah." */
  note?: string;
  set(entries: HereEntry[]): void;
  follow(id: string | undefined, note?: string): void;
}

export const useHere = create<HereState>()((set) => ({
  entries: [],
  set: (entries) => set({ entries }),
  follow: (following, note) => set({ following, note }),
}));

/** Forgets everyone when another notebook opens, or this one closes. */
export function resetHere(): void {
  useHere.setState({ entries: [], following: undefined, note: undefined });
}

/** Whether a page is one of yours: the same GitHub number, or with none (a laptop), the same name. */
export function isMine(person: HerePerson, me: Pick<Person, 'id' | 'name'> | undefined): boolean {
  if (!me) return false;
  return person.id || me.id ? person.id === me.id : person.name === me.name;
}

/** Other people's pages, in the order they came. */
export function othersOf(entries: readonly HereEntry[], me: Pick<Person, 'id' | 'name'> | undefined): HereEntry[] {
  return entries.filter((entry) => !isMine(entry.person, me));
}

/** Other people's pages in one section. */
export function othersIn(entries: readonly HereEntry[], section: string, me: Pick<Person, 'id' | 'name'> | undefined): HereEntry[] {
  return othersOf(entries, me).filter((entry) => entry.section === section);
}

/** Whether someone else has this section in front of them now: only then do your cursor and words go out as you type. */
export function watched(entries: readonly HereEntry[], section: string, me: Pick<Person, 'id' | 'name'> | undefined): boolean {
  return othersIn(entries, section, me).some((entry) => entry.active);
}

/** A person here, once, with the page of theirs to show: in front of them if any is, else the latest. */
export interface HereFace {
  key: string;
  person: HerePerson;
  colour: string;
  /** Their page that counts: where they are, and what following them follows. */
  page: HereEntry;
  /** Every page of theirs here. */
  pages: HereEntry[];
}

/** Each other person once, in the order they came, with their page that counts. */
export function facesOf(entries: readonly HereEntry[], me: Pick<Person, 'id' | 'name'> | undefined): HereFace[] {
  const faces = new Map<string, HereFace>();
  for (const entry of othersOf(entries, me)) {
    const key = personKey(entry.person);
    const face = faces.get(key);
    if (!face) faces.set(key, { key, person: entry.person, colour: colourOf(entry), page: entry, pages: [entry] });
    else {
      face.pages.push(entry);
      if (entry.active || !face.page.active) face.page = entry;
    }
  }
  return [...faces.values()];
}

/** A page's colour, from the palette. */
export function colourOf(entry: Pick<HereEntry, 'colour'>): string {
  return PEOPLE_COLOURS[entry.colour % PEOPLE_COLOURS.length] ?? PEOPLE_COLOURS[0];
}

/** Where a page is, in words: "In Pricing", or "In the notebook" on its overview or settings; "· away" when it is behind other windows. */
export function whereWords(entry: HereEntry, title: (section: string) => string | undefined): string {
  const where = entry.section ? `In ${title(entry.section) ?? 'a section'}` : 'In the notebook';
  return entry.active ? where : `${where} · away`;
}
