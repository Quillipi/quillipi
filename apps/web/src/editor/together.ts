/**
 * One open section with other people in it (since 0.12.0, step T5a): what the room passes on about
 * them, put where it belongs. Their cursors and the paragraphs they type in go to the page's plugin
 * (presence.ts) and its overlay (Carets.tsx); their live words to the section's sync, which shows
 * them; and this page's own cursor goes out as it moves, while someone else is there to see it.
 *
 * A paragraph waits for you while someone else types in it: until WAIT_MS after the last of their
 * typing or live words, and for as long as their live words show in it, unless you are typing in it
 * too, when neither waits and the saves merge.
 */
import { type Caret, type HereEntry, LIVE_EVERY_MS, type Person, WAIT_MS } from '@inklog/core';
import type { Editor } from '@tiptap/core';
import type { Live, LiveEvent } from '../api';
import { colourOf, othersIn, useHere, watched } from '../here';
import { type TheirCaret, type WaitingBlock, caretOf, posOf, showTogether, togetherIn } from './presence';
import type { SectionSync } from './sync';

export class TogetherInSection {
  /** Other people's cursors here, by their page. */
  private carets = new Map<string, Caret>();
  /** Blocks others are typing in, with whose page and until when they wait. */
  private typing = new Map<string, { from: string; until: number }>();
  private timer?: ReturnType<typeof setTimeout>;
  private lastCaret = 0;
  private caretTimer?: ReturnType<typeof setTimeout>;
  /** Whether someone else had the section in front of them at the last word from the room. */
  private seen = false;

  constructor(
    private readonly section: string,
    private readonly editor: Editor,
    private readonly sync: SectionSync,
    private readonly live: Live,
    private readonly me: () => Pick<Person, 'id' | 'name'> | undefined,
    /** Called when the page you follow moved its cursor here, to keep it in sight. */
    private readonly following: (caret: Caret) => void = () => {},
  ) {}

  /** A message from the room; only those about this section matter here. */
  receive(event: LiveEvent): void {
    switch (event.type) {
      case 'caret':
        if (event.section !== this.section) return;
        if (event.caret) this.carets.set(event.from, event.caret);
        else this.carets.delete(event.from);
        this.followed(event.from, event.caret ?? undefined);
        break;
      case 'carets':
        if (event.section !== this.section) return;
        for (const { from, caret } of event.carets) this.carets.set(from, caret);
        break;
      case 'live': {
        if (event.section !== this.section) return;
        if (event.caret) this.carets.set(event.from, event.caret);
        const until = Date.now() + WAIT_MS;
        for (const block of event.blocks) this.typing.set(block.id, { from: event.from, until });
        this.sync.receiveLive(event.from, event);
        this.followed(event.from, event.caret);
        break;
      }
      case 'typing': {
        if (event.section !== this.section) return;
        const until = Date.now() + WAIT_MS;
        for (const block of event.blocks) this.typing.set(block, { from: event.from, until });
        break;
      }
      default:
        return;
    }
    this.publish();
  }

  /** Who is where changed: those who left this section take their cursors and words with them; someone new gets your cursor and words. */
  presence(entries: readonly HereEntry[]): void {
    const here = othersIn(entries, this.section, this.me());
    const pages = new Set(here.map((entry) => entry.id));
    for (const from of this.carets.keys()) if (!pages.has(from)) this.carets.delete(from);
    for (const [block, typing] of this.typing) if (!pages.has(typing.from)) this.typing.delete(block);
    this.sync.keepOnly(pages);
    const now = watched(entries, this.section, this.me());
    if (now && !this.seen) {
      this.sendCaret();
      this.sync.liveNow();
    }
    this.seen = now;
    this.publish();
  }

  /** The sync shows other blocks from live words now: they wait too. */
  liveChanged(): void {
    this.publish();
  }

  /** Your cursor moved without the text changing: it goes out at most every LIVE_EVERY_MS, while someone else is here. A change of text carries it in its live words. */
  caretMoved(): void {
    if (!watched(useHere.getState().entries, this.section, this.me())) return;
    const wait = this.lastCaret + LIVE_EVERY_MS - Date.now();
    if (wait <= 0) return this.sendCaret();
    this.caretTimer ??= setTimeout(() => {
      this.caretTimer = undefined;
      this.sendCaret();
    }, wait);
  }

  close(): void {
    clearTimeout(this.timer);
    clearTimeout(this.caretTimer);
  }

  private sendCaret(): void {
    // Only a cursor you placed: a section just opened has one at its start that nobody put there.
    if (this.editor.isDestroyed || !this.editor.isFocused) return;
    const caret = caretOf(this.editor.state);
    if (!caret) return;
    this.lastCaret = Date.now();
    this.live.caret(this.section, caret);
  }

  private followed(from: string, caret: Caret | undefined): void {
    if (caret && useHere.getState().following === from) this.following(caret);
  }

  /** Shows who is here as things stand, and comes back when the next paragraph stops waiting. */
  private publish(): void {
    if (this.editor.isDestroyed) return;
    const entries = useHere.getState().entries;
    const who = new Map(othersIn(entries, this.section, this.me()).map((entry) => [entry.id, entry]));
    const carets: TheirCaret[] = [];
    for (const [from, caret] of this.carets) {
      const entry = who.get(from);
      if (entry && posOf(this.editor.state.doc, caret.head) !== undefined) carets.push({ from, name: entry.person.name, colour: colourOf(entry), active: entry.active, caret });
    }
    const now = Date.now();
    const waiting = new Map<string, WaitingBlock>();
    for (const [block, typing] of this.typing) {
      if (typing.until <= now) {
        this.typing.delete(block);
        continue;
      }
      const entry = who.get(typing.from);
      if (entry && !entry.viewer && !this.sync.isTheirs(block)) waiting.set(block, { block, name: entry.person.name, colour: colourOf(entry) });
    }
    // A block that shows someone's live words is theirs until their save comes, whatever the clock says.
    for (const [block, from] of this.sync.liveShown()) {
      const entry = who.get(from);
      if (entry && !waiting.has(block)) waiting.set(block, { block, name: entry.person.name, colour: colourOf(entry) });
    }
    // Only a real change is dispatched: a transaction while someone clicks could move their cursor back.
    const next = { carets, waiting: [...waiting.values()] };
    if (JSON.stringify(next) !== JSON.stringify(togetherIn(this.editor.state))) showTogether(this.editor, next);
    clearTimeout(this.timer);
    const soonest = Math.min(...[...this.typing.values()].map((typing) => typing.until));
    if (Number.isFinite(soonest)) this.timer = setTimeout(() => this.publish(), Math.max(50, soonest - now + 20));
  }
}
