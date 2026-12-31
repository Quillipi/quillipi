/**
 * A small label that names a button when the pointer rests on it or it takes focus. A phone or
 * tablet can't rest a pointer on anything: there a tap would show the label and leave it over the
 * page, so it has none. Every button also has its name for screen readers (aria-label).
 *
 * A button whose panel or menu is open needs no label over it, nor one that only got the focus back
 * as its panel closed after a click (since 0.14.0): the bell's lay over its own Inbox.
 */
import { Tooltip as Radix } from 'radix-ui';
import { type ReactNode, useRef, useState } from 'react';

export const TooltipProvider = Radix.Provider;

const NO_HOVER = typeof matchMedia !== 'undefined' && matchMedia('(hover: none)').matches;

export function Tooltip({ label, keys, side = 'bottom', children }: { label: ReactNode; keys?: string; side?: 'top' | 'right' | 'bottom' | 'left'; children: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (NO_HOVER) return children;
  return (
    <Radix.Root open={open} onOpenChange={(next) => setOpen(next && button.current?.getAttribute('aria-expanded') !== 'true')}>
      <Radix.Trigger asChild ref={button} onFocus={(event) => !event.currentTarget.matches(':focus-visible') && event.preventDefault()}>
        {children}
      </Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          side={side}
          sideOffset={7}
          collisionPadding={8}
          className="z-[70] flex animate-fade items-center gap-2 rounded-lg bg-[#1b1826] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-pop select-none"
        >
          {label}
          {keys && <kbd className="font-sans text-[11px] text-white/55">{keys}</kbd>}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
