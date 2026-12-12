/**
 * An organization's Settings (since 0.9.0, at /o/acme/settings), for its Owners and Admins:
 *
 * - General: its name, its address (checked as you type; the old one still reaches it for 90 days)
 *   and its colour; and the danger zone, deleting it, for its Owners, once it holds no notebooks.
 * - Plan: the Teams plan, since when, and how much of it is in use.
 * - Audit log: every change to it and to where its notebooks are, newest first, which nobody can
 *   edit (Design: Teams, TD15).
 *
 * People (T2b), Notebooks, AIs and Instructions (T3 and T4) join these tabs in later steps.
 */
import { type AuditEntry, MAX_ORG_NAME, MAX_ORG_SLUG, NOTEBOOK_COLOURS, type Org, ROLE_WORDS, orgName, slugProblem } from '@inklog/core';
import { Check, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Notice, Problem } from '../App';
import { api } from '../api';
import { auditText } from '../audit';
import { AddressNote, useAddressCheck } from '../dialogs/address';
import { SpaceChip } from '../frame/SpaceSwitcher';
import { Band, TopBar } from '../frame/TopBar';
import { cn } from '../lib/cn';
import { navigate } from '../router';
import { inSpace, rememberSpace } from '../spaces';
import { loadHome, useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';
import { Ago } from '../ui/Marks';
import { PlanCard } from '../ui/PlanCard';
import { OrgTile } from '../ui/SpaceTile';

type Tab = 'general' | 'plan' | 'audit';
const TABS: { tab: Tab; label: string }[] = [
  { tab: 'general', label: 'General' },
  { tab: 'plan', label: 'Plan' },
  { tab: 'audit', label: 'Audit log' },
];

export function OrgSettings({ slug }: { slug: string }) {
  const orgs = useShelf((state) => state.orgs);
  const loaded = useShelf((state) => state.homeLoaded);
  const [error, setError] = useState<Error>();
  const [tab, setTab] = useState<Tab>('general');

  useEffect(() => {
    loadHome().catch(setError);
  }, []);

  const org = orgs.find((each) => each.slug === slug);
  if (error) return <Problem error={error} />;
  if (!org) return loaded ? <Notice title="Nothing is here">This organization isn't one of yours, or its address changed.</Notice> : <Notice>Opening…</Notice>;
  const here = { kind: 'org' as const, org };
  const manager = org.role === 'owner' || org.role === 'admin';

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <TopBar>
        <span className="flex min-w-0 items-center gap-3">
          <OrgTile org={org} size={36} />
          <span className="min-w-0">
            <span className="block truncate text-[15px] leading-tight font-semibold tracking-[-0.01em]">{org.name}</span>
            <span className="block truncate text-[12.5px] text-muted-foreground">You are its {ROLE_WORDS[org.role]}</span>
          </span>
        </span>
      </TopBar>
      <Band>
        <nav aria-label="Where you are" className="flex min-w-0 items-center gap-1.5 text-[14px] font-medium">
          <SpaceChip here={here} />
          <span className="text-muted-foreground" aria-hidden="true">
            /
          </span>
          <span aria-current="page">Settings</span>
        </nav>
      </Band>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[760px] flex-col gap-6 px-6 py-7 max-md:px-4 max-md:py-5">
          <div className="no-scrollbar flex max-w-full gap-0.5 self-start overflow-x-auto rounded-xl bg-secondary p-1" role="tablist" aria-label="Settings">
            {TABS.map(({ tab: value, label }) => (
              <button
                key={value}
                type="button"
                role="tab"
                id={`settings-${value}`}
                aria-selected={tab === value}
                aria-controls="settings-panel"
                onClick={() => setTab(value)}
                className="flex h-8 shrink-0 items-center rounded-[9px] px-3.5 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-tile touch:h-10"
              >
                {label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="settings-panel" aria-labelledby={`settings-${tab}`}>
            {!manager ? (
              <p className="text-[14px] text-muted-foreground">Only Owners and Admins of {org.name} see its settings.</p>
            ) : tab === 'general' ? (
              <General org={org} />
            ) : tab === 'plan' ? (
              <Plan org={org} />
            ) : (
              <Audit org={org} />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

function Card({ title, text, children, danger = false }: { title: string; text?: string; children: React.ReactNode; danger?: boolean }) {
  return (
    <section aria-label={title} className={cn('rounded-[20px] border p-5 max-md:p-4', danger ? 'border-removed/25' : 'border-border')}>
      <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
      {text && <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{text}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Its name, address and colour, saved together; then the danger zone. */
function General({ org }: { org: Org }) {
  const cards = useShelf((state) => state.cards);
  const [name, setName] = useState(org.name);
  const [slug, setSlug] = useState(org.slug);
  const [colour, setColour] = useState(org.colour);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const problem = slugProblem(slug);
  const check = useAddressCheck(slug, problem, org.slug);
  const changed = orgName(name) !== org.name || slug !== org.slug || colour !== org.colour;
  const ready = changed && Boolean(orgName(name)) && !problem && (slug === org.slug || check.state === 'free');
  const held = cards.filter((card) => inSpace(card, { kind: 'org', org })).length;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const next = await api.changeOrg(org.id, { ...(orgName(name) !== org.name ? { name: orgName(name) } : {}), ...(slug !== org.slug ? { slug } : {}), ...(colour !== org.colour ? { colour } : {}) });
      useShelf.getState().putOrg(next);
      setSaved(true);
      // A new address moves this page too, and the space you are in.
      if (next.slug !== org.slug) {
        rememberSpace(next.slug);
        navigate({ page: 'settings', org: next.slug }, { replace: true });
      }
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Card title="General" text="Its name and colour show wherever it does; its address is where its Home and notebooks are.">
        <form onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
          <Field label="Name">
            <input
              required
              value={name}
              maxLength={MAX_ORG_NAME}
              onChange={(event) => {
                setName(event.target.value);
                setSaved(false);
              }}
              className={inputStyles}
            />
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
                  aria-describedby="settings-address-check"
                  onChange={(event) => {
                    setSlug(event.target.value.toLowerCase());
                    setSaved(false);
                  }}
                  className="h-full min-w-0 flex-1 bg-transparent pr-3 text-[14px] outline-none touch:text-[16px]"
                />
              </span>
            </Field>
            <AddressNote
              id="settings-address-check"
              slug={slug}
              problem={problem}
              check={check}
              onUse={setSlug}
              idle={slug === org.slug ? 'Change it, and the old one still reaches it for 90 days, for links and AIs.' : ''}
            />
          </div>
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium">Colour</legend>
            <div className="flex flex-wrap gap-2">
              {NOTEBOOK_COLOURS.map((option) => (
                <label key={option} title={option} className="relative grid size-8 cursor-pointer place-items-center rounded-full ring-offset-2 transition-transform hover:scale-110 has-checked:ring-2 has-checked:ring-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring touch:size-10" style={{ background: option }}>
                  <input
                    type="radio"
                    name="settings-colour"
                    value={option}
                    checked={colour === option}
                    onChange={() => {
                      setColour(option);
                      setSaved(false);
                    }}
                    aria-label={`Colour ${option}`}
                    className="peer sr-only"
                  />
                  <Check className="size-4 text-white opacity-0 peer-checked:opacity-100" strokeWidth={3} aria-hidden="true" />
                </label>
              ))}
            </div>
          </fieldset>
          {error && (
            <p className="text-[13px] text-removed" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center justify-end gap-3">
            {saved && !changed && (
              <span className="flex items-center gap-1 text-[13px] font-medium text-added" role="status">
                <Check className="size-3.5" strokeWidth={2.6} aria-hidden="true" /> Saved
              </span>
            )}
            <Button type="submit" variant="primary" disabled={!ready || busy}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </form>
      </Card>
      {org.role === 'owner' && (
        <Card
          title="Delete this organization"
          text={
            held
              ? `It holds ${held === 1 ? '1 notebook' : `${held} notebooks`}, archived ones included. Move ${held === 1 ? 'it' : 'them'} out first, with Move to… on ${held === 1 ? 'its' : 'each'} menu on its Home. Deleting one that holds notebooks comes later, with 30 days to undo it.`
              : 'It holds no notebooks, so only its name, its settings and its audit log go. This can’t be undone.'
          }
          danger
        >
          <Button variant="outline" className="border-removed/40 text-removed hover:bg-removed/5" disabled={held > 0} onClick={() => setDeleting(true)}>
            <Trash2 className="size-4" aria-hidden="true" /> Delete {org.name}…
          </Button>
        </Card>
      )}
      {deleting && <DeleteOrg org={org} onClose={() => setDeleting(false)} />}
    </div>
  );
}

/** Deleting, with its name typed, as GitHub asks. */
function DeleteOrg({ org, onClose }: { org: Org; onClose(): void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const matches = orgName(typed).toLowerCase() === org.name.toLowerCase();
  const remove = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api.deleteOrg(org.id, typed);
      useShelf.getState().removeOrg(org.id);
      rememberSpace(undefined);
      onClose();
      navigate('/', { replace: true });
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Delete ${org.name}?`} description="Its name, its settings and its audit log go. It holds no notebooks." onClose={onClose}>
      <form onSubmit={(event) => void remove(event)}>
        <Field label={`Type ${org.name} to confirm`}>
          <input autoFocus value={typed} onChange={(event) => setTyped(event.target.value)} className={inputStyles} autoComplete="off" />
        </Field>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" className="bg-removed hover:bg-removed/90" disabled={!matches || busy}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** The plan: the Teams card, since when, and how much of it is in use. */
function Plan({ org }: { org: Org }) {
  const since = new Date(org.plan.since).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <PlanCard plan={org.plan} tile={<OrgTile org={org} size={36} />} name={org.name}>
      <dl className="relative mt-5 grid grid-cols-3 gap-3 rounded-2xl bg-white/[0.06] p-4 text-[13px] max-sm:grid-cols-1">
        <div>
          <dt className="text-white/55">Since</dt>
          <dd className="mt-0.5 font-medium">{since}</dd>
        </div>
        <div>
          <dt className="text-white/55">Members</dt>
          <dd className="mt-0.5 font-medium">
            {org.members} of {org.plan.members}
          </dd>
        </div>
        <div>
          <dt className="text-white/55">Guests</dt>
          <dd className="mt-0.5 font-medium">0 of {org.plan.guests}</dd>
        </div>
      </dl>
    </PlanCard>
  );
}

/** The audit log, newest first. */
function Audit({ org }: { org: Org }) {
  const me = useShelf((state) => state.me);
  const [entries, setEntries] = useState<AuditEntry[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    api.audit(org.id).then(
      ({ entries: found }) => setEntries(found),
      (failure: Error) => setError(failure.message),
    );
  }, [org.id, org.name, org.slug, org.colour]);
  return (
    <Card title="Audit log" text="Every change to this organization and to where its notebooks are, newest first, for 90 days. Nobody can edit it. Changes to the notebooks’ words are in each notebook’s History.">
      {error ? (
        <p className="text-[13.5px] text-removed">{error}</p>
      ) : !entries ? (
        <p className="text-[13.5px] text-muted-foreground">Opening…</p>
      ) : (
        <ol aria-label="Audit log" className="flex flex-col">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3 border-t border-border py-2.5 first:border-t-0 first:pt-0">
              <span className="min-w-0 flex-1 text-[13.5px] leading-snug">{auditText(entry, me?.id)}</span>
              <span className="shrink-0 text-[12px] text-muted-foreground">
                <Ago at={entry.at} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
