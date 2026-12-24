/**
 * The live connection and calls that must get through (0.7.2), with a stand-in WebSocket and fake
 * time: a save that gets no answer gives up on its connection at once; the device going offline
 * and coming back is acted on without waiting; a page back on the screen checks it is in step; and
 * a call is tried again until Quillipi answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A WebSocket that the test opens, answers and closes. */
class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static made: FakeSocket[] = [];
  readyState = FakeSocket.CONNECTING;
  sent: { type: string; request?: number }[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { code: number; reason: string }) => void;
  constructor(readonly url: string) {
    FakeSocket.made.push(this);
  }
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  /** Closed by the page, as a browser reports it (1005: no code given), or by Quillipi, with its code and reason. */
  close(code = 1005, reason = '') {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code, reason });
  }
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  answer(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

const page = new EventTarget();
const view = Object.assign(new EventTarget(), { visibilityState: 'visible' as 'visible' | 'hidden' });
vi.stubGlobal('window', page);
vi.stubGlobal('document', view);
vi.stubGlobal('WebSocket', FakeSocket);
vi.stubGlobal('location', new URL('https://quillipi.example/n/plan'));
const { AnswerError, LibraryLive, Live, NO_ANSWER, api, untilAnswered } = await import('../src/api');
const { drafts } = await import('../src/editor/drafts');

/** Every connection a test opened, closed after it, so none hears the next test's events. */
const opened: { close(): void }[] = [];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-08T10:00:00Z') });
  FakeSocket.made = [];
});

afterEach(() => {
  for (const live of opened.splice(0)) live.close();
  view.visibilityState = 'visible';
  vi.useRealTimers();
});

/** A live connection to the notebook, opened, with what it reported and announced. */
function connected() {
  const status: boolean[] = [];
  const events: string[] = [];
  const live = new Live('plan', (online) => status.push(online));
  opened.push(live);
  live.subscribe((event) => events.push(event.type));
  FakeSocket.made[0]!.open();
  return { live, status, events, socket: (index: number) => FakeSocket.made[index]! };
}

const hide = () => {
  view.visibilityState = 'hidden';
  view.dispatchEvent(new Event('visibilitychange'));
};
const show = () => {
  view.visibilityState = 'visible';
  view.dispatchEvent(new Event('visibilitychange'));
};

describe('the live connection', () => {
  it('gives up on a connection whose save gets no answer in 10 seconds, and opens a new one at once', async () => {
    const { live, status, events, socket } = connected();
    const saving = live.save('plan', 'run.1', []);
    const failed = saving.catch((error: Error) => error.message);
    vi.advanceTimersByTime(9_999);
    expect(FakeSocket.made).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(await failed).toBe('The connection to Quillipi was lost.');
    expect(status).toEqual([true, false]);
    expect(FakeSocket.made).toHaveLength(2);
    socket(1).open();
    expect(events).toEqual(['connected']);
    // The connection given up on may still deliver; what it says is older than the new one's catching up.
    socket(0).answer({ type: 'repo', info: {} });
    expect(events).toEqual(['connected']);
    live.close();
  });

  it('keeps a connection whose save is answered in time', async () => {
    const { live, socket } = connected();
    const saving = live.save('plan', 'run.1', []);
    vi.advanceTimersByTime(3_000);
    socket(0).answer({ type: 'saved', request: socket(0).sent.find((message) => message.type === 'save')!.request, section: 'plan', version: 'run.2' });
    await expect(saving).resolves.toMatchObject({ version: 'run.2' });
    vi.advanceTimersByTime(20_000);
    expect(FakeSocket.made).toHaveLength(1);
    live.close();
  });

  it('drops the connection when the device goes offline, and connects again the moment it is back', () => {
    const { live, status } = connected();
    page.dispatchEvent(new Event('offline'));
    expect(status).toEqual([true, false]);
    // Offline, the new connection fails, and the next try waits.
    FakeSocket.made[1]!.close();
    expect(FakeSocket.made).toHaveLength(2);
    page.dispatchEvent(new Event('online'));
    expect(FakeSocket.made).toHaveLength(3);
    FakeSocket.made[2]!.open();
    vi.advanceTimersByTime(10_000);
    // The wait that was pending made no other connection.
    expect(FakeSocket.made).toHaveLength(3);
    // Each connection that failed said so; the last one opened.
    expect(status).toEqual([true, false, false, true]);
    live.close();
  });

  it('says when the page is back on the screen after a while, and connects at once if it is not connected', () => {
    const { live, events } = connected();
    hide();
    vi.advanceTimersByTime(3_000);
    show();
    expect(events).toEqual([]);
    hide();
    vi.advanceTimersByTime(6_000);
    show();
    expect(events).toEqual(['back']);
    // Not connected, and waiting to try again: back on the screen, it tries now.
    FakeSocket.made[0]!.close();
    hide();
    vi.advanceTimersByTime(6_000);
    const before = FakeSocket.made.length;
    show();
    expect(FakeSocket.made.length).toBe(before + 1);
    live.close();
  });

  it('says where the page is when it opens, again after reconnecting, when it goes behind or comes back, and every few minutes (0.12.0)', async () => {
    const { live, socket } = connected();
    const heres = (index: number) => socket(index).sent.filter((message) => message.type === 'here');
    // Nothing until the window's own ID is known, so the page is never two pages to the others.
    expect(heres(0)).toEqual([]);
    const window = (await drafts)?.window;
    const mine = window ? { window } : {};
    expect(heres(0)).toEqual([{ type: 'here', ...mine, active: true }]);
    live.here('pricing');
    live.here('pricing');
    expect(heres(0).at(-1)).toEqual({ type: 'here', ...mine, section: 'pricing', active: true });
    expect(heres(0)).toHaveLength(2);
    hide();
    expect(heres(0).at(-1)).toEqual({ type: 'here', ...mine, section: 'pricing', active: false });
    show();
    expect(heres(0).at(-1)).toEqual({ type: 'here', ...mine, section: 'pricing', active: true });
    vi.advanceTimersByTime(5 * 60_000);
    expect(heres(0)).toHaveLength(5);
    // A new connection hears it first thing.
    FakeSocket.made[0]!.close();
    vi.advanceTimersByTime(1000);
    socket(1).open();
    expect(heres(1)).toEqual([{ type: 'here', ...mine, section: 'pricing', active: true }]);
    // A cursor, live words and a pointer go only while connected.
    live.caret('pricing', { anchor: { block: 'b1', offset: 1 }, head: { block: 'b1', offset: 1 } });
    live.liveWords('pricing', 'run.1', { blocks: [] });
    live.pointer('pricing', { block: 'b2', at: { x: 3, y: 4 } });
    expect(socket(1).sent.map((message) => message.type)).toEqual(['here', 'caret', 'live', 'pointer']);
    expect(socket(1).sent.at(-1)).toEqual({ type: 'pointer', section: 'pricing', block: 'b2', at: { x: 3, y: 4 } });
    FakeSocket.made[1]!.close();
    live.caret('pricing', null);
    expect(socket(1).sent).toHaveLength(4);
    live.close();
  });

  it('keeps what comes about a section while it opens, for the section to hear once it has (0.12.1)', () => {
    const { live, socket } = connected();
    const caret = { anchor: { block: 'b1', offset: 1 }, head: { block: 'b1', offset: 1 } };
    const carets = { type: 'carets', section: 'pricing', carets: [{ from: 'priya', caret }] };
    const change = { type: 'section', section: 'pricing', version: 'run.2', blocks: [], actor: { kind: 'person' } };
    // The room answers at once with the cursors there, before the section's text has come.
    live.here('pricing');
    socket(0).answer(carets);
    socket(0).answer({ type: 'caret', from: 'priya', section: 'plan', caret });
    socket(0).answer({ type: 'presence', here: [] });
    socket(0).answer(change);
    expect(live.whileOpening('pricing')).toEqual([carets, change]);
    // From then on the section hears its news itself.
    socket(0).answer(carets);
    expect(live.whileOpening('pricing')).toEqual([]);
    // Another section starts afresh, and one the page has left since hears nothing.
    live.here('plan');
    socket(0).answer({ type: 'typing', from: 'priya', section: 'plan', blocks: ['b2'] });
    expect(live.whileOpening('pricing')).toEqual([]);
    live.here(undefined);
    socket(0).answer(carets);
    expect(live.whileOpening('pricing')).toEqual([]);
  });

  it('says where the page is without its window’s ID when that is slow to come (0.12.0)', () => {
    const { socket } = connected();
    // Here the window's ID would come only after fake time has run out: by then the page has said where it is, without one.
    vi.advanceTimersByTime(2_000);
    expect(socket(0).sent.filter((message) => message.type === 'here')).toEqual([{ type: 'here', active: true }]);
  });

  it('stops for good when closed: neither the device nor the screen opens it again, and it stops listening', () => {
    const removed = vi.spyOn(page, 'removeEventListener');
    const hidden = vi.spyOn(view, 'removeEventListener');
    const { live } = connected();
    live.close();
    expect(removed.mock.calls.map(([type]) => type).sort()).toEqual(['offline', 'online']);
    // One for coming back to the screen, one for saying where the page is (since 0.12.0).
    expect(hidden.mock.calls.map(([type]) => type)).toEqual(['visibilitychange', 'visibilitychange']);
    removed.mockRestore();
    hidden.mockRestore();
    page.dispatchEvent(new Event('online'));
    hide();
    vi.advanceTimersByTime(60_000);
    show();
    expect(FakeSocket.made).toHaveLength(1);
  });
});

describe('a connection Quillipi closes on purpose (0.9.1)', () => {
  it('stops for good, saying why, when its person was let out, and tries no more', async () => {
    const { live, status, socket } = connected();
    const closed: unknown[] = [];
    live.subscribe((event) => void (event.type === 'closed' && closed.push(event)));
    const saving = live.save('plan', 'run.1', []).catch((error: Error) => error.message);
    socket(0).close(4403, 'You’re no longer in Acme: an Owner or Admin removed you.');
    expect(closed).toEqual([{ type: 'closed', signedOut: false, reason: 'You’re no longer in Acme: an Owner or Admin removed you.' }]);
    expect(status).toEqual([true, false]);
    expect(await saving).toBe('The connection to Quillipi was lost.');
    page.dispatchEvent(new Event('online'));
    hide();
    vi.advanceTimersByTime(60_000);
    show();
    expect(FakeSocket.made).toHaveLength(1);
  });

  it('says when its person signed out everywhere, on a notebook’s connection and on Home’s', () => {
    const { live, socket } = connected();
    const closed: unknown[] = [];
    live.subscribe((event) => void (event.type === 'closed' && closed.push(event)));
    socket(0).close(4401, 'You signed out everywhere. Sign in again to go on.');
    expect(closed).toEqual([{ type: 'closed', signedOut: true, reason: 'You signed out everywhere. Sign in again to go on.' }]);
    const told: unknown[] = [];
    const library = new LibraryLive(() => {}, (why) => told.push(why));
    opened.push(library);
    FakeSocket.made[1]!.open();
    FakeSocket.made[1]!.close(4401, '');
    expect(told).toEqual([{ signedOut: true, reason: 'Quillipi closed this page’s connection.' }]);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.made).toHaveLength(2);
  });

  it('tries again after any other close, such as a deploy’s', () => {
    const { socket } = connected();
    socket(0).close(1012, 'Service restart');
    vi.advanceTimersByTime(500);
    expect(FakeSocket.made).toHaveLength(2);
  });
});

describe('a call tried until Quillipi answers', () => {
  it('tries again after half a second, then twice as long each time, until it answers', async () => {
    const tries: number[] = [];
    const start = Date.now();
    const answer = untilAnswered(async () => {
      tries.push(Date.now() - start);
      if (tries.length < 6) throw new TypeError('Failed to fetch');
      return 'info';
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(answer).resolves.toBe('info');
    expect(tries).toEqual([0, 500, 1_500, 3_500, 7_500, 15_500]);
  });

  it('says in plain words that Quillipi couldn’t be reached, which is no answer, and leaves a call given up as it was', async () => {
    const failing = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    vi.stubGlobal('fetch', failing);
    const failure = await api.home().catch((error: unknown) => error);
    expect(failure).toMatchObject({ message: NO_ANSWER });
    expect(failure).not.toBeInstanceOf(AnswerError);
    const givenUp = new DOMException('Aborted.', 'AbortError');
    failing.mockImplementation(() => Promise.reject(givenUp));
    expect(await api.home().catch((error: unknown) => error)).toBe(givenUp);
  });

  it('ends at an answer, even an error', async () => {
    let tries = 0;
    const answer = untilAnswered(async () => {
      tries++;
      throw new AnswerError('That version is no longer kept.');
    });
    await expect(answer).rejects.toThrow('That version is no longer kept.');
    expect(tries).toBe(1);
  });

  it('counts a try with no answer in 10 seconds as failed, and tries again', async () => {
    let tries = 0;
    const answer = untilAnswered(
      (signal) =>
        new Promise<string>((resolve, reject) => {
          tries++;
          // Like fetch: the first try hangs until its signal aborts it.
          if (tries === 1) signal.addEventListener('abort', () => reject(new DOMException('Aborted.', 'AbortError')));
          else resolve('section');
        }),
    );
    await vi.advanceTimersByTimeAsync(10_500);
    await expect(answer).resolves.toBe('section');
    expect(tries).toBe(2);
  });

  it('stops when the page no longer needs it', async () => {
    let tries = 0;
    const stop = new AbortController();
    const answer = untilAnswered(async () => {
      tries++;
      throw new TypeError('Failed to fetch');
    }, stop.signal);
    const ended = answer.catch((error: Error) => error.name);
    await vi.advanceTimersByTimeAsync(100);
    stop.abort();
    expect(await ended).toBe('AbortError');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(tries).toBe(1);
    // An answer that comes once the page let go is dropped, so nothing is shown on a page that moved on.
    const late = new AbortController();
    const dropped = untilAnswered(async () => 'info', late.signal);
    late.abort();
    await expect(dropped).rejects.toMatchObject({ name: 'AbortError' });
  });
});
