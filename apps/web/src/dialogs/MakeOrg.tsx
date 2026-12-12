/**
 * Make an organization (since 0.9.0; Design: Teams, chosen from previews on 2026-12-12), in two
 * short steps. First its name, its address (made from the name until you change it, and checked as
 * you type: well formed here, free by asking Quillipi) and its colour, beside its tile as the
 * switcher will show it. Then the Teams plan: what it will cost, that it is free during early access
 * and that the price is kept for life, and Start free, which makes it, with you as its Owner, and
 * opens its Home.
 */
import { MAX_ORG_NAME, MAX_ORG_SLUG, NOTEBOOK_COLOURS, colourFor, orgName, orgSlug, slugProblem } from '@inklog/core';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { navigate } from '../router';
import { rememberSpace } from '../spaces';
import { useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';
import { AddressNote, useAddressCheck } from './address';
import { PlanCard } from '../ui/PlanCard';
import { OrgTile } from '../ui/SpaceTile';


export function MakeOrg({ onClose }: { onClose(): void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [typed, setTyped] = useState<string>();
  const [chosen, setChosen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // The address follows the name until it is typed itself.
  const slug = typed ?? orgSlug(name);
  const problem = slug ? slugProblem(slug) : undefined;
  const check = useAddressCheck(slug, problem);
  const colour = chosen ?? colourFor(slug || 'organization');
  const tidy = orgName(name);


  const ready = Boolean(tidy) && Boolean(slug) && !problem && check.state === 'free';

  const start = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const org = await api.makeOrg({ name: tidy, slug, colour });
      useShelf.getState().putOrg(org);
      rememberSpace(org.slug);
      onClose();
      navigate({ page: 'home', org: org.slug });
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog title="Make an organization" description={step === 1 ? 'A space of its own for a team’s notebooks, with its own Home and settings.' : 'Step 2 of 2: its plan.'} onClose={onClose} className="w-[min(640px,calc(100vw-32px))]">
      {step === 1 ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) setStep(2);
          }}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_200px] items-start gap-7 max-sm:grid-cols-1">
            <div className="flex flex-col gap-4">
              <Field label="Name">
                <input autoFocus required value={name} maxLength={MAX_ORG_NAME} placeholder="Such as Acme" onChange={(event) => setName(event.target.value)} className={inputStyles} />
              </Field>
              <div>
                <Field label="Address">
                  <span className="flex h-10 items-center rounded-xl border border-input bg-background pl-3 transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand/15 touch:h-11">
                    <span className="shrink-0 text-[13.5px] text-muted-foreground select-none">{location.host}/o/</span>
                    <input
                      value={slug}
                      maxLength={MAX_ORG_SLUG}
                      spellCheck={false}
                      autoCapitalize="none"
                      aria-describedby="org-address-check"
                      onChange={(event) => setTyped(event.target.value.toLowerCase())}
                      className="h-full min-w-0 flex-1 bg-transparent pr-3 text-[14px] outline-none touch:text-[16px]"
                    />
                  </span>
                </Field>
                <AddressNote id="org-address-check" slug={slug} problem={problem} check={check} onUse={setTyped} idle="Its Home is at this address. You can change it later." />
              </div>
              <fieldset>
                <legend className="mb-2 text-[13px] font-medium">Colour</legend>
                <div className="flex flex-wrap gap-2">
                  {NOTEBOOK_COLOURS.map((option) => (
                    <label key={option} title={option} className="relative grid size-8 cursor-pointer place-items-center rounded-full ring-offset-2 transition-transform hover:scale-110 has-checked:ring-2 has-checked:ring-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring touch:size-10" style={{ background: option }}>
                      <input type="radio" name="org-colour" value={option} checked={colour === option} onChange={() => setChosen(option)} aria-label={`Colour ${option}`} className="peer sr-only" />
                      <Check className="size-4 text-white opacity-0 peer-checked:opacity-100" strokeWidth={3} aria-hidden="true" />
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            <div className="flex flex-col items-center gap-3 rounded-2xl bg-surface px-4 py-6 text-center ring-1 ring-border max-sm:hidden" aria-hidden="true">
              <OrgTile org={{ name: tidy || 'Organization', colour }} size={64} />
              <span className="max-w-full truncate text-[15px] font-semibold tracking-[-0.01em]">{tidy || 'Your organization'}</span>
              <span className="text-[12px] text-muted-foreground">As the switcher will show it</span>
            </div>
          </div>
          <DialogActions>
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!ready}>
              Next <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </DialogActions>
        </form>
      ) : (
        <div>
          <PlanCard tile={<OrgTile org={{ name: tidy, colour }} size={36} />} name={tidy} />
          {error && (
            <p className="mt-3 text-[13px] text-removed" role="alert">
              {error}
            </p>
          )}
          <DialogActions className="justify-between">
            <Button onClick={() => setStep(1)} disabled={busy}>
              <ArrowLeft className="size-4" aria-hidden="true" /> Back
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void start()}>
              {busy ? 'Starting…' : 'Start free'}
            </Button>
          </DialogActions>
        </div>
      )}
    </Dialog>
  );
}
