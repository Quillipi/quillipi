/**
 * Small text helpers that take time in step with the text's length (since 0.8.1).
 *
 * A regular expression that repeats at the end of what it matches, such as /\/+$/, is tried from
 * every place in the text: on a long run of slashes followed by anything else, each try walks the
 * rest of the run, so the time grows with the square of the length. Anyone who can send Quillipi
 * a long enough name could keep it busy that way, so these walk the text once instead.
 */

/** `text` without any of `chars` at its start or its end, such as `notes` for `/notes/`. */
export function trimEnds(text: string, chars: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && chars.includes(text[start]!)) start++;
  while (end > start && chars.includes(text[end - 1]!)) end--;
  return text.slice(start, end);
}
