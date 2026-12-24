/**
 * Who else is in the notebook (since 0.12.0, step T5a): people's faces in the tab bar and on the
 * tree's sections, each in their colour, then the AIs at work, in orange (since 0.12.1, step T5b;
 * before, a pill of their own), and following one of them. Tapping a face says where they are and
 * offers Follow: your view then goes where they go, keeping their cursor in sight, under a bar in
 * their colour (Karan's choice), until you press Stop. Scroll them out of sight, click or write in the
 * page, or go to another section, and following waits: the bar says where they are, and Back takes
 * you there (since 0.12.2, Karan's choice; before, any move of yours ended it). For screen readers, who
 * comes, goes and starts on the section you are in is read out, and what an AI wrote there.
 */
import { type NotebookHere, PEOPLE_COLOURS, type Person, formatAgo, personColour, personKey } from '@inklog/core';
import { Eye, Locate, LocateFixed, X } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { AI_WROTE_EVENT, type AiWrote } from '../editor/ai-writing';
import { type AiFace, FOLLOW_BACK_MS, type HereFace, aiFacesOf, aiWords, facesOf, followWords, followedNow, isMine, keepFollowing, stillComingIn, takeUpFollowing, useAis, useHere, whereWords } from '../here';
import { cn } from '../lib/cn';
import { href, navigate, useRoute } from '../router';
import { useApp } from '../store';
import { AgentMark, Face } from '../ui/Marks';
import { type MenuItem, MenuButton } from '../ui/Menu';

/** The most faces the tab bar shows before "+N": of people, and of AIs. */
const SHOWN = 4;
const AIS_SHOWN = 3;

/** A person's face with a ring of their colour, faded while their page is behind other windows. */
export function PersonFace({ face, size = 26, className }: { face: Pick<HereFace, 'person' | 'colour' | 'page'>; size?: number; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 rounded-full transition-opacity', !face.page.active && 'opacity-50', className)}>
      <Face name={face.person.name} login={face.person.login} size={size} ring={face.colour} />
    </span>
  );
}

/** Someone here as the tab bar shows them, a person or an AI: whom Follow follows, where they are, and their face. */
interface Shown {
  key: string;
  name: string;
  /** Every page or chat of theirs here, and the one that Follow follows. */
  ids: string[];
  id: string;
  section?: string;
  /** Where they are, in words. */
  where: string;
  face: ReactNode;
  header: ReactNode;
  ai: boolean;
}

/** The faces of the people here, then of the AIs at work, in the tab bar; each opens what they do and Follow. */
export function PeopleHere() {
  const entries = useHere((state) => state.entries);
  const ais = useAis();
  const following = useHere((state) => state.following);
  const paused = useHere((state) => state.paused);
  const me = useApp((state) => state.info?.person);
  const sections = useApp((state) => state.info?.sections);
  const notebook = useApp((state) => state.notebook);
  if (!notebook) return null;
  const title = (id: string) => sections?.find((section) => section.id === id)?.title;
  const people = facesOf(entries, me).map((face): Shown => ({
    key: face.key,
    name: face.person.name,
    ids: face.pages.map((page) => page.id),
    id: face.page.id,
    section: face.page.section,
    where: whereWords(face.page, title),
    face: <PersonFace face={face} size={26} />,
    header: <FaceHeader face={face} title={title} />,
    ai: false,
  }));
  const agents = aiFacesOf(ais).map((face): Shown => ({
    key: `ai ${face.key}`,
    name: face.name,
    ids: face.chats.map((chat) => chat.id),
    id: face.chat.id,
    section: face.chat.section,
    where: aiWords(face.chat, title),
    face: <AiFaceMark face={face} size={26} />,
    header: <AiHeader face={face} title={title} />,
    ai: true,
  }));
  const everyone = [...people, ...agents];
  if (!everyone.length) return null;
  const fits = (list: Shown[], most: number) => list.slice(0, list.length > most ? most - 1 : most);
  const shown = [...fits(people, SHOWN), ...fits(agents, AIS_SHOWN)];
  const more = everyone.filter((each) => !shown.includes(each));
  const followed = (each: Shown) => following !== undefined && each.ids.includes(following);
  const turn = (each: Shown) => (followed(each) ? useHere.getState().follow(undefined, `You stopped following ${each.name}.`) : useHere.getState().follow(each.id));
  // While you look around yourself, the one you follow offers the way back first (since 0.12.2).
  const back = (each: Shown): MenuItem => ({ label: `Back to ${each.name}`, hint: 'Your view goes there again', icon: <LocateFixed />, onSelect: () => useHere.getState().goBack() });
  const itemsFor = (each: Shown): (MenuItem | 'divider')[] => [
    ...(followed(each) && paused ? [back(each)] : []),
    followed(each) ? { label: 'Stop following', icon: <X />, onSelect: () => turn(each) } : { label: 'Follow', hint: each.ai ? 'Your view goes where it works' : 'Your view goes where they go', icon: <LocateFixed />, onSelect: () => turn(each) },
    ...(each.section ? [{ label: `Go to ${title(each.section) ?? 'their section'}`, onSelect: () => navigate({ page: 'section', id: notebook, section: each.section! }) }] : []),
  ];
  const listed = (list: Shown[]): MenuItem[] =>
    list.map((each) => (followed(each) && paused ? { ...back(each), hint: each.where, icon: undefined } : { label: `${followed(each) ? 'Stop following' : 'Follow'} ${each.name}`, hint: each.where, onSelect: () => turn(each) }));
  const label = `${[people.length && (people.length === 1 ? '1 other person' : `${people.length} other people`), agents.length && (agents.length === 1 ? '1 AI' : `${agents.length} AIs`)].filter(Boolean).join(' and ')} here`;
  return (
    <>
      {/* A phone: one face and, where there is room, how many more, which lists everyone, each to follow. */}
      <MenuButton label={label} align="end" className="flex h-10 shrink-0 items-center gap-1 rounded-full px-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden" items={listed(everyone)}>
        {everyone[0]!.face}
        {everyone.length > 1 && <span className="text-[12px] font-semibold text-muted-foreground max-[379px]:hidden">+{everyone.length - 1}</span>}
      </MenuButton>
      <span className="flex items-center max-md:hidden" role="group" aria-label={label}>
        {shown.map((each, index) => (
          <MenuButton
            key={each.key}
            label={`${each.name}: ${each.where}`}
            title={each.name}
            align="end"
            className={cn('grid size-9 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring', index > 0 && '-ml-2.5')}
            header={each.header}
            items={itemsFor(each)}
          >
            {each.face}
          </MenuButton>
        ))}
        {more.length > 0 && (
          <MenuButton
            label={`${more.length} more here`}
            align="end"
            className="-ml-2 grid h-7 min-w-7 place-items-center rounded-full border border-border bg-background px-1.5 text-[12px] font-semibold text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            items={listed(more)}
          >
            +{more.length}
          </MenuButton>
        )}
      </span>
    </>
  );
}

/** An AI's face, orange with its mark, which pulses while it reads (`reading`), and faded once it has been quiet for a minute (since 0.12.1). */
function AiFaceMark({ face, size, reading = false, className }: { face: Pick<AiFace, 'name' | 'chat'>; size: number; reading?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 rounded-full transition-opacity', face.chat.faded && 'opacity-50', reading && 'animate-reading motion-reduce:animate-none', className)}>
      <Face name={face.name} agent size={size} />
    </span>
  );
}

function AiHeader({ face, title }: { face: AiFace; title: (id: string) => string | undefined }) {
  return (
    <>
      <strong className="flex items-center gap-2 font-semibold">
        <AgentMark label="An AI" className="text-[12px]" />
        {face.name}
      </strong>
      <span className="text-[12.5px] text-[#6c6980]">
        {aiWords(face.chat, title)} · <Since quiet={face.chat.quiet} />
      </span>
    </>
  );
}

/** How long ago an AI last called, counting on while it shows: "just now", "20 s ago", "2m ago". */
function Since({ quiet }: { quiet: number }) {
  const at = useMemo(() => Date.now() - quiet, [quiet]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.round((now - at) / 1000);
  return <>{seconds < 5 ? 'just now' : seconds < 60 ? `${seconds} s ago` : formatAgo(at, now)}</>;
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

/** The small faces on a section's row in the tree: who has it open, then the AIs reading it or writing in it. */
export function SectionFaces({ section }: { section: string }) {
  const entries = useHere((state) => state.entries);
  const me = useApp((state) => state.info?.person);
  const faces = facesOf(
    entries.filter((entry) => entry.section === section),
    me,
  );
  const ais = aiFacesOf(useAis().filter((ai) => ai.sections.includes(section)));
  if (!faces.length && !ais.length) return null;
  const doing = ({ chat }: AiFace) => (chat.doing === 'writing' ? (chat.busy ? 'is writing here' : 'wrote here') : chat.busy ? 'is reading it' : 'read it');
  const words = [...(faces.length ? [`${faces.map((face) => face.person.name).join(', ')} ${faces.length === 1 ? 'has' : 'have'} it open`] : []), ...ais.map((face) => `${face.name} ${doing(face)}`)].join(' · ');
  return (
    <span className="flex shrink-0 items-center" title={words}>
      {faces.slice(0, 2).map((face, index) => (
        <PersonFace key={face.key} face={face} size={16} className={cn(index > 0 && '-ml-1')} />
      ))}
      {faces.length > 2 && <span className="ml-1 text-[11px] font-semibold opacity-75">+{faces.length - 2}</span>}
      {ais.slice(0, 2).map((face, index) => (
        <AiFaceMark key={face.key} face={face} size={16} reading={face.chat.doing === 'reading' && face.chat.busy} className={cn((index > 0 || faces.length > 0) && '-ml-1')} />
      ))}
      {ais.length > 2 && <span className="ml-1 text-[11px] font-semibold opacity-75">+{ais.length - 2}</span>}
      <span className="sr-only">{words}</span>
    </span>
  );
}

/**
 * The bar under the tabs while you follow someone, in their colour, with Stop; paler while you look
 * around yourself, with where they are and Back (since 0.12.2); and a moment after, what ended it.
 */
export function FollowBar() {
  const entries = useHere((state) => state.entries);
  const ais = useAis();
  const following = useHere((state) => state.following);
  const paused = useHere((state) => state.paused);
  const last = useHere((state) => state.last);
  const note = useHere((state) => state.note);
  const sections = useApp((state) => state.info?.sections);
  const found = followedNow(following, entries, ais);
  // While the page you follow loads again or reconnects, or this one just did, the bar stays, as it last was.
  const whose = found ?? (last?.id === following ? last : undefined);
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
  const title = (id: string) => sections?.find((section) => section.id === id)?.title;
  const where = found?.entry ? whereWords(found.entry, title) : found?.ai ? aiWords(found.ai, title) : undefined;
  const words = followWords(whose.name, where, paused);
  const Mark = paused ? Locate : LocateFixed;
  return (
    <div
      className={cn('flex h-9 shrink-0 items-center gap-2 px-5 text-[13px] font-medium transition-colors max-md:px-3 touch:h-11', paused ? 'text-foreground' : 'text-white')}
      style={{ background: paused ? `color-mix(in srgb, ${whose.colour} 12%, var(--background))` : whose.colour }}
    >
      <Mark className="size-3.5 shrink-0" style={paused ? { color: whose.colour } : undefined} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate" role="status" title={words}>
        {paused && <span className="max-md:sr-only">Looking around · </span>}
        {words}
      </span>
      {paused && (
        <button
          type="button"
          className={cn(BAR_BUTTON, 'max-w-[45%] truncate text-white hover:brightness-110 focus-visible:ring-ring')}
          style={{ background: whose.colour }}
          onClick={() => useHere.getState().goBack()}
        >
          Back<span className="max-md:sr-only"> to {whose.name}</span>
        </button>
      )}
      <button
        type="button"
        className={cn(BAR_BUTTON, paused ? 'bg-foreground/[0.07] hover:bg-foreground/[0.12] focus-visible:ring-ring' : 'bg-white/15 hover:bg-white/25 focus-visible:ring-white')}
        onClick={() => useHere.getState().follow(undefined, `You stopped following ${whose.name}.`)}
      >
        Stop
      </button>
    </div>
  );
}

const BAR_BUTTON = 'h-7 shrink-0 rounded-lg px-3 text-[12.5px] font-semibold outline-none transition-[background-color,filter] focus-visible:ring-2 touch:h-9';

/**
 * Goes where the person or AI you follow goes: their section as they open it, or as the AI works in
 * it, the notebook's overview when a person leaves sections, and stops, saying so, when they leave the
 * notebook. When you go somewhere else yourself, such as to another tab, it waits there until you go
 * back to them (since 0.12.2; before, it stopped). Whom you follow is kept for this window, so it goes
 * on after this page loads again (since 0.12.1).
 */
export function FollowingHere({ notebook }: { notebook: string }) {
  const entries = useHere((state) => state.entries);
  const ais = useAis();
  const following = useHere((state) => state.following);
  const paused = useHere((state) => state.paused);
  const route = useRoute();
  /** Where following them took you last, so that move isn't taken for one of your own. */
  const took = useRef<string>(undefined);
  const placeOf = (section: string | undefined) => (section ? href({ page: 'section', id: notebook, section }) : href({ page: 'notebook', id: notebook, folder: '' }));
  const whose = followedNow(following, entries, ais);
  // An AI whose calls named no section yet is nowhere to go to.
  const place = whose && !(whose.ai && whose.section === undefined) ? placeOf(whose.section) : undefined;

  useEffect(() => {
    takeUpFollowing(notebook);
    // Leaving the notebook ends it; a page that loads again never gets here.
    return () => keepFollowing(notebook, undefined);
  }, [notebook]);

  useEffect(() => {
    if (!whose) return;
    const last = { id: whose.id, name: whose.name, colour: whose.colour, ...(whose.ai ? { ai: true as const } : {}) };
    useHere.setState({ last });
    keepFollowing(notebook, last, paused);
  }, [whose?.id, whose?.name, whose?.colour, paused]);

  useEffect(() => {
    // As it stands now: what was just taken up isn't in this drawing of the page yet.
    if (!useHere.getState().following) keepFollowing(notebook, undefined);
    if (!following || whose) return;
    // Who is here comes again whole after a reconnection: only someone seen and then gone has left,
    // and only if their page doesn't come back soon, as it does when it loads again. An AI has no page
    // to come back: it is gone once it has been quiet for 5 minutes.
    const gone = useHere.getState().last;
    const seen = gone?.id === following ? gone : undefined;
    const timer = setTimeout(
      () => useHere.getState().follow(undefined, seen && (seen.ai ? `${seen.name} has been quiet for 5 minutes, so you stopped following it.` : `${seen.name} left the notebook, so you stopped following them.`)),
      seen?.ai ? 0 : FOLLOW_BACK_MS,
    );
    return () => clearTimeout(timer);
  }, [following, whose === undefined]);

  useEffect(() => {
    if (paused || place === undefined || place === href(route)) return;
    const go = () => {
      took.current = place;
      navigate(place);
    };
    // An AI's words still coming in here come in first; then your view goes along (since 0.12.2).
    const wait = stillComingIn(following);
    if (!wait) return go();
    const timer = setTimeout(go, wait);
    return () => clearTimeout(timer);
  }, [following, place, paused]);

  useEffect(() => {
    const here = href(route);
    if (following && place !== here && took.current !== here) useHere.getState().lookAround();
  }, [route]);
  return null;
}

/** Reads out who comes and goes, who opens the section you are in, and what an AI wrote there, for screen readers. */
export function HereAloud() {
  const entries = useHere((state) => state.entries);
  const me = useApp((state) => state.info?.person);
  const sections = useApp((state) => state.info?.sections);
  const route = useRoute();
  const before = useRef<Map<string, string | undefined>>(undefined);
  const [said, setSaid] = useState('');
  // An AI's edit in the section you have open, once it is on the page (editor/ai-writing.ts).
  useEffect(() => {
    const wrote = (event: Event) => {
      const { name, blocks } = (event as CustomEvent<AiWrote>).detail;
      setSaid(`${name} made ${blocks === 1 ? 'a change' : `${blocks} changes`} here.`);
    };
    window.addEventListener(AI_WROTE_EVENT, wrote);
    return () => window.removeEventListener(AI_WROTE_EVENT, wrote);
  }, []);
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
