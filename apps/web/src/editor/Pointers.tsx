/**
 * Others on a drawing (since 0.12.1, step T5b): each one's pointer, an arrow in their colour with
 * their name, where theirs is on it, on the page and in the drawing editor; and its shapes gliding as
 * someone who has it open moves them. Places are in the drawing's own units, so they hold at any size.
 */
import { type BoardPoint, BOARD_WIDTH, CARET_EVERY_MS, type CanvasElement, boardHeight, isFramed } from '@inklog/core';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { stillness } from '../lib/motion';
import { usePointers } from './pointing';

/** The pointers on one drawing, drawn over it: its parent must be the drawing's own box. */
export function Pointers({ block, aspect }: { block: string; aspect: number }) {
  const pointers = usePointers((state) => state.pointers);
  const height = boardHeight(aspect);
  const here = pointers.filter((pointer) => pointer.block === block);
  if (!here.length) return null;
  return (
    <div className="their-pointers" aria-hidden="true">
      {here.map(({ from, name, colour, active, at }) => (
        <span
          key={from}
          // Near the right or the bottom edge, the name goes to the arrow's other side, so it stays in the drawing.
          className={cn('their-pointer', !active && 'away', at.x > BOARD_WIDTH * 0.68 && 'name-left', at.y > height * 0.8 && 'name-above')}
          style={{ '--who': colour, left: `${(at.x / BOARD_WIDTH) * 100}%`, top: `${(Math.min(at.y, height) / height) * 100}%` } as React.CSSProperties}
        >
          <svg viewBox="0 0 16 16">
            <path d="M1 1l5.2 13.2 2-5.6 5.8-1.9z" />
          </svg>
          <span className="their-name">{name}</span>
        </span>
      ))}
    </div>
  );
}

/** Where a pointer is on a drawing, from its place on the screen and the drawing's box there; at its edge when it is past it, as while a shape is dragged out. */
export function boardPoint({ clientX, clientY }: { clientX: number; clientY: number }, box: DOMRect, aspect: number): BoardPoint {
  const scale = BOARD_WIDTH / box.width;
  const within = (value: number, most: number) => Math.round(Math.min(Math.max(value, 0), most) * 10) / 10;
  return { x: within((clientX - box.left) * scale, BOARD_WIDTH), y: within((clientY - box.top) * scale, boardHeight(aspect)) };
}

/**
 * A drawing's shapes as they show while someone else has it open: their page says where the shapes are
 * a few times a second (core/live.ts), and in between they glide from where they were, with the pointer
 * that moves them.
 */
export function useGliding(target: CanvasElement[], gliding: boolean): CanvasElement[] {
  const [shown, setShown] = useState(target);
  const last = useRef(target);
  useEffect(() => {
    const show = (elements: CanvasElement[]) => {
      last.current = elements;
      setShown(elements);
    };
    const from = last.current;
    if (!gliding || from === target || stillness()) return show(target);
    const start = performance.now();
    let frame = requestAnimationFrame(function glide(now) {
      const part = (now - start) / CARET_EVERY_MS;
      show(part < 1 ? between(from, target, Math.max(0, part)) : target);
      if (part < 1) frame = requestAnimationFrame(glide);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, gliding]);
  return gliding ? shown : target;
}

/** `to`, with each shape that is in `from` too `part` of the way from its place there. */
export function between(from: readonly CanvasElement[], to: readonly CanvasElement[], part: number): CanvasElement[] {
  const was = new Map(from.map((element) => [element.id, element]));
  return to.map((element) => {
    const start = was.get(element.id);
    if (!isFramed(element) || !start || !isFramed(start)) return element;
    const way = (a: number, b: number) => a + (b - a) * part;
    return { ...element, x: way(start.x, element.x), y: way(start.y, element.y), w: way(start.w, element.w), h: way(start.h, element.h) };
  });
}
