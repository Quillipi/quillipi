/**
 * Share (since 0.10.0, step T3a of Design: Teams; chosen from previews on 2026-12-14): a button in a
 * notebook's tab bar that opens a dialog, a sheet from the bottom on phones. It says who can see the
 * notebook and at what level: everyone in its organization, at the level the notebook gives them; its
 * Owners and Admins, with Full access by their role; and each person given a level of their own.
 * Someone with Full access adds people from the organization, changes their levels and takes them
 * back; everyone else sees the list. A notebook of your own is yours alone: Share says so and offers
 * Move to…. A change shows at once and settles quietly, turning back with a short note if refused.
 *
 * Since 0.10.2 (step T3b; chosen from previews on 2026-12-16) its one box takes a name from the
 * organization or any GitHub username: a username outside it becomes 'Invite @sana-k as a Guest',
 * for someone with Full access who may invite people there. Guests show among the people with their
 * level, at most Can review, and those invited and not joined yet below them, each with when it
 * ends, its link to copy and send (Quillipi sends no email) and Cancel.
 *
 * The same panel is the Access tab of the notebook's Settings (pages/NotebookSettings.tsx). Since
 * 0.13.0 it says when commits need review here, which Can review and Full access let someone do.
 */
import {
  type AccessInvite,
  type Level,
  type MembersGet,
  type NotebookAccess,
  type NotebookCard,
  type OrgPerson,
  GUEST_MOST,
  LEVEL_WORDS,
  ROLE_WORDS,
  lower,
  mayShareWithGuests,
  whereKept,
} from '@inklog/core';
import { ChevronDown, Lock, Mail, Settings, Users } from 'lucide-react';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { Said } from '../aloud';
import { api } from '../api';
import { GUEST_LEVEL_CHOICES, LEVEL_CHOICES, MEMBERS_CHOICES, addable, guestUsername, matching, shareText } from '../levels';
import { cn } from '../lib/cn';
import { href, navigate, useRoute } from '../router';
import { addressOf, cardAt, orgOfCard, spacesToMakeIn } from '../spaces';
import { useApp, useShelf } from '../store';
import { Button, ROUND_BUTTON } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Face } from '../ui/Marks';
import { type MenuItem, MenuButton } from '../ui/Menu';
import { OrgTile } from '../ui/SpaceTile';
import { Tooltip } from '../ui/Tooltip';
import { CopyButton, PrivateApp, dayOf } from './Invite';

/** Share, at the end of the notebook's tab bar: a lock when only some can see it, people when everyone in its organization can. */
export function ShareButton() {
  const sharing = useSharing();
  if (!sharing) return null;
  const { text, Icon, open, dialog } = sharing;
  return (
    <>
      <Tooltip label={text}>
        <button type="button" aria-label={`Share: ${text}`} onClick={open} className={cn(ROUND_BUTTON, 'flex w-auto min-w-9 items-center justify-center gap-1.5 px-2.5 max-md:hidden touch:w-auto touch:min-w-10')}>
          <Icon className="size-[16px]" aria-hidden="true" />
          <span className="text-[13px] font-medium max-lg:sr-only">Share</span>
        </button>
      </Tooltip>
      {dialog}
    </>
  );
}

/**
 * Share of the notebook open now: who can see it, in words, and its dialog, for the button above and,
 * on a phone, for the list of open sections (since 0.13.0): with others' faces in the bar, a button
 * for it left the open section's name no room.
 */
export function useSharing(): { text: string; Icon: typeof Lock; open(): void; dialog: ReactNode } | undefined {
  const notebook = useApp((state) => state.notebook) ?? '';
  const card = useShelf((state) => cardAt(state.cards, notebook));
  const orgs = useShelf((state) => state.orgs);
  const [open, setOpen] = useState(false);
  if (!card) return undefined;
  const restricted = card.space?.kind !== 'org' || card.members === 'none';
  return {
    text: shareText(card, orgOfCard(card, orgs)?.name),
    Icon: restricted ? Lock : Users,
    open: () => setOpen(true),
    dialog: open ? <ShareDialog card={card} onClose={() => setOpen(false)} /> : null,
  };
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
  /** The GitHub username just invited as a Guest, for the note under the box. */
  const [sent, setSent] = useState<string>();
  const [inviting, setInviting] = useState(false);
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
    setSent(undefined);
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
    change({ ...access, people: [...access.people, { id: person.id, name: person.name, ...(person.login ? { login: person.login } : {}), level, role: person.role, grant: level }] }, () => api.grant(card.id, person.id, level));
  // A username outside the organization: its Guest's invite comes back with the link to send.
  const invite = (login: string, level: Level) => {
    setInviting(true);
    setError(undefined);
    setSent(undefined);
    api
      .share(card.id, login, level)
      .then(
        (answer) => {
          if ('gone' in answer) return onSettings?.();
          setAccess(answer);
          setSent(login);
        },
        (failure: Error) => setError(failure.message),
      )
      .finally(() => setInviting(false));
  };
  const setInviteLevel = (invited: AccessInvite, level: Level) => change({ ...access, invited: access.invited?.map((each) => (each.id === invited.id ? { ...each, level } : each)) }, () => api.shareInvite(card.id, invited.id, level));
  const cancel = (invited: AccessInvite) => change({ ...access, invited: access.invited?.filter((each) => each.id !== invited.id) }, () => api.shareInvite(card.id, invited.id, null));

  const membersWords = MEMBERS_CHOICES.find((choice) => choice.members === access.members) ?? MEMBERS_CHOICES[0]!;
  const others = addable(people, access);
  const guests = mayShareWithGuests(access.level, org?.role, org?.rules);
  return (
    <div className="flex flex-col gap-4">
      {full && org && (
        <AddBox
          org={org.name}
          people={others}
          access={access}
          guests={guests}
          busy={inviting}
          onAdd={add}
          onInvite={invite}
        />
      )}
      {sent && (
        <Said as="p" className="flex items-start gap-2 rounded-xl bg-brand-soft px-3 py-2.5 text-[13px] leading-snug">
          <Mail className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
          <span>
            Invited <strong className="font-semibold">@{sent}</strong> as a Guest. Quillipi sends no email: copy their link below and send it to them. It works only for that GitHub account, for 7 days.
          </span>
        </Said>
      )}
      <PrivateApp app={access.githubApp} />

      <ul className="flex flex-col gap-1" aria-label="Who can see it">
        <li className="flex min-h-12 items-center gap-3 rounded-xl px-1">
          {org && <OrgTile org={org} size={32} />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium">Everyone in {org?.name ?? 'the organization'}</span>
            <span className="block text-[12.5px] text-muted-foreground">Owners and Admins always have Full access. Guests get only their own.</span>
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
          const guest = person.role === 'guest';
          const note = [person.login && person.login !== person.name ? `@${person.login}` : '', person.role && (person.role === 'owner' || person.role === 'admin' || guest) ? ROLE_WORDS[person.role] : '', person.maker ? 'made it' : ''].filter(Boolean).join(' · ');
          const choices = guest ? GUEST_LEVEL_CHOICES : LEVEL_CHOICES;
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
                    ...choices.map((choice) => ({ label: choice.name, hint: choice.text, onSelect: () => setLevel(person.id, choice.level) })),
                    'divider' as const,
                    {
                      label: 'Remove access',
                      hint: guest ? `If it’s the last notebook shared with them, they leave ${org?.name ?? 'it'}.` : access.members === 'none' ? 'They can’t open it any more.' : `They keep what everyone in ${org?.name ?? 'it'} gets: ${membersWords.name}.`,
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
        {access.invited?.map((invited) => (
          <Invited key={invited.id} invited={invited} fresh={invited.for.login.toLowerCase() === sent?.toLowerCase()} onLevel={(level) => setInviteLevel(invited, level)} onCancel={() => cancel(invited)} />
        ))}
      </ul>

      {!full && <p className="text-[12.5px] text-muted-foreground">Only people with Full access change who can see it.</p>}
      {/* Whose commits wait here (since 0.13.0), so a level reads as what it means in this notebook. */}
      {card.review && (
        <p className="rounded-xl bg-secondary px-3 py-2.5 text-[13px] leading-snug text-muted-foreground">
          <strong className="font-semibold text-foreground">{card.review === 'ais' ? 'AIs’ commits need review here.' : 'Commits need review here.'}</strong> They wait for someone with Can review or Full access.
        </p>
      )}
      {error && (
        <p className="text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <Footer card={card} full={full} onSettings={onSettings} />
    </div>
  );
}

/** Someone invited as a Guest who hasn't joined yet (since 0.10.2): their level once they do, when the invite ends, its link to send, and Cancel. */
function Invited({ invited, fresh, onLevel, onCancel }: { invited: AccessInvite; fresh: boolean; onLevel(level: Level): void; onCancel(): void }) {
  const name = invited.for.name && invited.for.name !== invited.for.login ? invited.for.name : undefined;
  return (
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-1 py-1.5', fresh && 'bg-brand-soft/60')}>
      <Face name={name ?? invited.for.login} login={invited.for.login} size={32} className="ring-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{name ? `${name} (@${invited.for.login})` : `@${invited.for.login}`}</span>
        <span className="block truncate text-[12.5px] text-muted-foreground">
          Guest, invited · ends {dayOf(invited.ends)} · from {invited.by.name}
        </span>
      </span>
      <ChoiceMenu label={`@${invited.for.login}’s level once they join`} value={LEVEL_WORDS[invited.level].name} items={GUEST_LEVEL_CHOICES.map((choice) => ({ label: choice.name, hint: choice.text, onSelect: () => onLevel(choice.level) }))} />
      <span className="flex w-full justify-end gap-2 pl-11 max-sm:pl-0">
        <CopyButton text={invited.link} label="Copy link" name={`Copy @${invited.for.login}’s invite link`} size="sm" />
        <Button size="sm" aria-label={`Cancel @${invited.for.login}’s invite`} onClick={onCancel}>
          Cancel
        </Button>
      </span>
    </li>
  );
}

/** What the box would add: someone in the organization, or a GitHub username outside it to invite as a Guest. */
type Choice = { kind: 'person'; person: OrgPerson } | { kind: 'guest'; login: string };

/**
 * Share's one box (since 0.10.2, chosen from previews on 2026-12-16): typing matches the people of
 * the organization who can be added, and a GitHub username nobody here has becomes 'Invite @… as a
 * Guest', for someone who may share with Guests. A combobox with its list, by the WAI-ARIA pattern:
 * the arrows move through the list, Enter picks, Escape closes the list (not the dialog).
 */
function AddBox({
  org,
  people,
  access,
  guests,
  busy,
  onAdd,
  onInvite,
}: {
  org: string;
  people: OrgPerson[];
  access: NotebookAccess;
  guests: boolean;
  busy: boolean;
  onAdd(person: OrgPerson, level: Level): void;
  onInvite(login: string, level: Level): void;
}) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState<Choice>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [level, setLevel] = useState<Level>('edit');
  const found = matching(people, typed).slice(0, 8);
  const username = guests ? guestUsername(typed, people, access) : undefined;
  const options: Choice[] = [...found.map((person) => ({ kind: 'person' as const, person })), ...(username ? [{ kind: 'guest' as const, login: username }] : [])];
  const shown = open && !chosen && options.length > 0;
  const guestPick = chosen?.kind === 'guest' || (chosen?.kind === 'person' && chosen.person.role === 'guest');
  const choices = guestPick ? GUEST_LEVEL_CHOICES : LEVEL_CHOICES;
  const kept = guestPick ? (lower(level, GUEST_MOST) ?? 'view') : level;

  if (!people.length && !guests) {
    return <p className="rounded-xl bg-secondary px-3 py-2.5 text-[13px] text-muted-foreground">Everyone in {org} is listed here. To add someone new, invite them to {org} first, in People.</p>;
  }
  const pick = (option: Choice) => {
    setChosen(option);
    setTyped(option.kind === 'person' ? option.person.name : `@${option.login}`);
    setOpen(false);
  };
  const submit = () => {
    if (!chosen || busy) return;
    if (chosen.kind === 'person') onAdd(chosen.person, kept);
    else onInvite(chosen.login, kept);
    setChosen(undefined);
    setTyped('');
  };
  const optionId = (index: number) => `${id}-option-${index}`;
  const placeholder = guests ? `Add from ${org}, or a GitHub username…` : `Add someone from ${org}…`;

  return (
    <div className="flex items-start gap-2 max-sm:flex-wrap">
      <div className="relative min-w-0 flex-1 max-sm:basis-full">
        <input
          role="combobox"
          aria-label={placeholder}
          aria-expanded={shown}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={shown ? optionId(active) : undefined}
          data-owns-escape={shown ? '' : undefined}
          value={typed}
          placeholder={placeholder}
          spellCheck={false}
          autoCapitalize="none"
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(event) => {
            setTyped(event.target.value);
            setChosen(undefined);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setOpen(true);
              if (options.length) setActive((now) => (now + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              if (shown) pick(options[Math.min(active, options.length - 1)]!);
              else submit();
            } else if (event.key === 'Escape' && shown) {
              setOpen(false);
            }
          }}
          className="h-10 w-full rounded-xl border border-field bg-background px-3 text-[14px] outline-none placeholder:text-muted-foreground focus:border-brand focus:ring-[3px] focus:ring-brand/15 touch:h-11 touch:text-[16px]"
        />
        {shown && (
          <ul id={`${id}-list`} role="listbox" aria-label={`People in ${org}, or a GitHub username`} className="absolute inset-x-0 top-[calc(100%+6px)] z-10 max-h-64 overflow-y-auto rounded-xl border border-border bg-background p-1 shadow-pop">
            {options.map((option, index) => (
              <li
                key={option.kind === 'person' ? option.person.id : `@${option.login}`}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                // Kept from taking focus from the box, so the list stays open while it is pressed.
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(option)}
                className={cn('flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] touch:min-h-11', index === active && 'bg-muted')}
              >
                {option.kind === 'person' ? (
                  <>
                    <Face name={option.person.name} login={option.person.login} size={24} className="ring-0" />
                    <span className="min-w-0 flex-1 truncate font-medium">{option.person.name}</span>
                    <span className="shrink-0 text-[12px] text-muted-foreground">
                      {ROLE_WORDS[option.person.role]} of {org}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-soft text-brand" aria-hidden="true">
                      <Mail className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      Invite <strong className="font-semibold">@{option.login}</strong> as a Guest
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ChoiceMenu label="Their level" value={LEVEL_WORDS[kept].name} items={choices.map((choice) => ({ label: choice.name, hint: choice.text, onSelect: () => setLevel(choice.level) }))} />
      <Button variant="primary" disabled={!chosen || busy} onClick={submit}>
        {busy ? 'Inviting…' : chosen?.kind === 'guest' ? 'Invite' : 'Add'}
      </Button>
    </div>
  );
}

/** A notebook of your own: yours alone, with the way to work on it with others. */
function OnlyYou({ card }: { card: NotebookCard }) {
  const orgs = useShelf((state) => state.orgs);
  const me = useShelf((state) => state.me);
  const movable = spacesToMakeIn(orgs, me).length > 1;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3 rounded-xl bg-secondary p-3.5">
        <Lock className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
        <p className="text-[13.5px] leading-relaxed">
          <strong className="font-semibold">Only you can see this notebook</strong>, and your own AIs. To work on it with others, move it into an organization; its people then see it as you choose.
          {me?.owner === false && ` ${whereKept(me.ownerName)}`}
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
