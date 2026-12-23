/**
 * Other people's text cursors over the page (since 0.12.0, step T5a): a line in each person's colour
 * where their cursor is, with a flag of their name above it for as long as their cursor is there
 * (Karan's choice: so a pause doesn't hide where someone was typing), at half strength while their
 * page is behind other windows; and on a paragraph someone is typing in, a tag with their name. A
 * keystroke refused there makes the tag say when it is yours. Drawn over the page, out of the
 * text's way, so typing, selecting and input methods work as without them; cursors glide to new
 * places, unless the device asks for less motion.
 */
import { WAIT_MS } from '@inklog/core';
import type { Editor } from '@tiptap/core';
import { useEffect, useRef, useState } from 'react';
import { WAITING_EVENT, blockIndex, firstName, posOf, togetherIn } from './presence';

interface DrawnCaret {
  from: string;
  name: string;
  colour: string;
  active: boolean;
  x: number;
  y: number;
  height: number;
  /** How far the flag is lifted, so two flags on one line don't cover each other. */
  lift: number;
}

interface DrawnTag {
  block: string;
  name: string;
  colour: string;
  x: number;
  y: number;
  /** At the paragraph's bottom right, since a name flag is where it would be at the top. */
  below: boolean;
}

const FLAG_HEIGHT = 19;
/** A flag's width, guessed from its name, for keeping flags apart before they are drawn. */
const flagWidth = (name: string) => 14 + name.length * 6.6;
/** What a paragraph's tag says: who is typing, and once a keystroke there was refused, when it is yours. */
const tagText = (name: string, refused: boolean) => (refused ? `${firstName(name)} is typing here. It’s yours ${WAIT_MS / 1000} s after they stop.` : `${firstName(name)} is typing`);
/** A tag's width, guessed as for flags: the longer words, so a tag stays where it is when they show. */
const tagWidth = (name: string) => Math.min(320, 18 + tagText(name, true).length * 6.3);

export function Carets({ editor }: { editor: Editor }) {
  const layer = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<{ carets: DrawnCaret[]; tags: DrawnTag[] }>({ carets: [], tags: [] });
  const [refused, setRefused] = useState<string>();

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => layer.current && !editor.isDestroyed && setDrawn(measure(editor, layer.current)));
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
      {drawn.tags.map((tag) => (
        <span key={tag.block} className={`waiting-tag${refused === tag.block ? ' refused' : ''}`} style={{ '--who': tag.colour, transform: `translate(calc(${tag.x}px - 100%), calc(${tag.y}px - ${tag.below ? 45 : 55}%))` } as React.CSSProperties}>
          {tagText(tag.name, refused === tag.block)}
        </span>
      ))}
      {drawn.carets.map((caret) => (
        <span key={caret.from} className={`their-caret${caret.active ? '' : ' away'}`} style={{ '--who': caret.colour, transform: `translate(${caret.x}px, ${caret.y}px)`, height: caret.height } as React.CSSProperties}>
          <span className="their-flag" style={{ transform: `translateY(${-caret.lift}px)` }}>
            {caret.name}
          </span>
        </span>
      ))}
    </div>
  );
}

/** Where each cursor and tag goes, in the layer's own coordinates, which scroll with the page. */
function measure(editor: Editor, layer: HTMLElement): { carets: DrawnCaret[]; tags: DrawnTag[] } {
  const { view, state } = editor;
  const { carets, waiting } = togetherIn(state);
  if (!carets.length && !waiting.length) return { carets: [], tags: [] };
  const base = layer.getBoundingClientRect();
  const index = blockIndex(state.doc);
  const drawn: DrawnCaret[] = [];
  for (const caret of carets) {
    const pos = posOf(state.doc, caret.caret.head, index);
    if (pos === undefined) continue;
    let box: { left: number; top: number; bottom: number };
    try {
      box = view.coordsAtPos(pos);
    } catch {
      continue;
    }
    drawn.push({ from: caret.from, name: caret.name, colour: caret.colour, active: caret.active, x: box.left - base.left, y: box.top - base.top, height: Math.max(14, box.bottom - box.top), lift: 0 });
  }
  // Flags that would cover one another on a line are stacked, the later ones higher.
  drawn.sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i < drawn.length; i++) {
    const flag = drawn[i]!;
    for (let j = 0; j < i; j++) {
      const other = drawn[j]!;
      const sameLine = Math.abs(other.y - flag.y) < FLAG_HEIGHT;
      const overlaps = flag.x < other.x + flagWidth(other.name) && other.x < flag.x + flagWidth(flag.name);
      if (sameLine && overlaps && other.lift === flag.lift) flag.lift += FLAG_HEIGHT;
    }
  }
  const tags: DrawnTag[] = [];
  for (const entry of waiting) {
    const place = index.get(entry.block);
    const element = place && (view.nodeDOM(place.pos) as HTMLElement | null);
    if (!element?.getBoundingClientRect) continue;
    const box = element.getBoundingClientRect();
    const right = box.right - base.left;
    const top = box.top - base.top;
    // A tag sits on the paragraph's top right, unless a name flag is there: then on its bottom right.
    const left = right - tagWidth(entry.name);
    const flagged = drawn.some((caret) => {
      const flagLeft = caret.x - 1;
      const flagBottom = caret.y - caret.lift;
      return flagLeft < right + 4 && left - 4 < flagLeft + flagWidth(caret.name) && flagBottom - FLAG_HEIGHT < top + 13 && top - 15 < flagBottom;
    });
    tags.push({ block: entry.block, name: entry.name, colour: entry.colour, x: right, y: flagged ? box.bottom - base.top : top, below: flagged });
  }
  return { carets: drawn, tags };
}
