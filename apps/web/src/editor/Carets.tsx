/**
 * Other people's text cursors over the page (since 0.12.0, step T5a): a line in each person's colour
 * where their cursor is, with a flag of their name for as long as their cursor is there (Karan's
 * choice: so a pause doesn't hide where someone was typing), where it covers no words when there is
 * such a place (flags.ts, since 0.13.1), and at half strength while their page is behind other
 * windows; and on a paragraph someone is typing in, a tag with their name. A keystroke refused there
 * makes the tag say when it is yours. An AI's cursor is orange, with ✦ before its name, and goes along
 * as its words come in (since 0.12.1, ai-writing.ts).
 *
 * Drawn over the page, out of the text's way, so typing, selecting and input methods work as without
 * them, and never past the page's sides. Cursors glide to new places, unless the device asks for less
 * motion.
 */
import { WAIT_MS } from '@inklog/core';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { stillness } from '../lib/motion';
import { Spark } from '../ui/Marks';
import { cursorAt, writesFor } from './ai-writing';
import { type Box, type Flag, covers, placeFlag } from './flags';
import { type TheirCaret, WAITING_EVENT, blockIndex, firstName, posOf, rangeOf, togetherIn } from './presence';

interface DrawnCaret {
  from: string;
  name: string;
  colour: string;
  active: boolean;
  ai?: true;
  x: number;
  y: number;
  height: number;
  flag: Flag;
}

interface DrawnTag {
  block: string;
  colour: string;
  /** What it says, and what it says once a keystroke there was refused, each with where it ends. */
  words: string;
  x: number;
  refused: string;
  refusedX: number;
  y: number;
  /** At the paragraph's bottom right, since a name flag is where it would be at the top. */
  below: boolean;
}

/** The widest a flag and a refused tag's words may be (editor.css). */
const MAX_FLAG = 260;
const MAX_TAG = 420;

export function Carets({ editor }: { editor: Editor }) {
  const layer = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<{ carets: DrawnCaret[]; tags: DrawnTag[] }>({ carets: [], tags: [] });
  const [refused, setRefused] = useState<string>();

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!layer.current || editor.isDestroyed) return;
        setDrawn(measure(editor, layer.current));
        // While an AI's words come in, its cursor goes along with them.
        if (togetherIn(editor.state).writing.some((edit) => Date.now() - edit.at <= writesFor(edit.blocks) + 50)) draw();
      });
    };
    draw();
    editor.on('transaction', draw);
    const resizes = new ResizeObserver(draw);
    resizes.observe(editor.view.dom);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waiting = (event: Event) => {
      setRefused((event as CustomEvent<{ block: string }>).detail.block);
      clearTimeout(timer);
      timer = setTimeout(() => setRefused(undefined), 2500);
    };
    window.addEventListener(WAITING_EVENT, waiting);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      editor.off('transaction', draw);
      resizes.disconnect();
      window.removeEventListener(WAITING_EVENT, waiting);
    };
  }, [editor]);

  return (
    <div className="together-layer" ref={layer} aria-hidden="true">
      {drawn.tags.map((tag) => {
        const now = refused === tag.block;
        // On the outline, in the space between two paragraphs, and longer words grow away from this one,
        // so it covers none of its text.
        const place = tag.below ? '- 5px' : '+ 5px - 100%';
        return (
          <span key={tag.block} className={cn('waiting-tag', now && 'refused')} style={{ '--who': tag.colour, transform: `translate(calc(${now ? tag.refusedX : tag.x}px - 100%), calc(${tag.y}px ${place}))` } as React.CSSProperties}>
            {now ? tag.refused : tag.words}
          </span>
        );
      })}
      {drawn.carets.map((caret) => (
        <span key={caret.from} className={cn('their-caret', !caret.active && 'away')} style={{ '--who': caret.colour, transform: `translate(${caret.x}px, ${caret.y}px)`, height: caret.height } as React.CSSProperties}>
          <Flagged caret={caret} />
        </span>
      ))}
    </div>
  );
}

/** The name on a cursor, placed from it; or only a small mark, where the name would cover words. */
function Flagged({ caret: { name, ai, x, y, flag } }: { caret: DrawnCaret }) {
  // The cursor is two pixels wide, around where it is.
  const transform = `translate(${flag.box.left - (x - 1)}px, ${flag.box.top - y}px)`;
  if (flag.place === 'small') return <span className="their-flag small" style={{ transform }} />;
  return (
    <span className={cn('their-flag', flag.place, flag.shifted && 'shifted')} style={{ transform }}>
      {ai && <Spark className="mr-1 inline size-2.5 align-[-0.5px]" />}
      {name}
    </span>
  );
}

/** What a paragraph's tag says: who is typing, and once a keystroke there was refused, when it is yours. */
function tagWords(name: string, node: PMNode): { words: string; refused: string } {
  const drawn = node.type.name === 'canvas' ? 'this drawing' : node.type.name === 'image' ? 'this image' : undefined;
  const yours = `It’s yours ${WAIT_MS / 1000} s after they stop.`;
  return drawn ? { words: `${firstName(name)} is editing`, refused: `${firstName(name)} is editing ${drawn}. ${yours}` } : { words: `${firstName(name)} is typing`, refused: `${firstName(name)} is typing here. ${yours}` };
}

/** Where each cursor and tag goes, in the layer's own coordinates, which scroll with the page. */
function measure(editor: Editor, layer: HTMLElement): { carets: DrawnCaret[]; tags: DrawnTag[] } {
  const { view, state } = editor;
  const { carets, waiting, writing } = togetherIn(state);
  if (!carets.length && !waiting.length) return { carets: [], tags: [] };
  const base = layer.getBoundingClientRect();
  const index = blockIndex(state.doc);
  const now = stillness() ? Infinity : Date.now();
  const found: { caret: TheirCaret; pos: number; cursor: Box; comes: boolean }[] = [];
  for (const theirs of carets) {
    const { from, ai, caret } = theirs;
    const edit = ai && writing.find((candidate) => candidate.id === from);
    const chosen = rangeOf(state.doc, caret, index);
    // Someone who chose a drawing has their cursor at its top, not after it, where the next block starts.
    const pos = chosen?.whole ? chosen.from : posOf(state.doc, (edit && cursorAt(edit.blocks, now - edit.at)) ?? caret.head, index);
    const box = pos === undefined ? undefined : cursorBox(view, pos);
    if (pos === undefined || !box) continue;
    const [x, y] = [box.left - base.left, box.top - base.top];
    const cursor = { left: x, right: x, top: y, bottom: y + Math.max(14, box.bottom - box.top) };
    found.push({ caret: theirs, pos, cursor, comes: edit !== undefined && now - edit.at < writesFor(edit.blocks) });
  }
  // The first on the page has its flag first, so the others go around it.
  found.sort((a, b) => a.cursor.top - b.cursor.top || a.cursor.left - b.cursor.left);
  const drawn: DrawnCaret[] = [];
  for (const { caret, pos, cursor, comes } of found) {
    const { from, name, colour, active, ai } = caret;
    const width = Math.min(MAX_FLAG, 12 + (ai ? 14 : 0) + textWidth(name, layer));
    const words = comes ? [] : wordsAround(view, pos, base);
    const flag = placeFlag({ cursor, width, page: base.width, words, flags: drawn.map((other) => other.flag.box), ...(ai ? { ai } : {}), comes });
    drawn.push({ from, name, colour, active, ...(ai ? { ai } : {}), x: cursor.left, y: cursor.top, height: cursor.bottom - cursor.top, flag });
  }
  const tags: DrawnTag[] = [];
  for (const { block, name, colour } of waiting) {
    const place = index.get(block);
    const box = place && ownBox(view, place.pos);
    if (!box) continue;
    const right = box.right - base.left;
    const top = box.top - base.top;
    const { words, refused } = tagWords(name, place.node);
    const wide = 18 + textWidth(words, layer);
    const wider = Math.min(MAX_TAG, base.width, 18 + textWidth(refused, layer));
    // A tag sits on the paragraph's top right, unless a name flag is there: then on its bottom right.
    // Its longer words are counted, so it stays where it is when they show.
    const flagged = drawn.some(({ flag }) => covers(flag.box, { left: right - wider - 4, right: right + 4, top: top - 18, bottom: top + 16 }));
    // One wider than what it is on, as a small drawing, still starts inside the page.
    tags.push({ block, colour, words, x: Math.max(right, wide), refused, refusedX: Math.max(right, wider), y: flagged ? box.bottom - base.top : top, below: flagged });
  }
  return { carets: drawn, tags };
}

/** Where a cursor is on the screen: among a block's words, or at the top left corner of a drawing or an image, which has none. */
function cursorBox(view: EditorView, pos: number): { left: number; top: number; bottom: number } | undefined {
  const node = view.state.doc.nodeAt(pos);
  if (node?.isBlock && node.isAtom) {
    const box = ownBox(view, pos);
    return box && { left: box.left, top: box.top, bottom: box.top };
  }
  try {
    return view.coordsAtPos(pos);
  } catch {
    return undefined; // the page has changed since this was asked for, and will be drawn again
  }
}

/**
 * The boxes of the words a flag at this cursor could cover: its own block's, line by line, and those of
 * the blocks before and after it; a drawing, an image or a table counts whole.
 */
function wordsAround(view: EditorView, pos: number, base: DOMRect): Box[] {
  const { doc } = view.state;
  const place = doc.resolve(pos);
  const boxes: Box[] = [];
  const add = ({ left, top, right, bottom }: DOMRect) => boxes.push({ left: left - base.left, top: top - base.top, right: right - base.left, bottom: bottom - base.top });
  for (const index of [place.index(0) - 1, place.index(0), place.index(0) + 1]) {
    const node = doc.maybeChild(index);
    if (!node) continue;
    const start = place.posAtIndex(index, 0);
    if (!node.isTextblock) {
      const box = ownBox(view, start);
      if (box) add(box);
      continue;
    }
    const element = view.nodeDOM(start);
    if (!(element instanceof HTMLElement)) continue;
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) if (line.width > 0) add(line);
    }
  }
  return boxes;
}

/** A block's own box on the screen. The editor's box around a drawing that floats beside the text has no height. */
function ownBox(view: EditorView, pos: number): DOMRect | undefined {
  const element = view.nodeDOM(pos);
  if (!(element instanceof HTMLElement)) return undefined;
  return (element.matches('[data-block-id]') ? element : (element.querySelector('[data-block-id]') ?? element)).getBoundingClientRect();
}

const widths = new Map<string, number>();
let pen: CanvasRenderingContext2D | null | undefined;

/** How wide a flag's or a tag's words are, in the layer's font (editor.css), each measured once. */
function textWidth(text: string, layer: HTMLElement): number {
  let width = widths.get(text);
  if (width === undefined) {
    pen ??= document.createElement('canvas').getContext('2d');
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(layer);
    if (pen) pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    // Rounded up, with a pixel to spare for a font that loads after.
    width = Math.ceil(pen ? pen.measureText(text).width : text.length * 6.6) + 1;
    widths.set(text, width);
  }
  return width;
}
