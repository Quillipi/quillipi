/**
 * The colours a notebook or an organization can have, to choose one from. A screen reader says their
 * names, and so does the pointer: "#2f5bd3" tells nobody anything (0.14.0, step T7).
 */
import { NOTEBOOK_COLOURS } from '@inklog/core';
import { Check } from 'lucide-react';
import { type ReactNode, useId } from 'react';

export const COLOUR_NAMES: Record<(typeof NOTEBOOK_COLOURS)[number], string> = {
  '#2f5bd3': 'Blue',
  '#0f8b8d': 'Teal',
  '#2e8b57': 'Green',
  '#7a8a2e': 'Olive',
  '#c98a1b': 'Amber',
  '#d0652a': 'Orange',
  '#c4413b': 'Red',
  '#c2477f': 'Pink',
  '#56657a': 'Grey',
  '#8a5a3c': 'Brown',
};

/** In a form: a round button for each, one of them on. `children` stands after the last one. */
export function Colours({ value, onChange, children }: { value: string; onChange(colour: string): void; children?: ReactNode }) {
  const group = useId();
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-medium">Colour</legend>
      <div className="flex flex-wrap items-center gap-2">
        {NOTEBOOK_COLOURS.map((option) => (
          <label
            key={option}
            title={COLOUR_NAMES[option]}
            className="relative grid size-8 cursor-pointer place-items-center rounded-full ring-offset-2 transition-transform hover:scale-110 has-checked:ring-2 has-checked:ring-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring touch:size-11"
            style={{ background: option }}
          >
            <input type="radio" name={group} value={option} checked={value === option} onChange={() => onChange(option)} aria-label={COLOUR_NAMES[option]} className="peer sr-only" />
            <Check className="size-4 text-white opacity-0 peer-checked:opacity-100" strokeWidth={3} aria-hidden="true" />
          </label>
        ))}
        {children}
      </div>
    </fieldset>
  );
}
