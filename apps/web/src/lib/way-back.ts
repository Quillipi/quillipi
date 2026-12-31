/**
 * Where the keyboard goes when something that lay over the page closes: back to what opened it, so
 * nobody who works without a pointer starts again at the top of the page (since 0.14.0; Radix takes
 * it back only to a button of the dialog's own, which these have none of, so it was lost).
 */
import { useRef } from 'react';

/** What has the keyboard now; for something in a menu or a list of its own, which goes as it is chosen, the button that opened that. */
export function opener(): HTMLElement | undefined {
  const active = document.activeElement;
  const floating = active?.closest('[data-radix-popper-content-wrapper]')?.firstElementChild;
  const found = floating ? document.querySelector(`[aria-controls="${CSS.escape(floating.id)}"]`) : active;
  return found instanceof HTMLElement && found !== document.body ? found : undefined;
}

/** Back to where it was, or to the page when that is gone, as a row is once it was deleted. */
export function goBack(to: HTMLElement | undefined): void {
  if (!passedOn()) goTo(to?.isConnected ? to : document.getElementById(PAGE));
}

/** The keyboard goes there, and the view stays: a browser would scroll what is still sliding in into sight, and all around it with it. */
export function goTo(element: HTMLElement | null | undefined): void {
  element?.focus({ preventScroll: true });
}

/** Whether a dialog that opened as this closed has the keyboard already, and so keeps it. */
export function passedOn(): boolean {
  return Boolean(document.activeElement?.closest('[role=dialog], [role=alertdialog]'));
}

/** The white page in the frame (Frame.tsx). */
export const PAGE = 'page';

/** For what is drawn only while it is open: as it is first drawn, this knows what opened it. */
export function useWayBack(): () => void {
  const from = useRef<{ element: HTMLElement | undefined }>(undefined);
  from.current ??= { element: opener() };
  return () => goBack(from.current?.element);
}
