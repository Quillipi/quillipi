/**
 * Who is in the open notebook, and where: every page the room says is here (since 0.12.0, step T5a;
 * core/live.ts), kept apart from the notebook's info since it changes far more often, and the AIs at
 * work here (since 0.12.1, step T5b; core/ai-here.ts), as that info last said. The faces in the tab
 * bar and on the tree, the cursors in the page and following someone all read it. Your own pages are
 * left out wherever people are shown: you see only other people; but your own AIs are shown.
 */
import { type AiHere, type AiNow, type HereEntry, type HerePerson, PEOPLE_COLOURS, type Person, aisNow, nextChange, personKey } from '@inklog/core';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { aiShort } from './makers';

/**
 * How long the page you follow may be gone before you stop following it: long enough for that page
 * to load again or its connection to come back, when it is the same page again (core/live.ts).
 */
export const FOLLOW_BACK_MS = 10_000;
/** An AI's colour, for its cursor and the bar while you follow it: Quillipi's orange for AIs, dark enough for white words (5.2:1). */
export const AI_COLOUR = '#c2410c';

interface HereState {
  /** Every page with the notebook open that has said where it is, as the room last said. */
  entries: HereEntry[];
  /** The AI chats at work here as the notebook's info last said, and when it came, by this device's clock (since 0.12.1). */
  ais: AiHere[];
  aisAt: number;
  /** The page or the AI chat you follow: your view goes where it goes. */
  following?: string;
  /** You look around yourself while you follow them (since 0.12.2): your view stays where you put it until Back. */
  paused: boolean;
  /** Whom you follow, as last seen, for the bar while they are away, and for this window once it loads again (since 0.12.1). */
  last?: LastSeen;
  /** A line that says what just happened to following, such as "You stopped following Priya Shah." */
  note?: string;
  set(entries: HereEntry[]): void;
  setAis(ais: AiHere[], at: number): void;
  follow(id: string | undefined, note?: string): void;
  /** You moved yourself: following waits (since 0.12.2; before, it ended). Nothing while you follow nobody. */
  lookAround(): void;
  /** Back to whom you follow, wherever they are now. */
  goBack(): void;
}

export const useHere = create<HereState>()((set) => ({
  entries: [],
  ais: [],
  aisAt: 0,
  paused: false,
  set: (entries) => set({ entries }),
  setAis: (ais, aisAt) => set({ ais, aisAt }),
  follow: (following, note) => set({ following, note, paused: false }),
  lookAround: () => set((state) => (state.following === undefined || state.paused ? state : { paused: true })),
  goBack: () => set({ paused: false }),
}));

/**
 * Until when an AI's latest edit is still coming in, word by word, in the section you have open, by its
 * chat (since 0.12.2): following it lets those words finish before going along to its next section.
 */
const comingIn = new Map<string, number>();

export function aiComesIn(id: string, until: number): void {
  comingIn.set(id, until);
}

/** How much longer its words are coming in here, in milliseconds; 0 when they are all there. */
export function stillComingIn(id: string | undefined): number {
  return Math.max(0, (id === undefined ? 0 : (comingIn.get(id) ?? 0)) - Date.now());
}

/** Forgets everyone when another notebook opens, or this one closes. */
export function resetHere(): void {
  comingIn.clear();
  useHere.setState({ entries: [], ais: [], aisAt: 0, following: undefined, paused: false, last: undefined, note: undefined });
}

// ---------------------------------------------------------------------------
// The AIs at work here (since 0.12.1)

/** The AI chats here now, by this device's clock, each by its name in short. */
export function aisHere(now = Date.now()): AiNow[] {
  const { ais, aisAt } = useHere.getState();
  return aisNow(ais, now - aisAt).map((ai) => ({ ...ai, name: aiShort(ai.name) }));
}

/** The same for a component, which draws again when one is done with what it did, fades or goes. */
export function useAis(): AiNow[] {
  const ais = useHere((state) => state.ais);
  const aisAt = useHere((state) => state.aisAt);
  const [, setTick] = useState(0);
  const next = nextChange(ais, Date.now() - aisAt);
  useEffect(() => {
    if (next === undefined) return;
    const timer = setTimeout(() => setTick((tick) => tick + 1), next + 50);
    return () => clearTimeout(timer);
  });
  return aisHere();
}

/** An AI here, once, however many of its chats are at work: with the one that called last, which following it follows. */
export interface AiFace {
  key: string;
  name: string;
  chat: AiNow;
  chats: AiNow[];
}

/** Each AI once, in the order they came: two chats of one app are one face, as two pages of a person are. */
export function aiFacesOf(ais: readonly AiNow[]): AiFace[] {
  const faces = new Map<string, AiFace>();
  for (const chat of ais) {
    const key = `${chat.of?.id ?? ''} ${chat.name}`;
    const face = faces.get(key);
    if (!face) faces.set(key, { key, name: chat.name, chat, chats: [chat] });
    else {
      face.chats.push(chat);
      if (chat.quiet < face.chat.quiet) face.chat = chat;
    }
  }
  return [...faces.values()];
}

/** What an AI is doing and where, in words, or did, once that is a while ago: "Writing in Pricing", "Reading Plan and Pricing", "Read Pricing", "In the notebook". */
export function aiWords(ai: AiNow, title: (section: string) => string | undefined): string {
  if (!ai.section) return 'In the notebook';
  const named = (section: string) => title(section) ?? 'a section';
  if (ai.doing === 'writing') return `${ai.busy ? 'Writing' : 'Wrote'} in ${named(ai.section)}`;
  const more = ai.sections.length - 2;
  const shown = ai.sections.slice(0, 2).map(named);
  return `${ai.busy ? 'Reading' : 'Read'} ${more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(' and ')}`;
}

// ---------------------------------------------------------------------------
// Whom you follow: another person's page, or an AI's chat

export interface Followed {
  id: string;
  name: string;
  colour: string;
  /** The section they are in; for a person none is the notebook's overview or settings, and for an AI, not known. */
  section?: string;
  ai?: AiNow;
  entry?: HereEntry;
}

/** What is kept of whom you follow while they are away. */
export type LastSeen = Pick<Followed, 'id' | 'name' | 'colour'> & { ai?: true };

/**
 * Whom this window follows outlives a reload of its own page (Karan, from T5a's live check): it is
 * kept in the window's session storage with its notebook, as the window's ID is (editor/drafts.ts),
 * and taken up again when the notebook opens; if they aren't seen in FOLLOW_BACK_MS, following stops
 * as when they leave. It goes when you stop following or leave the notebook. Looking around yourself
 * is kept with it (since 0.12.2), so a reload doesn't take you away from where you were.
 */
const FOLLOWING_KEY = 'inklog:following';

export function keepFollowing(notebook: string, last: LastSeen | undefined, paused = false): void {
  try {
    if (last) sessionStorage.setItem(FOLLOWING_KEY, JSON.stringify({ notebook, last, ...(paused ? { paused } : {}) }));
    else sessionStorage.removeItem(FOLLOWING_KEY);
  } catch {
    // a browser that keeps nothing: following ends with the page, as before 0.12.1
  }
}

export function takeUpFollowing(notebook: string): void {
  if (useHere.getState().following) return;
  try {
    const kept = JSON.parse(sessionStorage.getItem(FOLLOWING_KEY) ?? 'null') as { notebook?: unknown; last?: Partial<LastSeen>; paused?: unknown } | null;
    const { id, name, colour, ai } = kept?.last ?? {};
    if (kept?.notebook !== notebook || typeof id !== 'string' || typeof name !== 'string' || typeof colour !== 'string') return;
    useHere.setState({ following: id, paused: kept.paused === true, last: { id, name, colour, ...(ai ? { ai } : {}) }, note: undefined });
  } catch {
    // nothing kept that can be read
  }
}

/** The page or AI chat that goes by this name now, or none while it isn't here. */
export function followedNow(id: string | undefined, entries: readonly HereEntry[], ais: readonly AiNow[]): Followed | undefined {
  if (id === undefined) return undefined;
  const entry = entries.find((candidate) => candidate.id === id);
  if (entry) return { id, name: entry.person.name, colour: colourOf(entry), ...(entry.section !== undefined ? { section: entry.section } : {}), entry };
  const ai = ais.find((candidate) => candidate.id === id);
  return ai && { id, name: ai.name, colour: AI_COLOUR, ...(ai.section !== undefined ? { section: ai.section } : {}), ai };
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

/**
 * The follow bar's words: "Following Claude · writing in Pricing", or while you look around yourself
 * (since 0.12.2), "Claude is writing in Pricing", which the bar puts after "Looking around" where
 * there is room. `where` is what whereWords or aiWords say of them, or nothing while they, or this
 * page, reconnect.
 */
export function followWords(name: string, where: string | undefined, paused: boolean): string {
  const lower = where && where.charAt(0).toLowerCase() + where.slice(1);
  if (!paused) return `Following ${name} · ${lower ?? 'reconnecting'}`;
  // "In Pricing" and "Writing in Pricing" are what they do now; "Wrote in Pricing" and "Read Pricing" what they did.
  const is = !lower || /^(in|writing|reading) /.test(lower) ? 'is ' : '';
  return `${name} ${is}${lower ?? 'reconnecting'}`;
}

/** Where a page is, in words: "In Pricing", or "In the notebook" on its overview or settings; "· away" when it is behind other windows. */
export function whereWords(entry: HereEntry, title: (section: string) => string | undefined): string {
  const where = entry.section ? `In ${title(entry.section) ?? 'a section'}` : 'In the notebook';
  return entry.active ? where : `${where} · away`;
}
