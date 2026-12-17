/**
 * An organization's Settings (since 0.9.0, at /o/acme/settings):
 *
 * - General: its name, its address (checked as you type; the old one still reaches it for 90 days)
 *   and its colour; and the danger zone, deleting it, for its Owners: since 0.10.3 whatever it holds,
 *   its notebooks and people waiting with it 30 days in Recently deleted (before, only an empty one).
 * - People (since 0.9.1, at #people; Design: Teams, chosen from previews on 2026-12-12): everyone in
 *   it, with their role, when they were last active and how many AIs they have; for its Owners and
 *   Admins, Invite, the invite link, the invites waiting, roles and Remove. Every member sees People,
 *   and can Leave.
 * - Notebooks (since 0.10.0, at #notebooks; step T3a of Design: Teams, TD18): what everyone gets in
 *   new notebooks, whether Members make notebooks, and every notebook in it with who can see it,
 *   each with its Share.
 * - Plan: the Teams plan, since when, and how much of it is in use.
 * - Audit log: every change to it, to where its notebooks are, to who can see them and to who is in
 *   it, newest first, which nobody can edit (Design: Teams, TD15).
 *
 * General, Notebooks, Plan and Audit log are for its Owners and Admins, who also choose in People
 * whether Members invite people (since 0.10.0). AIs and Instructions (T4) join these tabs later.
 *
 * Since 0.10.2 People has a Guests card under its members (chosen from previews on 2026-12-16):
 * each Guest with the notebooks shared with them, Make a Member and Remove; Waiting lists Guests'
 * invites with their notebooks; and a Member can be made a Guest. Guests themselves have no
 * Settings: they see only the notebooks shared with them, and leave from the organization's Home.
 */
import {
  type AuditEntry,
  LEVEL_WORDS,
  type OrgDeletePreview,
  nameTyped,
  MAX_ORG_NAME,
  MAX_ORG_SLUG,
  NOTEBOOK_COLOURS,
  type NotebookCard,
  type Org,
  type OrgInvite,
  type OrgPeople,
  type OrgPerson,
  type OrgRole,
  type OrgRules,
  ROLE_TEXT,
  type SharedNotebook,
  ROLE_WORDS,
  canInOrg,
  orgName,
  slugProblem,
} from '@inklog/core';
import { Check, ChevronDown, Ellipsis, LogOut, Plus, Trash2, UserMinus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Notice, Problem } from '../App';
import { api } from '../api';
import { auditText } from '../audit';
import { aloneLine, orgEraseLine, orgLosesLine, orgNotBackedUp, orgWaitsLine } from '../deleting';
import { CopyButton, InviteLink, PrivateApp } from '../dialogs/Invite';
import { ShareDialog } from '../dialogs/Share';
import { AddressNote, useAddressCheck } from '../dialogs/address';
import { SpaceChip } from '../frame/SpaceSwitcher';
import { Band, TopBar } from '../frame/TopBar';
import { MEMBERS_CHOICES, shareText } from '../levels';
import { navigate } from '../router';
import { inSpace, rememberSpace } from '../spaces';
import { loadHome, useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';
import { Ago, Face, Pill } from '../ui/Marks';
import { type MenuItem, MenuButton } from '../ui/Menu';
import { NotebookTile } from '../ui/NotebookTile';
import { PlanCard } from '../ui/PlanCard';
import { SettingsCard as Card, SettingsTabs, SwitchRow, useSettingsTab } from '../ui/Settings';
import { OrgTile } from '../ui/SpaceTile';

type Tab = 'general' | 'people' | 'notebooks' | 'plan' | 'audit';
const TABS: { tab: Tab; label: string }[] = [
  { tab: 'general', label: 'General' },
  { tab: 'people', label: 'People' },
  { tab: 'notebooks', label: 'Notebooks' },
  { tab: 'plan', label: 'Plan' },
  { tab: 'audit', label: 'Audit log' },
];

const DAY_MS = 24 * 60 * 60 * 1000;

export function OrgSettings({ slug }: { slug: string }) {
  const orgs = useShelf((state) => state.orgs);
  const loaded = useShelf((state) => state.homeLoaded);
  const [error, setError] = useState<Error>();
  // A tab opens by its hash, such as #people from the faces on an organization's Home.
  const [tab, choose] = useSettingsTab(TABS);

  useEffect(() => {
    loadHome().catch(setError);
  }, []);

  const org = orgs.find((each) => each.slug === slug);
  if (error) return <Problem error={error} />;
  if (!org) return loaded ? <Notice title="Nothing is here">This organization isn't one of yours, or its address changed.</Notice> : <Notice>Opening…</Notice>;
  if (org.role === 'guest') {
    return (
      <Notice title="Guests see only what is shared with them">
        <p>{org.name}’s settings and people are for its own people. The notebooks shared with you are on its Home, where its ··· also holds Leave.</p>
        <p>
          <a href={`/o/${encodeURIComponent(org.slug)}`}>Go to {org.name}’s Home</a>
        </p>
      </Notice>
    );
  }
  const here = { kind: 'org' as const, org };
  const manager = org.role === 'owner' || org.role === 'admin';
  // Members see People alone; its Owners and Admins every tab.
  const tabs = manager ? TABS : TABS.filter((each) => each.tab === 'people');
  const shown: Tab = manager ? tab : 'people';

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
          <SettingsTabs tabs={tabs} shown={shown} onChoose={choose} />
          <div role="tabpanel" id="settings-panel" aria-labelledby={`settings-${shown}`}>
            {shown === 'people' ? <People org={org} /> : shown === 'general' ? <General org={org} /> : shown === 'notebooks' ? <Notebooks org={org} /> : shown === 'plan' ? <Plan org={org} /> : <Audit org={org} />}
          </div>
        </div>
      </div>
    </main>
  );
}

/** Its name, address and colour, saved together; then the danger zone. */
function General({ org }: { org: Org }) {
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
          text="Everyone in it loses it at once. With its notebooks, people, invites and rules, it waits in Recently deleted for 30 days, where its Owners can restore it as it was. Then Quillipi erases its notebooks’ copies here; the histories of those backed up to GitHub stay there."
          danger
        >
          <Button variant="outline" className="border-removed/40 text-removed hover:bg-removed/5" onClick={() => setDeleting(true)}>
            <Trash2 className="size-4" aria-hidden="true" /> Delete {org.name}…
          </Button>
        </Card>
      )}
      {deleting && <DeleteOrg org={org} onClose={() => setDeleting(false)} />}
    </div>
  );
}

/**
 * Deleting, with its name typed, as GitHub asks (since 0.10.3 whatever it holds, chosen from previews
 * on 2026-12-16): one dialog that says who loses it now, who can't come in until it is restored, that
 * it waits 30 days in your Recently deleted with its notebooks and people, that Quillipi then erases
 * its notebooks' copies while their histories stay on GitHub, and in red which aren't backed up.
 */
function DeleteOrg({ org, onClose }: { org: Org; onClose(): void }) {
  const [preview, setPreview] = useState<OrgDeletePreview>();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    api.orgDeletePreview(org.id).then(setPreview, (failure: Error) => setError(failure.message));
  }, [org.id]);
  const remove = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const item = await api.deleteOrg(org.id, typed);
      const shelf = useShelf.getState();
      shelf.removeOrg(org.id);
      shelf.addDeleted(item);
      shelf.setJustDeleted({ item, home: '/' });
      rememberSpace(undefined);
      onClose();
      navigate('/', { replace: true });
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  const warning = preview ? orgNotBackedUp(preview) : '';
  return (
    <Dialog title={`Delete ${org.name}?`} onClose={onClose}>
      <form onSubmit={(event) => void remove(event)}>
        {preview ? (
          <div className="flex flex-col gap-3 text-[13.5px] leading-relaxed">
            <p>
              {orgLosesLine(preview, org.name)} {aloneLine(preview)}
            </p>
            <p>{orgWaitsLine(preview)}</p>
            <p>{orgEraseLine(preview)}</p>
            {warning && (
              <p className="rounded-xl bg-removed/8 px-3 py-2.5 text-removed" role="alert">
                ⚠ {warning}
              </p>
            )}
          </div>
        ) : (
          !error && <p className="text-[13.5px] text-muted-foreground">Counting what goes with it…</p>
        )}
        <div className="mt-5">
          <Field label={`Type ${org.name} to confirm`}>
            <input autoFocus value={typed} onChange={(event) => setTyped(event.target.value)} className={inputStyles} autoComplete="off" spellCheck={false} />
          </Field>
        </div>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" disabled={!preview || !nameTyped(typed, org.name) || busy}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/**
 * People (since 0.9.1): everyone in the organization, the earliest to join first, with their role;
 * for its Owners and Admins, Invite, roles, Remove, the invite link, the invites waiting, and whether
 * Members invite too (since 0.10.0), who then see Invite and their own invites waiting. You can
 * Leave, unless you are its only Owner.
 */
function People({ org }: { org: Org }) {
  const me = useShelf((state) => state.me);
  const inviting = useShelf((state) => state.inviting);
  const [data, setData] = useState<OrgPeople>();
  const [error, setError] = useState<string>();
  const [removing, setRemoving] = useState<OrgPerson>();
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const manager = org.role === 'owner' || org.role === 'admin';
  const invites = canInOrg(org.role, 'invite', org.rules);
  const load = () => void api.people(org.id).then(setData, (failed: Error) => setError(failed.message));
  // Again once the Invite dialog closes, and when who is in it or who may invite changes.
  useEffect(load, [org.id, org.members, org.guests, org.role, org.rules.invite, inviting]);

  const everyone = data?.people ?? [];
  const people = everyone.filter((person) => person.role !== 'guest');
  const guests = everyone.filter((person) => person.role === 'guest');
  const owners = people.filter((person) => person.role === 'owner').length;
  const waiting = data?.invites?.filter((invite): invite is OrgInvite & { kind: 'person' } => invite.kind === 'person') ?? [];
  const link = data?.invites?.find((invite) => invite.kind === 'link');
  const count = people.length;

  const change = async (person: OrgPerson, role: OrgRole) => {
    setFailure(undefined);
    try {
      const next = await api.setRole(org.id, person.id, role);
      useShelf.getState().putOrg(next);
      load();
    } catch (failed) {
      setFailure((failed as Error).message);
    }
  };

  if (error) return <p className="text-[13.5px] text-removed">{error}</p>;
  return (
    <div className="flex flex-col gap-6">
      <PrivateApp app={data?.githubApp} />
      <Card
        title={data ? `People · ${count} of ${org.plan.members}` : 'People'}
        text={
          manager
            ? `Everyone in ${org.name}. Each signs in with GitHub here, and their AIs use the same connector.`
            : invites
              ? `Everyone in ${org.name}. You invite people as Members; its Owners and Admins choose their roles.`
              : `Everyone in ${org.name}. Its Owners and Admins invite people and choose their roles.`
        }
        action={
          invites && (
            <Button variant="primary" onClick={() => useShelf.getState().setInviting(org)}>
              <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" /> Invite
            </Button>
          )
        }
      >
        {!data ? (
          <p className="text-[13.5px] text-muted-foreground">Opening…</p>
        ) : (
          <ul aria-label={`People in ${org.name}`} className="flex flex-col">
            {people.map((person) => {
              const you = person.id === me?.id;
              return (
                <li key={person.id} className="flex items-center gap-3 border-t border-border py-2.5 first:border-t-0 first:pt-0 last:pb-0">
                  <Face name={person.name} login={person.login} size={34} className="ring-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">
                      {person.name}
                      {you && <span className="ml-1.5 font-normal text-muted-foreground">(you)</span>}
                    </span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {/* The username, unless it is already the name shown above (an account with no name on GitHub). */}
                      {!person.login ? 'GitHub account · ' : person.login.toLowerCase() === person.name.toLowerCase() ? '' : `@${person.login} · `}
                      {you ? 'Here now' : person.active ? <>Active <Ago at={person.active} /></> : <>Joined <Ago at={person.joined} /></>}
                      {person.ais ? ` · ${person.ais === 1 ? '1 AI' : `${person.ais} AIs`}` : ''}
                    </span>
                  </span>
                  <RoleControl org={org} person={person} owners={owners} onChange={(role) => void change(person, role)} />
                  <PersonMenu org={org} person={person} you={you} owners={owners} onRemove={() => setRemoving(person)} onLeave={() => setLeaving(true)} />
                </li>
              );
            })}
          </ul>
        )}
        {failure && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {failure}
          </p>
        )}
      </Card>
      {data && (guests.length > 0 || manager) && (
        <Card
          title={`Guests · ${guests.length} of ${org.plan.guests}`}
          text={guests.length ? `People from outside ${org.name}, each seeing only the notebooks shared with them, at most at Can review.` : `People from outside ${org.name}, who see only the notebooks shared with them. Share a notebook with someone’s GitHub username, in its Share, to invite them as a Guest.`}
        >
          {guests.length > 0 && (
            <ul aria-label={`Guests of ${org.name}`} className="flex flex-col">
              {guests.map((person) => (
                <li key={person.id} className="flex items-center gap-3 border-t border-border py-2.5 first:border-t-0 first:pt-0 last:pb-0">
                  <Face name={person.name} login={person.login} size={34} className="ring-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{person.name}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {!person.login || person.login.toLowerCase() === person.name.toLowerCase() ? '' : `@${person.login} · `}
                      {person.active ? <>Active <Ago at={person.active} /></> : <>Joined <Ago at={person.joined} /></>}
                    </span>
                    <SharedLine notebooks={person.notebooks} />
                  </span>
                  <RoleControl org={org} person={person} owners={owners} onChange={(role) => void change(person, role)} />
                  <PersonMenu org={org} person={person} you={false} owners={owners} onRemove={() => setRemoving(person)} onLeave={() => setLeaving(true)} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {manager && data && (
        <Card title="Invite link" text="For a group. To make someone an Admin, invite them by username.">
          <InviteLink org={org} link={link} onChanged={load} titled={false} />
        </Card>
      )}
      {manager && <MembersInvite org={org} />}
      {invites && waiting.length > 0 && (
        <Card title={`Waiting · ${waiting.length}`} text={manager ? 'Invited by username, not joined yet. Each link works only for its GitHub account, for 7 days.' : 'The people you invited who haven’t joined yet. Each link works only for its GitHub account, for 7 days.'}>
          <ul aria-label="Invites waiting" className="flex flex-col">
            {waiting.map((invite) => (
              <Waiting key={invite.id} org={org} invite={invite} onChanged={load} />
            ))}
          </ul>
        </Card>
      )}
      {removing && <RemovePerson org={org} person={removing} onClose={() => setRemoving(undefined)} onDone={load} />}
      {leaving && <LeaveOrg org={org} onClose={() => setLeaving(false)} />}
    </div>
  );
}

/** Whether Members invite people too (since 0.10.0): by username, as Members; the role and the invite link stay with Owners and Admins. */
function MembersInvite({ org }: { org: Org }) {
  const [error, setError] = useState<string>();
  return (
    <Card title="Who invites">
      <SwitchRow
        label="Members invite people too"
        hint="By GitHub username, as Members; and, with Full access to a notebook, Guests from outside in its Share. Only Owners and Admins make someone an Admin, and share the invite link."
        on={org.rules.invite}
        onChange={(invite) => void changeRules(org, { invite }, setError)}
      />
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}

/** Changes the Members' rules: shown at once, turned back with Quillipi's reason if refused. */
async function changeRules(org: Org, change: Partial<OrgRules>, onError: (error: string | undefined) => void): Promise<void> {
  const shelf = useShelf.getState();
  shelf.putOrg({ ...org, rules: { ...org.rules, ...change } });
  onError(undefined);
  try {
    shelf.putOrg(await api.setRules(org.id, change));
  } catch (failure) {
    shelf.putOrg(org);
    onError((failure as Error).message);
  }
}

/**
 * Notebooks (since 0.10.0; TD18): what everyone gets in a notebook made or moved in from now on,
 * whether Members make notebooks, and every notebook in the organization with who can see it, each
 * with its Share. Changing the first leaves the notebooks already here as they are.
 */
function Notebooks({ org }: { org: Org }) {
  const cards = useShelf((state) => state.cards);
  const [sharing, setSharing] = useState<NotebookCard>();
  const [error, setError] = useState<string>();
  const here = cards.filter((card) => inSpace(card, { kind: 'org', org })).sort((a, b) => Number(a.archived) - Number(b.archived) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  return (
    <div className="flex flex-col gap-6">
      <Card title="New notebooks" text={`What everyone in ${org.name} gets in a notebook made or moved in from now on. Each notebook’s Share changes it for that one; its Owners and Admins always have Full access.`}>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="sr-only">What everyone gets in new notebooks</legend>
          {MEMBERS_CHOICES.map((choice) => (
            <label key={choice.members} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-input px-3 py-2.5 transition-colors has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring">
              <input
                type="radio"
                name="new-notebooks"
                value={choice.members}
                checked={org.rules.newNotebooks === choice.members}
                onChange={() => void changeRules(org, { newNotebooks: choice.members }, setError)}
                className="mt-0.5 size-4 accent-[var(--accent)]"
              />
              <span className="text-[13.5px] leading-snug">
                <span className="font-semibold">{choice.name}</span> <span className="text-muted-foreground">{choice.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="mt-4 border-t border-border pt-4">
          <SwitchRow
            label="Members make notebooks"
            hint={`Off: only Owners and Admins make notebooks in ${org.name}, or move them in. Anyone with Full access to a notebook can still share it.`}
            on={org.rules.makeNotebooks}
            onChange={(makeNotebooks) => void changeRules(org, { makeNotebooks }, setError)}
          />
        </div>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
      </Card>
      <Card title={`Notebooks · ${here.length}`} text={`Who can see each one. A notebook’s Share is where anyone with Full access to it changes that.`}>
        {!here.length ? (
          <p className="text-[13.5px] text-muted-foreground">No notebooks in {org.name} yet.</p>
        ) : (
          <ul aria-label={`Notebooks in ${org.name}`} className="flex flex-col">
            {here.map((card) => (
              <li key={card.id} className="flex items-center gap-3 border-t border-border py-2.5 first:border-t-0 first:pt-0 last:pb-0 max-sm:flex-wrap">
                <NotebookTile colour={card.colour} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[13.5px] font-medium">{card.title}</span>
                    {card.archived && <Pill>Archived</Pill>}
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground">{shareText(card, org.name)}</span>
                </span>
                <Button size="sm" onClick={() => setSharing(card)}>
                  Share…
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {sharing && <ShareDialog card={sharing} onClose={() => setSharing(undefined)} />}
    </div>
  );
}

/** A person's role: a menu for Owners and Admins, who may change it, else the role in words. */
function RoleControl({ org, person, owners, onChange }: { org: Org; person: OrgPerson; owners: number; onChange(role: OrgRole): void }) {
  const mine = org.role;
  const manager = mine === 'owner' || mine === 'admin';
  // Only Owners change who its Owners are, and the last Owner stays one.
  const fixed = !manager || (person.role === 'owner' && (mine !== 'owner' || owners <= 1));
  if (fixed) return <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-[12px] font-medium text-muted-foreground">{ROLE_WORDS[person.role]}</span>;
  // A Guest becomes a Member, and a Member a Guest who keeps only what is shared with them (since 0.10.2).
  const roles: OrgRole[] = person.role === 'guest' ? ['member', 'guest'] : mine === 'owner' ? ['owner', 'admin', 'member', 'guest'] : ['admin', 'member', 'guest'];
  const items: MenuItem[] = roles.map((role) => ({
    label: person.role === 'guest' && role === 'member' ? 'Make a Member' : role === 'guest' && person.role !== 'guest' ? 'Make a Guest' : ROLE_WORDS[role],
    hint: role === 'guest' && person.role !== 'guest' ? 'Keeps only the notebooks shared with them by name, at most Can review.' : ROLE_TEXT[role],
    icon: role === person.role ? <Check /> : <span />,
    onSelect: () => role !== person.role && onChange(role),
  }));
  return (
    <MenuButton label={`${person.name}’s role: ${ROLE_WORDS[person.role]}. Change it`} items={items} align="end" className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-input px-2.5 text-[12.5px] font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted touch:h-10">
      {ROLE_WORDS[person.role]}
      <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
    </MenuButton>
  );
}

/** ···: Leave for yourself, Remove for someone else, for an Owner, or an Admin who isn't removing an Owner. */
function PersonMenu({ org, person, you, owners, onRemove, onLeave }: { org: Org; person: OrgPerson; you: boolean; owners: number; onRemove(): void; onLeave(): void }) {
  const manager = org.role === 'owner' || org.role === 'admin';
  const items: MenuItem[] = you
    ? [
        {
          label: `Leave ${org.name}…`,
          icon: <LogOut />,
          danger: true,
          disabled: org.role === 'owner' && owners <= 1,
          ...(org.role === 'owner' && owners <= 1 ? { hint: 'You’re its only Owner: make someone else one first.' } : {}),
          onSelect: onLeave,
        },
      ]
    : manager
      ? [
          {
            label: `Remove from ${org.name}…`,
            icon: <UserMinus />,
            danger: true,
            disabled: person.role === 'owner' && org.role !== 'owner',
            ...(person.role === 'owner' && org.role !== 'owner' ? { hint: 'Only an Owner removes an Owner.' } : {}),
            onSelect: onRemove,
          },
        ]
      : [];
  if (!items.length) return <span className="size-8 shrink-0 touch:size-11" aria-hidden="true" />;
  return (
    <MenuButton label={you ? 'You: more' : `${person.name}: more`} items={items} align="end" className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent touch:size-11">
      <Ellipsis className="size-4" aria-hidden="true" />
    </MenuButton>
  );
}

/** A person's invite waiting: whose, as what, how long it lasts, its link to send again, and Cancel. */
function Waiting({ org, invite, onChanged }: { org: Org; invite: OrgInvite; onChanged(): void }) {
  const [busy, setBusy] = useState(false);
  const days = Math.max(1, Math.ceil((invite.ends - Date.now()) / DAY_MS));
  const cancel = async () => {
    setBusy(true);
    try {
      await api.cancelInvite(org.id, invite.id);
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex items-center gap-3 border-t border-border py-2.5 first:border-t-0 first:pt-0 last:pb-0 max-sm:flex-wrap">
      <Face name={invite.for?.name ?? invite.for?.login ?? '?'} login={invite.for?.login} size={34} className="ring-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">@{invite.for?.login}</span>
        <span className="block truncate text-[12px] text-muted-foreground">
          {invite.role === 'guest' ? guestOf(invite.notebooks) : ROLE_WORDS[invite.role]} · ends in {days === 1 ? '1 day' : `${days} days`} · from {invite.by.name}
        </span>
      </span>
      <span className="flex shrink-0 gap-2">
        <CopyButton text={invite.link} label="Copy link" name={invite.for?.login ? `Copy @${invite.for.login}’s invite link` : undefined} size="sm" />
        <Button size="sm" aria-label={invite.for?.login && !busy ? `Cancel @${invite.for.login}’s invite` : undefined} onClick={() => void cancel()} disabled={busy}>
          {busy ? 'Cancelling…' : 'Cancel'}
        </Button>
      </span>
    </li>
  );
}

/** Removing someone says what happens before it does. */
function RemovePerson({ org, person, onClose, onDone }: { org: Org; person: OrgPerson; onClose(): void; onDone(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const ais = person.ais === 1 ? 'their AI' : person.ais ? `their ${person.ais} AIs` : '';
  const remove = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api.removePerson(org.id, person.id);
      onClose();
      onDone();
    } catch (failed) {
      setError((failed as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Remove ${person.name} from ${org.name}?`} onClose={onClose}>
      <p className="text-[14px] leading-relaxed">
        {person.name} loses access to {org.name}’s notebooks now{ais ? `, and so do ${ais}` : ''}; any of them open on a screen close. Their uncommitted changes there stay, credited to them, for others to commit or undo.
      </p>
      <p className="mt-2 text-[13px] text-muted-foreground">Nothing of theirs is deleted. To bring them back, invite them again.</p>
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="danger" onClick={() => void remove()} disabled={busy}>
          {busy ? 'Removing…' : 'Remove'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Leaving says what happens, then takes you to your own Home; a Guest leaves from the organization's Home (since 0.10.2). */
export function LeaveOrg({ org, onClose }: { org: Org; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const leave = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api.leave(org.id);
      useShelf.getState().removeOrg(org.id);
      rememberSpace(undefined);
      onClose();
      navigate('/', { replace: true });
    } catch (failed) {
      setError((failed as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Leave ${org.name}?`} onClose={onClose}>
      <p className="text-[14px] leading-relaxed">
        You and your AIs lose access to {org.role === 'guest' ? `the notebooks shared with you in ${org.name}` : `${org.name}’s notebooks`} now. Your uncommitted changes there stay, credited to you, for others to commit or undo.
      </p>
      <p className="mt-2 text-[13px] text-muted-foreground">To come back, someone in {org.name} invites you again.</p>
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <DialogActions>
        <Button onClick={onClose}>Stay</Button>
        <Button variant="danger" onClick={() => void leave()} disabled={busy}>
          {busy ? 'Leaving…' : 'Leave'}
        </Button>
      </DialogActions>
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
          <dt className="text-white/55">People</dt>
          <dd className="mt-0.5 font-medium">
            {org.members} of {org.plan.members}
          </dd>
        </div>
        <div>
          <dt className="text-white/55">Guests</dt>
          <dd className="mt-0.5 font-medium">
            {org.guests} of {org.plan.guests}
          </dd>
        </div>
      </dl>
    </PlanCard>
  );
}

/** A Guest's notebooks in a line, each with their level: "Roadmap: Can edit · Pricing: Can view". */
function SharedLine({ notebooks }: { notebooks?: SharedNotebook[] }) {
  if (!notebooks?.length) return null;
  return <span className="block truncate text-[12px] text-muted-foreground">{notebooks.map((notebook) => `${notebook.title}: ${LEVEL_WORDS[notebook.level].name}`).join(' · ')}</span>;
}

/** What a Guest's invite is for, as Waiting says it: "Guest of Roadmap · Can view", or of several. */
function guestOf(notebooks?: SharedNotebook[]): string {
  if (!notebooks?.length) return 'Guest';
  if (notebooks.length === 1) return `Guest of ${notebooks[0]!.title} · ${LEVEL_WORDS[notebooks[0]!.level].name}`;
  return `Guest of ${notebooks.map((notebook) => notebook.title).join(', ')}`;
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
    <Card title="Audit log" text="Every change to this organization, to where its notebooks are and to who is in it, newest first, for 90 days. Nobody can edit it. Changes to the notebooks’ words are in each notebook’s History.">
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
