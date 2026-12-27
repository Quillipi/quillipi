/**
 * Showing one paragraph of a section: it scrolls into view and flashes once (SectionView.tsx), as from
 * the History panel, a review page or a letter in the Inbox. Its section may only be opening now, or
 * its notebook too, so what was asked is kept a moment, for the section's page to show once it is
 * there (since 0.13.1; before, only a section already open heard of it).
 */
import { navigate } from './router';

const EVENT = 'inklog:show-block';
/** An opening section that takes longer than this has been given up on, or left for another. */
const SOON_MS = 10_000;

interface Asked {
  section: string;
  block: string;
}

let asked: (Asked & { at: number }) | undefined;

/** Opens a section of the notebook at this address, at one of its paragraphs. */
export function openAtBlock(notebook: string, section: string, block: string): void {
  asked = { section, block, at: Date.now() };
  navigate({ page: 'section', id: notebook, section });
  window.dispatchEvent(new CustomEvent(EVENT));
}

/** Has a section's page show the paragraphs asked of it: one asked just before it opened, and each after. */
export function showsBlocks(section: string, show: (block: string) => void): () => void {
  const look = () => {
    if (asked?.section !== section) return;
    const { block, at } = asked;
    asked = undefined;
    if (Date.now() - at < SOON_MS) show(block);
  };
  look();
  window.addEventListener(EVENT, look);
  return () => window.removeEventListener(EVENT, look);
}
