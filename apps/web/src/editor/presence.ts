/**
 * Other people in the page (since 0.12.0, step T5a of Design: Teams, TD11): their selections, washed
 * in their colour, and the paragraphs they are typing in, outlined in theirs. Such a paragraph waits
 * for you, as Word holds a paragraph someone is editing: what you type there is refused, and its tag
 * says whose it is and when it is yours (Carets.tsx draws the tags, the cursors and their name flags
 * over the page, from this plugin's state, so nothing here moves the text). A drawing someone has open
 * in the drawing editor waits the same way (since 0.12.1), and an AI's edit comes in word by word
 * (ai-writing.ts), with its words' times as decorations here.
 *
 * Where someone is goes between pages as a Spot, a block by its ID and how far into it, since
 * everyone's page holds the same blocks while their positions in the whole page differ.
 */
import { type Caret, type Spot, stillAt } from '@inklog/core';
import { type Editor, Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Writing } from './ai-writing';
import { FROM_ELSEWHERE, heedCursor, touchedBlocks } from './convert';

/** Another person's cursor in this section, or an AI's (since 0.12.1), as the page shows it. */
export interface TheirCaret {
  /** Their page: the room's name for it; or the AI's chat (core's aiChatId). */
  from: string;
  name: string;
  colour: string;
  /** Their page is in front of them; one behind other windows shows at half strength, and so does an AI quiet for a minute. */
  active: boolean;
  caret: Caret;
  ai?: true;
}

/** A paragraph someone else is typing in, or a drawing they have open, which waits for you. */
export interface WaitingBlock {
  block: string;
  name: string;
  colour: string;
}

export interface Together {
  carets: TheirCaret[];
  waiting: WaitingBlock[];
  /** AIs' edits that are coming in now, or still glow (since 0.12.1). */
  writing: Writing[];
  /**
   * Where each AI stopped in this section, by its chat (since 0.13.1). Nobody moves an AI's cursor as
   * the words around it change, as a person's own page moves theirs, so this plugin does.
   */
  stops: ReadonlyMap<string, Spot>;
}

const NOBODY: Together = { carets: [], waiting: [], writing: [], stops: new Map() };

export const togetherKey = new PluginKey<Together>('together');

/** The event a refused keystroke sends, naming the paragraph, so its tag says why. */
export const WAITING_EVENT = 'inklog:waiting';

/** Whether a block waits for you now; asked for something you are about to do there, it says so by its tag. */
export function refusedNow(state: EditorState, block: string): boolean {
  const waits = togetherIn(state).waiting.some((entry) => entry.block === block);
  if (waits && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(WAITING_EVENT, { detail: { block } }));
  return waits;
}

/** AIs' edits still coming in once the text changed: a block that anyone changed since the AI wrote in it shows whole, with nothing still to come in. */
function writingAfter(writing: Writing[], doc: PMNode): Writing[] {
  if (!writing.length) return writing;
  const index = blockIndex(doc);
  return writing.map((edit) => ({ ...edit, blocks: edit.blocks.filter(({ block, node }) => index.get(block)?.node.eq(node)) })).filter((edit) => edit.blocks.length);
}

/** The AIs' cursors once the text changed: each stays at the words it stopped at (core's stillAt). */
function stopsAfter({ stops, carets }: Together, { before, doc }: Transaction): Pick<Together, 'stops' | 'carets'> {
  if (!stops.size) return { stops, carets };
  const [was, now] = [blockIndex(before), blockIndex(doc)];
  const moved = new Map<string, Spot>();
  for (const [id, spot] of stops) {
    const [from, to] = [was.get(spot.block)?.node, now.get(spot.block)?.node];
    const changed = from && to && from !== to && from.isTextblock && to.isTextblock;
    moved.set(id, changed ? { ...spot, offset: 1 + stillAt(textIn(from), textIn(to), spot.offset - 1) } : spot);
  }
  const at = (id: string) => moved.get(id)!;
  return { stops: moved, carets: carets.map((caret) => (caret.ai && moved.has(caret.from) ? { ...caret, caret: { anchor: at(caret.from), head: at(caret.from) } } : caret)) };
}

/** A paragraph's words, a character for each place its offsets count. */
function textIn(node: PMNode): string {
  return node.textBetween(0, node.content.size, '', '\n');
}

/** What the page shows of other people now. */
export function togetherIn(state: EditorState): Together {
  return togetherKey.getState(state) ?? NOBODY;
}

/** Shows other people, or AIs' edits, as `together` says, changing nothing in the text or its undo history. */
export function showTogether(editor: Editor, together: Partial<Together>): void {
  if (editor.isDestroyed) return;
  heedCursor();
  editor.view.dispatch(editor.state.tr.setMeta(togetherKey, together).setMeta('addToHistory', false));
}

export const TogetherPlugin = Extension.create({
  name: 'together',
  addProseMirrorPlugins: () => [togetherPlugin()],
});

/** The plugin itself, kept apart so it runs in tests without an editor. */
export function togetherPlugin(): Plugin<Together> {
  return new Plugin<Together>({
    key: togetherKey,
    state: {
      init: () => NOBODY,
      apply: (transaction, value) => {
        const news = transaction.getMeta(togetherKey) as Partial<Together> | undefined;
        const next = news ? { ...value, ...news } : value;
        if (!transaction.docChanged) return next;
        return { ...next, ...stopsAfter(next, transaction), writing: writingAfter(next.writing, transaction.doc) };
      },
    },
    props: {
      decorations: (state) => {
        const { carets, waiting, writing } = togetherIn(state);
        if (!carets.length && !waiting.length && !writing.length) return null;
        const decorations: Decoration[] = [];
        const index = blockIndex(state.doc);
        for (const { block, node, words, whole } of writing.flatMap((edit) => edit.blocks)) {
          const place = index.get(block);
          if (!place) continue;
          for (const { from, to, at } of words) {
            const style = `--at: ${at}ms`;
            if (whole) decorations.push(Decoration.node(place.pos, place.pos + node.nodeSize, { class: 'ai-block', style }));
            else if (to > from) decorations.push(Decoration.inline(place.pos + from, place.pos + to, { class: 'ai-word', style }));
          }
        }
        for (const { block, colour } of waiting) {
          const place = index.get(block);
          if (place) decorations.push(Decoration.node(place.pos, place.pos + place.node.nodeSize, { class: 'their-paragraph', style: `--who: ${colour}` }));
        }
        for (const { caret, colour, active } of carets) {
          const range = rangeOf(state.doc, caret, index);
          if (!range || range.from === range.to) continue;
          const { from, to, whole } = range;
          const style = `--who: ${colour}${active ? '' : '; opacity: 0.5'}`;
          // A drawing or an image chosen whole is framed; words are washed in their colour.
          if (whole) decorations.push(Decoration.node(from, to, { class: 'their-figure', style }));
          else decorations.push(Decoration.inline(from, to, { class: 'their-selection', style }));
        }
        return DecorationSet.create(state.doc, decorations);
      },
    },
    // What you type in a paragraph that waits for you is refused, and its tag says so.
    filterTransaction: (transaction, state) => {
      if (!transaction.docChanged || transaction.getMeta(FROM_ELSEWHERE) || !togetherIn(state).waiting.length) return true;
      return !touchedBlocks(transaction).some((block) => refusedNow(state, block));
    },
  });
}

/** Every block's place in the page, by its ID, worked out once per version of the page. */
const indexes = new WeakMap<PMNode, Map<string, { pos: number; node: PMNode }>>();

export function blockIndex(doc: PMNode): Map<string, { pos: number; node: PMNode }> {
  let index = indexes.get(doc);
  if (!index) {
    index = new Map();
    doc.forEach((node, pos) => {
      if (typeof node.attrs.id === 'string' && node.attrs.id) index!.set(node.attrs.id, { pos, node });
    });
    indexes.set(doc, index);
  }
  return index;
}

/** Where a position is, as a Spot: the block it is in, and how far into it. */
export function spotOf(doc: PMNode, pos: number): Spot | undefined {
  if (!doc.childCount) return undefined;
  const at = Math.max(0, Math.min(pos, doc.content.size));
  const resolved = doc.resolve(at);
  const index = Math.min(resolved.index(0), doc.childCount - 1);
  const start = resolved.posAtIndex(index, 0);
  const node = doc.child(index);
  const id = node.attrs.id;
  if (typeof id !== 'string' || !id) return undefined;
  return { block: id, offset: Math.max(0, Math.min(at - start, node.nodeSize)) };
}

/** The person's own cursor, as a Caret, to send. */
export function caretOf(state: EditorState): Caret | undefined {
  const anchor = spotOf(state.doc, state.selection.anchor);
  const head = spotOf(state.doc, state.selection.head);
  return anchor && head ? { anchor, head } : undefined;
}

/**
 * A Spot's position in this page, or none when its block isn't here. In a paragraph it stays
 * inside the text, since someone's words may be shorter here than on their page.
 */
export function posOf(doc: PMNode, spot: Spot, index = blockIndex(doc)): number | undefined {
  const place = index.get(spot.block);
  if (!place) return undefined;
  const size = place.node.nodeSize;
  const offset = place.node.isTextblock ? Math.max(1, Math.min(spot.offset, size - 1)) : Math.max(0, Math.min(spot.offset, size));
  return place.pos + offset;
}

/** What a Caret selects in this page, from the start; `whole` when that is a drawing, an image or a line by itself, not words. None when it isn't in this page. */
export function rangeOf(doc: PMNode, caret: Caret, index = blockIndex(doc)): { from: number; to: number; whole: boolean } | undefined {
  const anchor = posOf(doc, caret.anchor, index);
  const head = posOf(doc, caret.head, index);
  if (anchor === undefined || head === undefined) return undefined;
  const [from, to] = anchor < head ? [anchor, head] : [head, anchor];
  const node = from < to ? doc.nodeAt(from) : null;
  return { from, to, whole: node !== null && !node.isText && !node.isTextblock && from + node.nodeSize === to };
}

/** Where an AI's cursor stands in a block it wrote in, as an offset into it: at the end of its words, or at the top of a drawing. */
export function endOf(node: PMNode): number {
  return node.isTextblock ? node.nodeSize - 1 : 0;
}

/** A name's first word, for a paragraph's tag, where the full name would crowd it: "Karan is typing". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
