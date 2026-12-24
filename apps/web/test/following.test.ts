/**
 * Following someone while you move in the page yourself (0.12.2): what your hands do there, told apart
 * from the page's own scrolling, by a stand-in for the element that scrolls; when following waits and
 * when it goes on; and what its bar says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GLIDES_MS, HANDS_OFF_MS, watchMoves } from '../src/editor/following';

vi.stubGlobal('location', new URL('http://127.0.0.1/n/test'));
const { followWords, resetHere, useHere } = await import('../src/here');

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  resetHere();
});

/** The element that scrolls the page: 600 px wide inside, with a scrollbar right of that. */
function page() {
  const target = Object.assign(new EventTarget(), { clientWidth: 600, clientLeft: 0, getBoundingClientRect: () => ({ left: 100 }) as DOMRect });
  const state = { sight: true, paused: 0, calm: 0 };
  const moves = watchMoves(target as never, { inSight: () => state.sight, pause: () => void state.paused++, calm: () => void state.calm++ });
  const send = (name: string, extra: object = {}) => void target.dispatchEvent(Object.assign(new Event(name), extra));
  return { state, moves, send, press: (extra: object) => send('pointerdown', { pointerType: 'mouse', pointerId: 1, clientX: 300, ...extra }) };
}

describe('your own moves while you follow someone', () => {
  it('a small scroll that keeps them in sight changes nothing, and the view isn’t moved until you rest', () => {
    const { state, moves, send } = page();
    expect(moves.lately()).toBe(false);
    send('wheel');
    send('scroll');
    expect(state.paused).toBe(0);
    expect(moves.lately()).toBe(true);
    vi.advanceTimersByTime(HANDS_OFF_MS - 1);
    expect(moves.lately()).toBe(true);
    expect(state.calm).toBe(0);
    vi.advanceTimersByTime(1);
    expect(moves.lately()).toBe(false);
    expect(state.calm).toBe(1);
  });

  it('scrolling them out of sight makes following wait, also as the page glides on after your finger', () => {
    const { state, send } = page();
    send('touchmove');
    send('scroll');
    for (let glide = 0; glide < 5; glide++) {
      vi.advanceTimersByTime(GLIDES_MS - 50);
      send('scroll');
    }
    expect(state.paused).toBe(0);
    vi.advanceTimersByTime(GLIDES_MS - 50);
    state.sight = false;
    send('scroll');
    expect(state.paused).toBe(1);
  });

  it('a scroll that isn’t yours never does: following’s own, or the page keeping its place', () => {
    const { state, moves, send } = page();
    state.sight = false;
    send('scroll');
    expect(state.paused).toBe(0);
    expect(moves.lately()).toBe(false);
    // Nor long after your own.
    send('wheel');
    vi.advanceTimersByTime(GLIDES_MS + 1);
    send('scroll');
    expect(state.paused).toBe(0);
  });

  it('a click or a tap in the page does, and a finger that scrolls doesn’t', () => {
    const { state, send, press } = page();
    press({});
    expect(state.paused).toBe(1);
    press({ pointerType: 'touch', pointerId: 7 });
    expect(state.paused).toBe(1);
    send('pointerup', { pointerId: 7 });
    expect(state.paused).toBe(2);
    press({ pointerType: 'touch', pointerId: 8 });
    send('pointercancel', { pointerId: 8 });
    send('touchmove');
    send('scroll');
    send('pointerup', { pointerId: 8 });
    expect(state.paused).toBe(2);
  });

  it('the scrollbar counts as scrolling, for as long as it is held', () => {
    const { state, moves, send, press } = page();
    press({ clientX: 705 });
    expect(state.paused).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(moves.lately()).toBe(true);
    send('scroll');
    expect(state.paused).toBe(0);
    state.sight = false;
    send('scroll');
    expect(state.paused).toBe(1);
    // Some browsers never say it was let go: the pointer moving with no button down does.
    send('pointermove', { buttons: 0 });
    vi.advanceTimersByTime(HANDS_OFF_MS);
    expect(moves.lately()).toBe(false);
    expect(state.calm).toBe(1);
  });

  it('keys that scroll count, zooming and shortcuts don’t', () => {
    const { moves, send } = page();
    send('wheel', { ctrlKey: true });
    send('keydown', { key: 'End', ctrlKey: true });
    send('keydown', { key: 'a' });
    expect(moves.lately()).toBe(false);
    send('keydown', { key: 'PageDown' });
    expect(moves.lately()).toBe(true);
  });

  it('are watched no more once it stops', () => {
    const { state, moves, send, press } = page();
    send('wheel');
    moves.stop();
    press({});
    vi.advanceTimersByTime(HANDS_OFF_MS * 2);
    expect(state).toEqual({ sight: true, paused: 0, calm: 0 });
  });
});

describe('looking around', () => {
  it('is only while you follow someone, and ends by going back, by following another, or by stopping', () => {
    const { follow, lookAround, goBack } = useHere.getState();
    lookAround();
    expect(useHere.getState().paused).toBe(false);
    follow('ppriya');
    lookAround();
    expect(useHere.getState()).toMatchObject({ following: 'ppriya', paused: true });
    goBack();
    expect(useHere.getState()).toMatchObject({ following: 'ppriya', paused: false });
    lookAround();
    follow('ai-1');
    expect(useHere.getState()).toMatchObject({ following: 'ai-1', paused: false });
    lookAround();
    follow(undefined, 'You stopped following Claude.');
    expect(useHere.getState()).toMatchObject({ following: undefined, paused: false, note: 'You stopped following Claude.' });
  });

  it('is said in the bar by where they are now', () => {
    expect(followWords('Claude', 'Writing in Pricing', false)).toBe('Following Claude · writing in Pricing');
    expect(followWords('Claude', 'Writing in Pricing', true)).toBe('Claude is writing in Pricing');
    expect(followWords('Claude', 'Reading Plan and Pricing', true)).toBe('Claude is reading Plan and Pricing');
    expect(followWords('Claude', 'Wrote in Pricing', true)).toBe('Claude wrote in Pricing');
    expect(followWords('Claude', 'Read Pricing', true)).toBe('Claude read Pricing');
    expect(followWords('Priya Shah', 'In Pricing · away', true)).toBe('Priya Shah is in Pricing · away');
    expect(followWords('Priya Shah', undefined, false)).toBe('Following Priya Shah · reconnecting');
    expect(followWords('Priya Shah', undefined, true)).toBe('Priya Shah is reconnecting');
  });
});
