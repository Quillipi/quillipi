/**
 * Others' pointers on the open section's drawings (since 0.12.1, step T5b), as its room passes them on
 * (together.ts), for each drawing to show its own (Pointers.tsx): on the page, and in the drawing
 * editor. Kept apart from the page's state, since they move several times a second.
 */
import type { BoardPoint } from '@inklog/core';
import { create } from 'zustand';

export interface TheirPointer {
  /** Their page: the room's name for it. */
  from: string;
  name: string;
  colour: string;
  /** Their page is in front of them; one behind other windows shows at half strength. */
  active: boolean;
  /** The drawing, and where on it. */
  block: string;
  at: BoardPoint;
}

export const usePointers = create<{ pointers: TheirPointer[] }>()(() => ({ pointers: [] }));
