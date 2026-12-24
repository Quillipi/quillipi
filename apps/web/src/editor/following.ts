/**
 * Your own moves in the page while you follow someone (since 0.12.2, as Karan chose on 2026-12-24;
 * before, any of them ended it). Following is like a map that keeps you in the middle while you
 * drive: drag the map and it stops moving by itself until you press Re-centre. So:
 *
 * - a scroll that keeps where they are in sight changes nothing, and your view isn't moved from under
 *   you while you scroll: it goes on a second after you stop (`calm`);
 * - scrolling them out of sight, a click or a tap in the page, or writing there (SectionView.tsx) makes
 *   following wait (`pause`), and Back in its bar goes on (components/People.tsx).
 *
 * It listens to what your hands do rather than to every scroll: following scrolls the page too, and so
 * does the browser when text above what you read grows. Kept apart from the page, so it runs in tests
 * without one.
 */

/** A scroll of yours goes on for this long after its last sign, so one that glides on once the finger lets go still counts. */
export const GLIDES_MS = 300;
/** Following leaves your view alone for this long after you scrolled. */
export const HANDS_OFF_MS = 1000;
/** The keys that scroll a page you aren't writing in. */
const SCROLL_KEYS: readonly string[] = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];

/** What this needs of the element that scrolls the page. */
export type Scroller = Pick<HTMLElement, 'addEventListener' | 'removeEventListener' | 'getBoundingClientRect' | 'clientWidth' | 'clientLeft'>;

export interface OwnMoves {
  /** You scrolled a moment ago, or hold the scrollbar. */
  lately(): boolean;
  stop(): void;
}

/** Watches your moves in the page until `stop`. `inSight` says whether where they are shows now. */
export function watchMoves(scroller: Scroller, { inSight, pause, calm }: { inSight(): boolean; pause(): void; calm(): void }): OwnMoves {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The scrollbar is held; browsers don't always say when it is let go. */
  let holding = false;
  /** A finger on the page that may still be a tap: the browser cancels it once it scrolls. */
  let finger: number | undefined;
  const scrolled = () => {
    last = Date.now();
    clearTimeout(timer);
    timer = setTimeout(rested, HANDS_OFF_MS);
  };
  const rested = () => (holding ? scrolled() : calm());

  const listeners: { [name: string]: (event: never) => void } = {
    // With Ctrl it zooms.
    wheel: (event: WheelEvent) => !event.ctrlKey && scrolled(),
    touchmove: scrolled,
    keydown: (event: KeyboardEvent) => SCROLL_KEYS.includes(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && scrolled(),
    pointermove: (event: PointerEvent) => {
      if (!event.buttons) holding = false;
    },
    pointerdown: (event: PointerEvent) => {
      holding = event.pointerType !== 'touch' && (event.target as unknown) === scroller && event.clientX > scroller.getBoundingClientRect().left + scroller.clientLeft + scroller.clientWidth;
      if (holding) return;
      if (event.pointerType === 'touch') finger = event.pointerId;
      else pause();
    },
    pointerup: (event: PointerEvent) => {
      holding = false;
      if (finger !== undefined && finger === event.pointerId) pause();
      finger = undefined;
    },
    pointercancel: () => {
      finger = undefined;
    },
    scroll: () => {
      if (!holding && Date.now() - last > GLIDES_MS) return;
      scrolled();
      if (!inSight()) pause();
    },
  };
  for (const [name, listener] of Object.entries(listeners)) scroller.addEventListener(name, listener as EventListener, { passive: true });
  return {
    lately: () => holding || Date.now() - last < HANDS_OFF_MS,
    stop: () => {
      clearTimeout(timer);
      for (const [name, listener] of Object.entries(listeners)) scroller.removeEventListener(name, listener as EventListener);
    },
  };
}
