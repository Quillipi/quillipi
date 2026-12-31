/**
 * Who is signed in to this browser, told to its other tabs (since 0.14.0). When someone signs out, or
 * someone else signs in, as on a shared computer, every page of Quillipi still open loads again, so
 * none goes on as whoever left, nor saves their words under the next one's name. Words a page hadn't
 * saved stay on the device, for the person who wrote them (editor/drafts.ts).
 */
const KEY = 'inklog:me';

/** This page is `me`'s, by their GitHub number: it loads again once this browser is someone else's, or nobody's. Returns how to stop. */
export function watchWho(me: string): () => void {
  const changed = (event: StorageEvent) => {
    if (event.key === KEY && event.newValue !== me) location.reload();
  };
  try {
    localStorage.setItem(KEY, me);
  } catch {
    // A browser that keeps nothing tells its other tabs nothing either.
  }
  addEventListener('storage', changed);
  return () => removeEventListener('storage', changed);
}

/** This browser is nobody's now, once Quillipi has signed it out. */
export function forgetWho(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing kept
  }
}
