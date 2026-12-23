/**
 * Other people in the page (since 0.12.0, step T5a of Design: Teams, TD11): their selections, washed
 * in their colour, and the paragraphs they are typing in, outlined in theirs. Such a paragraph waits
 * for you, as Word holds a paragraph someone is editing: what you type there is refused, and its tag
 * says whose it is and when it is yours (Carets.tsx draws the tags, the cursors and their name flags
 * over the page, from this plugin's state, so nothing here moves the text).
 *
 * Where someone is goes between pages as a Spot, a block by its ID and how far into it, since
 * everyone's page holds the same blocks while their positions in the whole page differ.
 */
import type { Caret, Spot } from '@inklog/core';
import { type Editor, Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { FROM_ELSEWHERE, touchedBlocks } from './convert';

/** Another person's cursor in this section, as the page shows it. */
export interface TheirCaret {
  /** Their page: the room's name for it. */
  from: string;
  name: string;
  colour: string;
  /** Their page is in front of them; one behind other windows shows at half strength. */
  active: boolean;
  caret: Caret;
}

/** A paragraph someone else is typing in, which waits for you. */
export interface WaitingBlock {
  block: string;
  name: string;
  colour: string;
}

export interface Together {
  carets: TheirCaret[];
  waiting: WaitingBlock[];
}

const NOBODY: Together = { carets: [], waiting: [] };

export const togetherKey = new PluginKey<Together>('together');

/** The event a refused keystroke sends, naming the paragraph, so its tag says why. */
export const WAITING_EVENT = 'inklog:waiting';

/** What the page shows of other people now. */
export function togetherIn(state: EditorState): Together {
  return togetherKey.getState(state) ?? NOBODY;
}

/** Shows other people as `together` says, changing nothing in the text or its undo history. */
export function showTogether(editor: Editor, together: Together): void {
  if (editor.isDestroyed) return;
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
      apply: (transaction, value) => transaction.getMeta(togetherKey) ?? value,
    },
    props: {
      decorations: (state) => {
        const { carets, waiting } = togetherIn(state);
        if (!carets.length && !waiting.length) return null;
        const decorations: Decoration[] = [];
        const index = blockIndex(state.doc);
        for (const { block, colour } of waiting) {
          const place = index.get(block);
          if (place) decorations.push(Decoration.node(place.pos, place.pos + place.node.nodeSize, { class: 'their-paragraph', style: `--who: ${colour}` }));
        }
        for (const { caret, colour, active } of carets) {
          const anchor = posOf(state.doc, caret.anchor, index);
          const head = posOf(state.doc, caret.head, index);
          if (anchor === undefined || head === undefined || anchor === head) continue;
          const [from, to] = anchor < head ? [anchor, head] : [head, anchor];
          const style = `--who: ${colour}${active ? '' : '; opacity: 0.5'}`;
          // A drawing or an image chosen whole is framed; words are washed in their colour.
          const node = state.doc.nodeAt(from);
          if (node && !node.isText && !node.isTextblock && from + node.nodeSize === to) decorations.push(Decoration.node(from, to, { class: 'their-figure', style }));
          else decorations.push(Decoration.inline(from, to, { class: 'their-selection', style }));
        }
        return DecorationSet.create(state.doc, decorations);
      },
    },
    // What you type in a paragraph that waits for you is refused, and its tag says so.
    filterTransaction: (transaction, state) => {
      if (!transaction.docChanged || transaction.getMeta(FROM_ELSEWHERE)) return true;
      const { waiting } = togetherIn(state);
      if (!waiting.length) return true;
      const held = new Set(waiting.map((entry) => entry.block));
      const blocked = touchedBlocks(transaction).find((block) => held.has(block));
      if (!blocked) return true;
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(WAITING_EVENT, { detail: { block: blocked } }));
      return false;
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

/** A name's first word, for a paragraph's tag, where the full name would crowd it: "Karan is typing". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
