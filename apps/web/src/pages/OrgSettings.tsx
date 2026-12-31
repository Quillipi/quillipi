/**
 * An organization's Settings (since 0.9.0, at /o/acme/settings):
 *
 * - General: its name, its address (checked as you type; the old one still reaches it for 90 days)
 *   and its colour; and the danger zone, deleting it, for its Owners: since 0.10.3 whatever it holds,
 *   its notebooks and people waiting with it 30 days in Recently deleted (before, only an empty one).
 * - People (since 0.9.1, at #people; Design: Teams, chosen from previews on 2026-12-12): everyone in
 *   it, with their role, whether they are here now or when last, and how many AIs they have; for its Owners and
 *   Admins, Invite, the invite link, the invites waiting, roles and Remove. Every member sees People,
 *   and can Leave.
 * - Notebooks (since 0.10.0, at #notebooks; step T3a of Design: Teams, TD18): what everyone gets in
 *   new notebooks, whether Members make notebooks, and every notebook in it with who can see it,
 *   each with its Share.
 * - AIs (since 0.11.0, at #ais; step T4a of Design: Teams, chosen from previews on 2026-12-18): what
 *   AIs may do in its notebooks (Read and write, Commits wait for review, Read only), which AI apps
 *   may come in, by the name each signs in with, and whether people's access keys may; and for its
 *   Owners and Admins, AIs in it: everyone's AIs that can work in its notebooks, with their person.
 * - Instructions (since 0.11.0, at #instructions): its instructions for every notebook in it, which
 *   every AI there gets after its person's own and before each notebook's.
 * - Plan: the Teams plan, since when, and how much of it is in use.
 * - Audit log: every change to it, to where its notebooks are, to who can see them and to who is in
 *   it, newest first and to its first entry (since 0.14.0), which nobody can edit (Design: Teams, TD15).
 *
 * General, Notebooks, Plan and Audit log are for its Owners and Admins, who also choose in People
 * whether Members invite people (since 0.10.0). Members see People, and AIs and Instructions read-only.
 *
 * Since 0.10.2 People has a Guests card under its members (chosen from previews on 2026-12-16):
 * each Guest with the notebooks shared with them, Make a Member and Remove; Waiting lists Guests'
 * invites with their notebooks; and a Member can be made a Guest. Guests themselves have no
 * Settings: they see only the notebooks shared with them, and leave from the organization's Home.
 */
import {
  ACTIVE_EVERY_MS,
  AI_RULE_WORDS,
  type AiMode,
  type AiRules,
  type AuditEntry,
  LEVEL_WORDS,
  MAX_ACCESS_KEYS,
  ORG_KEY_MODE_WORDS,
  type OrgAis,
  type OrgKey,
  type OrgDeletePreview,
  nameTyped,
  MAX_ORG_NAME,
  MAX_ORG_SLUG,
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
import { Check, ChevronDown, Ellipsis, Eye, Hourglass, KeyRound, LogOut, PencilLine, Plus, ShieldCheck, Trash2, UserMinus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NoOrgHere, Notice, Problem } from '../App';
import { Said } from '../aloud';
import { api } from '../api';
import { auditText } from '../audit';
import { aloneLine, orgEraseLine, orgLosesLine, orgNotBackedUp, orgWaitsLine } from '../deleting';
import { DeleteKeyDialog, KeyRow, RenameDialog } from '../components/Keys';
import { InstructionsEditor } from '../dialogs/Instructions';
import { CopyButton, InviteLink, PrivateApp, dayOf } from '../dialogs/Invite';
import { NewKey } from '../dialogs/NewKey';
import { RightsDialog } from '../dialogs/Rights';
import { ShareDialog } from '../dialogs/Share';
import { AddressNote, useAddressCheck } from '../dialogs/address';
import { SpaceChip } from '../frame/SpaceSwitcher';
import { Band, TopBar } from '../frame/TopBar';
import { cn } from '../lib/cn';
import { MEMBERS_CHOICES, shareText } from '../levels';
import { listed } from '../makers';
import { orgKeyReach } from '../rights';
import { navigate } from '../router';
import { inSpace, rememberSpace } from '../spaces';
import { loadHome, useShelf } from '../store';
import { Button } from '../ui/Button';
import { Colours } from '../ui/Colours';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';
import { AgentMark, Ago, Face, Pill } from '../ui/Marks';
import { type MenuItem, MenuButton } from '../ui/Menu';
import { NotebookTile } from '../ui/NotebookTile';
import { PlanCard } from '../ui/PlanCard';
import { SettingsCard as Card, SettingsTabs, SwitchRow, useChosen, useSettingsTab } from '../ui/Settings';
import { OrgTile } from '../ui/SpaceTile';

type Tab = 'general' | 'people' | 'notebooks' | 'ais' | 'instructions' | 'plan' | 'audit';
const TABS: { tab: Tab; label: string }[] = [
  { tab: 'general', label: 'General' },
  { tab: 'people', label: 'People' },
  { tab: 'notebooks', label: 'Notebooks' },
  { tab: 'ais', label: 'AIs' },
  { tab: 'instructions', label: 'Instructions' },
  { tab: 'plan', label: 'Plan' },
  { tab: 'audit', label: 'Audit log' },
];
/** What Members see: People, and the rules for AIs and the instructions, read-only (since 0.11.0). */
const MEMBER_TABS: readonly Tab[] = ['people', 'ais', 'instructions'];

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
  if (!org) return loaded ? <NoOrgHere slug={slug} /> : <Notice bar>Opening…</Notice>;
  if (org.role === 'guest') {
    return (
      <Notice title="Guests see only what is shared with them" bar>
        <p>{org.name}’s settings and people are for its own people. The notebooks shared with you are on its Home, where its ··· also holds Leave.</p>
        <p>
          <a href={`/o/${encodeURIComponent(org.slug)}`}>Go to {org.name}’s Home</a>
        </p>
      </Notice>
    );
  }
  const here = { kind: 'org' as const, org };
  const manager = org.role === 'owner' || org.role === 'admin';
  // Members see People, AIs and Instructions; its Owners and Admins every tab.
  const tabs = manager ? TABS : TABS.filter((each) => MEMBER_TABS.includes(each.tab));
  const shown: Tab = manager || MEMBER_TABS.includes(tab) ? tab : 'people';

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
          <h1 aria-current="page">Settings</h1>
        </nav>
      </Band>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[760px] flex-col gap-6 px-6 py-7 max-md:px-4 max-md:py-5">
          <SettingsTabs tabs={tabs} shown={shown} onChoose={choose} />
          <div role="tabpanel" id="settings-panel" aria-labelledby={`settings-${shown}`}>
            {shown === 'people' ? (
              <People org={org} />
            ) : shown === 'general' ? (
              <General org={org} />
            ) : shown === 'notebooks' ? (
              <Notebooks org={org} />
            ) : shown === 'ais' ? (
              <Ais org={org} />
            ) : shown === 'instructions' ? (
              <OrgInstructionsTab org={org} />
            ) : shown === 'plan' ? (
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
              <span className="flex h-10 items-center rounded-xl border border-field bg-background pl-3 transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand/15 touch:h-11">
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
          <Colours
            value={colour}
            onChange={(chosen) => {
              setColour(chosen);
              setSaved(false);
            }}
          />
          {error && (
            <p className="text-[13px] text-removed" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center justify-end gap-3">
            {saved && !changed && (
              <Said className="flex items-center gap-1 text-[13px] font-medium text-added">
                <Check className="size-3.5" strokeWidth={2.6} aria-hidden="true" /> Saved
              </Said>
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
                      <LastHere person={person} you={you} />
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
                      <LastHere person={person} />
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
      {removing && <RemovePerson org={org} person={removing} link={link !== undefined} onClose={() => setRemoving(undefined)} onDone={load} />}
      {leaving && <LeaveOrg org={org} onClose={() => setLeaving(false)} />}
    </div>
  );
}

/**
 * When a person last used Quillipi: now, while they have it open (since 0.14.0), and before that no
 * more exactly than Quillipi writes it down, which is at most once an hour.
 */
function LastHere({ person, you = false }: { person: OrgPerson; you?: boolean }) {
  if (you || person.here) return 'Here now';
  if (person.active === undefined) return <>Joined <Ago at={person.joined} /></>;
  return Date.now() - person.active < ACTIVE_EVERY_MS ? 'Active in the last hour' : <>Active <Ago at={person.active} /></>;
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
    <MenuButton label={`${person.name}’s role: ${ROLE_WORDS[person.role]}. Change it`} items={items} align="end" className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-input px-2.5 text-[12.5px] font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted touch:h-11">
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
function RemovePerson({ org, person, link, onClose, onDone }: { org: Org; person: OrgPerson; link: boolean; onClose(): void; onDone(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const ais = person.ais === 1 ? 'their AI' : person.ais ? `their ${person.ais} AIs` : '';
  const { keys } = person;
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
      {person.role !== 'guest' && (
        <p className="mt-2 text-[14px] leading-relaxed">
          The invites they sent end too{link ? ', and so does the invite link, which they may have kept. Make a new one when you need it' : ''}.
        </p>
      )}
      {keys && (
        <p className="mt-3 flex gap-2.5 rounded-xl border border-[#b45309]/25 bg-[#fff7ed] px-3.5 py-3 text-[13px] leading-snug text-[#92400e]">
          <KeyRound className="mt-px size-4 shrink-0" aria-hidden="true" />
          <span>
            They made {org.name}’s {keys.length === 1 ? 'key' : 'keys'} {listed(keys)}, which {keys.length === 1 ? 'goes' : 'go'} on working. If they may have kept {keys.length === 1 ? 'it, delete it' : 'them, delete them'} in AIs.
          </span>
        </p>
      )}
      <p className="mt-2 text-[13px] text-muted-foreground">Nothing of theirs is deleted. To bring them back, invite them by their GitHub username.</p>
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

/** Each mode's mark, as on Agents. */
const MODE_ICONS: Record<AiMode, typeof Eye> = { edit: PencilLine, review: Hourglass, read: Eye };

/**
 * AIs (since 0.11.0; TD9, chosen from previews on 2026-12-18): what AIs may do in its notebooks,
 * which may come in, and for its Owners and Admins the AIs at work in it. Everyone in it sees the
 * rules; its Owners and Admins change them, and a change applies from each AI's next call.
 *
 * Since 0.11.2 (step T4b, chosen from previews on 2026-12-19) its Owners and Admins also have its own
 * keys, for bots that work for it, on a card of their own above the AIs at work, which lists them too:
 * New key, each key's mode and notebooks, who made it and when, Rename and Delete.
 */
function Ais({ org }: { org: Org }) {
  const manager = org.role === 'owner' || org.role === 'admin';
  const me = useShelf((state) => state.me);
  const cards = useShelf((state) => state.cards);
  const [found, setFound] = useState<OrgAis>();
  const [failure, setFailure] = useState<string>();
  // Its own keys' dialogs, and a count that loads the list again after one of them changed it.
  const [making, setMaking] = useState(false);
  const [choosing, setChoosing] = useState<OrgKey>();
  const [renaming, setRenaming] = useState<OrgKey>();
  const [deleting, setDeleting] = useState<OrgKey>();
  const [changes, setChanges] = useState(0);
  const reload = () => setChanges((count) => count + 1);
  const theirs = cards.filter((card) => card.space?.kind === 'org' && card.space.id === org.id);
  // The rules as last chosen, saved in turn.
  const { shown: rules, error: refused, choose } = useChosen<AiRules>(org.ai);
  const error = refused ?? failure;
  useEffect(() => {
    if (!manager) return;
    let current = true;
    api.orgAis(org.id).then(
      (ais) => current && setFound(ais),
      (problem: Error) => current && setFailure(problem.message),
    );
    return () => {
      current = false;
    };
  }, [org.id, manager, org.ai, changes]);

  // Each change shows at once and is saved after the one before it, the apps worked out from the list as last chosen.
  const change = (next: { mode?: AiMode; apps?: string[] | null; keys?: boolean }) => {
    const apps = next.apps === null ? undefined : (next.apps ?? rules.apps);
    choose({ mode: next.mode ?? rules.mode, keys: next.keys ?? rules.keys, ...(apps ? { apps } : {}) }, async () => useShelf.getState().putOrg(await api.setAiRules(org.id, next)));
  };
  const listed = rules.apps;
  // The apps to tick: the ones its people use, and any on the list nobody uses now.
  const apps = [...new Set([...(found?.apps ?? []), ...(listed ?? [])])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  // Members see the rules as they are, and can't change them.
  const locked = !manager;
  const onlyText = manager ? `The apps ticked here. An app shows here once someone in ${org.name} connects it.` : listed ? (listed.length ? listed.join(', ') : 'None: no app comes in.') : 'The apps its Owners and Admins choose.';

  return (
    <div className="flex flex-col gap-6">
      <Card title={`What AIs may do in ${org.name}`} text={`The most any AI may do in its notebooks, whoever it works for. Each AI still does no more than its own mode and its person’s access. A notebook’s own rule can lower this (its Settings → AIs).`}>
        <fieldset className="flex flex-col gap-1.5" disabled={locked}>
          <legend className="sr-only">What AIs may do in {org.name}</legend>
          {(['edit', 'review', 'read'] as const).map((mode) => {
            const Icon = MODE_ICONS[mode];
            return (
              <label
                key={mode}
                className={cn(
                  'flex items-start gap-2.5 rounded-xl border border-input px-3 py-2.5 transition-colors has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring',
                  locked ? 'cursor-default' : 'cursor-pointer',
                )}
              >
                <input type="radio" name="ai-mode" value={mode} checked={rules.mode === mode} onChange={() => change({ mode })} className="mt-0.5 size-4 accent-[var(--accent)]" />
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="text-[13.5px] leading-snug">
                  <span className="font-semibold">{AI_RULE_WORDS[mode].name}</span> <span className="text-muted-foreground">{AI_RULE_WORDS[mode].text}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      </Card>

      <Card
        title="Which AIs may come in"
        text={`By the name each app signs in with, which nobody can rename. An app that doesn’t say who it is names itself, so this is a rule for the team, not a lock. An app or key kept out doesn’t see ${org.name}’s notebooks at all.`}
      >
        <fieldset className="flex flex-col gap-1.5" disabled={locked}>
          <legend className="sr-only">Which AI apps may come in</legend>
          <label className={cn('flex items-start gap-2.5 rounded-xl border border-input px-3 py-2.5 transition-colors has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring', locked ? 'cursor-default' : 'cursor-pointer')}>
            <input type="radio" name="ai-apps" checked={!listed} onChange={() => change({ apps: null })} className="mt-0.5 size-4 accent-[var(--accent)]" />
            <span className="text-[13.5px] leading-snug">
              <span className="font-semibold">Every app</span> <span className="text-muted-foreground">Any AI app its people connect.</span>
            </span>
          </label>
          <div className="rounded-xl border border-input px-3 py-2.5 transition-colors has-checked:border-brand has-checked:bg-brand-soft">
            <label className={cn('flex items-start gap-2.5 has-focus-visible:ring-2 has-focus-visible:ring-ring', locked ? 'cursor-default' : 'cursor-pointer')}>
              {/* Choosing Only these starts from the apps its people use now, so nobody is kept out until one is unticked. */}
              <input type="radio" name="ai-apps" checked={Boolean(listed)} onChange={() => found && change({ apps: found.apps })} className="mt-0.5 size-4 accent-[var(--accent)]" />
              <span className="text-[13.5px] leading-snug">
                <span className="font-semibold">Only these</span> <span className="text-muted-foreground">{onlyText}</span>
              </span>
            </label>
            {listed && manager && (
              <ul aria-label="Apps that may come in" className="mt-2.5 flex flex-wrap gap-1.5 pl-[26px]">
                {apps.length ? (
                  apps.map((app) => {
                    const on = listed.includes(app);
                    return (
                      <li key={app}>
                        <label className={cn('flex h-8 items-center gap-2 rounded-full border px-3 text-[13px] transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring touch:h-11', on ? 'border-brand-tint bg-background' : 'border-input text-muted-foreground', locked ? 'cursor-default' : 'cursor-pointer')}>
                          <input type="checkbox" checked={on} onChange={() => change({ apps: on ? listed.filter((each) => each !== app) : [...listed, app] })} className="size-3.5 accent-[var(--accent)]" />
                          <AgentMark label="" />
                          {app}
                        </label>
                      </li>
                    );
                  })
                ) : (
                  <li className="text-[13px] text-muted-foreground">{found ? `Nobody in ${org.name} has connected an app yet.` : 'Opening…'}</li>
                )}
              </ul>
            )}
          </div>
        </fieldset>
        <div className="mt-4 border-t border-border pt-4">
          <SwitchRow
            label="People’s access keys (scripts and agents)"
            hint={`Off: nobody’s access keys work in ${org.name}’s notebooks, for scripts and agents that can’t sign in, such as n8n. Apps that sign in still do.`}
            on={rules.keys}
            disabled={locked}
            onChange={(keys) => change({ keys })}
          />
        </div>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
      </Card>

      {manager && (
        <Card
          title={`${org.name}’s keys`}
          text={`For bots that work for ${org.name}, such as n8n or CI. They stay when whoever made them leaves, and their work goes as ${org.name}’s: “n8n (${org.name})”.`}
          action={
            <Button onClick={() => setMaking(true)} disabled={!found || found.keys.length >= MAX_ACCESS_KEYS}>
              <Plus className="size-4" aria-hidden="true" /> New key
            </Button>
          }
        >
          {!found ? (
            <p className="text-[13.5px] text-muted-foreground">{error ? '' : 'Opening…'}</p>
          ) : found.keys.length ? (
            <>
              <ul aria-label={`${org.name}’s keys`} className="-mx-2 flex flex-col">
                {found.keys.map((key) => (
                  <KeyRow
                    key={key.id}
                    name={key.name}
                    mode={key.mode}
                    words={ORG_KEY_MODE_WORDS}
                    made={
                      <>
                        Made by {key.by.id === me?.id ? 'you' : key.by.name}, {dayOf(key.made)}
                      </>
                    }
                    notebooks={orgKeyReach(key.notebooks, org.name, theirs)}
                    {...(key.used !== undefined ? { used: key.used } : {})}
                    onRights={() => setChoosing(key)}
                    onRename={() => setRenaming(key)}
                    onDelete={() => setDeleting(key)}
                  />
                ))}
              </ul>
              <p className="mt-2 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
                {found.keys.length} of {MAX_ACCESS_KEYS} keys · Delete stops a key at once
              </p>
            </>
          ) : (
            <p className="text-[13.5px] text-muted-foreground">No keys yet. A key is shown once, when it is made; only its fingerprint is kept.</p>
          )}
        </Card>
      )}

      {manager && (
        <Card title={found ? `AIs in ${org.name} · ${found.ais.length}` : `AIs in ${org.name}`} text={`Everyone’s AIs that can work in ${org.name}’s notebooks, with whom each works for and what it may do here. Only its Owners and Admins see this.`}>
          {!found ? (
            <p className="text-[13.5px] text-muted-foreground">{error ? '' : 'Opening…'}</p>
          ) : found.ais.length ? (
            <ul aria-label={`AIs in ${org.name}`} className="flex flex-col">
              {found.ais.map((ai) => {
                const Icon = MODE_ICONS[ai.mode];
                return (
                  <li key={ai.id} className={cn('flex items-center gap-3 border-t border-border py-2.5 first:border-t-0 first:pt-0 last:pb-0 max-sm:flex-wrap', ai.out && 'opacity-70')}>
                    <span className={cn('grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-agent-soft text-[14px]', ai.key && 'text-agent-mark dark:text-[#ff9f5a]', ai.out && 'grayscale')}>
                      {ai.key ? <KeyRound className="size-4" aria-hidden="true" /> : <AgentMark label="" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[13.5px] font-medium', ai.out ? 'text-muted-foreground' : 'text-agent')}>
                        {ai.app}
                        {ai.key && <span className="font-normal text-muted-foreground"> · key</span>}
                      </span>
                      <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground">
                        {ai.person ? <Face name={ai.person.name} login={ai.person.login} size={16} className="ring-0" /> : <OrgTile org={org} size={16} />}
                        <span className="truncate">
                          for {ai.person ? `${ai.person.name} · ${ai.role ? ROLE_WORDS[ai.role] : ''}` : `${org.name} · ${org.name}’s key`} · {ai.notebooks === undefined ? 'all its notebooks' : ai.notebooks === 1 ? '1 notebook' : `${ai.notebooks} notebooks`}
                        </span>
                      </span>
                    </span>
                    {ai.out ? (
                      <Pill>{ai.out === 'key' ? 'Keys kept out' : 'App kept out'}</Pill>
                    ) : (
                      // On a phone the chip shows only its mark, so the person's name keeps its room.
                      <span title={AI_RULE_WORDS[ai.mode].name} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-border px-2.5 text-[12.5px] font-medium whitespace-nowrap">
                        <Icon className="size-3.5" aria-hidden="true" />
                        <span className="max-sm:sr-only">{AI_RULE_WORDS[ai.mode].name}</span>
                      </span>
                    )}
                    <span className="w-[86px] shrink-0 text-right text-[12px] whitespace-nowrap text-muted-foreground max-sm:hidden">{ai.used === undefined ? 'Not used yet' : <Ago at={ai.used} />}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-[13.5px] text-muted-foreground">No AI works in {org.name}’s notebooks yet.</p>
          )}
        </Card>
      )}

      <p className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
        <ShieldCheck className="size-3.5 shrink-0 text-added" aria-hidden="true" />
        Everyone in {org.name} sees the rules; its Owners and Admins change them. No AI tool can.
      </p>
      {making && <NewKey org={org} cards={theirs} onClose={() => setMaking(false)} onMade={reload} />}
      {choosing && (
        <RightsDialog
          target={{ id: choosing.id, name: choosing.name, mode: choosing.mode, key: true, ...(choosing.notebooks ? { notebooks: choosing.notebooks } : {}) }}
          cards={theirs}
          org={org}
          onClose={() => setChoosing(undefined)}
          onDone={reload}
        />
      )}
      {renaming && <RenameDialog name={renaming.name} placeholder="Such as n8n" save={(name) => api.changeOrgKey(org.id, renaming.id, { name })} onClose={() => setRenaming(undefined)} onDone={reload} />}
      {deleting && (
        <DeleteKeyDialog
          name={deleting.name}
          kept={`Its uncommitted changes stay in ${org.name}’s notebooks, marked with its name, for someone there to commit or undo.`}
          remove={() => api.deleteOrgKey(org.id, deleting.id)}
          onClose={() => setDeleting(undefined)}
          onDone={reload}
        />
      )}
    </div>
  );
}

/** Instructions (since 0.11.0): the organization's for every notebook in it, which its Owners and Admins write and everyone in it reads. */
function OrgInstructionsTab({ org }: { org: Org }) {
  return (
    <Card title={`${org.name}’s instructions for every notebook`} text={`Every AI in ${org.name}’s notebooks gets these, after its person’s own instructions and before each notebook’s; where they differ, the later ones win. Such as how ${org.name} names things, or what to check before a commit.`}>
      <InstructionsEditor scope="org" org={org} />
    </Card>
  );
}

/** The audit log, newest first. */
function Audit({ org }: { org: Org }) {
  const me = useShelf((state) => state.me);
  const [entries, setEntries] = useState<AuditEntry[]>();
  const [older, setOlder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** The newest page, or with `before` the one that goes under those shown. */
  const load = async (shown: AuditEntry[] = []) => {
    setBusy(true);
    try {
      const page = await api.audit(org.id, shown.at(-1)?.id);
      setEntries([...shown, ...page.entries]);
      setOlder(page.older === true);
      setError(undefined);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => void load(), [org.id, org.name, org.slug, org.colour]);
  return (
    <Card title="Audit log" text="Every change to this organization, to its rules for AIs and its instructions, to where its notebooks are and to who is in it, newest first, for 90 days. Nobody can edit it. Changes to the notebooks’ words are in each notebook’s History.">
      {!entries ? (
        !error && <p className="text-[13.5px] text-muted-foreground">Opening…</p>
      ) : (
        <ol aria-label="Audit log" className="flex flex-col">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3 border-t border-border py-2.5 first:border-t-0 first:pt-0">
              <span className="min-w-0 flex-1 text-[13.5px] leading-snug">{auditText(entry, me?.id, org.name)}</span>
              <span className="shrink-0 text-[12px] text-muted-foreground">
                <Ago at={entry.at} />
              </span>
            </li>
          ))}
        </ol>
      )}
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      {entries && older && (
        <Button className="mt-4 w-full" onClick={() => void load(entries)} disabled={busy}>
          {busy ? 'Opening…' : 'Show older'}
        </Button>
      )}
    </Card>
  );
}
