/**
 * An organization's address as it is typed (since 0.9.0): checked here for its form at once, then
 * with Quillipi for whether it is free, a moment after typing stops; and the line under the field
 * that says so, with a free one to use when it is taken. Make an organization and its Settings both
 * use it.
 */
import { Check, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';

/** How long typing must pause before the address is checked with Quillipi. */
const CHECK_AFTER_MS = 250;

export type AddressCheck = { state: 'idle' | 'checking' | 'free' } | { state: 'taken'; problem: string; suggestion?: string };

/** Whether `slug` is free, asked once typing pauses; idle while it is badly formed (`problem`), or `own`, the address it already has. */
export function useAddressCheck(slug: string, problem: string | undefined, own?: string): AddressCheck {
  const [check, setCheck] = useState<AddressCheck>({ state: 'idle' });
  useEffect(() => {
    if (!slug || problem || slug === own) return setCheck({ state: 'idle' });
    setCheck({ state: 'checking' });
    const asking = new AbortController();
    const timer = setTimeout(() => {
      api.orgAddress(slug, asking.signal).then(
        (answer) => setCheck(answer.free ? { state: 'free' } : { state: 'taken', problem: answer.problem ?? `${slug} can’t be had.`, ...(answer.suggestion ? { suggestion: answer.suggestion } : {}) }),
        () => !asking.signal.aborted && setCheck({ state: 'idle' }),
      );
    }, CHECK_AFTER_MS);
    return () => {
      clearTimeout(timer);
      asking.abort();
    };
  }, [slug, problem, own]);
  return check;
}

/** The line under an address field: its problem, checking, free, or taken with a free one to use. */
export function AddressNote({ id, slug, problem, check, onUse, idle }: { id: string; slug: string; problem?: string; check: AddressCheck; onUse(slug: string): void; idle: string }) {
  return (
    <p id={id} className="mt-1.5 flex min-h-5 items-center gap-1.5 text-[12.5px]" aria-live="polite">
      {problem && slug ? (
        <span className="text-removed">{problem}</span>
      ) : check.state === 'checking' ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Checking {slug}…
        </span>
      ) : check.state === 'free' ? (
        <span className="flex items-center gap-1 font-medium text-added">
          <Check className="size-3.5" strokeWidth={2.6} aria-hidden="true" /> {slug} is free
        </span>
      ) : check.state === 'taken' ? (
        <span className="text-removed">
          {check.problem}{' '}
          {check.suggestion && (
            <button type="button" className="font-medium text-brand underline-offset-2 hover:underline" onClick={() => onUse(check.suggestion!)}>
              Use {check.suggestion}
            </button>
          )}
        </span>
      ) : (
        <span className="text-muted-foreground">{idle}</span>
      )}
    </p>
  );
}
