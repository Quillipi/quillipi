/**
 * What the app says to a screen reader (since 0.14.0). Its words go into one place that is on the page
 * from the start: a place that comes together with its words is often not read out at all. A dialog
 * hides the page behind it from screen readers, but not this place, since it is `aria-live`.
 */
import { type ReactNode, useEffect, useRef } from 'react';
import { create } from 'zustand';

const useAloud = create<{ said: string; times: number }>()(() => ({ said: '', times: 0 }));

/** Reads `words` out once whatever is being read has ended. The same words again are read again. */
export function say(words: string): void {
  useAloud.setState((before) => ({ said: words, times: before.times + 1 }));
}

/** The place itself, once in the app. */
export function Aloud() {
  const { said, times } = useAloud();
  return (
    <p className="sr-only" role="status" aria-live="polite">
      {said}
      {/* Without a change in the text, a screen reader has nothing new to read. */}
      {times % 2 ? '\u00a0' : ''}
    </p>
  );
}

/** A line that comes once something has happened, such as Saved: seen here, and read out, again whenever its words change. */
export function Said({ as: Line = 'span', children, className, title }: { as?: 'span' | 'p'; children: ReactNode; className?: string; title?: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  const before = useRef('');
  useEffect(() => {
    const words = line.current?.textContent ?? '';
    if (words !== before.current) say(words);
    before.current = words;
  });
  return (
    <Line ref={line} className={className} title={title}>
      {children}
    </Line>
  );
}

/** The page last named: going from one to another is read out, as a browser does when it loads a page. */
let named: string | undefined;

/**
 * A page's name, in the browser's tab and history, so pages open side by side can be told apart, and
 * read out when you come to it from another. `within` is what it is part of, such as its notebook.
 */
export function usePageName(name: string | undefined, within?: string): void {
  useEffect(() => {
    if (!name) return;
    document.title = [name, within, 'Quillipi'].filter(Boolean).join(' · ');
    const place = [name, within].filter(Boolean).join(', ');
    if (named !== undefined && named !== place) say(place);
    named = place;
  }, [name, within]);
}
