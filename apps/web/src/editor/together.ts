/**
 * One open section with other people in it (since 0.12.0, step T5a): what the room passes on about
 * them, put where it belongs. Their cursors and the paragraphs they type in go to the page's plugin
 * (presence.ts) and its overlay (Carets.tsx); their live words to the section's sync, which shows
 * them; and this page's own cursor goes out as it moves, while someone else is there to see it.
 * Since 0.12.1 (step T5b) their pointers show on its drawings (Pointers.tsx), and AIs are in it too:
 * each one's edit comes in word by word behind its cursor (ai-writing.ts), which then stays where it
 * stopped while it is at work in this section (core/ai-here.ts), whatever others write around it.
 *
 * A paragraph waits for you while someone else types in it: until WAIT_MS after the last of their
 * typing or live words, and for as long as their live words show in it, unless you are typing in it
 * too, when neither waits and the saves merge. So does a drawing someone has open.
 */
import { type AgentActor, type AiNow, CARET_EVERY_MS, type Caret, type HereEntry, type Person, type Pointing, type Spot, WAIT_MS, aiChatId, nextChange, orgWhose } from '@inklog/core';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Live, LiveEvent } from '../api';
import { AI_COLOUR, aiComesIn, aisHere, colourOf, othersIn, useHere, watched } from '../here';
import { aiCalled, aiShort } from '../makers';
import { AI_WROTE_EVENT, type AiWrote, GLOWS_MS, cursorAt, writesFor, writingOf } from './ai-writing';
import { type TheirPointer, usePointers } from './pointing';
import { type TheirCaret, type WaitingBlock, blockIndex, caretOf, endOf, posOf, showTogether, togetherIn } from './presence';
import type { SectionSync } from './sync';

/** How often your view catches up with an AI you follow while its words come in. */
const ALONG_MS = 400;
/** An AI's cursor shows for this long after its edit at least, before the notebook's info, which comes with the end of its call, says it is here. */
const NEWS_MS = 1600;

export class TogetherInSection {
  /** Other people's cursors here, by their page, and their pointers on its drawings. */
  private carets = new Map<string, Caret>();
  private pointers = new Map<string, Pointing>();
  /** Blocks others are typing in, with whose page and until when they wait. */
  private typing = new Map<string, { from: string; until: number }>();
  /** The AIs whose last edit came in here, by their chat, and until when each one's cursor shows by itself. */
  private wrote = new Map<string, { name: string; until: number }>();
  private timer?: ReturnType<typeof setTimeout>;
  private lastCaret = 0;
  private caretTimer?: ReturnType<typeof setTimeout>;
  /** Whether someone else had the section in front of them at the last word from the room. */
  private seen = false;
  /** Where whom you follow was when they were last brought in sight: their cursor, and the drawing they point at. Nothing while you look around yourself. */
  private sought: { caret?: string; drawing?: string } = {};

  constructor(
    private readonly section: string,
    private readonly editor: Editor,
    private readonly sync: SectionSync,
    private readonly live: Live,
    private readonly me: () => Pick<Person, 'id' | 'name'> | undefined,
    /** Called when whom you follow is somewhere else here, to keep that place in sight; `false` when it can't now, since you scroll yourself. */
    private readonly following: (place: Spot) => unknown = () => {},
  ) {}

  /** A message from the room; only those about this section matter here. */
  receive(event: LiveEvent): void {
    switch (event.type) {
      case 'caret':
        if (event.section !== this.section) return;
        if (event.caret) this.carets.set(event.from, event.caret);
        else this.carets.delete(event.from);
        break;
      case 'carets':
        if (event.section !== this.section) return;
        for (const { from, caret } of event.carets) this.carets.set(from, caret);
        break;
      case 'pointer':
        if (event.section !== this.section) return;
        this.pointers.set(event.from, { block: event.block, at: event.at });
        break;
      case 'live': {
        if (event.section !== this.section) return;
        if (event.caret) this.carets.set(event.from, event.caret);
        if (event.pointer) this.pointers.set(event.from, event.pointer);
        const until = Date.now() + WAIT_MS;
        for (const block of event.blocks) this.typing.set(block.id, { from: event.from, until });
        this.sync.receiveLive(event.from, event);
        break;
      }
      case 'typing': {
        if (event.section !== this.section) return;
        const until = Date.now() + WAIT_MS;
        for (const block of event.blocks) this.typing.set(block, { from: event.from, until });
        // Someone with a drawing open says so every two seconds, whether or not a shape moves.
        this.sync.stillLive(event.from);
        break;
      }
      default:
        return;
    }
    this.publish();
  }

  /**
   * An AI's change is on the page now (since 0.12.1), which was `before` until it came: its new words
   * come in one after another, except in a paragraph you are at work in, or that shows someone's live
   * words, where nothing may be out of sight even for a moment.
   */
  aiWrote(actor: AgentActor, before: PMNode): void {
    if (this.editor.isDestroyed) return;
    const { state } = this.editor;
    const live = this.sync.liveShown();
    const blocks = writingOf(before, state.doc, (block) => live.has(block) || this.sync.isTheirs(block));
    const id = aiChatId(actor);
    const at = Date.now();
    const of = actor.org ? { id: orgWhose(actor.org.id), name: actor.org.name } : actor.person?.id ? { id: actor.person.id, name: actor.person.name } : undefined;
    const name = aiShort(aiCalled(actor.agent, of, this.me()?.id));
    const spot = cursorAt(blocks, Infinity);
    if (spot) this.wrote.set(id, { name, until: at + Math.max(NEWS_MS, writesFor(blocks)) });
    aiComesIn(id, at + writesFor(blocks));
    const { writing, stops } = togetherIn(state);
    // Its last edit's words that hadn't come in yet show at once.
    showTogether(this.editor, {
      writing: [...writing.filter((edit) => edit.id !== id), ...(blocks.length ? [{ id, at, blocks }] : [])],
      ...(spot ? { stops: new Map(stops).set(id, spot) } : {}),
    });
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(AI_WROTE_EVENT, { detail: { name, blocks: Math.max(1, blocks.length) } satisfies AiWrote }));
    this.publish();
  }

  /** Who is where changed: those who left this section take their cursors and words with them; someone new gets your cursor and words. */
  presence(entries: readonly HereEntry[]): void {
    const here = othersIn(entries, this.section, this.me());
    const pages = new Set(here.map((entry) => entry.id));
    for (const from of this.carets.keys()) if (!pages.has(from)) this.carets.delete(from);
    for (const from of this.pointers.keys()) if (!pages.has(from)) this.pointers.delete(from);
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

  /** Something else that shows here changed: the blocks the sync shows from live words, the AIs at work here, or whom you follow. */
  refresh(): void {
    this.publish();
  }

  /** Where whom you follow is in this section now: at a drawing they point at, or where their cursor is; none when neither is known (since 0.12.2). */
  place(): Spot | undefined {
    const { drawing, spot } = this.followed(togetherIn(this.editor.state).carets, Date.now());
    return drawing ?? spot;
  }

  /** Brings whom you follow in sight again, though they haven't moved: a scroll of yours stopped the view on its way there (since 0.12.2). */
  seekAgain(): void {
    this.sought = {};
    this.publish();
  }

  /** Your cursor moved without the text changing: it goes out at most every CARET_EVERY_MS, while someone else is here. A change of text carries it in its live words. */
  caretMoved(): void {
    if (!watched(useHere.getState().entries, this.section, this.me())) return;
    const wait = this.lastCaret + CARET_EVERY_MS - Date.now();
    if (wait <= 0) return this.sendCaret();
    this.caretTimer ??= setTimeout(() => {
      this.caretTimer = undefined;
      this.sendCaret();
    }, wait);
  }

  close(): void {
    clearTimeout(this.timer);
    clearTimeout(this.caretTimer);
    usePointers.setState({ pointers: [] });
  }

  private sendCaret(): void {
    // Only a cursor you placed: a section just opened has one at its start that nobody put there.
    if (this.editor.isDestroyed || !this.editor.isFocused) return;
    const caret = caretOf(this.editor.state);
    if (!caret) return;
    this.lastCaret = Date.now();
    this.live.caret(this.section, caret);
  }

  /** Shows who is here as things stand, and comes back when something of it runs out. */
  private publish(): void {
    if (this.editor.isDestroyed) return;
    const { state } = this.editor;
    const now = Date.now();
    const who = new Map(othersIn(useHere.getState().entries, this.section, this.me()).map((entry) => [entry.id, entry]));
    const carets: TheirCaret[] = [];
    for (const [from, caret] of this.carets) {
      const entry = who.get(from);
      if (entry && posOf(state.doc, caret.head) !== undefined) carets.push({ from, name: entry.person.name, colour: colourOf(entry), active: entry.active, caret });
    }
    const stops = this.stopsHere(now);
    carets.push(...this.aiCarets(now, stops));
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
    // Only a real change is dispatched, since each has every cursor and tag measured again (Carets.tsx).
    const shown = togetherIn(state);
    const next = { carets, waiting: [...waiting.values()], writing: shown.writing.filter((edit) => now < edit.at + writesFor(edit.blocks) + GLOWS_MS), stops };
    const changed = JSON.stringify([next.carets, next.waiting]) !== JSON.stringify([shown.carets, shown.waiting]) || next.writing.length !== shown.writing.length || stops !== shown.stops;
    if (changed) showTogether(this.editor, next);
    this.showPointers(who);
    this.seek(carets, now);

    const { ais, aisAt } = useHere.getState();
    const change = nextChange(ais, now - aisAt);
    const times = [
      ...[...this.typing.values()].map((typing) => typing.until),
      ...next.writing.map((edit) => edit.at + writesFor(edit.blocks) + GLOWS_MS),
      ...(change === undefined ? [] : [now + change]),
      ...(!useHere.getState().paused && this.isWriting(useHere.getState().following, now) ? [now + ALONG_MS] : []),
    ];
    clearTimeout(this.timer);
    if (times.length) this.timer = setTimeout(() => this.publish(), Math.max(50, Math.min(...times) - now + 20));
  }

  /** The AIs at work here whose last words are in this section too, so each has a cursor. */
  private aisWriting(now: number): AiNow[] {
    return aisHere(now).filter((ai) => ai.section === this.section && ai.wrote?.section === this.section);
  }

  /**
   * Where each AI stopped (since 0.13.1): where its edit came in here, or for one that wrote before this
   * page had the section open, where the room says it did. From then on the page keeps it (presence.ts).
   */
  private stopsHere(now: number): ReadonlyMap<string, Spot> {
    const { stops } = togetherIn(this.editor.state);
    const index = blockIndex(this.editor.state.doc);
    const heard = this.aisWriting(now).flatMap(({ id, wrote }): [string, Spot][] => {
      const { block, at } = wrote!;
      const node = index.get(block)?.node;
      if (!node || stops.get(id)?.block === block) return [];
      return [[id, { block, offset: node.isTextblock && at !== undefined ? 1 + at : endOf(node) }]];
    });
    return heard.length ? new Map([...stops, ...heard]) : stops;
  }

  /**
   * The AIs' cursors here: each where it stopped, while its latest call was in this section too. One
   * whose edit just came in has its cursor at once, before the notebook's info says it is here.
   */
  private aiCarets(now: number, stops: ReadonlyMap<string, Spot>): TheirCaret[] {
    const { doc } = this.editor.state;
    const caret = (from: string, name: string, active: boolean): TheirCaret[] => {
      const spot = stops.get(from);
      return !spot || posOf(doc, spot) === undefined ? [] : [{ from, name, colour: AI_COLOUR, active, caret: { anchor: spot, head: spot }, ai: true }];
    };
    const all = this.aisWriting(now);
    // Of an AI's chats, one that has gone quiet has no cursor beside another that called since.
    const here = all.filter((ai) => !ai.faded || !all.some((other) => other.name === ai.name && other.quiet < ai.quiet));
    const coming = [...this.wrote].filter(([id, edit]) => now < edit.until && !here.some((ai) => ai.id === id));
    return [...here.flatMap((ai) => caret(ai.id, ai.name, !ai.faded)), ...coming.flatMap(([id, { name }]) => caret(id, name, true))];
  }

  /** An AI's edit is coming in now, so its cursor moves by itself (Carets.tsx). */
  private isWriting(id: string | undefined, now: number): boolean {
    return togetherIn(this.editor.state).writing.some((edit) => edit.id === id && now - edit.at < writesFor(edit.blocks));
  }

  private showPointers(who: ReadonlyMap<string, HereEntry>): void {
    const pointers: TheirPointer[] = [];
    for (const [from, { block, at }] of this.pointers) {
      const entry = who.get(from);
      if (entry && at) pointers.push({ from, name: entry.person.name, colour: colourOf(entry), active: entry.active, block, at });
    }
    if (JSON.stringify(pointers) !== JSON.stringify(usePointers.getState().pointers)) usePointers.setState({ pointers });
  }

  /** Where whom you follow is here: the drawing they point at, and their cursor, which goes along with an AI's words as they come in. */
  private followed(carets: readonly TheirCaret[], now: number): { drawing?: Spot; spot?: Spot } {
    const { following } = useHere.getState();
    if (following === undefined) return {};
    const theirs = carets.find((caret) => caret.from === following);
    const edit = togetherIn(this.editor.state).writing.find((candidate) => candidate.id === following);
    const spot = (theirs && edit && cursorAt(edit.blocks, now - edit.at)) ?? theirs?.caret.head;
    const pointing = this.pointers.get(following);
    return { ...(pointing?.at ? { drawing: { block: pointing.block, offset: 0 } } : {}), ...(spot ? { spot } : {}) };
  }

  /**
   * Brings whom you follow in sight when they are somewhere else than before: at a drawing they point
   * at, or where their cursor is; not while you look around yourself, and wherever they are then once
   * you go back to them (since 0.12.2).
   */
  private seek(carets: readonly TheirCaret[], now: number): void {
    const { following, paused } = useHere.getState();
    if (following === undefined || paused) {
      this.sought = {};
      return;
    }
    const at = this.followed(carets, now);
    const drawing = at.drawing && `${following} ${at.drawing.block}`;
    const caret = at.spot && `${following} ${at.spot.block} ${at.spot.offset}`;
    const place = drawing && drawing !== this.sought.drawing ? at.drawing : caret && caret !== this.sought.caret ? at.spot : undefined;
    // Put off while you scroll yourself: SectionView has it looked for again a moment after.
    if (place && this.following(place) === false) return;
    this.sought = { caret, drawing };
  }
}
