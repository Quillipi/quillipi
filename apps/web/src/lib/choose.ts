/**
 * The keys of a row of tabs, or of choices of which one holds (since 0.14.0): the row is one Tab stop,
 * on the one chosen, and the arrows, Home and End choose another and move to it, as screen readers tell
 * people to do. For the row's `onKeyDown`; each button in it has `role="tab"` or `role="radio"`, and
 * `tabIndex={tabStop(chosen)}`.
 */
export function chooseByKeys(event: { key: string; currentTarget: HTMLElement; preventDefault(): void }): void {
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=tab], [role=radio]')];
  const at = all.findIndex((each) => each === document.activeElement);
  const to = nextChoice(event.key, at, all.length);
  if (to === undefined) return;
  event.preventDefault();
  all[to]!.focus();
  all[to]!.click();
}

/** Which of `count` a key leads to from the one at `at`, round from the last to the first; none for any other key. */
export function nextChoice(key: string, at: number, count: number): number | undefined {
  if (at < 0) return undefined;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (at + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (at - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return undefined;
  }
}

/** Only the one chosen is a Tab stop. */
export function tabStop(chosen: boolean): 0 | -1 {
  return chosen ? 0 : -1;
}
