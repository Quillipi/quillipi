/**
 * Where the name on someone's cursor goes (since 0.13.1; before, always above it), so it covers none
 * of the page's words: above the cursor where there is room, as between two paragraphs; or after it,
 * where the line's words end; or under it. In the middle of a paragraph, where there is no such place,
 * a person's name stays above, and an AI's shrinks to a small mark between the lines: its cursor stays
 * for minutes after it is done, and its face in the tab bar says who it is.
 *
 * Only boxes in and out, so it runs in tests without a page (Carets.tsx measures and draws).
 */

/** A box on the page, in the layer's own coordinates. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Flag {
  place: 'above' | 'after' | 'under' | 'small';
  box: Box;
  /** Moved left to end inside the page, so its corner isn't at the cursor. */
  shifted: boolean;
}

/** As its line of text is (editor.css). */
export const FLAG_HEIGHT = 18;
/** A small mark fits between two lines of the page's text. */
const SMALL = 7;
/** How far after the cursor a flag starts. */
const GAP = 6;
/** A line's box is taller than its letters, so a flag may reach this far into it. */
const TOUCH = 3;

/**
 * The flag of a cursor: `width` is its name's, `page` the layer's, `words` what it must not cover and
 * `flags` those already placed. While an AI's words come in (`comes`) its name goes under them, where
 * its next words aren't on the page yet.
 */
export function placeFlag({ cursor, width, page, words, flags, ai = false, comes = false }: { cursor: Box; width: number; page: number; words: readonly Box[]; flags: readonly Box[]; ai?: boolean; comes?: boolean }): Flag {
  const { left: x, top, bottom } = cursor;
  const shift = Math.max(0, Math.min(x - 1 + width - page, x - 1));
  const at = (place: Flag['place'], left: number, y: number): Flag => ({ place, box: { left, top: y, right: left + width, bottom: y + FLAG_HEIGHT }, shifted: place !== 'after' && shift > 0 });
  const above = at('above', x - 1 - shift, top - FLAG_HEIGHT);
  const under = at('under', x - 1 - shift, bottom);
  const after = at('after', x + GAP, (top + bottom - FLAG_HEIGHT) / 2);
  const free = ({ box }: Flag, around: readonly Box[]) => !around.some((other) => covers(box, other));

  if (comes && free(under, flags)) return under;
  const places = after.box.right <= page ? [above, after, under] : [above, under];
  const found = places.find((flag) => free(flag, [...words, ...flags]));
  if (found) return found;
  if (ai && !comes) return { place: 'small', box: { left: x - 1, top: top - SMALL, right: x - 1 + SMALL, bottom: top }, shifted: false };
  // Over the words, as there is no room, but higher than any flag it would cover.
  let lifted = above;
  while (flags.some((other) => covers(lifted.box, other))) lifted = at('above', above.box.left, lifted.box.top - FLAG_HEIGHT - 1);
  return lifted;
}

/** Whether two boxes share more than a touch. */
export function covers(one: Box, other: Box): boolean {
  return one.left < other.right && other.left < one.right && one.top < other.bottom - TOUCH && other.top + TOUCH < one.bottom;
}
