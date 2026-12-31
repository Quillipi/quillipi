import { HERE_KEPT_MS, HERE_RENEW_MS, type Level, type LiveClientMessage, type LiveServerMessage, type NotebookHere, type NotebookSummary, type Person, personColours } from '@inklog/core';
import { describe, expect, it, vi } from 'vitest';
import { Library, type Rooms } from '../src/library.js';
import { type Page, type PageSocket, RoomPresence, pageName } from '../src/presence.js';
import { nodeSql } from './node-sql.js';

const KARAN: Person = { id: '583231', login: 'Ki-karan', name: 'Karan Bhutak', email: '583231+Ki-karan@users.noreply.github.com' };
const PRIYA: Person = { id: '9001', login: 'priya', name: 'Priya Shah', email: '9001+priya@users.noreply.github.com' };
const RAVI: Person = { id: '9002', login: 'ravi', name: 'Ravi Rao', email: '9002+ravi@users.noreply.github.com' };
const caret = (block: string, offset = 1) => ({ anchor: { block, offset }, head: { block, offset } });

/** A room with its pages, each a stand-in connection that keeps what it was sent; and the library's reports. */
function room({ now = { value: 1_800_000_000_000 } } = {}) {
  const sockets: (PageSocket & { got: LiveServerMessage[]; name: string })[] = [];
  const reports: (NotebookHere | undefined)[] = [];
  let reported: { people: string; until: number } | undefined;
  let failing = false;
  const presence = new RoomPresence({
    sockets: () => sockets,
    report: async (here) => {
      if (failing) throw new Error('The library is down.');
      reports.push(here);
    },
    reported: () => reported,
    remember: (value) => (reported = value),
    now: () => now.value,
  });
  const open = (name: string, person: Person, level: Level = 'edit') => {
    let page: Page = { person, level, conn: `c-${name}`, id: `p-${name}`, since: now.value + sockets.length };
    const got: LiveServerMessage[] = [];
    const socket = { name, got, page: () => page, keep: (next: Page) => (page = next), send: (text: string) => got.push(JSON.parse(text) as LiveServerMessage) };
    sockets.push(socket);
    presence.opened(socket);
    return socket;
  };
  const say = (socket: PageSocket, message: LiveClientMessage) => presence.receive(socket, message);
  const close = (socket: PageSocket) => {
    sockets.splice(sockets.indexOf(socket as (typeof sockets)[number]), 1);
    presence.closed(socket);
  };
  const clear = () => sockets.forEach((socket) => (socket.got.length = 0));
  return { presence, open, say, close, clear, reports, now, fail: (value: boolean) => (failing = value) };
}

const of = <T extends LiveServerMessage['type']>(got: LiveServerMessage[], type: T) => got.filter((message): message is Extract<LiveServerMessage, { type: T }> => message.type === type);

describe('who is where', () => {
  it('tells a page who is here as it connects, and everyone where each page is, with colours by who came first and no emails', () => {
    const notebook = room();
    const karan = notebook.open('karan', KARAN);
    expect(of(karan.got, 'presence')).toEqual([{ type: 'presence', here: [] }]);
    notebook.say(karan, { type: 'here', section: 'pricing', active: true });
    const priya = notebook.open('priya', PRIYA, 'view');
    // Priya hears Karan at once, before she says where she is.
    expect(of(priya.got, 'presence').at(-1)!.here).toEqual([{ id: 'p-karan', person: { id: '583231', name: 'Karan Bhutak', login: 'Ki-karan' }, colour: expect.any(Number), section: 'pricing', active: true }]);
    notebook.say(priya, { type: 'here', active: false });
    const here = of(karan.got, 'presence').at(-1)!.here;
    const colours = personColours(['583231', '9001']);
    expect(here).toEqual([
      { id: 'p-karan', person: { id: '583231', name: 'Karan Bhutak', login: 'Ki-karan' }, colour: colours.get('583231'), section: 'pricing', active: true },
      { id: 'p-priya', person: { id: '9001', name: 'Priya Shah', login: 'priya' }, colour: colours.get('9001'), active: false, viewer: true },
    ]);
    expect(JSON.stringify(karan.got)).not.toContain('noreply');
  });

  it('tells everyone when a page goes, and hears a level change', () => {
    const notebook = room();
    const karan = notebook.open('karan', KARAN);
    const priya = notebook.open('priya', PRIYA);
    notebook.say(karan, { type: 'here', section: 'pricing', active: true });
    notebook.say(priya, { type: 'here', section: 'pricing', active: true });
    notebook.close(priya);
    expect(of(karan.got, 'presence').at(-1)!.here.map((entry) => entry.id)).toEqual(['p-karan']);
    const ravi = notebook.open('ravi', RAVI);
    notebook.say(ravi, { type: 'here', active: true });
    ravi.keep({ ...ravi.page()!, level: 'view' });
    notebook.presence.levelChanged();
    expect(of(karan.got, 'presence').at(-1)!.here.find((entry) => entry.id === 'p-ravi')).toMatchObject({ viewer: true });
  });
});

describe('a page’s name', () => {
  it('is its person’s and its window’s, kept when it connects again, and one page while an old connection lingers', () => {
    const notebook = room();
    const karan = notebook.open('karan', KARAN);
    notebook.say(karan, { type: 'here', window: 'w1a2b3c4', section: 'pricing', active: true });
    expect(karan.page()!.id).toBe(pageName(KARAN, 'w1a2b3c4'));
    expect(pageName(KARAN, 'w1a2b3c4')).toBe('583231-w1a2b3c4');
    // The same window, connected again before the room heard the old connection close.
    const again = notebook.open('karan-again', KARAN);
    notebook.say(again, { type: 'here', window: 'w1a2b3c4', section: 'plan', active: true });
    const here = of(again.got, 'presence').at(-1)!.here;
    expect(here).toEqual([expect.objectContaining({ id: '583231-w1a2b3c4', section: 'plan' })]);
    // Another person can't take that name: theirs starts with their own key.
    const priya = notebook.open('priya', PRIYA);
    notebook.say(priya, { type: 'here', window: 'w1a2b3c4', active: true });
    expect(priya.page()!.id).toBe('9001-w1a2b3c4');
  });
});

describe('cursors, live words and typing', () => {
  function three() {
    const notebook = room();
    const karan = notebook.open('karan', KARAN);
    const karanPhone = notebook.open('karan-phone', KARAN);
    const priya = notebook.open('priya', PRIYA);
    const ravi = notebook.open('ravi', RAVI);
    for (const socket of [karan, karanPhone, priya]) notebook.say(socket, { type: 'here', section: 'pricing', active: true });
    notebook.say(ravi, { type: 'here', section: 'plan', active: true });
    notebook.clear();
    return { notebook, karan, karanPhone, priya, ravi };
  }

  it('passes a cursor to other people in the same section only, not to the person’s own other pages', () => {
    const { notebook, karan, karanPhone, priya, ravi } = three();
    notebook.say(karan, { type: 'caret', section: 'pricing', caret: caret('b1', 4) });
    expect(of(priya.got, 'caret')).toEqual([{ type: 'caret', from: 'p-karan', section: 'pricing', caret: caret('b1', 4) }]);
    expect(karanPhone.got).toEqual([]);
    expect(ravi.got).toEqual([]);
    // A cursor for a section the page isn't in is ignored.
    notebook.say(karan, { type: 'caret', section: 'plan', caret: caret('b9') });
    expect(ravi.got).toEqual([]);
  });

  it('gives a page that opens a section the cursors already there, and forgets a page’s cursor when it moves', () => {
    const { notebook, karan, ravi } = three();
    notebook.say(karan, { type: 'caret', section: 'pricing', caret: caret('b1', 4) });
    notebook.say(ravi, { type: 'here', section: 'pricing', active: true });
    expect(of(ravi.got, 'carets')).toEqual([{ type: 'carets', section: 'pricing', carets: [{ from: 'p-karan', caret: caret('b1', 4) }] }]);
    notebook.say(karan, { type: 'here', section: 'plan', active: true });
    expect(karan.page()!.caret).toBeUndefined();
  });

  it('passes on live words and typing from people who may write, to others in the section', () => {
    const { notebook, karan, karanPhone, priya, ravi } = three();
    notebook.say(karan, { type: 'live', section: 'pricing', base: 'run.4', blocks: [{ id: 'b1', type: 'p', text: '$29 a mon' }], caret: caret('b1', 10) });
    expect(of(priya.got, 'live')).toEqual([{ type: 'live', from: 'p-karan', section: 'pricing', base: 'run.4', blocks: [{ id: 'b1', type: 'p', text: '$29 a mon' }], caret: caret('b1', 10) }]);
    expect(karan.page()!.caret).toEqual(caret('b1', 10));
    expect(karanPhone.got).toEqual([]);
    expect(ravi.got).toEqual([]);
    notebook.presence.typing(karan, 'pricing', ['b1', 7, '<x>']);
    expect(of(priya.got, 'typing')).toEqual([{ type: 'typing', from: 'p-karan', section: 'pricing', blocks: ['b1'] }]);
  });

  it('passes a pointer on a drawing to the others in the section, a viewer’s too, and keeps it nowhere (0.12.1)', () => {
    const { notebook, karan, karanPhone, priya, ravi } = three();
    const { say, clear } = notebook;
    const kept = priya.page();
    const at = { x: 210, y: 131 };
    say(priya, { type: 'pointer', section: 'pricing', block: 'c1', at });
    say(priya, { type: 'pointer', section: 'plan', block: 'c1', at });
    say(priya, { type: 'pointer', section: 'pricing', block: 'c1', at: null });
    const passed = [
      { type: 'pointer', from: 'p-priya', section: 'pricing', block: 'c1', at },
      { type: 'pointer', from: 'p-priya', section: 'pricing', block: 'c1', at: null },
    ];
    expect(karan.got).toEqual(passed);
    expect(karanPhone.got).toEqual(passed);
    expect(priya.page()).toBe(kept);
    expect(ravi.got).toEqual([]);
    clear();
    priya.keep({ ...priya.page()!, level: 'view' });
    say(priya, { type: 'pointer', section: 'pricing', block: 'c1', at });
    expect(karan.got).toHaveLength(1);
  });

  it('passes on nothing typed by someone who may only view', () => {
    const { notebook, priya, karan } = three();
    priya.keep({ ...priya.page()!, level: 'view' });
    notebook.say(priya, { type: 'live', section: 'pricing', base: 'v', blocks: [{ id: 'b1', type: 'p', text: 'mine' }] });
    notebook.presence.typing(priya, 'pricing', ['b1']);
    expect(karan.got).toEqual([]);
    // Their cursor still goes: they are reading there.
    notebook.say(priya, { type: 'caret', section: 'pricing', caret: caret('b2') });
    expect(of(karan.got, 'caret')).toHaveLength(1);
  });

  it('passes on at most 20 messages a second from one page', () => {
    const { notebook, karan, priya } = three();
    notebook.now.value += 1000;
    for (let n = 0; n < 30; n++) notebook.say(karan, { type: 'caret', section: 'pricing', caret: caret('b1', n) });
    expect(of(priya.got, 'caret')).toHaveLength(20);
    notebook.now.value += 1000;
    notebook.say(karan, { type: 'caret', section: 'pricing', caret: caret('b1', 99) });
    expect(of(priya.got, 'caret')).toHaveLength(21);
  });

  it('keeps where a page is however often it says so, and tells the others at most 20 times a second and once after (0.14.0)', () => {
    vi.useFakeTimers();
    try {
      const { notebook, karan, priya } = three();
      notebook.now.value += 1000;
      priya.got.length = 0;
      // Before 0.14.0 each of these went to everyone: 1,000 a second from one page were 20,000 messages in a room of 20.
      for (let n = 0; n < 500; n++) notebook.say(karan, { type: 'here', section: n % 2 ? 'pricing' : 'plan', active: true });
      expect(of(priya.got, 'presence')).toHaveLength(20);
      expect(karan.page()).toMatchObject({ section: 'pricing' });
      vi.advanceTimersByTime(1000);
      const told = of(priya.got, 'presence') as { here: { id: string; section?: string }[] }[];
      expect(told).toHaveLength(21);
      expect(told.at(-1)!.here.find((entry) => entry.id === karan.page()!.id)).toMatchObject({ section: 'pricing' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('telling the library who has the notebook open', () => {
  it('tells it when the people change and before its word runs out, and nobody once the last page goes', async () => {
    const notebook = room();
    const karan = notebook.open('karan', KARAN);
    await Promise.resolve();
    expect(notebook.reports).toEqual([{ people: [{ id: '583231', name: 'Karan Bhutak', login: 'Ki-karan' }], until: notebook.now.value + HERE_KEPT_MS }]);
    // His phone, and where he is, change nothing for Home.
    const phone = notebook.open('karan-phone', KARAN);
    notebook.say(karan, { type: 'here', section: 'pricing', active: true });
    await Promise.resolve();
    expect(notebook.reports).toHaveLength(1);
    const priya = notebook.open('priya', PRIYA);
    await Promise.resolve();
    expect(notebook.reports.at(-1)!.people.map((person) => person.name)).toEqual(['Karan Bhutak', 'Priya Shah']);
    // Renewed once less than HERE_RENEW_MS of its word is left, with the next page's word.
    notebook.now.value += HERE_KEPT_MS - HERE_RENEW_MS + 1;
    notebook.say(priya, { type: 'here', active: true });
    await Promise.resolve();
    expect(notebook.reports).toHaveLength(3);
    expect(notebook.reports.at(-1)!.until).toBe(notebook.now.value + HERE_KEPT_MS);
    notebook.close(priya);
    notebook.close(phone);
    await Promise.resolve();
    expect(notebook.reports.at(-1)!.people.map((person) => person.name)).toEqual(['Karan Bhutak']);
    notebook.close(karan);
    await Promise.resolve();
    expect(notebook.reports.at(-1)).toBeUndefined();
    expect(notebook.reports).toHaveLength(5);
  });

  it('tries again with the next message when the library didn’t answer', async () => {
    const notebook = room();
    notebook.fail(true);
    const karan = notebook.open('karan', KARAN);
    await Promise.resolve();
    expect(notebook.reports).toEqual([]);
    notebook.fail(false);
    notebook.say(karan, { type: 'here', active: true });
    await Promise.resolve();
    expect(notebook.reports).toHaveLength(1);
  });
});

describe('the library’s who-is-here', () => {
  const rooms: Rooms = { create: async () => 'made', adopt: async () => '' };
  const summary: NotebookSummary = { title: 'Plan', sections: 1, folders: 0, commits: 1, uncommitted: 0, agentUncommitted: 0, held: 0, recent: [], agentCommits: [], backup: { state: 'off', text: 'Off.' } };

  it('keeps it on the card, tells Home, keeps the card’s place, and drops it when nobody is there', async () => {
    const changes: unknown[] = [];
    let now = 1_800_000_000_000;
    const lib = new Library(nodeSql(), { rooms, now: () => now, onChange: (change) => changes.push(change) });
    const card = await lib.create({ title: 'Plan', by: 'Karan Bhutak' });
    changes.length = 0;
    now += 60_000;
    const here = { people: [{ id: '9001', name: 'Priya Shah', login: 'priya', email: 'secret' } as NotebookHere['people'][number]], until: now + HERE_KEPT_MS };
    lib.here(card.id, here);
    expect(lib.card(card.id)).toMatchObject({ here: { people: [{ id: '9001', name: 'Priya Shah', login: 'priya' }], until: now + HERE_KEPT_MS }, updatedAt: card.updatedAt });
    expect(JSON.stringify(lib.card(card.id))).not.toContain('secret');
    expect(changes).toHaveLength(1);
    // The same word again changes nothing; a report from the room keeps it.
    lib.here(card.id, { ...here, people: [{ id: '9001', name: 'Priya Shah', login: 'priya' }] });
    expect(changes).toHaveLength(1);
    lib.update(card.id, summary);
    expect(lib.card(card.id)!.here?.people).toHaveLength(1);
    lib.here(card.id, undefined);
    expect(lib.card(card.id)!.here).toBeUndefined();
    // A room the library has no card for is ignored.
    lib.here('no-such-room', here);
  });
});
