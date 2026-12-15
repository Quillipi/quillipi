/**
 * Share (since 0.10.0, step T3a of Design: Teams; chosen from previews on 2026-12-14): a button in a
 * notebook's tab bar that opens a dialog, a sheet from the bottom on phones. It says who can see the
 * notebook and at what level: everyone in its organization, at the level the notebook gives them; its
 * Owners and Admins, with Full access by their role; and each person given a level of their own.
 * Someone with Full access adds people from the organization, changes their levels and takes them
 * back; everyone else sees the list. A notebook of your own is yours alone: Share says so and offers
 * Move to…. A change shows at once and settles quietly, turning back with a short note if refused.
 *
 * The same panel is the Access tab of the notebook's Settings (pages/NotebookSettings.tsx).
 */
import { type Level, type MembersGet, type NotebookAccess, type NotebookCard, type OrgPerson, LEVEL_WORDS, ROLE_WORDS } from '@inklog/core';
import { ChevronDown, Lock, Settings, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ROUND_BUTTON } from '../frame/TopBar';
import { LEVEL_CHOICES, MEMBERS_CHOICES, addable, shareText } from '../levels';
import { cn } from '../lib/cn';
import { href, navigate, useRoute } from '../router';
import { addressOf, cardAt, orgOfCard, spacesToMakeIn } from '../spaces';
import { useApp, useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Face } from '../ui/Marks';
import { type MenuItem, MenuButton } from '../ui/Menu';
import { OrgTile } from '../ui/SpaceTile';
import { Tooltip } from '../ui/Tooltip';
import { CopyButton } from './Invite';

/** Share, at the end of the notebook's tab bar: a lock when only some can see it, people when everyone in its organization can. */
export function ShareButton() {
  const notebook = useApp((state) => state.notebook) ?? '';
  const card = useShelf((state) => cardAt(state.cards, notebook));
  const orgs = useShelf((state) => state.orgs);
  const [open, setOpen] = useState(false);
  if (!card) return null;
  const text = shareText(card, orgOfCard(card, orgs)?.name);
  const restricted = card.space?.kind !== 'org' || card.members === 'none';
  const Icon = restricted ? Lock : Users;
  return (
    <>
      <Tooltip label={text}>
        <button type="button" aria-label={`Share: ${text}`} onClick={() => setOpen(true)} className={cn(ROUND_BUTTON, 'flex w-auto min-w-9 items-center justify-center gap-1.5 px-2.5 touch:w-auto touch:min-w-10')}>
          <Icon className="size-[16px]" aria-hidden="true" />
          <span className="text-[13px] font-medium max-lg:sr-only">Share</span>
        </button>
      </Tooltip>
      {open && <ShareDialog card={card} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ShareDialog({ card, onClose }: { card: NotebookCard; onClose(): void }) {
  return (
    <Dialog title={`Share ${card.title}`} onClose={onClose} className="w-[min(520px,calc(100vw-32px))]">
      <AccessPanel card={card} onSettings={onClose} />
    </Dialog>
  );
}

/** Who can see a notebook, and for someone with Full access, the controls to change it. */
export function AccessPanel({ card, onSettings }: { card: NotebookCard; onSettings?(): void }) {
  const orgs = useShelf((state) => state.orgs);
  const me = useShelf((state) => state.me?.id);
  const org = orgOfCard(card, orgs);
  const [access, setAccess] = useState<NotebookAccess>();
  const [people, setPeople] = useState<OrgPerson[]>([]);
  const [error, setError] = useState<string>();
  const full = access?.level === 'full';

  const load = () =>
    api.access(card.id).then(
      (loaded) => {
        setAccess(loaded);
        setError(undefined);
      },
      (failure: Error) => setError(failure.message),
    );

  useEffect(() => {
    void load();
  }, [card.id]);

  // The people who could be added: only someone with Full access adds anyone.
  useEffect(() => {
    if (!org || !full) return;
    let current = true;
    api.people(org.id).then(
      (loaded) => current && setPeople(loaded.people),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [org?.id, full]);

  // Shown at once, then settled with what Quillipi says; turned back, saying why, if refused.
  const change = (shown: NotebookAccess, call: () => Promise<NotebookAccess | { gone: true }>) => {
    const before = access;
    setAccess(shown);
    setError(undefined);
    call().then(
      (answer) => ('gone' in answer ? onSettings?.() : setAccess(answer)),
      (failure: Error) => {
        setAccess(before);
        setError(failure.message);
      },
    );
  };

  if (card.space?.kind !== 'org') return <OnlyYou card={card} />;
  if (!access) return <p className="py-6 text-center text-[13.5px] text-muted-foreground">{error ?? 'Opening…'}</p>;

  const setMembers = (members: MembersGet) => change({ ...access, members }, () => api.setMembers(card.id, members));
  const setLevel = (person: string, level: Level | null) =>
    change(
      {
        ...access,
        people: level === null ? access.people.filter((each) => each.id !== person) : access.people.map((each) => (each.id === person ? { ...each, level, grant: level } : each)),
      },
      () => api.grant(card.id, person, level),
    );
  const add = (person: OrgPerson, level: Level) =>
    change({ ...access, people: [...access.people, { id: person.id, name: person.name, ...(person.login ? { login: person.login } : {}), level, role: 'member', grant: level }] }, () => api.grant(card.id, person.id, level));

  const membersWords = MEMBERS_CHOICES.find((choice) => choice.members === access.members) ?? MEMBERS_CHOICES[0]!;
  const others = addable(people, access);
  return (
    <div className="flex flex-col gap-4">
      {full && org && <AddPeople org={org.name} people={others} onAdd={add} />}

      <ul className="flex flex-col gap-1" aria-label="Who can see it">
        <li className="flex min-h-12 items-center gap-3 rounded-xl px-1">
          {org && <OrgTile org={org} size={32} />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium">Everyone in {org?.name ?? 'the organization'}</span>
            <span className="block text-[12.5px] text-muted-foreground">Owners and Admins always have Full access.</span>
          </span>
          {full ? (
            <ChoiceMenu label={`What everyone in ${org?.name ?? 'it'} gets`} value={membersWords.name} items={MEMBERS_CHOICES.map((choice) => ({ label: choice.name, hint: choice.text, onSelect: () => setMembers(choice.members) }))} />
          ) : (
            <span className="shrink-0 text-[13px] text-muted-foreground">{membersWords.name}</span>
          )}
        </li>
        {access.people.map((person) => {
          const own = person.grant !== undefined;
          const you = person.id === me;
          const note = [person.login && person.login !== person.name ? `@${person.login}` : '', person.role === 'owner' || person.role === 'admin' ? ROLE_WORDS[person.role] : '', person.maker ? 'made it' : ''].filter(Boolean).join(' · ');
          return (
            <li key={person.id} className="flex min-h-12 items-center gap-3 rounded-xl px-1">
              <Face name={person.name} login={person.login} size={32} className="ring-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">
                  {person.name}
                  {you && <span className="font-normal text-muted-foreground"> (you)</span>}
                </span>
                {note && <span className="block truncate text-[12.5px] text-muted-foreground">{note}</span>}
              </span>
              {full && own && !you ? (
                <ChoiceMenu
                  label={`${person.name}’s level`}
                  value={LEVEL_WORDS[person.level].name}
                  items={[
                    ...LEVEL_CHOICES.map((choice) => ({ label: choice.name, hint: choice.text, onSelect: () => setLevel(person.id, choice.level) })),
                    'divider' as const,
                    {
                      label: 'Remove access',
                      hint: access.members === 'none' ? 'They can’t open it any more.' : `They keep what everyone in ${org?.name ?? 'it'} gets: ${membersWords.name}.`,
                      danger: true,
                      onSelect: () => setLevel(person.id, null),
                    },
                  ]}
                />
              ) : (
                <span className="shrink-0 text-[13px] text-muted-foreground">{LEVEL_WORDS[person.level].name}</span>
              )}
            </li>
          );
        })}
      </ul>

      {!full && <p className="text-[12.5px] text-muted-foreground">Only people with Full access change who can see it.</p>}
      {error && (
        <p className="text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <Footer card={card} full={full} onSettings={onSettings} />
    </div>
  );
}

/** Adding someone from the organization with a level of their own: a list of its Members not listed yet, a level, and Add. */
function AddPeople({ org, people, onAdd }: { org: string; people: OrgPerson[]; onAdd(person: OrgPerson, level: Level): void }) {
  const [chosen, setChosen] = useState('');
  const [level, setLevel] = useState<Level>('edit');
  if (!people.length) {
    return <p className="rounded-xl bg-secondary px-3 py-2.5 text-[13px] text-muted-foreground">Everyone in {org} is listed here. To add someone new, invite them to {org} first, in People.</p>;
  }
  const person = people.find((each) => each.id === chosen);
  return (
    <div className="flex items-center gap-2 max-sm:flex-wrap">
      <select aria-label={`Someone from ${org}`} value={chosen} onChange={(event) => setChosen(event.target.value)} className="h-10 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-[14px] outline-none focus:border-brand focus:ring-[3px] focus:ring-brand/15 max-sm:basis-full touch:h-11 touch:text-[16px]">
        <option value="">Add someone from {org}…</option>
        {people.map((each) => (
          <option key={each.id} value={each.id}>
            {each.name}
            {each.login && each.login !== each.name ? ` (@${each.login})` : ''}
          </option>
        ))}
      </select>
      <ChoiceMenu label="Their level" value={LEVEL_WORDS[level].name} items={LEVEL_CHOICES.map((choice) => ({ label: choice.name, hint: choice.text, onSelect: () => setLevel(choice.level) }))} />
      <Button
        variant="primary"
        disabled={!person}
        onClick={() => {
          if (!person) return;
          onAdd(person, level);
          setChosen('');
        }}
      >
        Add
      </Button>
    </div>
  );
}

/** A notebook of your own: yours alone, with the way to work on it with others. */
function OnlyYou({ card }: { card: NotebookCard }) {
  const orgs = useShelf((state) => state.orgs);
  const movable = spacesToMakeIn(orgs).length > 1;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3 rounded-xl bg-secondary p-3.5">
        <Lock className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
        <p className="text-[13.5px] leading-relaxed">
          <strong className="font-semibold">Only you can see this notebook</strong>, and your own AIs. To work on it with others, move it into an organization; its people then see it as you choose.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CopyButton text={linkTo(card)} label="Copy link" />
        {movable ? <Button onClick={() => useShelf.getState().setMoving(card)}>Move to…</Button> : <span className="text-[12.5px] text-muted-foreground">You aren’t in an organization here yet.</span>}
      </div>
    </div>
  );
}

/** Copy link, and for someone with Full access, the way to the notebook's Settings, unless they are there already. */
function Footer({ card, full, onSettings }: { card: NotebookCard; full: boolean; onSettings?(): void }) {
  const route = useRoute();
  const there = route.page === 'notebook-settings' && route.id === addressOf(card);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
      <CopyButton text={linkTo(card)} label="Copy link" />
      {full && onSettings && !there && (
        <Button
          variant="ghost"
          onClick={() => {
            onSettings();
            navigate({ page: 'notebook-settings', id: addressOf(card), tab: 'access' });
          }}
        >
          <Settings className="size-4" aria-hidden="true" /> Notebook settings
        </Button>
      )}
    </div>
  );
}

/** A choice from a short menu, its current value on the button. */
function ChoiceMenu({ label, value, items }: { label: string; value: string; items: (MenuItem | 'divider')[] }) {
  return (
    <MenuButton label={label} align="end" items={items} className="flex h-9 shrink-0 items-center gap-1 rounded-xl border border-input bg-background px-3 text-[13px] font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted touch:h-11">
      {value} <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
    </MenuButton>
  );
}

/** The notebook's address in the app, for Copy link: it opens for anyone who can see it. */
function linkTo(card: NotebookCard): string {
  return new URL(href({ page: 'notebook', id: addressOf(card), folder: '' }), location.origin).href;
}
