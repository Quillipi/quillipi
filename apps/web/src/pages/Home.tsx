/**
 * Home, in the cloud, laid out like Cloud Dock's dashboard: the top bar says how the backups to
 * GitHub stand, with the bell for what happened since your last visit; the band under it holds
 * New notebook; then the sections edited lately as cards, the notebooks as folders, and a table of
 * sections with tabs: Recent, Needs review, Uncommitted and Activity (what AI did). Everything
 * comes from the library's cards, one request when the app opens and live after that, so no
 * notebook is woken to draw it.
 *
 * Each space has its Home (since 0.9.0): yours at /, an organization's at /o/acme, the same page
 * holding that space's notebooks. An organization's band is in its colour, with its plan, who is in
 * it and its Settings, as chosen from previews on 2026-12-12. The space's name on the band switches
 * space too.
 *
 * A click on a notebook's folder opens the notebook. New notebook is one press away in three
 * places: the band, the last folder, and the panel.
 *
 * A new Quillipi shows its owner the Get started card first (GetStarted.tsx): in a copy, turn on
 * updates; then connect an AI app and make the first notebook, until every step is done.
 *
 * Since 0.9.1 other people come in: an organization's band shows its people's faces, which open its
 * People, and Invite for its Owners and Admins; someone who just joined, or has no AI connected yet,
 * gets a Connect your AI card on top of the organization's Home (chosen from previews on
 * 2026-12-12); invites waiting for you show on every Home; and your own Home, empty, says your
 * notebooks there are yours alone.
 *
 * Since 0.10.2 a Guest's view of an organization's Home (chosen from previews on 2026-12-16): only
 * the notebooks shared with them, each with their level; its band says they are a Guest and how many
 * notebooks are shared with them, with no people, Invite, Settings or New notebook, and a ··· that
 * holds Leave. Someone who is only a Guest here has no Home of their own: opening Quillipi takes them
 * to the first organization that shared notebooks with them.
 *
 * Since 0.10.3, after you delete a notebook or an organization, the Home it leads to opens with a
 * calm line saying it waits in Recently deleted for 30 days, with Undo (chosen from previews on
 * 2026-12-16); a notebook's card's ··· holds Delete… for people with Full access, after Archive.
 *
 * Since 0.13.0 (step T6a) Needs review lists the commits that wait for you, across the space's
 * notebooks, each opening its review page; before, it listed sections with changes held for you.
 */
import { LEVEL_WORDS, type NotebookCard, type Org, type OrgPerson, type RecentEdit, type SectionMark, type WaitingInvite, canInOrg, firstLine, whereKept } from '@inklog/core';
import { Archive, ArrowUpDown, Check, ChevronDown, ChevronRight, Ellipsis, FileText, LogOut, Mail, Plus, Search, Sparkles, Trash2, UserPlus, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { NoOrgHere, Notice, Problem } from '../App';
import { Said } from '../aloud';
import { api } from '../api';
import { follow } from '../frame/Rail';
import { Band, TopBar } from '../frame/TopBar';
import { chooseByKeys, tabStop } from '../lib/choose';
import { cn } from '../lib/cn';
import { stillness } from '../lib/motion';
import { aiCalled, commitAi, listed } from '../makers';
import { type NotebookOrder, backups, getStarted, madeByAgent, plural, sortNotebooks } from '../news';
import { useHere, SpaceChip } from '../frame/SpaceSwitcher';
import { askerOnHome, toReview, uncommittedOn } from '../review';
import { href, navigate, useRoute } from '../router';
import { type Here, addressOf, inSpace, orgLine, placesToMove, spaceName } from '../spaces';
import { loadHome, useShelf } from '../store';
import { Button, ButtonLink, buttonStyles } from '../ui/Button';
import { AgentMark, Ago, Face, Kbd, Pill, WetDot } from '../ui/Marks';
import { HereOnCard } from '../components/People';
import { mayManage } from '../levels';
import { MenuButton } from '../ui/Menu';
import { NotebookFolder } from '../ui/NotebookFolder';
import { NotebookTile } from '../ui/NotebookTile';
import { OrgTile } from '../ui/SpaceTile';
import { restoreItem } from './Deleted';
import { GetStarted } from './GetStarted';
import { LeaveOrg } from './OrgSettings';
import { Settings as SettingsIcon, FolderInput } from 'lucide-react';

export function Home() {
  const cards = useShelf((state) => state.cards);
  const loaded = useShelf((state) => state.homeLoaded);
  const aiConnected = useShelf((state) => state.aiConnected);
  const firstAi = useShelf((state) => state.firstAi);
  const updates = useShelf((state) => state.updates);
  const [error, setError] = useState<Error>();

  useEffect(() => {
    loadHome().catch(setError);
  }, []);

  const here = useHere();
  const route = useRoute();
  const orgs = useShelf((state) => state.orgs);
  const me = useShelf((state) => state.me);
  // Only a Guest here, with no notebook of their own: their Home is the first organization that shared with them (since 0.10.2).
  const away = loaded && here.kind === 'person' && me?.guest === true && orgs.length > 0 && !cards.some((card) => inSpace(card, here));
  useEffect(() => {
    if (away) navigate({ page: 'home', org: orgs[0]!.slug }, { replace: true });
  }, [away]);
  if (error) return <Problem error={error} />;
  if (away) return <Notice bar>Opening…</Notice>;
  // An organization's Home once you are known to be in it.
  if (route.page === 'home' && route.org && !orgs.some((org) => org.slug === route.org)) {
    return loaded ? <NoOrgHere slug={route.org} /> : <Notice bar>Opening…</Notice>;
  }
  const live = cards.filter((card) => !card.archived && inSpace(card, here));
  // Get started is about the Quillipi itself, so it is on its owner's own Home.
  const progress = getStarted(cards, aiConnected, updates);
  const owner = me?.owner !== false;

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <TopBar>{loaded && <Backups cards={live} />}</TopBar>
      <SpaceBand here={here} />
      <div className="scroll-quiet min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-10 px-6 py-7 max-md:gap-8 max-md:px-4 max-md:py-5">
          {!loaded ? (
            <p className="text-muted-foreground">Opening…</p>
          ) : (
            <>
              <JustDeleted />
              <InvitesWaiting />
              {here.kind === 'person' && owner && progress.show && <GetStarted progress={progress} updates={updates} firstAi={firstAi} alone={!live.length} />}
              {here.kind === 'org' && <ConnectCard org={here.org} />}
              {live.length > 0 ? (
                <>
                  <RecentlyEdited cards={live} />
                  <Notebooks cards={live} here={here} />
                  <Sections cards={live} />
                </>
              ) : here.kind === 'org' ? (
                <EmptyOrg here={here} />
              ) : (
                !owner && <EmptyYours />
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * The band under the top bar: the space you are in, which switches space, then Home; for an
 * organization its band takes its colour, says its plan and who is in it, and leads to its Settings.
 */
function SpaceBand({ here }: { here: Here }) {
  const guest = useShelf((state) => state.me?.guest === true);
  if (here.kind === 'person') {
    return (
      <Band>
        <nav aria-label="Where you are" className="flex min-w-0 items-center gap-1.5 text-[14px] font-medium">
          <SpaceChip here={here} />
          <span className="text-muted-foreground" aria-hidden="true">
            /
          </span>
          <h1 aria-current="page">Home</h1>
        </nav>
        <span className="flex-1" />
        {!guest && (
          <Button variant="primary" onClick={create}>
            <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" /> New notebook
          </Button>
        )}
      </Band>
    );
  }
  const { org } = here;
  if (org.role === 'guest') return <GuestBand org={org} />;
  return (
    <Band className="relative overflow-hidden" style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${org.colour} 13%, var(--surface)), color-mix(in srgb, ${org.colour} 4%, var(--surface)) 60%)` }}>
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: org.colour }} aria-hidden="true" />
      <nav aria-label="Where you are" className="flex min-w-0 items-center gap-1.5 text-[14px] font-medium">
        <SpaceChip here={here} />
        <span className="text-foreground/75" aria-hidden="true">
          /
        </span>
        <h1 aria-current="page">Home</h1>
      </nav>
      <span className="truncate text-[12.5px] text-foreground/75 max-sm:hidden">{orgLine(org)}</span>
      <span className="flex-1" />
      <BandFaces org={org} />
      {canInOrg(org.role, 'invite', org.rules) && (
        <Button variant="outline" onClick={() => useShelf.getState().setInviting(org)}>
          <UserPlus className="size-4" aria-hidden="true" /> Invite
        </Button>
      )}
      <ButtonLink href={href({ page: 'settings', org: org.slug })} onClick={follow} variant="outline">
        <SettingsIcon className="size-4" aria-hidden="true" /> Settings
      </ButtonLink>
      {canInOrg(org.role, 'make notebooks', org.rules) && (
        <Button variant="primary" onClick={create}>
          <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" /> New notebook
        </Button>
      )}
    </Band>
  );
}

/**
 * What you deleted just now (since 0.10.3, chosen from previews on 2026-12-16): a calm line at the
 * top of the Home it led to, saying it waits in Recently deleted, with Undo, which restores it and
 * opens it again. It stays until you leave this Home; no pop-up.
 */
function JustDeleted() {
  const just = useShelf((state) => state.justDeleted);
  const route = useRoute();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const line = useRef<HTMLElement>(null);
  const shown = Boolean(just && href(route) === just.home);
  // Deleted from a card lower down: the line comes into view, so its Undo is seen.
  useEffect(() => {
    if (shown) line.current?.scrollIntoView({ block: 'nearest' });
  }, [shown, just?.item.id]);
  if (!just || !shown) return null;
  const { item } = just;
  const undo = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const { href: target } = await restoreItem(item);
      useShelf.getState().setJustDeleted(undefined);
      navigate(target);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <section ref={line} aria-label="Deleted just now" className="flex scroll-mt-4 items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 max-sm:flex-wrap">
      <Trash2 className="size-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
      <Said as="p" className="min-w-0 flex-1 text-[13.5px] leading-snug">
        <span className="font-medium">{item.title}</span> was deleted{item.kind === 'org' ? ', with its notebooks' : ''}. It waits in {item.kind === 'org' ? 'your ' : ''}Recently deleted for 30 days.
        {error && <span className="mt-1 block text-removed">{error}</span>}
      </Said>
      <Button onClick={() => void undo()} disabled={busy} className="max-sm:ml-[30px]">
        {busy ? 'Restoring…' : 'Undo'}
      </Button>
    </section>
  );
}

/**
 * An organization's band for a Guest (since 0.10.2): its colour and name, that they are a Guest and
 * how many notebooks are shared with them, and a ··· holding Leave; no people, Invite, Settings or New
 * notebook, which are for its own people.
 */
function GuestBand({ org }: { org: Org }) {
  const shared = useShelf((state) => state.cards.filter((card) => !card.archived && inSpace(card, { kind: 'org', org })).length);
  const [leaving, setLeaving] = useState(false);
  return (
    <Band className="relative overflow-hidden" style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${org.colour} 13%, var(--surface)), color-mix(in srgb, ${org.colour} 4%, var(--surface)) 60%)` }}>
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: org.colour }} aria-hidden="true" />
      <nav aria-label="Where you are" className="flex min-w-0 items-center gap-1.5 text-[14px] font-medium">
        <SpaceChip here={{ kind: 'org', org }} />
        <span className="text-foreground/75" aria-hidden="true">
          /
        </span>
        <h1 aria-current="page">Home</h1>
      </nav>
      <span className="truncate text-[12.5px] text-foreground/75 max-sm:hidden">{orgLine(org, shared)}</span>
      {/* On a phone the line is shorter, so a Guest still sees that they are one. */}
      <span className="truncate text-[12.5px] text-foreground/75 sm:hidden">{orgLine(org)}</span>
      <span className="flex-1" />
      <MenuButton
        label={`More for ${org.name}`}
        align="end"
        className={cn(buttonStyles({ variant: 'outline' }), 'w-10 px-0 touch:w-11')}
        items={[{ label: `Leave ${org.name}…`, hint: 'The notebooks shared with you go from your sight', icon: <LogOut />, danger: true, onSelect: () => setLeaving(true) }]}
      >
        <Ellipsis className="size-4" aria-hidden="true" />
      </MenuButton>
      {leaving && <LeaveOrg org={org} onClose={() => setLeaving(false)} />}
    </Band>
  );
}

/** The faces of who is in an organization, a few, which open its People (since 0.9.1). */
function BandFaces({ org }: { org: Org }) {
  const [people, setPeople] = useState<OrgPerson[]>();
  useEffect(() => {
    let current = true;
    api.people(org.id).then(
      (found) => current && setPeople(found.people),
      () => current && setPeople(undefined),
    );
    return () => {
      current = false;
    };
  }, [org.id, org.members]);
  if (!people || people.length < 2) return null;
  const shown = people.slice(0, 4);
  const more = people.length - shown.length;
  const to = `${href({ page: 'settings', org: org.slug })}#people`;
  return (
    <a
      href={to}
      onClick={follow}
      aria-label={`${people.length} people in ${org.name}. Open People`}
      title={people.map((person) => person.name).join(', ')}
      className="flex shrink-0 items-center rounded-full py-0.5 pr-1 pl-0.5 outline-none transition-colors hover:bg-black/[0.04] focus-visible:ring-2 focus-visible:ring-ring max-sm:hidden"
    >
      {shown.map((person, index) => (
        <Face key={person.id} name={person.name} login={person.login} size={28} className={cn(index > 0 && '-ml-2')} />
      ))}
      {more > 0 && <span className="-ml-2 grid size-7 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-muted-foreground ring-2 ring-background">+{more}</span>}
    </a>
  );
}

/**
 * Invites waiting for you to organizations you aren't in yet (since 0.9.1), on every Home until you
 * answer them on the invite page; Quillipi sends no email, so this is where they show.
 */
function InvitesWaiting() {
  const invites = useShelf((state) => state.invites);
  if (!invites.length) return null;
  return (
    <section aria-label="Invites for you" className="flex flex-col gap-2">
      {invites.map((invite: WaitingInvite) => (
        <div key={invite.id} className="flex items-center gap-3 rounded-[18px] border border-brand-tint bg-brand-soft px-4 py-3 max-sm:flex-wrap">
          <OrgTile org={invite.org} size={34} />
          <p className="min-w-0 flex-1 text-[13.5px] leading-snug">
            {invite.role === 'guest' && invite.notebooks?.length ? (
              <>
                <strong className="font-semibold">{invite.by}</strong> shared {invite.notebooks.map((notebook, index) => (
                  <span key={notebook.title}>
                    {index > 0 && (index === invite.notebooks!.length - 1 ? ' and ' : ', ')}
                    <strong className="font-semibold">{notebook.title}</strong> ({LEVEL_WORDS[notebook.level].name})
                  </span>
                ))}{' '}
                with you, in <strong className="font-semibold">{invite.org.name}</strong>, as a Guest.
              </>
            ) : (
              <>
                <strong className="font-semibold">{invite.by}</strong> invited you to join <strong className="font-semibold">{invite.org.name}</strong>, as {invite.role === 'admin' ? 'an Admin' : 'a Member'}.
              </>
            )}
          </p>
          <ButtonLink href={invite.link} variant="primary">
            <Mail className="size-4" aria-hidden="true" /> Open the invite
          </ButtonLink>
        </div>
      ))}
    </section>
  );
}

/**
 * Connect your AI, on top of an organization's Home (chosen from previews on 2026-12-12): for
 * someone who just joined (the invite page brings them with ?joined=1) or who has no AI connected
 * yet. It goes once their first AI connects, or when they close it, remembered on this device.
 */
function ConnectCard({ org }: { org: Org }) {
  const ais = useShelf((state) => state.ais);
  const [joined] = useState(() => new URLSearchParams(location.search).get('joined') === '1');
  const key = `inklog:connect-card:${org.id}`;
  const [closed, setClosed] = useState(() => {
    try {
      return localStorage.getItem(key) === 'closed';
    } catch {
      return false;
    }
  });
  // The note is for this visit: the address loses it, so a reload doesn't say it again.
  useEffect(() => {
    if (joined) history.replaceState(null, '', location.pathname);
  }, [joined]);
  const close = () => {
    setClosed(true);
    try {
      localStorage.setItem(key, 'closed');
    } catch {
      // a browser that keeps nothing shows it again next time
    }
  };
  if (ais === undefined || (ais > 0 && !joined) || (closed && !joined)) return null;
  return (
    <section aria-label="Connect your AI" className="relative overflow-hidden rounded-[22px] border border-border bg-background p-5 shadow-tile">
      <button type="button" aria-label="Close" onClick={close} className="absolute top-3 right-3 grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground touch:size-11">
        <X className="size-4" aria-hidden="true" />
      </button>
      {joined && (
        <Said as="p" className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-added">
          <Check className="size-4" strokeWidth={2.6} aria-hidden="true" /> You joined {org.name}
        </Said>
      )}
      {ais ? (
        <p className="pr-10 text-[14px] leading-relaxed">
          Your AIs already connected here see <code className="rounded-md bg-surface px-1.5 py-0.5 text-[13px]">{org.slug}/</code> on their next call: nothing to add.
        </p>
      ) : (
        <>
          <h2 className="pr-10 text-[16px] font-semibold tracking-[-0.015em]">Connect your AI to {org.name}’s notebooks</h2>
          <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">
            The same address as here, <code className="rounded-md bg-surface px-1.5 py-0.5 text-[12.5px] text-foreground">{location.host}/mcp</code>. Your AI then reads and writes them from any chat, with every change carrying its name.
          </p>
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <ButtonLink href={href({ page: 'agents' })} onClick={follow} variant="primary">
              <Sparkles className="size-4" aria-hidden="true" /> Connect your AI
            </ButtonLink>
          </div>
        </>
      )}
    </section>
  );
}

/** Your own Home with nothing in it yet, for someone who isn't this Quillipi's owner: what is theirs here, and their organizations. */
function EmptyYours() {
  const orgs = useShelf((state) => state.orgs);
  const me = useShelf((state) => state.me);
  return (
    <section aria-label="Your own notebooks" className="grid place-items-center rounded-[24px] border border-dashed border-border px-6 py-12 text-center">
      <h2 className="text-[18px] font-semibold tracking-[-0.015em]">Notebooks of your own</h2>
      <p className="mt-1.5 max-w-md text-[14px] leading-relaxed text-muted-foreground">
        Notebooks you make here are yours alone: Quillipi shows them to nobody else. {whereKept(me?.ownerName)}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {orgs.map((org) => (
          <ButtonLink key={org.id} href={href({ page: 'home', org: org.slug })} onClick={follow} variant="outline">
            <OrgTile org={org} size={20} /> Open {org.name}
          </ButtonLink>
        ))}
        {!me?.guest && (
          <Button variant="primary" onClick={create}>
            <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" /> New notebook
          </Button>
        )}
      </div>
    </section>
  );
}

/**
 * An organization with no notebooks yet, or none open to you: make one there, or move one of yours
 * in, where its rules let you (since 0.10.0); else who makes them.
 */
function EmptyOrg({ here }: { here: Extract<Here, { kind: 'org' }> }) {
  const cards = useShelf((state) => state.cards);
  const yours = cards.filter((card) => !card.archived && card.space?.kind !== 'org');
  const { org } = here;
  // Its Owners and Admins see every notebook in it; anyone else, those open to them.
  const all = org.role === 'owner' || org.role === 'admin';
  const make = canInOrg(org.role, 'make notebooks', org.rules);
  if (org.role === 'guest') {
    return (
      <section aria-label={`No notebooks shared with you in ${org.name} now`} className="grid place-items-center rounded-[24px] border border-dashed border-border px-6 py-14 text-center">
        <OrgTile org={org} size={56} />
        <h2 className="mt-4 text-[18px] font-semibold tracking-[-0.015em]">No notebooks shared with you in {org.name} now</h2>
        <p className="mt-1.5 max-w-md text-[14px] leading-relaxed text-muted-foreground">As a Guest you see only the notebooks someone in {org.name} shares with you. They show here as soon as one is.</p>
      </section>
    );
  }
  return (
    <section aria-label={`${org.name} has no notebooks ${all ? '' : 'for you '}yet`} className="grid place-items-center rounded-[24px] border border-dashed border-border px-6 py-14 text-center">
      <OrgTile org={org} size={56} />
      <h2 className="mt-4 text-[18px] font-semibold tracking-[-0.015em]">{all ? `No notebooks in ${org.name} yet` : `No notebooks for you in ${org.name} yet`}</h2>
      <p className="mt-1.5 max-w-md text-[14px] leading-relaxed text-muted-foreground">
        {make ? 'Make one here, or move one of yours in with Move to… on its menu. Its history and GitHub repo come with it.' : `Its Owners and Admins make its notebooks. Those open to everyone in ${org.name}, or shared with you, show here.`}
      </p>
      {make && (
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Button variant="primary" onClick={create}>
          <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" /> New notebook
        </Button>
        {yours.length > 0 && (
          <MenuButton
            label="Move one of your notebooks here"
            className={buttonStyles({ variant: 'outline' })}
            align="center"
            items={yours.slice(0, 12).map((card) => ({ label: card.title, icon: <FolderInput />, onSelect: () => useShelf.getState().setMoving(card) }))}
          >
            <FolderInput className="size-4" aria-hidden="true" /> Move one in
          </MenuButton>
        )}
      </div>
      )}
    </section>
  );
}

/**
 * A top bar's left side, as Cloud Dock's storage meter: a 3D picture (or, since 0.10.3, an icon), a
 * title with a figure, and a line or a meter under it.
 */
export function Context({ art, icon, title, short, figure, children, hint, heading = false }: { art?: string; icon?: ReactNode; title: string; /** The title on a phone, where the bar has no room for more, nor for the figure. */ short?: string; figure?: ReactNode; children?: ReactNode; hint?: string; /** The title is the page's name, where nothing else on it is. */ heading?: boolean }) {
  const Title = heading ? 'h1' : 'span';
  return (
    <div className="flex min-w-0 items-center gap-3" title={hint}>
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface ring-1 ring-border" aria-hidden="true">
        {art ? <img src={art} alt="" width={26} height={26} className="size-[26px] select-none" draggable={false} /> : icon}
      </span>
      <div className="min-w-0">
        <div className="flex items-baseline gap-2.5 text-[15px] leading-tight font-semibold tracking-[-0.01em]">
          {short && <span className="truncate sm:hidden">{short}</span>}
          <Title className={cn('max-w-full shrink-0 truncate', short && 'max-sm:hidden')}>{title}</Title>
          {figure && <span className={cn('min-w-0 truncate text-[13px] font-normal text-muted-foreground [&_strong]:font-semibold [&_strong]:text-foreground', short && 'max-sm:hidden')}>{figure}</span>}
        </div>
        {children}
      </div>
    </div>
  );
}

/** How the backups stand: how many notebooks are safe on GitHub. */
function Backups({ cards }: { cards: NotebookCard[] }) {
  const { safe, total, trouble } = backups(cards);
  if (!total) return null;
  const notSafe = cards.filter((card) => card.summary && !['backed-up', 'pushing'].includes(card.summary.backup.state)).map((card) => card.title);
  const title = trouble ? 'Not all backed up' : safe === total ? 'Backed up to GitHub' : 'Backing up to GitHub';
  const short = trouble ? 'Not all backed up' : safe === total ? 'Backed up' : 'Backing up';
  return (
    <Context
      art={trouble ? '/3d/cloud_with_lightning_3d.png' : '/3d/cloud_3d.png'}
      title={title}
      short={short}
      hint={notSafe.length ? `Not backed up yet: ${notSafe.join(', ')}` : 'Every notebook is on GitHub, with its whole history'}
      figure={
        <>
          <strong>{safe}</strong> / {plural(total, 'notebook')}
        </>
      }
    >
      <span
        className="mt-1.5 block h-1.5 w-60 max-w-full overflow-hidden rounded-full bg-secondary"
        role="meter"
        aria-label="Notebooks backed up"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={safe}
        aria-valuetext={`${safe} of ${plural(total, 'notebook')} backed up`}
      >
        <span className={cn('block h-full rounded-full transition-[width] duration-500', trouble ? 'bg-removed' : 'bg-linear-to-r from-[#9d86ff] to-brand')} style={{ width: `${(safe / total) * 100}%` }} />
      </span>
    </Context>
  );
}

function BlockHead({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <h2 id={id} className="flex-1 text-[17px] font-semibold tracking-[-0.015em]">
        {title}
      </h2>
      {children}
    </div>
  );
}

/** The sections edited most recently, in any notebook, as cards like Cloud Dock's documents: a sheet in a tray. */
function RecentlyEdited({ cards }: { cards: NotebookCard[] }) {
  const me = useShelf((state) => state.me);
  const edits = recentEdits(cards).slice(0, 4);
  if (!edits.length) return null;
  return (
    <section aria-labelledby="recent-title">
      <BlockHead id="recent-title" title="Recently edited">
        <Button size="sm" onClick={() => showTab('recent')}>
          View all <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      </BlockHead>
      <ul className="grid grid-cols-4 gap-5 max-lg:grid-cols-2 max-md:gap-3">
        {edits.map(({ card, edit }) => (
          <li key={`${card.id}/${edit.id}`} className="min-w-0">
            <a className="group block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4" href={href({ page: 'section', id: addressOf(card), section: edit.id })} onClick={follow}>
              <span className="relative block h-[128px] overflow-hidden rounded-2xl bg-surface px-3.5 pt-3.5 ring-1 ring-border max-md:h-[104px]" aria-hidden="true">
                <span className="flex h-full flex-col gap-2 rounded-t-xl bg-background px-3.5 pt-3.5 shadow-[0_0_0_1px_rgb(27_24_38/5%),0_10px_24px_-10px_rgb(27_24_38/22%)] transition-transform duration-200 ease-out group-hover:-translate-y-1 group-hover:blur-[1.5px]">
                  <span className="flex items-center gap-2">
                    <NotebookTile colour={card.colour} size={26} className="rounded-full!" />
                    <span className="truncate font-serif text-[13px] font-semibold">{edit.title}</span>
                  </span>
                  <span className="h-2 w-full rounded-full bg-secondary" />
                  <span className="h-2 w-11/12 rounded-full bg-secondary" />
                  <span className="h-2 w-3/5 rounded-full bg-secondary" />
                </span>
                <span className="absolute top-1/2 left-1/2 flex h-9 -translate-x-1/2 -translate-y-1/2 scale-95 items-center rounded-[10px] bg-[#1b1630] px-3.5 text-[12.5px] font-medium whitespace-nowrap text-white opacity-0 shadow-pop transition-[opacity,transform] duration-150 group-hover:scale-100 group-hover:opacity-100">
                  Open section
                </span>
              </span>
              <span className="mt-3 flex flex-col px-0.5">
                <span className="truncate text-[14.5px] font-medium">{edit.title}</span>
                <span className="flex items-center gap-1 truncate text-[12.5px] text-muted-foreground">
                  {edit.agent && <AgentMark label={`By ${aiCalled(edit.by, edit.of, me?.id)}`} className="text-[10px]" />}
                  <span className="truncate">
                    Edited <Ago at={edit.at} /> · {card.title}
                  </span>
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const ORDERS: { order: NotebookOrder; label: string }[] = [
  { order: 'changed', label: 'Last changed' },
  { order: 'title', label: 'Title' },
  { order: 'made', label: 'Newest' },
];
const ORDER_KEY = 'inklog:notebook-order';

/** The notebooks as folders, like Cloud Dock's Shared Folders. The first is the deep violet one. A click opens the notebook. */
function Notebooks({ cards, here }: { cards: NotebookCard[]; here: Here }) {
  const [order, setOrder] = useState<NotebookOrder>(() => {
    const saved = localStorage.getItem(ORDER_KEY);
    return saved === 'title' || saved === 'made' ? saved : 'changed';
  });
  const sorted = sortNotebooks(cards, order);
  const choose = (next: NotebookOrder) => {
    setOrder(next);
    localStorage.setItem(ORDER_KEY, next);
  };
  const label = ORDERS.find((option) => option.order === order)!.label;

  return (
    <section aria-labelledby="notebooks-title">
      <BlockHead id="notebooks-title" title="Notebooks">
        <MenuButton
          label={`Sort notebooks by ${label.toLowerCase()}`}
          className={buttonStyles({ variant: 'soft', size: 'sm' })}
          align="end"
          items={ORDERS.map((option) => ({ label: option.label, icon: option.order === order ? <Check /> : <span />, onSelect: () => choose(option.order) }))}
        >
          <ArrowUpDown className="size-3.5" aria-hidden="true" />
          {label}
          <ChevronDown className="size-3.5 opacity-70" aria-hidden="true" />
        </MenuButton>
      </BlockHead>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(184px,1fr))] gap-x-5 gap-y-7 pt-1 max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-5">
        {sorted.map((card, index) => (
          <li key={card.id} className="min-w-0">
            <NotebookCardFolder card={card} deep={index === 0} here={here} />
          </li>
        ))}
        {(here.kind === 'person' || canInOrg(here.org.role, 'make notebooks', here.org.rules)) && (
        <li className="min-w-0">
          <NotebookFolder
            tone="add"
            href="#new-notebook"
            onClick={(event) => {
              event.preventDefault();
              create();
            }}
            icon={
              <span className="grid size-10 place-items-center rounded-full bg-linear-to-b from-[#8f74ff] to-[#6846ec] text-white shadow-[0_0_0_5px_rgb(115_80_242/14%)]">
                <Plus className="size-5" strokeWidth={2.2} aria-hidden="true" />
              </span>
            }
            title="New notebook"
            meta="With its own GitHub repo"
          />
        </li>
        )}
      </ul>
    </section>
  );
}

function NotebookCardFolder({ card, deep, here }: { card: NotebookCard; deep: boolean; here: Here }) {
  const lastVisit = useShelf((state) => state.lastVisit);
  const me = useShelf((state) => state.me);
  const orgs = useShelf((state) => state.orgs);
  // Move to…, Archive and Delete…, for people with Full access to it (since 0.10.0; Delete… since 0.10.3); Move to… once there is somewhere else to go.
  const manage = mayManage(card);
  const elsewhere = placesToMove(card, orgs, me).length > 0;
  // A Guest sees their level on each notebook shared with them (since 0.10.2).
  const guest = here.kind === 'org' && here.org.role === 'guest' && card.access ? LEVEL_WORDS[card.access.level].name : undefined;
  const summary = card.summary;
  // What waits for you here (since 0.13.0): a commit someone else answers isn't yours to do.
  const waiting = toReview(card, me?.id).count;
  const uncommitted = uncommittedOn(card);
  const byAgent = summary?.agentCommits.some((commit) => lastVisit === undefined || commit.at > lastVisit) ?? false;
  const newFromChat = card.from === 'new' && madeByAgent(card, me?.name) && Date.now() - card.createdAt < 24 * 60 * 60 * 1000;
  // Its facts, and after them the one thing that needs you, if anything does.
  const meta = !summary ? (
    'Opening…'
  ) : (
    <span className="flex items-center gap-1.5">
      {waiting ? (
        <span className={cn('flex min-w-0 items-center gap-1 font-medium', deep ? 'text-[#ffb07a]' : 'text-agent')}>
          <AgentMark label="" className="text-[10px]" /> <span className="truncate">{waiting} to review</span>
        </span>
      ) : uncommitted ? (
        <span className={cn('flex min-w-0 items-center gap-1.5 font-medium', deep ? 'text-[#c9bcff]' : 'text-brand')}>
          <WetDot className={deep ? 'bg-[#c9bcff]' : undefined} /> <span className="truncate">{uncommitted} uncommitted</span>
        </span>
      ) : (
        <span className="truncate">
          {guest ? `${guest} · ${plural(summary.sections, 'section')}` : `${plural(summary.sections, 'section')} · ${plural(summary.commits, 'commit')}`}
        </span>
      )}
      {newFromChat && !waiting && !uncommitted && <AgentMark label={`Made by ${card.createdBy}`} className="text-[10px]" />}
    </span>
  );
  return (
    <NotebookFolder
      href={href({ page: 'notebook', id: addressOf(card), folder: '' })}
      onClick={follow}
      tone={deep ? 'deep' : 'light'}
      icon={<NotebookTile colour={card.colour} size={38} />}
      title={card.title}
      meta={meta}
      sheets={(summary?.recent ?? []).map((edit) => edit.title)}
      people={
        // Who else has it open now (since 0.12.0); else, as before, you, and the AI at work there last.
        <HereOnCard
          here={card.here}
          me={me}
          fallback={
            <>
              {me && <Face name={me.name} login={me.login} size={24} className={deep ? 'ring-[#1e1736]' : undefined} />}
              {(byAgent || summary?.lastAgent) && <Face name={summary?.lastAgent ? aiCalled(summary.lastAgent.agent, summary.lastAgent.of, me?.id) : 'An AI'} agent size={24} className={deep ? 'ring-[#1e1736]' : undefined} />}
            </>
          }
        />
      }
      menu={
        manage && (
        <MenuButton
          label={`More for ${card.title}`}
          align="end"
          className={cn(
            'grid size-7 place-items-center rounded-lg opacity-0 outline-none transition-opacity group-hover/folder:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:opacity-100 touch:size-11 touch:opacity-100',
            deep ? 'text-white/70 hover:bg-white/12 hover:text-white' : 'text-muted-foreground hover:bg-black/[0.06] hover:text-foreground',
          )}
          items={[
            ...(manage && elsewhere ? [{ label: 'Move to…', hint: `Out of ${spaceName(here)}`, icon: <FolderInput />, onSelect: () => useShelf.getState().setMoving(card) }] : []),
            ...(manage ? [{ label: 'Archive', hint: 'Hidden from Home and from AIs’ list', icon: <Archive />, onSelect: () => void api.archive(card.id, true).then((next) => useShelf.getState().putCard(next)) }] : []),
            // Since 0.10.3: it waits 30 days in Recently deleted, and its dialog says what goes and what stays.
            ...(manage ? [{ label: 'Delete…', icon: <Trash2 />, danger: true, onSelect: () => useShelf.getState().setDeleting(card) }] : []),
          ]}
        >
          <Ellipsis className="size-4" aria-hidden="true" />
        </MenuButton>
        )
      }
    />
  );
}

type Tab = 'recent' | 'review' | 'uncommitted' | 'activity';
const TABS: { tab: Tab; label: string }[] = [
  { tab: 'recent', label: 'Recent' },
  { tab: 'review', label: 'Needs review' },
  { tab: 'uncommitted', label: 'Uncommitted' },
  { tab: 'activity', label: 'Activity' },
];

/** Shows a tab of Home's table and scrolls to it, as the panel's links under Home do. */
function showTab(tab: Tab): void {
  window.dispatchEvent(new CustomEvent('inklog:home-tab', { detail: tab }));
}

/** The sections table, like Cloud Dock's: tabs in a track, a search box, and the rows. */
function Sections({ cards }: { cards: NotebookCard[] }) {
  const lastVisit = useShelf((state) => state.lastVisit);
  const me = useShelf((state) => state.me);
  const [tab, setTab] = useState<Tab>(() => (location.hash === '#activity' ? 'activity' : 'recent'));
  const [query, setQuery] = useState('');
  const find = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const chosen = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      setTab(TABS.some((option) => option.tab === detail) ? (detail as Tab) : 'recent');
      requestAnimationFrame(() => document.getElementById('sections')?.scrollIntoView({ behavior: stillness() ? 'auto' : 'smooth' }));
    };
    window.addEventListener('inklog:home-tab', chosen);
    if (location.hash) document.getElementById('sections')?.scrollIntoView();
    return () => window.removeEventListener('inklog:home-tab', chosen);
  }, []);

  // "/" searches the table, as in Cloud Dock, unless you are typing somewhere.
  useEffect(() => {
    const slash = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || target.closest('input, textarea, select, [contenteditable=true]')) return;
      event.preventDefault();
      find.current?.focus();
    };
    window.addEventListener('keydown', slash);
    return () => window.removeEventListener('keydown', slash);
  }, []);

  const words = query.trim().toLowerCase();
  const matches = (...texts: string[]) => !words || texts.join(' ').toLowerCase().includes(words);
  const marked = (pick: (card: NotebookCard) => SectionMark[] | undefined) =>
    cards.flatMap((card) => (pick(card) ?? []).map((mark) => ({ card, mark }))).filter(({ card, mark }) => matches(mark.title, mark.folder, card.title));
  // The commits that wait for you, the longest waiting first (since 0.13.0); a notebook whose room hasn't updated since says only how many.
  const review = cards
    .flatMap((card) => {
      const { count, commits } = toReview(card, me?.id);
      const rest = count - commits.length;
      return [...commits.map((commit) => ({ card, commit, rest: 0, more: true })), ...(rest > 0 ? [{ card, commit: undefined, rest, more: commits.length > 0 }] : [])];
    })
    .filter(({ card, commit }) => matches(commit?.message ?? '', ...(commit?.sections ?? []), commit ? askerOnHome(commit.by, me?.id) : '', card.title))
    .sort((a, b) => (a.commit?.at ?? Infinity) - (b.commit?.at ?? Infinity));
  const uncommitted = marked((card) => card.summary?.pendingSections);
  const activity = cards
    .flatMap((card) => (card.summary?.agentCommits ?? []).map((commit) => ({ card, commit })))
    .filter(({ commit }) => lastVisit === undefined || commit.at > lastVisit)
    .filter(({ card, commit }) => matches(commit.message, commit.agent, card.title))
    .sort((a, b) => b.commit.at - a.commit.at);
  const recent = recentEdits(cards).filter(({ card, edit }) => matches(edit.title, edit.folder, card.title, edit.by));
  const counts: Record<Tab, number> = { recent: 0, review: review.reduce((sum, { commit, rest }) => sum + (commit ? 1 : rest), 0), uncommitted: uncommitted.length, activity: activity.length };
  const mine = (name: string) => (me && (name === me.name || name === me.login) ? me.login : undefined);
  const pending = new Map(cards.flatMap((card) => (card.summary?.pendingSections ?? []).map((mark) => [`${card.id}/${mark.id}`, mark])));
  const none = (text: string) => <p className="px-4 py-12 text-center text-[14px] text-muted-foreground">{words ? `Nothing matches “${query.trim()}”.` : text}</p>;

  return (
    <section id="sections" aria-label="Sections" className="scroll-mt-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="no-scrollbar flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-secondary p-1" role="tablist" aria-label="Sections" onKeyDown={chooseByKeys}>
          {TABS.map(({ tab: value, label }) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`tab-${value}`}
              aria-selected={tab === value}
              aria-controls="sections-panel"
              tabIndex={tabStop(tab === value)}
              onClick={() => setTab(value)}
              className="group flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-3 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-tile touch:h-11"
            >
              <span className="hidden size-4 place-items-center rounded-full bg-brand text-white group-aria-selected:grid" aria-hidden="true">
                <Check className="size-2.5" strokeWidth={3.5} />
              </span>
              {label}
              {counts[value] > 0 && <span className={cn('rounded-md px-1.5 text-[11.5px] font-semibold', value === 'uncommitted' ? 'bg-brand-soft text-brand' : 'bg-agent-soft text-agent')}>{counts[value]}</span>}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <label className="flex h-10 w-[260px] touch:h-11 items-center gap-2 rounded-xl border border-field bg-background px-3 text-muted-foreground transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand/15 max-md:w-full">
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <input
            ref={find}
            type="search"
            value={query}
            placeholder="Search sections…"
            aria-label="Search the sections"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && (setQuery(''), event.currentTarget.blur())}
            className="h-full min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-faint touch:text-[16px]"
          />
          <Kbd>/</Kbd>
        </label>
      </div>

      <div role="tabpanel" id="sections-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'recent' &&
          (recent.length ? (
            <Table head={['Section', 'Changed by', 'Status', 'Last change']} hide={[1, 3]}>
              {recent.map(({ card, edit }) => {
                const mark = pending.get(`${card.id}/${edit.id}`);
                return (
                  <tr key={`${card.id}/${edit.id}`} className={ROW}>
                    <td className={cn(CELL, 'pl-3')}>
                      <SectionName card={card} id={edit.id} title={edit.title} folder={edit.folder} />
                    </td>
                    <td className={cn(CELL, 'max-md:hidden')}>
                      <Person name={edit.agent ? aiCalled(edit.by, edit.of, me?.id) : edit.by} agent={edit.agent} login={edit.agent ? undefined : mine(edit.by)} />
                    </td>
                    <td className={CELL}>
                      {mark ? (
                        <Pill tone="wet">
                          <WetDot /> {mark.count} uncommitted
                        </Pill>
                      ) : edit.waits ? (
                        <Pill tone="agent">Waits for review</Pill>
                      ) : (
                        <Pill>Committed</Pill>
                      )}
                    </td>
                    <td className={cn(CELL, 'pr-4 text-right whitespace-nowrap text-muted-foreground max-md:hidden')}>
                      <Ago at={edit.at} />
                    </td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            none('No section has been edited yet.')
          ))}
        {tab === 'review' &&
          (review.length ? (
            <Table head={['Commit', 'Asked by', 'When']} hide={[1]}>
              {review.map(({ card, commit, rest, more }) => (
                <tr key={`${card.id}/${commit?.id ?? ''}`} className={ROW}>
                  <td className={cn(CELL, 'pl-3')}>
                    <span className="flex items-center gap-3">
                      <NotebookTile colour={card.colour} size={36} />
                      <span className="flex min-w-0 flex-col">
                        <a className={ROW_LINK} href={href(commit ? { page: 'review', id: addressOf(card), review: commit.id } : { page: 'notebook', id: addressOf(card), folder: '' })} onClick={follow}>
                          {commit ? firstLine(commit.message) : `${plural(rest, more ? 'more commit' : 'commit')} to review`}
                        </a>
                        <span className="truncate text-[12.5px] text-muted-foreground">
                          {card.title}
                          {commit && ` · ${plural(commit.count, 'change')}${commit.sections.length ? ` in ${listed(commit.sections.slice(0, 2))}${commit.sections.length > 2 ? '…' : ''}` : ''}`}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className={cn(CELL, 'max-md:hidden')}>{commit && <Person name={askerOnHome(commit.by, me?.id)} agent={commit.by.kind === 'agent'} id={commit.by.id} />}</td>
                  <td className={cn(CELL, 'pr-4 text-right whitespace-nowrap text-muted-foreground')}>{commit && <Ago at={commit.at} />}</td>
                </tr>
              ))}
            </Table>
          ) : (
            none('Nothing waits for your review.')
          ))}
        {tab === 'uncommitted' &&
          (uncommitted.length ? (
            <Table head={['Section', 'Changed by', 'Status']} hide={[1]}>
              {uncommitted.map(({ card, mark }) => (
                <tr key={`${card.id}/${mark.id}`} className={ROW}>
                  <td className={cn(CELL, 'pl-3')}>
                    <SectionName card={card} id={mark.id} title={mark.title} folder={mark.folder} />
                  </td>
                  <td className={cn(CELL, 'max-md:hidden')}>{mark.agent ? <Person name={changers(mark, me?.id)} agent /> : <Person name="You" login={me?.login} />}</td>
                  <td className={cn(CELL, 'pr-4')}>
                    <Pill tone="wet">
                      <WetDot /> {mark.count} uncommitted
                    </Pill>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            none('Everything is committed.')
          ))}
        {tab === 'activity' &&
          (activity.length ? (
            <Table head={['Commit', 'By', 'When']} hide={[]}>
              {activity.map(({ card, commit }) => (
                <tr key={`${card.id}/${commit.number}`} className={ROW}>
                  <td className={cn(CELL, 'pl-3')}>
                    <span className="flex items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-agent-soft text-[15px]">
                        <AgentMark label="" />
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <a className={ROW_LINK} href={href({ page: 'notebook', id: addressOf(card), folder: '' })} onClick={follow}>
                          <span className="mr-1.5 font-mono text-[12px] font-normal text-faint">#{commit.number}</span>
                          {commit.message}
                        </a>
                        <span className="truncate text-[12.5px] text-muted-foreground">{card.title}</span>
                      </span>
                    </span>
                  </td>
                  <td className={cn(CELL, 'max-md:hidden')}>
                    <Person name={commitAi(commit.agent, commit.author, me?.name)} agent />
                  </td>
                  <td className={cn(CELL, 'pr-4 text-right whitespace-nowrap text-muted-foreground')}>
                    <Ago at={commit.at} />
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            none('No AI has committed since your last visit.')
          ))}
      </div>
    </section>
  );
}

export const ROW = 'group relative border-b border-border transition-colors last:border-b-0 hover:bg-surface';
export const CELL = 'h-[60px] py-2 pr-3 align-middle';
export const ROW_LINK = 'truncate font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset';

/** A table like Cloud Dock's: a grey head with small capitals, and rows with a line between them. */
export function Table({ head, hide, children }: { head: string[]; hide: number[]; children: ReactNode }) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-[13.5px]">
      <thead>
        <tr>
          {head.map((label, index) => (
            <th
              key={label}
              scope="col"
              className={cn(
                'h-10 bg-surface px-0 pr-3 text-left text-[11px] font-semibold tracking-wider text-muted-foreground uppercase first:rounded-l-xl first:pl-4 last:rounded-r-xl last:pr-4',
                index === 0 ? 'w-[44%] max-md:w-[58%]' : index === head.length - 1 && head.length > 2 ? 'w-[120px] text-right max-md:w-auto max-md:text-left' : '',
                hide.includes(index) && 'max-md:hidden',
              )}
            >
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="[&_td]:border-b [&_td]:border-border [&_tr:last-child_td]:border-b-0">{children}</tbody>
    </table>
  );
}

/** A section's name in a table: a tile in its notebook's colour, its title, and where it is under it. */
function SectionName({ card, id, title, folder }: { card: NotebookCard; id: string; title: string; folder: string }) {
  return (
    <span className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-[11px] border border-border bg-background shadow-[0_1px_2px_rgb(27_24_38/5%)]" style={{ color: card.colour }} aria-hidden="true">
        <FileText className="size-[18px]" />
      </span>
      <span className="flex min-w-0 flex-col">
        <a className={ROW_LINK} href={href({ page: 'section', id: addressOf(card), section: id })} onClick={follow}>
          {title}
        </a>
        <span className="truncate text-[12.5px] text-muted-foreground">
          {card.title}
          {folder && <> › {folder}</>}
        </span>
      </span>
    </span>
  );
}

/**
 * Who made a section's uncommitted changes: its AIs by name, someone else's with its person's (since
 * 0.11.0), and you. A room's report from before 0.6.0 doesn't name them.
 */
function changers(mark: SectionMark, me: string | undefined): string {
  const ais = mark.ais ? [...new Set(mark.ais.map((ai) => aiCalled(ai.name, ai.of, me)))] : mark.agents;
  if (!ais?.length) return 'AI and you';
  return listed([...ais, ...(mark.person ? ['you'] : [])]);
}

/** Who, as a face and a name. */
export function Person({ name, agent = false, login, id }: { name: string; agent?: boolean; login?: string; id?: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-2', agent && 'text-agent')}>
      <Face name={name} agent={agent} login={login} id={id} size={24} className="ring-0" />
      <span className="truncate">{name}</span>
    </span>
  );
}

function create(): void {
  useShelf.getState().setCreating(true);
}

/** Every notebook's recently edited sections together, newest first. */
function recentEdits(cards: NotebookCard[]): { card: NotebookCard; edit: RecentEdit }[] {
  return cards.flatMap((card) => (card.summary?.recent ?? []).map((edit) => ({ card, edit }))).sort((a, b) => b.edit.at - a.edit.at);
}
