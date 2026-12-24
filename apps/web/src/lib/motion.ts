/** Whether the device asks for less motion: then nothing glides, scrolls smoothly or comes in word by word. */
export function stillness(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
