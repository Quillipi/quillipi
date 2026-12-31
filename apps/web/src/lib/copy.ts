import { say } from '../aloud';

/** Puts words on the clipboard, and says so to a screen reader, which isn't told that the button's own words changed. */
export async function copy(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  say('Copied.');
}
