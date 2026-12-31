/**
 * Who is where in a notebook's room (since 0.12.0, step T5a of Design: Teams, TD11): each open
 * page's place, and what the room passes on between pages: where everyone is, their text cursors,
 * their live words and their typing, and their pointers on drawings (since 0.12.1; core/live.ts).
 * AIs have no page: the notebook's info says where they are (core/ai-here.ts). Each page's place is
 * kept with its live connection (the WebSocket's attachment, which a room's nap keeps), never in
 * storage, and nothing here opens the notebook's engine, so a message about who is where costs a
 * room only a wake.
 *
 * Cursors, pointers, live words and typing go only to pages of other people in the same section: a
 * person's own windows already merge their saves, and nobody else there needs them. Live words and
 * typing come only from people who may write here, since only their words can be saved; anyone who
 * sees a drawing may point at it.
 *
 * Home's tiles show who has the notebook open: the room tells the library when the people with it
 * open change, and again before the library's word runs out (HERE_KEPT_MS), so a room that stops
 * without saying goodbye, as when Quillipi is updated, leaves no faces behind for long.
 */
import { type Caret, HERE_KEPT_MS, HERE_RENEW_MS, type HereEntry, type HerePerson, type Level, type LiveClientMessage, type LiveServerMessage, type NotebookHere, type Person, can, personColours, personKey } from '@inklog/core';

/** An open page as the room keeps it, with its live connection. */
export interface Page {
  person: Person;
  level: Level;
  /** The room's name for this connection, made when it connected, which tells two of one window apart. */
  conn: string;
  /**
   * The page's name for the others, what its cursor and live words go out with: its person and its
   * window, once it says which; until then, its connection's.
   */
  id: string;
  /** When it connected, so colours go by who came first. */
  since: number;
  /** Where it is, once it has said (a page from before 0.12.0 never says). */
  said?: true;
  section?: string;
  active?: boolean;
  /** Its person's text cursor in that section, as it last moved; none until they place it there. */
  caret?: Caret;
}

/** One live connection, as the room's object holds it: its page, kept through a nap, and a way to send. */
export interface PageSocket {
  page(): Page | undefined;
  keep(page: Page): void;
  send(text: string): void;
}

/** What the room passes on from one page in a second, at most: a typing page sends about four, one that draws about eight. */
const MAX_A_SECOND = 20;
/** The most people the room tells the library are in a notebook; Home's tile shows three. */
const MAX_PEOPLE = 20;
/** The most blocks one typing signal can name, as the engine takes them. */
const MAX_TYPING_BLOCKS = 100;

export interface RoomPresenceOptions {
  /** Everyone's live connections in the room now. */
  sockets(): PageSocket[];
  /** Tells the library who has the notebook open, for Home's tiles; nobody when it is empty. */
  report(here: NotebookHere | undefined): Promise<void>;
  /** What the room last told the library, kept through a nap: the people's keys and until when. */
  reported(): { people: string; until: number } | undefined;
  remember(reported: { people: string; until: number } | undefined): void;
  now?: () => number;
}

export class RoomPresence {
  /** How many messages each page sent in the current second, by its name, while the room is awake. */
  private sent = new Map<string, { second: number; count: number }>();
  private soon?: ReturnType<typeof setTimeout>;

  constructor(private readonly options: RoomPresenceOptions) {}

  /** A page connected: it hears who is here at once, before it says where it is. */
  opened(socket: PageSocket): void {
    safeSend(socket, JSON.stringify({ type: 'presence', here: this.here() } satisfies LiveServerMessage));
    void this.reportPeople();
  }

  /** A message about who is where from a page. Anything from a page with no person, as one from before 0.8.0, is ignored. */
  receive(socket: PageSocket, message: LiveClientMessage): void {
    const page = socket.page();
    if (!page) return;
    if (message.type === 'here') {
      const moved = page.section !== message.section;
      const next: Page = { ...page, said: true, active: message.active, ...(message.window ? { id: pageName(page.person, message.window) } : {}) };
      if (message.section === undefined) delete next.section;
      else next.section = message.section;
      if (moved) delete next.caret;
      socket.keep(next);
      // Its place is kept whatever it sends; past the limit the others hear of it a second later (since 0.14.0), all at once.
      if (!this.allowed(page.conn)) return this.broadcastSoon();
      this.broadcastPresence();
      if (moved && next.section !== undefined) this.sendCarets(socket, next);
      void this.reportPeople();
      return;
    }
    if (page.section !== message.section || !this.allowed(page.conn)) return;
    if (message.type === 'caret') {
      const next = { ...page };
      if (message.caret) next.caret = message.caret;
      else delete next.caret;
      socket.keep(next);
      this.relay(next, { type: 'caret', from: page.id, section: message.section, caret: message.caret });
      return;
    }
    // A pointer isn't kept, unlike a cursor, which rests: it moves on in a moment, and writing it down with each move would cost.
    if (message.type === 'pointer') return this.relay(page, { ...message, from: page.id });
    // Live words: only from someone who may write here.
    if (!can(page.level, 'write')) return;
    if (message.caret) socket.keep({ ...page, caret: message.caret });
    const { type: _type, ...words } = message;
    this.relay(page, { type: 'live', from: page.id, ...words });
  }

  /** The typing signal (since 0.7.1), passed on so the paragraph waits for the others too; the engine still gets it, for AIs. */
  typing(socket: PageSocket, section: unknown, blocks: unknown): void {
    const page = socket.page();
    if (!page || typeof section !== 'string' || page.section !== section || !can(page.level, 'write') || !Array.isArray(blocks)) return;
    const named = blocks.filter((block): block is string => typeof block === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(block)).slice(0, MAX_TYPING_BLOCKS);
    if (!named.length || !this.allowed(page.conn)) return;
    this.relay(page, { type: 'typing', from: page.id, section, blocks: named });
  }

  /** A page's person now has another level here (since 0.10.0): everyone hears whether they only view now. */
  levelChanged(): void {
    this.broadcastPresence();
  }

  /**
   * A page went: everyone else hears who is left, and the library too when its person had no other
   * page here. The room may still list a closing connection, so it is left out by its page's name.
   */
  closed(socket: PageSocket): void {
    const gone = socket.page()?.conn;
    this.sent.delete(gone ?? '');
    this.broadcastPresence(gone);
    void this.reportPeople(gone);
  }

  /**
   * Everyone's pages that said where they are, each with its person's colour, which goes by who came
   * first. A window with two connections, the old one not closed yet after a reconnection, is one page:
   * its newer connection's.
   */
  here(except?: string): HereEntry[] {
    const newest = new Map<string, Page>();
    for (const page of this.pages(except)) if (page.said) newest.set(page.id, page);
    const pages = [...newest.values()].sort((a, b) => a.since - b.since);
    const colours = personColours(pages.map((page) => personKey(page.person)));
    return pages.map((page) => ({
      id: page.id,
      person: herePerson(page.person),
      colour: colours.get(personKey(page.person)) ?? 0,
      ...(page.section !== undefined ? { section: page.section } : {}),
      active: page.active ?? true,
      ...(can(page.level, 'write') ? {} : { viewer: true as const }),
    }));
  }

  /** Every page in the room, by when it came; `except` names one to leave out. */
  private pages(except?: string): Page[] {
    return this.sockets(except)
      .map(({ page }) => page)
      .sort((a, b) => a.since - b.since);
  }

  /** Every connection with its page, but the one whose connection is named `except`. */
  private sockets(except?: string): { socket: PageSocket; page: Page }[] {
    return this.options.sockets().flatMap((socket) => {
      const page = socket.page();
      return page && page.conn !== except ? [{ socket, page }] : [];
    });
  }

  private broadcastPresence(except?: string): void {
    const text = JSON.stringify({ type: 'presence', here: this.here(except) } satisfies LiveServerMessage);
    for (const { socket } of this.sockets(except)) safeSend(socket, text);
  }

  /** Where everyone is, once, a second from now: for a page that says so far more often than a person moves. */
  private broadcastSoon(): void {
    this.soon ??= setTimeout(() => {
      this.soon = undefined;
      this.broadcastPresence();
    }, 1000);
  }

  /** The cursors already in a section, for a page that just opened it: other people's only. */
  private sendCarets(socket: PageSocket, page: Page): void {
    const carets = this.sockets(page.conn).flatMap(({ page: there }) => (there.said && there.section === page.section && there.caret && !samePerson(there.person, page.person) ? [{ from: there.id, caret: there.caret }] : []));
    if (carets.length) safeSend(socket, JSON.stringify({ type: 'carets', section: page.section!, carets } satisfies LiveServerMessage));
  }

  /** To every page of another person in the same section. */
  private relay(page: Page, message: LiveServerMessage): void {
    const text = JSON.stringify(message);
    for (const { socket, page: there } of this.sockets(page.conn)) if (there.said && there.section === page.section && !samePerson(there.person, page.person)) safeSend(socket, text);
  }

  /** At most MAX_A_SECOND messages a second from one page; the rest are dropped, since the next carries the same and more. */
  private allowed(page: string): boolean {
    const second = Math.floor(this.now() / 1000);
    const count = this.sent.get(page);
    if (!count || count.second !== second) {
      // Only this second's counts are kept, so the list never grows.
      for (const [other, counted] of this.sent) if (counted.second !== second) this.sent.delete(other);
      this.sent.set(page, { second, count: 1 });
      return true;
    }
    count.count += 1;
    return count.count <= MAX_A_SECOND;
  }

  /**
   * Tells the library who has the notebook open, when that changed or its word is about to run
   * out; nothing otherwise, so most messages cost the library nothing. A report that fails is tried
   * again with the next message.
   */
  private async reportPeople(except?: string): Promise<void> {
    let last: { people: string; until: number } | undefined;
    try {
      const people = uniquePeople(this.pages(except)).slice(0, MAX_PEOPLE);
      const keys = people.map(personKey).join(' ');
      const now = this.now();
      last = this.options.reported();
      if (!people.length) {
        if (!last?.people) return;
        this.options.remember(undefined);
        await this.options.report(undefined);
        return;
      }
      if (last && last.people === keys && last.until - now > HERE_RENEW_MS) return;
      const until = now + HERE_KEPT_MS;
      this.options.remember({ people: keys, until });
      await this.options.report({ people, until });
    } catch (error) {
      // Home's faces are the only thing that waits: the next message tries again.
      try {
        this.options.remember(last);
      } catch {
        // nothing kept, so the next message reports anyway
      }
      console.error('Could not tell the library who is here:', error);
    }
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }
}

/**
 * A page's name for the others: its person's key and its window's ID, so no page of one person can
 * take a name of another's, and a window keeps its name when it connects again.
 */
export function pageName(person: Person, window: string): string {
  return `${personKey(person).replace(/[^A-Za-z0-9]/g, '')}-${window}`.slice(0, 80);
}

/** A person as the others in a notebook see them: never their email. */
export function herePerson(person: Person): HerePerson {
  return { ...(person.id ? { id: person.id } : {}), name: person.name, ...(person.login ? { login: person.login } : {}) };
}

/** Each person once, in the order they came. */
function uniquePeople(pages: readonly Page[]): HerePerson[] {
  const seen = new Set<string>();
  const people: HerePerson[] = [];
  for (const page of pages) {
    const person = herePerson(page.person);
    const key = personKey(person);
    if (seen.has(key)) continue;
    seen.add(key);
    people.push(person);
  }
  return people;
}

function samePerson(a: Person, b: Person): boolean {
  return a.id || b.id ? a.id === b.id : a.email === b.email;
}

function safeSend(socket: PageSocket, text: string): void {
  try {
    socket.send(text);
  } catch {
    // closed while sending
  }
}
