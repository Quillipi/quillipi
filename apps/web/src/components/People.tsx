/**
 * Who else has the notebook open (since 0.12.0, step T5a): their faces in the tab bar and on the
 * tree's sections, each in their colour, and following one of them. Tapping a face says where they
 * are and offers Follow: your view then goes where they go, keeping their cursor in sight, under a
 * bar in their colour (Karan's choice), until you scroll, click or type yourself, or press Stop.
 * For screen readers, who comes, goes and starts on the section you are in is read out.
 */
import { type HereEntry, type NotebookHere, PEOPLE_COLOURS, type Person, personColour, personKey } from '@inklog/core';
import { Eye, LocateFixed, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FOLLOW_BACK_MS, type HereFace, colourOf, facesOf, isMine, useHere, whereWords } from '../here';
import { cn } from '../lib/cn';
import { href, navigate, useRoute } from '../router';
import { useApp } from '../store';
import { Face } from '../ui/Marks';
import { type MenuItem, MenuButton } from '../ui/Menu';

/** The most faces the tab bar shows before "+N". */
const SHOWN = 4;

/** A person's face with a ring of their colour, faded while their page is behind other windows. */
export function PersonFace({ face, size = 26, className }: { face: Pick<HereFace, 'person' | 'colour' | 'page'>; size?: number; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 rounded-full transition-opacity', !face.page.active && 'opacity-50', className)}>
      <Face name={face.person.name} login={face.person.login} size={size} ring={face.colour} />
    </span>
  );
}

/** The faces of the people here, in the tab bar; each opens what they do and Follow. */
export function PeopleHere() {
  const entries = useHere((state) => state.entries);
  const following = useHere((state) => state.following);
  const me = useApp((state) => state.info?.person);
  const sections = useApp((state) => state.info?.sections);
  const notebook = useApp((state) => state.notebook);
  const faces = facesOf(entries, me);
  if (!faces.length || !notebook) return null;
  const title = (id: string) => sections?.find((section) => section.id === id)?.title;
  const shown = faces.slice(0, faces.length > SHOWN ? SHOWN - 1 : SHOWN);
  const more = faces.slice(shown.length);
  const followed = (face: HereFace) => face.pages.some((page) => page.id === following);
  const stop = (face: HereFace) => useHere.getState().follow(undefined, `You stopped following ${face.person.name}.`);
  const itemsFor = (face: HereFace): (MenuItem | 'divider')[] => {
    const section = face.page.section;
    return [
      followed(face) ? { label: 'Stop following', icon: <X />, onSelect: () => stop(face) } : { label: 'Follow', hint: 'Your view goes where they go', icon: <LocateFixed />, onSelect: () => follow(face) },
      ...(section ? [{ label: `Go to ${title(section) ?? 'their section'}`, onSelect: () => navigate({ page: 'section', id: notebook, section }) }] : []),
    ];
  };
  const everyone = (list: HereFace[]): MenuItem[] =>
    list.map((face) => ({ label: `${followed(face) ? 'Stop following' : 'Follow'} ${face.person.name}`, hint: whereWords(face.page, title), onSelect: () => (followed(face) ? stop(face) : follow(face)) }));
  const label = `${faces.length === 1 ? '1 other person' : `${faces.length} other people`} here`;
  return (
    <>
      {/* A phone: one face and how many more, which lists everyone, each to follow. */}
      <MenuButton label={label} align="end" className="flex h-10 shrink-0 items-center gap-1 rounded-full pr-1.5 pl-1 outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden" items={everyone(faces)}>
        <PersonFace face={faces[0]!} size={26} />
        {faces.length > 1 && <span className="text-[12px] font-semibold text-muted-foreground">+{faces.length - 1}</span>}
      </MenuButton>
      <span className="flex items-center max-md:hidden" role="group" aria-label={label}>
        {shown.map((face, index) => (
          <MenuButton
            key={face.key}
            label={`${face.person.name}: ${whereWords(face.page, title)}`}
            title={face.person.name}
            align="end"
            className={cn('grid size-9 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring', index > 0 && '-ml-2.5')}
            header={<FaceHeader face={face} title={title} />}
            items={itemsFor(face)}
          >
            <PersonFace face={face} size={26} />
          </MenuButton>
        ))}
        {more.length > 0 && (
          <MenuButton
            label={`${more.length} more here`}
            align="end"
            className="-ml-2 grid h-7 min-w-7 place-items-center rounded-full border border-border bg-background px-1.5 text-[12px] font-semibold text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            items={everyone(more)}
          >
            +{more.length}
          </MenuButton>
        )}
      </span>
    </>
  );
}

function FaceHeader({ face, title }: { face: HereFace; title: (id: string) => string | undefined }) {
  return (
    <>
      <strong className="flex items-center gap-2 font-semibold">
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: face.colour }} aria-hidden="true" />
        {face.person.name}
      </strong>
      <span className="text-[12.5px] text-[#6c6980]">{whereWords(face.page, title)}</span>
      {face.page.viewer && (
        <span className="flex items-center gap-1 text-[12.5px] text-[#6c6980]">
          <Eye className="size-3.5" aria-hidden="true" /> Can only view
        </span>
      )}
    </>
  );
}

/** Starts following someone: to their section now (FollowingHere takes you), and wherever they go next. */
function follow(face: HereFace): void {
  useHere.getState().follow(face.page.id, undefined);
}

/** The small faces on a section's row in the tree: who has it open. */
export function SectionFaces({ section }: { section: string }) {
  const entries = useHere((state) => state.entries);
  const me = useApp((state) => state.info?.person);
  const faces = facesOf(
    entries.filter((entry) => entry.section === section),
    me,
  );
  if (!faces.length) return null;
  return (
    <span className="flex shrink-0 items-center" title={`${faces.map((face) => face.person.name).join(', ')} ${faces.length === 1 ? 'has' : 'have'} it open`}>
      {faces.slice(0, 2).map((face, index) => (
        <PersonFace key={face.key} face={face} size={16} className={cn(index > 0 && '-ml-1')} />
      ))}
      {faces.length > 2 && <span className="ml-1 text-[11px] font-semibold opacity-75">+{faces.length - 2}</span>}
      <span className="sr-only">{faces.map((face) => face.person.name).join(', ')} here</span>
    </span>
  );
}

/** The bar under the tabs while you follow someone, in their colour, with Stop; and a moment after, what ended it. */
export function FollowBar() {
  const entries = useHere((state) => state.entries);
  const following = useHere((state) => state.following);
  const note = useHere((state) => state.note);
  const sections = useApp((state) => state.info?.sections);
  const found = entries.find((entry) => entry.id === following);
  // While the page you follow loads again or reconnects, the bar stays, as it last was.
  const seen = useRef<HereEntry>(undefined);
  if (found) seen.current = found;
  else if (seen.current?.id !== following) seen.current = undefined;
  const whose = found ?? seen.current;
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => useHere.setState({ note: undefined }), 4000);
    return () => clearTimeout(timer);
  }, [note]);
  if (!whose || !following) {
    if (!note) return null;
    return (
      <div className="flex h-9 shrink-0 items-center border-b border-border bg-surface px-5 text-[13px] text-muted-foreground max-md:px-3" role="status">
        {note}
      </div>
    );
  }
  const colour = colourOf(whose);
  const title = (id: string) => sections?.find((section) => section.id === id)?.title;
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 px-5 text-[13px] font-medium text-white max-md:px-3" style={{ background: colour }} role="status">
      <LocateFixed className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">
        Following {whose.person.name} · {found ? whereWords(whose, title).replace(/^In /, 'in ') : 'reconnecting'}
      </span>
      <button
        type="button"
        className="h-7 shrink-0 rounded-lg bg-white/15 px-3 text-[12.5px] font-semibold outline-none transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white touch:h-9"
        onClick={() => useHere.getState().follow(undefined, `You stopped following ${whose.person.name}.`)}
      >
        Stop
      </button>
    </div>
  );
}

/**
 * Goes where the person you follow goes: their section as they open it, the notebook's overview
 * when they leave sections, and stops, saying so, when they leave the notebook, or when you go
 * somewhere else yourself, such as to another tab.
 */
export function FollowingHere({ notebook }: { notebook: string }) {
  const entries = useHere((state) => state.entries);
  const following = useHere((state) => state.following);
  const route = useRoute();
  const last = useRef<{ id: string; name: string }>(undefined);
  /** Where following them took you last, so that move isn't taken for one of your own. */
  const took = useRef<string>(undefined);
  const placeOf = (section: string | undefined) => (section ? href({ page: 'section', id: notebook, section }) : href({ page: 'notebook', id: notebook, folder: '' }));

  useEffect(() => {
    if (!following) {
      last.current = undefined;
      return;
    }
    const whose = entries.find((entry) => entry.id === following);
    if (!whose) {
      // Who is here comes again whole after a reconnection: only someone seen and then gone has left,
      // and only if their page doesn't come back soon, as it does when it loads again.
      const seen = last.current;
      if (seen?.id !== following) return;
      const timer = setTimeout(() => {
        const now = useHere.getState();
        if (now.following === following && !now.entries.some((entry) => entry.id === following)) now.follow(undefined, `${seen.name} left the notebook, so you stopped following them.`);
      }, FOLLOW_BACK_MS);
      return () => clearTimeout(timer);
    }
    last.current = { id: following, name: whose.person.name };
    const there = placeOf(whose.section);
    if (there !== href(route)) {
      took.current = there;
      navigate(there);
    }
  }, [entries, following]);

  useEffect(() => {
    if (!following) return;
    const here = href(route);
    if (took.current === here) return;
    const whose = entries.find((entry) => entry.id === following);
    if (whose && placeOf(whose.section) !== here) useHere.getState().follow(undefined, `You stopped following ${whose.person.name}.`);
  }, [route]);
  return null;
}

/** Reads out who comes and goes, and who opens the section you are in, for screen readers. */
export function HereAloud() {
  const entries = useHere((state) => state.entries);
  const me = useApp((state) => state.info?.person);
  const sections = useApp((state) => state.info?.sections);
  const route = useRoute();
  const before = useRef<Map<string, string | undefined>>(undefined);
  const [said, setSaid] = useState('');
  useEffect(() => {
    const faces = facesOf(entries, me);
    const now = new Map(faces.map((face) => [face.person.name, face.page.section]));
    const was = before.current;
    before.current = now;
    if (!was) return;
    const mine = route.page === 'section' ? route.section : undefined;
    const title = (id: string | undefined) => (id ? sections?.find((section) => section.id === id)?.title : undefined);
    const lines: string[] = [];
    for (const [name, section] of now) {
      if (!was.has(name)) lines.push(`${name} opened the notebook.`);
      else if (section !== was.get(name) && section && section === mine) lines.push(`${name} is in ${title(section) ?? 'this section'} with you.`);
    }
    for (const name of was.keys()) if (!now.has(name)) lines.push(`${name} left the notebook.`);
    if (lines.length) setSaid(lines.join(' '));
  }, [entries]);
  return (
    <p className="sr-only" aria-live="polite">
      {said}
    </p>
  );
}

/**
 * The faces of the people who have a notebook open, on its tile on Home (since 0.12.0), as its room
 * last told the library, until that word runs out; you are left out. `fallback` when nobody else is there.
 */
export function HereOnCard({ here, me, size = 24, fallback = null }: { here: NotebookHere | undefined; me: Pick<Person, 'id' | 'name'> | undefined; size?: number; fallback?: React.ReactNode }) {
  const [, setTick] = useState(0);
  const until = here?.until ?? 0;
  useEffect(() => {
    const left = until - Date.now();
    if (left <= 0) return;
    const timer = setTimeout(() => setTick((tick) => tick + 1), Math.min(left + 50, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [until]);
  const people = until > Date.now() ? (here?.people ?? []).filter((person) => !isMine(person, me)) : [];
  if (!people.length) return fallback;
  const names = people.map((person) => person.name);
  return (
    <span className="flex items-center" title={`${names.join(', ')} ${people.length === 1 ? 'has' : 'have'} it open now`}>
      {people.slice(0, 3).map((person, index) => (
        <span key={personKey(person)} className={cn('inline-flex rounded-full', index > 0 && '-ml-2')}>
          <Face name={person.name} login={person.login} size={size} ring={PEOPLE_COLOURS[personColour(personKey(person))]} />
        </span>
      ))}
      {people.length > 3 && <span className="ml-1 text-[11.5px] font-semibold opacity-75">+{people.length - 3}</span>}
      <span className="sr-only">{names.join(', ')} here now</span>
    </span>
  );
}
