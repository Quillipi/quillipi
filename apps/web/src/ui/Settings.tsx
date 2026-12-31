/**
 * The parts every Settings page is made of (an organization's since 0.9.0, a notebook's since
 * 0.10.0): the row of tabs, a card per subject, and a switch for a rule that is on or off.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { chooseByKeys, tabStop } from '../lib/choose';
import { cn } from '../lib/cn';
import { useRoute } from '../router';

/**
 * The tabs, as a track with the one shown raised. Each tab names the panel under it, `settings-panel`; the Inbox's (since 0.13.1) count what waits in them.
 * Where they don't fit, as on a phone, the track scrolls to the one shown (since 0.14.0): a link to the last of them opened its panel under tabs that didn't show which.
 */
export function SettingsTabs<T extends string>({ tabs, shown, onChoose, label: name = 'Settings' }: { tabs: readonly { tab: T; label: string; count?: number }[]; shown: T; onChoose(tab: T): void; label?: string }) {
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = track.current;
    const tab = element?.querySelector<HTMLElement>('[aria-selected=true]');
    // Sideways here only: scrollIntoView would move the page too.
    if (element && tab) element.scrollLeft = tab.offsetLeft - (element.clientWidth - tab.offsetWidth) / 2;
  }, [shown, tabs.length]);
  return (
    <div ref={track} className="no-scrollbar relative flex max-w-full gap-0.5 self-start overflow-x-auto rounded-xl bg-secondary p-1" role="tablist" aria-label={name} onKeyDown={chooseByKeys}>
      {tabs.map(({ tab, label, count }) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={`settings-${tab}`}
          aria-selected={shown === tab}
          aria-controls="settings-panel"
          tabIndex={tabStop(shown === tab)}
          onClick={() => onChoose(tab)}
          className="flex h-8 shrink-0 items-center rounded-[9px] px-3.5 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-tile touch:h-11"
        >
          {label}
          {count ? <span className="ml-1.5 rounded-md bg-brand-soft px-1.5 text-[11.5px] font-semibold text-brand">{count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * The tab a Settings page shows, kept in its address's hash, such as #access, so a link, a reload or
 * a changed hash opens it, also a link to another tab of the page you are on (since 0.13.1); the first
 * tab has none. Choosing one replaces the address, adding no step to Back. The name is what is kept, not the tab it found: a notebook's Review tab is there only once
 * the notebook's card is in, and a link to it opens it then (since 0.13.0).
 */
export function useSettingsTab<T extends string>(tabs: readonly { tab: T }[]): [T, (tab: T) => void] {
  const [named, setNamed] = useState(() => location.hash.slice(1));
  // The app's own moves change the address without the browser's hashchange.
  const route = useRoute();
  useEffect(() => {
    const follow = () => setNamed(location.hash.slice(1));
    follow();
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  }, [route]);
  const choose = (next: T) => {
    setNamed(next);
    history.replaceState(null, '', next === tabs[0]!.tab ? location.pathname : `#${next}`);
  };
  return [tabNamed(tabs, named), choose];
}

/** The tab a hash names, or the first when it names none of them. */
export function tabNamed<T extends string>(tabs: readonly { tab: T }[], named: string): T {
  return tabs.find(({ tab }) => tab === named)?.tab ?? tabs[0]!.tab;
}

/**
 * A choice shown as made at once, its saving after (since 0.11.0): each change is sent once the one
 * before it is answered, worked out from the choice as last made, so quick clicks never undo each
 * other; once the last is answered, the choice shown is the saved one again, and a refusal says why.
 */
export function useChosen<T>(saved: T): { shown: T; error?: string; choose(next: T, save: () => Promise<unknown>): void } {
  const [chosen, setChosen] = useState<{ value: T }>();
  const [error, setError] = useState<string>();
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  const choose = (next: T, save: () => Promise<unknown>) => {
    setChosen({ value: next });
    setError(undefined);
    waiting.current += 1;
    queue.current = queue.current.then(async () => {
      try {
        await save();
      } catch (failure) {
        setError((failure as Error).message);
      } finally {
        waiting.current -= 1;
        if (!waiting.current) setChosen(undefined);
      }
    });
  };
  return { shown: chosen ? chosen.value : saved, ...(error ? { error } : {}), choose };
}

/** One subject of a Settings page: its title, a line saying what it is for, an action at its corner, and its controls. */
export function SettingsCard({ title, text, children, danger = false, action }: { title: string; text?: ReactNode; children?: ReactNode; danger?: boolean; action?: ReactNode }) {
  return (
    <section aria-label={title} className={cn('rounded-[20px] border p-5 max-md:p-4', danger ? 'border-removed/25' : 'border-border')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
          {text && <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{text}</p>}
        </div>
        {action}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </section>
  );
}

/** A rule that is on or off, in a row: what it does, a line on what that means, and the switch. */
export function SwitchRow({ label, hint, on, disabled = false, onChange }: { label: string; hint?: ReactNode; on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  return (
    <div className="flex items-start gap-4 border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0">
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={cn(
          'relative mt-0.5 inline-flex h-6 w-10 shrink-0 items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 touch:h-7 touch:w-12 touch:tap',
          on ? 'bg-brand' : 'bg-field',
        )}
      >
        <span className={cn('inline-block size-5 rounded-full bg-white shadow-[0_1px_2px_rgb(27_24_38/25%)] transition-transform touch:size-6', on ? 'translate-x-[18px] touch:translate-x-[22px]' : 'translate-x-0.5')} />
      </button>
    </div>
  );
}
