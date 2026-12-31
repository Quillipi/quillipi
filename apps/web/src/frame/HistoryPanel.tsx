/**
 * The History panel, on the right of every page in a notebook (step 3.4c). Top to bottom:
 *
 * - What was sent back to you, with its note, until you have seen to it; then the commits that wait for
 *   review (since 0.13.0): those you can answer first, each opening its page (pages/Review.tsx), and the
 *   others, yours with the way to take them back.
 * - Now: the uncommitted changes by who made them, then by section, each with its kind. A tick
 *   includes or leaves out someone's, a section's or a single change; pressing a change shows it
 *   in the text. An AI's row has a ··· menu to undo all of its changes, which first shows what
 *   goes back (since 0.7.3). Under them, the message and Commit, or Ask for review where the
 *   notebook's review rule has it wait.
 * - The history, newest first: every commit with its time, its message, who made it and its
 *   number. Its node's shape says who (a dot for you, a diamond for an AI) and its fill says
 *   whether GitHub has it yet. A commit opens in place: what it touched, and View this version,
 *   Compare with now, Undo this commit, Copy ID and View on GitHub; and who made and reviewed it.
 *
 * It is beside the page on a wide screen, a drawer from the right on a narrower one and a sheet
 * from the bottom on a phone. Ctrl+Enter anywhere opens it with the caret in the message.
 *
 * What it offers follows your level (since 0.10.0): someone who can only view reads it all; with
 * Can edit you commit your own work and work you wrote with others, undo your own AIs' changes and
 * answer their waiting commits, and undo a commit; with Can review, anyone's. Other people in the
 * notebook go by their names, after you and before the AIs.
 */
import {
  type Block,
  type CommitDetails,
  type CommitSummary,
  INSTRUCTIONS_CHANGE,
  LAYOUT_CHANGE,
  type Maker,
  type PendingChange,
  type RepoInfo,
  type SentBack,
  type UndoPlan,
  WORKING_MS,
  type WaitingCommit,
  can,
  firstLine,
  formatAgo,
  inlineToPlain,
} from '@inklog/core';
import { ArrowLeftRight, ArrowUpDown, BadgeCheck, Check, ChevronRight, ChevronsRight, Copy, CornerUpLeft, Ellipsis, Eye, FileText, ExternalLink, FolderTree, type LucideIcon, Minus, PenLine, Plus, Search, Settings2, Sparkles, Undo2, X } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Said } from '../aloud';
import { api, untilAnswered } from '../api';
import { saveOpenSections } from '../editor/sync';
import { chooseByKeys, tabStop } from '../lib/choose';
import { cn } from '../lib/cn';
import { copy } from '../lib/copy';
import { useMatches } from '../lib/media';
import { goBack, goTo, opener } from '../lib/way-back';
import { aiParts, aisIn, creditOf, isYou, listed, madeBy, othersThan, ownerOf } from '../makers';
import { plural } from '../news';
import { alsoBy, asks, cutsText, holdsText, sentBackLine, uncommittedIn, waitsLine, wouldWait } from '../review';
import { follow } from './Rail';
import { href, navigate, useRoute } from '../router';
import { openAtBlock } from '../show-block';
import { cardAt } from '../spaces';
import { useApp, useLevel, useReviewRule, useShelf, useWaitingForYou } from '../store';
import { folderName } from '../tree/model';
import { Button, ButtonLink } from '../ui/Button';
import { Ago, AgentMark, BackupLine, Face, Pill, Who } from '../ui/Marks';
import { MenuButton } from '../ui/Menu';
import { Drop } from '../ui/NotebookTile';
import { Tooltip } from '../ui/Tooltip';
import { undoneNote, undoWords } from '../undo';

type Filter = 'all' | 'mine' | 'ai' | 'section';

const KINDS: Record<PendingChange['change'], { label: string; icon: LucideIcon; colour: string }> = {
  added: { label: 'added', icon: Plus, colour: 'text-added' },
  modified: { label: 'edited', icon: PenLine, colour: 'text-edited' },
  moved: { label: 'moved', icon: ArrowUpDown, colour: 'text-moved' },
  removed: { label: 'removed', icon: Minus, colour: 'text-removed' },
};

/** How many commits the history shows before "Show older". */
const PAGE = 60;

/** Below this the panel lies over the page (Tailwind's `lg`). */
export const HISTORY_OVER = '(max-width: 1023.98px)';

export function HistoryPanel() {
  const open = useApp((state) => state.historyOpen);
  const info = useApp((state) => state.info);
  const close = () => useApp.getState().setHistoryOpen(false);
  const panel = useRef<HTMLElement>(null);
  // Over the page it takes the keyboard as it opens, Escape closes it, and what opened it has the keyboard again (since 0.14.0).
  const over = useMatches(HISTORY_OVER) && open;
  useEffect(() => {
    if (!over) return;
    const from = opener();
    if (!panel.current?.contains(document.activeElement)) goTo(panel.current);
    const keys = (event: KeyboardEvent) => event.key === 'Escape' && !event.defaultPrevented && panel.current?.contains(event.target as Node) && close();
    window.addEventListener('keydown', keys);
    return () => {
      window.removeEventListener('keydown', keys);
      goBack(from);
    };
  }, [over]);

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      // Ctrl+Enter: commit. The panel opens with the caret in the message.
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !(event.target as HTMLElement).closest('[data-commit-message]')) {
        event.preventDefault();
        useApp.getState().setHistoryOpen(true, true);
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);

  // Over the page (a narrow screen), the panel has done its job once you have gone somewhere.
  const route = useRoute();
  useEffect(() => {
    if (matchMedia(HISTORY_OVER).matches) useApp.getState().setHistoryOpen(false);
  }, [route]);

  if (!open || !info) return null;
  return (
    <>
      <div className="absolute inset-0 z-30 animate-fade bg-[#14111b]/40 lg:hidden" aria-hidden="true" onClick={close} />
      <aside
        ref={panel}
        tabIndex={-1}
        aria-label="History"
        className={cn(
          'z-40 flex w-[352px] shrink-0 flex-col border-l border-border bg-[#fbfafd] outline-none',
          'max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:max-w-[92vw] max-lg:shadow-pop',
          'max-md:inset-x-0 max-md:top-auto max-md:h-[min(80dvh,calc(100%-56px))] max-md:w-full max-md:max-w-none max-md:animate-sheet max-md:rounded-t-[22px] max-md:border-l-0',
        )}
      >
        <Panel info={info} onClose={close} />
      </aside>
    </>
  );
}

/** What you may do in the History panel, by your level: commit and answer your own (`writes`), and anyone's (`review`). */
interface Rights {
  writes: boolean;
  review: boolean;
}

function Panel({ info, onClose }: { info: RepoInfo; onClose(): void }) {
  const route = useRoute();
  const notebook = useApp((state) => state.notebook)!;
  const viewing = useApp((state) => state.viewing);
  const compareWith = useApp((state) => state.compareWith);
  const level = useLevel();
  const rights: Rights = { writes: can(level, 'write'), review: can(level, 'review') };
  // The repos are in the owner's organization for notebooks, named by each notebook's room, which
  // never changes: only the owner of this Quillipi opens them on GitHub (since 0.10.0).
  const me = useShelf((state) => state.me);
  const room = useShelf((state) => cardAt(state.cards, notebook)?.id) ?? notebook;
  const repo = me?.owner && me.github ? `https://github.com/${me.github}/${room}` : undefined;
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const finds = useRef<HTMLButtonElement>(null);
  const [message, setMessage] = useState('');
  const section = route.page === 'section' ? route.section : undefined;
  const shown = info.commits.find((commit) => commit.oid === (viewing ?? compareWith));

  useEffect(() => {
    if (filter === 'section' && !section) setFilter('all');
  }, [filter, section]);

  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-1 pr-2 pl-4">
        <h2 className="flex-1 text-[15px] font-semibold tracking-[-0.01em]">History</h2>
        <Tooltip label="Search the commit messages">
          <button ref={finds} type="button" aria-label="Search the commit messages" aria-pressed={searching} className={ICON_BUTTON} onClick={() => (setSearching(!searching), setQuery(''))}>
            <Search className="size-4" aria-hidden="true" />
          </button>
        </Tooltip>
        <Tooltip label="Hide History">
          <button type="button" aria-label="Hide History" className={ICON_BUTTON} onClick={onClose}>
            <ChevronsRight className="size-4 max-md:hidden" aria-hidden="true" />
            <X className="size-4 md:hidden" aria-hidden="true" />
          </button>
        </Tooltip>
      </header>

      {shown && (
        <div className="mx-3 mb-2 flex items-center gap-2 rounded-xl border border-brand-tint bg-brand-soft py-1.5 pr-1.5 pl-3 text-[12.5px]">
          <Eye className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            {viewing ? 'Showing' : 'Comparing with'} <strong className="font-semibold">#{shown.number}</strong>
          </span>
          <Button
            size="sm"
            variant="primary"
            className="h-7 rounded-lg px-2.5 text-[12px]"
            onClick={() => {
              useApp.getState().viewCommit(undefined);
              useApp.getState().compare(undefined);
            }}
          >
            Back to now
          </Button>
        </div>
      )}

      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-3 pb-4" data-history-scroll>
        {info.sentBack && info.sentBack.length > 0 && <CameBack list={info.sentBack} />}
        {info.waiting && info.waiting.length > 0 && <Waiting info={info} waiting={info.waiting} notebook={notebook} />}
        <Now info={info} notebook={notebook} message={message} setMessage={setMessage} rights={rights} />

        <div className="mt-5 mb-1 flex items-center gap-1">
          {searching ? (
            <label className="flex h-8 flex-1 items-center gap-2 rounded-lg border border-field bg-background px-2.5 text-muted-foreground focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand/15">
              <Search className="size-3.5 shrink-0" aria-hidden="true" />
              <input
                autoFocus
                type="search"
                value={query}
                placeholder="Search messages, or #12"
                aria-label="Search the commit messages"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return;
                  // This closes the search alone, and its button has the keyboard again.
                  event.preventDefault();
                  setSearching(false);
                  setQuery('');
                  finds.current?.focus();
                }}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint touch:text-[16px]"
              />
            </label>
          ) : (
            <div role="radiogroup" aria-label="Which commits" onKeyDown={chooseByKeys} className="flex min-w-0 flex-1 gap-0.5 rounded-[10px] bg-secondary p-0.5">
              {(
                [
                  ['all', 'All'],
                  ['mine', 'Mine'],
                  ['ai', 'AI'],
                  ...(section ? ([['section', 'This section']] as const) : []),
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={filter === value}
                  tabIndex={tabStop(filter === value)}
                  onClick={() => setFilter(value)}
                  className="h-7 min-w-0 flex-auto truncate rounded-lg px-2 text-[12.5px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-tile touch:h-11"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <Timeline
          info={info}
          notebook={notebook}
          filter={filter}
          query={query}
          section={section}
          repo={repo}
          rights={rights}
          onUndone={(commit) => !message.trim() && setMessage(`Undo #${commit.number}: ${commit.message}`)}
        />
      </div>

      <footer className="flex shrink-0 items-center gap-2 border-t border-border px-4 py-2.5">
        {info.backup ? <BackupLine backup={info.backup} className="min-w-0 flex-1" /> : <p className="min-w-0 flex-1 text-[12.5px] text-muted-foreground">History is real Git, in this notebook’s folder.</p>}
        {info.backup && repo && (
          <a className="flex shrink-0 items-center gap-1 rounded-sm text-[12.5px] font-medium text-brand outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:-my-3 touch:py-3" href={repo} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-3.5" aria-hidden="true" />
            GitHub
          </a>
        )}
      </footer>
    </>
  );
}

const ICON_BUTTON =
  'grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-brand-soft aria-pressed:text-brand touch:size-11';

/** A name for a pending change's group: its section, or what it stands for when it has none. */
function groupOf(change: PendingChange): string {
  return change.section || ` ${change.key}`;
}

function useTitles(info: RepoInfo) {
  return useMemo(() => {
    const sections = new Map(info.sections.map((section) => [section.id, section]));
    return {
      title: (group: string) => (group === ` ${INSTRUCTIONS_CHANGE.key}` ? 'AI instructions' : group === ` ${LAYOUT_CHANGE.key}` || group.trim() === '' ? 'Folders and order' : (sections.get(group)?.title ?? group)),
      folder: (group: string) => {
        const path = sections.get(group)?.folder ?? '';
        return path ? folderName(info.tree, path) : '';
      },
    };
  }, [info.sections, info.tree]);
}

/** The commits that wait for review (since 0.13.0): first those you can answer, then the rest, each oldest first. */
function Waiting({ info, waiting, notebook }: { info: RepoInfo; waiting: WaitingCommit[]; notebook: string }) {
  const mine = useWaitingForYou();
  const others = waiting.filter((commit) => !mine.includes(commit));
  const me = info.person.id;
  return (
    <div id="history-waiting">
      {mine.length > 0 && (
        <WaitingGroup title="Waiting for you" count={mine.length} strong>
          {mine.map((commit) => (
            <WaitingCard key={commit.id} waiting={commit} me={me} notebook={notebook} may />
          ))}
        </WaitingGroup>
      )}
      {others.length > 0 && (
        <WaitingGroup title="Waiting for review" count={others.length}>
          {others.map((commit) => (
            <WaitingCard key={commit.id} waiting={commit} me={me} notebook={notebook} may={false} />
          ))}
        </WaitingGroup>
      )}
    </div>
  );
}

function WaitingGroup({ title, count, strong = false, children }: { title: string; count: number; strong?: boolean; children: ReactNode }) {
  return (
    <section aria-label={title} className="mb-3">
      <h3 className={cn('mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-wider uppercase', strong ? 'text-agent' : 'text-muted-foreground')}>
        {title}
        <span className={cn('rounded-full px-1.5 text-[11px]', strong ? 'bg-agent-soft' : 'bg-secondary')}>{count}</span>
      </h3>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

/**
 * One waiting commit: who asks to commit what and where, what it cuts, and the way to its page, where it
 * is read and answered. Yours, when someone else answers it, can be taken back here, or asked again once
 * its paragraphs changed since.
 */
function WaitingCard({ waiting, me, notebook, may }: { waiting: WaitingCommit; me?: string; notebook: string; may: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const { who, asks: verb } = asks(waiting.by, me);
  const agent = waiting.by.kind === 'agent';
  const cuts = cutsText(waiting.reasons);
  const takesBack = waiting.yours && !may;
  const run = (action: () => Promise<unknown>) => {
    setBusy(true);
    action()
      .then(() => setError(undefined), (failure: Error) => setError(failure.message))
      .finally(() => setBusy(false));
  };
  return (
    <article className={cn('rounded-2xl border p-3', may ? 'border-agent-mark/25 bg-agent-soft/60' : 'border-border bg-background')}>
      <div className="flex items-start gap-2 text-[13px] leading-snug">
        <Face name={waiting.by.name} agent={agent} id={waiting.by.id} size={22} className="mt-px ring-0" />
        <p className="min-w-0 break-words">
          <strong className={cn('font-semibold', agent && 'text-agent')}>{who}</strong> {verb} to commit “{firstLine(waiting.message)}”
          <span className="mt-0.5 block text-[12.5px] text-muted-foreground">
            {holdsText(waiting)}
            {alsoBy(waiting, me)}, <Ago at={waiting.at} />
          </span>
        </p>
      </div>
      {cuts && <p className="mt-1.5 pl-[30px] text-[12.5px] leading-snug text-removed">{cuts}</p>}
      {waiting.newer !== undefined && waiting.yours && (
        <p className="mt-1.5 pl-[30px] text-[12.5px] leading-snug text-muted-foreground">{plural(waiting.newer, 'paragraph')} changed again since. Those words aren’t in it.</p>
      )}
      <div className="mt-2.5 flex flex-wrap gap-1.5 pl-[30px]">
        <ButtonLink size="sm" variant={may ? 'primary' : 'outline'} href={href({ page: 'review', id: notebook, review: waiting.id })} onClick={follow}>
          {may ? 'Review' : 'See it'}
        </ButtonLink>
        {waiting.newer !== undefined && waiting.yours && (
          <Button size="sm" disabled={busy} onClick={() => run(() => api.askAgain(waiting.id))}>
            {may ? 'Take them in' : 'Ask again'}
          </Button>
        )}
        {takesBack && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api.takeBack(waiting.id))}>
            Take it back
          </Button>
        )}
      </div>
      {error && <ErrorLine className="pl-[30px]">{error}</ErrorLine>}
    </article>
  );
}

/** Commits of yours, or of your AIs', that came back: who sent each, the note, and what became of its words. They go once you commit them again, or say you have seen it. */
function CameBack({ list }: { list: SentBack[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const seen = (id: string) => {
    setBusy(true);
    api
      .seenSentBack(id)
      .then(() => setError(undefined), (failure: Error) => setError(failure.message))
      .finally(() => setBusy(false));
  };
  return (
    <WaitingGroup title="Sent back" count={list.length} strong>
      {[...list].reverse().map(({ id, message, by, from, note, at, out }) => {
        const agent = by.kind === 'agent';
        return (
          <article key={id} className="rounded-2xl border border-agent-mark/25 bg-agent-soft/60 p-3">
            <div className="flex items-start gap-2 text-[13px] leading-snug">
              <span className="mt-px grid size-[22px] shrink-0 place-items-center rounded-full bg-background text-agent" aria-hidden="true">
                <CornerUpLeft className="size-3.5" />
              </span>
              <p className="min-w-0 break-words">
                <strong className="font-semibold">{from.name}</strong> sent back {agent ? <span className="text-agent">{by.name}’s</span> : 'your'} commit “{firstLine(message)}”, <Ago at={at} />
              </p>
            </div>
            {note && <blockquote className="mt-2 ml-[30px] border-l-[3px] border-agent-mark/40 pl-2.5 text-[13px] leading-snug break-words whitespace-pre-wrap">{note}</blockquote>}
            <p className="mt-1.5 pl-[30px] text-[12.5px] leading-snug text-muted-foreground">
              {out ? 'Its changes were taken out of the text.' : `Its changes are uncommitted again. ${agent ? 'It reads this on its next call.' : 'Fix them, then ask again.'}`}
            </p>
            <Button size="sm" disabled={busy} className="mt-2 ml-[30px]" onClick={() => seen(id)}>
              Got it
            </Button>
          </article>
        );
      })}
      {error && <ErrorLine>{error}</ErrorLine>}
    </WaitingGroup>
  );
}

/**
 * The uncommitted changes, by who made them (each change goes with whoever changed it last, who
 * would commit it) and then by section, with ticks, the message and Commit. When you alone have
 * changes, they show by section. An AI's work of the last 2 minutes starts unticked. Someone else's
 * work, which none of yours touched, is ticked only by someone who can review (since 0.10.0). Where the
 * notebook's review rule covers what is ticked, Commit asks for a review instead (since 0.13.0).
 */
function Now({ info, notebook, message, setMessage, rights }: { info: RepoInfo; notebook: string; message: string; setMessage(message: string): void; rights: Rights }) {
  const { title, folder } = useTitles(info);
  const focus = useApp((state) => state.commitFocus);
  const infoAt = useApp((state) => state.infoAt);
  const rule = useReviewRule();
  const me = info.person.id;
  const locked = (change: PendingChange) => !rights.writes || (change.others === true && !rights.review);
  const mayUndo = (name: string) => rights.writes && (rights.review || (info.yourAis ?? []).includes(name));
  const box = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  /** The commit you just asked a review of, by its ID, for the line that leads to it. */
  const [asked, setAsked] = useState<string>();
  const [expanded, setExpanded] = useState<string[]>([]);
  /** The AI whose changes the undo card is open for, by name. */
  const [undoing, setUndoing] = useState<string>();
  const changes = uncommittedIn(info);
  const included = changes.filter((change) => change.included);
  const waits = rule !== undefined && wouldWait(included, info.level, rule);
  const order = useMemo(() => new Map(info.sections.map((section, index) => [section.id, index])), [info.sections]);
  const inOrder = (a: string, b: string) => (order.get(a) ?? 1e6) - (order.get(b) ?? 1e6);

  // You first, then other people and then each AI, by name; inside, sections in the notebook's order, with the changes that have no section of their own last.
  const owners = useMemo(() => {
    const found = new Map<string, { owner: Maker; sections: Map<string, PendingChange[]> }>();
    for (const change of uncommittedIn(info)) {
      const owner = ownerOf(change);
      const key = `${owner.kind}:${owner.id ?? ''}:${owner.name}`;
      const entry = found.get(key) ?? { owner, sections: new Map<string, PendingChange[]>() };
      entry.sections.set(groupOf(change), [...(entry.sections.get(groupOf(change)) ?? []), change]);
      found.set(key, entry);
    }
    const rank = (owner: Maker) => (owner.kind === 'agent' ? 2 : isYou(owner, me) ? 0 : 1);
    return [...found]
      .sort(([, a], [, b]) => rank(a.owner) - rank(b.owner) || a.owner.name.localeCompare(b.owner.name))
      .map(([key, { owner, sections }]) => ({ key, owner, sections: [...sections].sort(([a], [b]) => inOrder(a, b)) }));
  }, [info.pending, order, me]);
  const alone = owners.length === 1 && isYou(owners[0]!.owner, me);
  useEvery(changes.some((change) => change.working !== undefined), 10_000);
  const now = Date.now();

  useEffect(() => {
    if (focus) box.current?.focus();
  }, [focus]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setNote(undefined);
    setAsked(undefined);
    try {
      await action();
      setError(undefined);
      return true;
    } catch (failure) {
      setError((failure as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const commit = async () => {
    if (!included.length) return;
    // Exactly what is shown ticked goes in: a change an AI makes after you looked waits.
    const keys = included.map((change) => `${change.section} ${change.key}`);
    const committed = await run(async () => {
      // Words typed in the last second are saved first, so the commit has them.
      await saveOpenSections();
      const answer = await api.commit(message, keys);
      setNote(answer.note);
      setAsked(answer.asked);
    });
    if (committed) setMessage('');
  };
  const include = (list: PendingChange[], value: boolean) =>
    void run(async () => {
      for (const change of list) if (change.included !== value) await api.include(change.section, change.key, value);
    });
  const toggle = (key: string) => setExpanded(expanded.includes(key) ? expanded.filter((other) => other !== key) : [...expanded, key]);
  const draftGroups = [...new Set(included.map(groupOf))].sort(inOrder);
  const draft = draftGroups.length ? `Update ${draftGroups.map(title).slice(0, 3).join(', ')}` : '';

  const sectionRows = (owner: Maker, ownerKey: string, sections: [string, PendingChange[]][]) =>
    sections.map(([group, list]) => (
      <SectionRow
        key={`${ownerKey}|${group}`}
        group={group}
        list={list}
        owner={owner}
        notebook={notebook}
        title={title(group)}
        folder={folder(group)}
        busy={busy}
        locked={locked}
        open={expanded.includes(`${ownerKey}|${group}`)}
        onToggle={() => toggle(`${ownerKey}|${group}`)}
        onInclude={include}
      />
    ));

  return (
    <section aria-label="Now" className="rounded-2xl border border-border bg-background shadow-[0_1px_2px_rgb(27_24_38/4%)]">
      <header className="flex items-center gap-2 px-3.5 pt-3 pb-1.5">
        <Drop size={16} className={cn(!changes.length && 'opacity-40 grayscale')} />
        <h3 className="flex-1 text-[13.5px] font-semibold">Now</h3>
        {changes.length ? <Pill tone="wet">{plural(changes.length, 'uncommitted change')}</Pill> : null}
      </header>

      {!changes.length ? (
        <p className="flex items-center gap-1.5 px-3.5 pb-3.5 text-[13px] text-muted-foreground">
          <Check className="size-3.5 text-added" aria-hidden="true" />
          {info.waiting?.length ? 'Nothing else to commit.' : 'Everything is committed.'}
        </p>
      ) : (
        <>
          <ul className="px-1.5 pb-1">
            {alone
              ? sectionRows(owners[0]!.owner, owners[0]!.key, owners[0]!.sections)
              : owners.map(({ key, owner, sections }) => {
                  const list = sections.flatMap(([, items]) => items);
                  const tickable = list.filter((change) => !locked(change));
                  const on = tickable.filter((change) => change.included).length;
                  const you = isYou(owner, me);
                  const name = owner.kind === 'person' && you ? 'You' : owner.name;
                  const undo = owner.kind === 'agent' && mayUndo(owner.name);
                  const working = owner.kind === 'agent' ? workingAgo(list, infoAt, now) : undefined;
                  const idle = owner.kind === 'agent' && !working ? idleFor(list, infoAt, now) : undefined;
                  // Someone else's AI: its name, and whom it works for on the line under it, so two people's Claudes stay apart however narrow the panel (since 0.11.0).
                  const parts = owner.kind === 'agent' ? aiParts(owner, me) : { app: name };
                  const whose = parts.person ? `for ${parts.person} · ` : '';
                  return (
                    <li key={key}>
                      <div className="flex min-h-9 items-center gap-1 rounded-lg pr-1 pl-1 hover:bg-muted">
                        <Tick
                          checked={tickable.length > 0 && on === tickable.length}
                          mixed={on > 0 && on < tickable.length}
                          disabled={busy || !tickable.length}
                          label={`Include ${owner.kind === 'person' && you ? 'your' : `${owner.name}’s`} changes in the commit`}
                          onChange={(value) => include(tickable, value)}
                        />
                        <Face name={owner.kind === 'person' && you ? info.person.name : owner.name} agent={owner.kind === 'agent'} id={owner.id} size={20} className="mr-0.5 ring-0" />
                        <span title={owner.kind === 'agent' ? owner.name : undefined} className={cn('min-w-0 flex-1 truncate text-[13px] font-semibold', owner.kind === 'agent' && 'text-agent')}>
                          {parts.app}
                        </span>
                        <span className={cn('shrink-0 text-[12px] text-muted-foreground tabular-nums', !undo && 'pr-1')}>{plural(list.length, 'change')}</span>
                        {undo && (
                          <MenuButton
                            label={`More for ${owner.name}’s changes`}
                            align="end"
                            items={[{ label: `Undo ${owner.name}’s changes…`, hint: 'Shows what goes back first', icon: <Undo2 />, onSelect: () => setUndoing(owner.name) }]}
                            className="grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent touch:size-11"
                          >
                            <Ellipsis className="size-4" aria-hidden="true" />
                          </MenuButton>
                        )}
                      </div>
                      {working && (
                        <p className="flex items-center gap-1.5 pb-1 pl-[42px] text-[12px] text-agent">
                          <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-agent-mark" aria-hidden="true" />
                          {whose}still working here · {working}
                        </p>
                      )}
                      {idle && (
                        <p className="flex items-center gap-1.5 pb-1 pl-[42px] text-[12px] text-muted-foreground">
                          <span className="size-1.5 shrink-0 rounded-full bg-faint" aria-hidden="true" />
                          {whose}chat idle · {idle}
                        </p>
                      )}
                      {parts.person && !working && !idle && <p className="truncate pb-1 pl-[42px] text-[12px] text-muted-foreground">for {parts.person}</p>}
                      {sentBackLine(list) && <p className="pb-1 pl-[42px] text-[12px] leading-snug text-muted-foreground">{sentBackLine(list)}</p>}
                      {rights.writes && !tickable.length && <p className="pb-1 pl-[42px] text-[12px] leading-snug text-muted-foreground">Someone who can review this notebook commits these, or undoes them.</p>}
                      {undoing === owner.name && (
                        <UndoCard
                          of={owner.of?.id}
                          name={owner.name}
                          info={info}
                          onClose={() => setUndoing(undefined)}
                          onDone={(done) => {
                            setUndoing(undefined);
                            setNote(done);
                          }}
                        />
                      )}
                      <ul className="pl-6">{sectionRows(owner, key, sections)}</ul>
                    </li>
                  );
                })}
          </ul>
          {!rights.writes ? (
            <p className="border-t border-border px-3.5 py-2.5 text-[12.5px] leading-snug text-muted-foreground">You can view this notebook, so you don’t commit here.</p>
          ) : (
          <div className="border-t border-border p-2.5">
            <textarea
              ref={box}
              data-commit-message
              rows={2}
              value={message}
              placeholder={draft || 'What changed, and why'}
              aria-label="Commit message"
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void commit();
                }
              }}
              className="block w-full resize-none rounded-xl border border-field bg-background px-3 py-2 text-[13.5px] leading-snug outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-brand focus:ring-[3px] focus:ring-brand/15 touch:text-[16px]"
            />
            <Button variant="primary" className="mt-2 w-full" disabled={busy || !included.length} onClick={() => void commit()}>
              {!included.length ? 'Nothing is ticked' : waits ? `Ask for review of ${plural(included.length, 'change')}` : `Commit ${plural(included.length, 'change')}`}
              {included.length > 0 && <kbd className="ml-1 font-sans text-[11.5px] font-normal text-white touch:hidden">Ctrl ↵</kbd>}
            </Button>
            {waits && <p className="mt-2 px-1 text-[12.5px] leading-snug text-muted-foreground">{waitsLine(included, rule)}</p>}
          </div>
          )}
        </>
      )}
      {/* Until someone answers it, when it waits above no more (since 0.14.0). */}
      {asked && info.waiting?.some((commit) => commit.id === asked) && (
        <Said as="p" className="px-3.5 pb-3 text-[12.5px] leading-snug text-muted-foreground">
          Asked for a review. It waits above, until someone who can review it answers.{' '}
          <a href={href({ page: 'review', id: notebook, review: asked })} onClick={follow} className="rounded-sm font-medium text-brand outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            See it
          </a>
        </Said>
      )}
      {note && (
        <Said as="p" className="px-3.5 pb-3 text-[12.5px] leading-snug text-muted-foreground">
          {note}
        </Said>
      )}
      {error && <ErrorLine className="px-3.5 pb-3">{error}</ErrorLine>}
    </section>
  );
}

/** One section's changes by one maker: a tick for them all, the section's name and counts, and its single changes when opened. */
function SectionRow({
  group,
  list,
  owner,
  notebook,
  title,
  folder,
  busy,
  locked,
  open,
  onToggle,
  onInclude,
}: {
  group: string;
  list: PendingChange[];
  owner: Maker;
  notebook: string;
  title: string;
  folder: string;
  busy: boolean;
  /** Whether a change can't be ticked by the person looking. */
  locked(change: PendingChange): boolean;
  open: boolean;
  onToggle(): void;
  onInclude(list: PendingChange[], included: boolean): void;
}) {
  const tickable = list.filter((change) => !locked(change));
  const on = tickable.filter((change) => change.included).length;
  const real = !group.startsWith(' ');
  // Other AIs who changed some of these, besides the one whose work they are.
  const ais = aisIn(list).filter((name) => owner.kind === 'person' || name !== owner.name);
  return (
    <li>
      <div className="flex min-h-9 items-center gap-1 rounded-lg pr-2 pl-1 hover:bg-muted">
        <Tick checked={tickable.length > 0 && on === tickable.length} mixed={on > 0 && on < tickable.length} disabled={busy || !tickable.length} label={`Include ${title} in the commit`} onChange={(value) => onInclude(tickable, value)} />
        <button
          type="button"
          aria-expanded={real ? open : undefined}
          onClick={() => real && onToggle()}
          className={cn('flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1.5 touch:min-h-11 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring', !real && 'cursor-default')}
        >
          {real ? <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /> : group === ` ${INSTRUCTIONS_CHANGE.key}` ? <Sparkles className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /> : <FolderTree className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
          <span className="min-w-0 truncate font-medium">{title}</span>
          {folder && <span className="max-w-[30%] shrink-0 truncate text-[12px] text-faint">{folder}</span>}
          {ais.length > 0 && <AgentMark label={`${listed(ais)} ${owner.kind === 'person' ? 'made' : 'also made'} some of these`} className="text-[11px]" />}
        </button>
        {real && <Counts counts={countKinds(list)} />}
        {real && <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden="true" />}
      </div>
      {real && open && <SectionChanges notebook={notebook} section={group} owner={owner} changes={list} busy={busy} locked={locked} onInclude={(change, value) => onInclude([change], value)} />}
    </li>
  );
}

/** One section's changes, each with its kind, its first words and who else made it. Pressing one shows it in the text. */
function SectionChanges({
  notebook,
  section,
  owner,
  changes,
  busy,
  locked,
  onInclude,
}: {
  notebook: string;
  section: string;
  owner: Maker;
  changes: PendingChange[];
  busy: boolean;
  locked(change: PendingChange): boolean;
  onInclude(change: PendingChange, included: boolean): void;
}) {
  const [blocks, setBlocks] = useState<Map<string, Block>>();
  const keys = changes.map((change) => change.key).join(' ');

  useEffect(() => {
    const stop = new AbortController();
    untilAnswered((signal) => api.section(section, signal), stop.signal).then(
      // A removed block is only in the last commit's text.
      (data) => setBlocks(new Map([...data.head, ...data.blocks].map((block) => [block.id, block]))),
      () => {},
    );
    return () => stop.abort();
  }, [section, keys]);

  const show = (change: PendingChange) => {
    useApp.getState().viewCommit(undefined);
    openAtBlock(notebook, section, change.key.replace(/^removed:/, ''));
  };

  return (
    <ul className="mb-1 ml-[15px] border-l border-border pl-1.5">
      {changes.map((change) => {
        const kind = KINDS[change.change];
        const block = blocks?.get(change.key.replace(/^removed:/, ''));
        return (
          <li key={change.key} className="flex min-h-8 items-center gap-1 rounded-lg pr-2 hover:bg-muted">
            <Tick checked={change.included} disabled={busy || locked(change)} label={`Include this ${kind.label} block`} onChange={(value) => onInclude(change, value)} small />
            <button type="button" onClick={() => show(change)} title="Show it in the text" className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 text-left text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <kind.icon className={cn('size-3.5 shrink-0', kind.colour)} strokeWidth={2.4} aria-hidden="true" />
              <span className="sr-only">{kind.label}:</span>
              <span className={cn('min-w-0 flex-1 truncate', change.change === 'removed' && 'text-muted-foreground line-through', !change.included && 'opacity-55')}>{block ? snippet(block) : kind.label}</span>
              <WithOthers owner={owner} makers={change.makers} />
              {change.sentBack && <span className="shrink-0 rounded-md bg-secondary px-1.5 text-[11px] leading-[18px] text-muted-foreground">Sent back</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Who else made a change besides the one whose work it is, after "with": AIs by name after ✦, the
 * person as "you"; everyone in order on pointing. Nothing when its owner alone made it.
 */
function WithOthers({ owner, makers }: { owner: Maker; makers: Maker[] }) {
  const me = useApp((state) => state.info?.person.id);
  const others = othersThan(owner, makers, me);
  if (!others.length) return null;
  const ai = makers.some((maker) => maker.kind === 'agent' && (maker.name !== owner.name || owner.kind === 'person'));
  return (
    <span className={cn('flex max-w-[46%] shrink-0 items-center gap-1 text-[11.5px] font-medium', ai ? 'text-agent' : 'text-muted-foreground')} title={`Made by ${madeBy(makers, me)}`}>
      with
      {ai && <AgentMark label="" className="text-[10px]" />}
      <span className="truncate">{others.join(', ')}</span>
    </span>
  );
}

/**
 * The card that undoes one AI's uncommitted changes (since 0.7.3): it asks Quillipi what would go
 * back, block by block, and says so, then Keep or Undo. The AI is told in its next reply. Since 0.11.0
 * the AI is named as the person reads it, someone else's with its person's name, and `of` picks it
 * out by that person's GitHub number.
 */
function UndoCard({ name, of, info, onClose, onDone }: { name: string; of?: string; info: RepoInfo; onClose(): void; onDone(note: string): void }) {
  const { title } = useTitles(info);
  const [plan, setPlan] = useState<UndoPlan>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // What goes back is worked out again when the changes do, so the card says what Undo will do.
  const changed = info.pending.map((change) => `${change.section} ${change.key} ${change.makers.map((maker) => maker.name).join()}`).join('|');

  useEffect(() => {
    const stop = new AbortController();
    untilAnswered((signal) => api.undoAiPlan(name, of, signal), stop.signal).then(setPlan, (failure: Error) => !stop.signal.aborted && setError(failure.message));
    return () => stop.abort();
  }, [name, of, changed]);

  const undo = async () => {
    setBusy(true);
    try {
      onDone(undoneNote(await api.undoAi(name, of)));
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  const words = plan && undoWords(plan, title, info.person.name);

  return (
    <div role="dialog" aria-label={words?.title ?? `Undo ${name}’s changes`} className="mx-1 mt-1 mb-2 rounded-xl border border-border bg-background p-3 text-[12.5px] leading-snug shadow-pop">
      {!plan && !error && <p className="text-muted-foreground">Looking at {name}’s changes…</p>}
      {words && (
        <>
          <p className="text-[13px] font-semibold">{words.title}</p>
          <ul className="mt-1.5 flex flex-col gap-1">
            {words.lines.map((line, index) => (
              <li key={`${plan!.lines[index]!.section} ${plan!.lines[index]!.block}`} className={cn('flex gap-1.5', plan!.lines[index]!.how === 'left' && 'text-muted-foreground')}>
                <span aria-hidden="true" className="mt-[5px] size-1 shrink-0 rounded-full bg-current opacity-60" />
                {line}
              </li>
            ))}
          </ul>
          {words.changes > 0 && <p className="mt-2 text-muted-foreground">{words.told}</p>}
          <div className="mt-2.5 flex gap-1.5">
            {words.changes > 0 ? (
              <>
                <Button size="sm" onClick={onClose}>
                  Keep
                </Button>
                <Button size="sm" variant="primary" disabled={busy} onClick={() => void undo()}>
                  Undo
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={onClose}>
                Close
              </Button>
            )}
          </div>
        </>
      )}
      {error && <ErrorLine>{error}</ErrorLine>}
    </div>
  );
}

/** How long an AI's chat has been quiet, when every one of these changes is from a chat quiet for 30 minutes or more: "45m", "2h"; else undefined. */
function idleFor(list: readonly PendingChange[], infoAt: number, now: number): string | undefined {
  if (!list.length || !list.every((change) => change.idle !== undefined)) return undefined;
  const quiet = Math.min(...list.map((change) => change.idle!)) + (now - infoAt);
  const minutes = Math.floor(quiet / 60_000);
  return minutes < 60 ? `${minutes}m` : minutes < 48 * 60 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / (24 * 60))}d`;
}

/** How long ago an AI last changed any of these, while it may still be at work on them: "just now", "40s ago"; undefined once it isn't. */
function workingAgo(list: readonly PendingChange[], infoAt: number, now: number): string | undefined {
  const left = Math.max(...list.map((change) => change.working ?? -Infinity)) - (now - infoAt);
  if (!(left > 0)) return undefined;
  const ago = WORKING_MS - left;
  return ago < 5_000 ? 'just now' : ago < 60_000 ? `${Math.round(ago / 1000)}s ago` : `${Math.floor(ago / 60_000)}m ago`;
}

/** Draws again every `every` milliseconds while `active`, so words such as "40s ago" stay true. */
function useEvery(active: boolean, every: number): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), every);
    return () => clearInterval(timer);
  }, [active, every]);
}

/** A block's first words, or what it is when it has none. */
function snippet(block: Block): string {
  const text = inlineToPlain(block.text).trim();
  if (text) return text;
  return { table: 'A table', canvas: 'A drawing', image: 'An image', hr: 'A divider', code: 'A code block' }[block.type as string] ?? 'An empty block';
}

function countKinds(changes: PendingChange[]): Record<PendingChange['change'], number> {
  const counts = { added: 0, modified: 0, moved: 0, removed: 0 };
  for (const change of changes) counts[change.change]++;
  return counts;
}

/** How many blocks of each kind, each kind with its own shape and colour. */
function Counts({ counts }: { counts: Record<PendingChange['change'], number> }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium tabular-nums">
      {(Object.keys(KINDS) as PendingChange['change'][]).map((key) => {
        const kind = KINDS[key];
        return counts[key] ? (
          <span key={key} className={cn('flex items-center gap-px', kind.colour)} title={`${counts[key]} ${kind.label}`}>
            <kind.icon className="size-3" strokeWidth={2.6} aria-hidden="true" />
            {counts[key]}
            <span className="sr-only"> {kind.label}</span>
          </span>
        ) : null;
      })}
    </span>
  );
}

/** A tick box that can also be half ticked, with a target big enough for a finger. */
function Tick({ checked, mixed = false, disabled, label, onChange, small = false }: { checked: boolean; mixed?: boolean; disabled?: boolean; label: string; onChange(checked: boolean): void; small?: boolean }) {
  return (
    <label className={cn('grid shrink-0 cursor-pointer place-items-center touch:size-11', small ? 'size-7' : 'size-8')}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        ref={(input) => {
          if (input) input.indeterminate = mixed;
        }}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 cursor-pointer rounded-[5px] accent-brand"
      />
    </label>
  );
}

function ErrorLine({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" className={cn('mt-2 text-[12.5px] leading-snug text-removed', className)}>
      {children}
    </p>
  );
}

/** The commits, newest first, under day labels, with Now and anything waiting above them. */
function Timeline({
  info,
  notebook,
  filter,
  query,
  section,
  repo,
  rights,
  onUndone,
}: {
  info: RepoInfo;
  notebook: string;
  filter: Filter;
  query: string;
  section?: string;
  /** The notebook's repo on GitHub, for the owner of this Quillipi alone. */
  repo?: string;
  rights: Rights;
  onUndone(commit: CommitSummary): void;
}) {
  const viewing = useApp((state) => state.viewing);
  const compareWith = useApp((state) => state.compareWith);
  const mine = useWaitingForYou();
  const [open, setOpen] = useState<string>();
  const [limit, setLimit] = useState(PAGE);
  const [inSection, setInSection] = useState<Set<string>>();
  const head = info.commits[0]?.oid;
  // The commits GitHub doesn't have yet are those newer than the last one it confirmed.
  // Only where a backup is set up: on the laptop, or with no GitHub App, there is nothing to wait for.
  const tracks = info.backup !== undefined && info.backup.state !== 'off';
  const pushedAt = tracks ? info.commits.findIndex((commit) => commit.oid === info.backup!.pushed) : 0;
  const unpushed = tracks ? (pushedAt < 0 ? info.commits.length : pushedAt) : 0;
  // Commits made while the panel is open rise in; those already there when it opened don't.
  const known = useRef(new Set(info.commits.map((commit) => commit.oid)));

  useEffect(() => {
    if (filter !== 'section' || !section) return setInSection(undefined);
    let current = true;
    void api.sectionHistory(section).then(({ commits }) => current && setInSection(new Set(commits)));
    return () => {
      current = false;
    };
  }, [filter, section, head]);

  const words = query.trim().toLowerCase();
  const rows = info.commits
    .map((commit, index) => ({ commit, onGitHub: index >= unpushed }))
    .filter(({ commit }) => (filter === 'mine' ? !commit.agent : filter === 'ai' ? Boolean(commit.agent) : filter === 'section' ? (inSection?.has(commit.oid) ?? false) : true))
    .filter(({ commit }) => !words || commit.message.toLowerCase().includes(words) || `#${commit.number}` === words || [commit.agent ?? '', ...(commit.coAgents ?? []), ...(commit.coAuthors ?? []), commit.reviewedBy ?? ''].some((name) => name.toLowerCase().includes(words)));
  const shown = rows.slice(0, limit);
  const uncommitted = uncommittedIn(info).length;
  const now = Date.now();
  let day = '';

  return (
    <ol className="relative" aria-label="Commits, newest first">
      {filter === 'all' && !words && (
        <>
          <li className="relative grid grid-cols-[44px_20px_minmax(0,1fr)] items-center pt-2 pb-1">
            <Line kind="wet" from="middle" />
            <span className="pr-2 text-right text-[11px] font-medium text-faint">Now</span>
            <span className="relative z-10 grid place-items-center bg-[#fbfafd] py-0.5">
              <Drop size={14} className={cn(!uncommitted && 'opacity-40 grayscale')} />
            </span>
            <span className="truncate pl-2 text-[12.5px] text-muted-foreground">{uncommitted ? plural(uncommitted, 'uncommitted change') : 'Nothing uncommitted'}</span>
          </li>
          {/* The newest next to Now, as the commits under them go. */}
          {[...(info.waiting ?? [])].reverse().map((waiting) => {
            const { who, asks: verb } = asks(waiting.by, info.person.id);
            const agent = waiting.by.kind === 'agent';
            return (
              <li key={waiting.id} className="relative grid grid-cols-[44px_20px_minmax(0,1fr)] items-start py-1">
                <Line kind="wet" />
                <span />
                <span className="relative z-10 grid place-items-center bg-[#fbfafd] py-1">
                  <Node agent={agent} ghost />
                </span>
                <a
                  href={href({ page: 'review', id: notebook, review: waiting.id })}
                  onClick={follow}
                  className={cn('rounded-md pl-2 touch:min-h-11 text-left text-[12.5px] leading-snug break-words outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring', agent ? 'text-agent' : 'text-muted-foreground')}
                >
                  {who} {verb} to commit “{firstLine(waiting.message)}” · waits for {mine.includes(waiting) ? 'you' : 'review'}
                </a>
              </li>
            );
          })}
        </>
      )}

      {shown.map(({ commit, onGitHub }, index) => {
        const label = dayLabel(commit.at, now);
        const heading = label !== day ? label : undefined;
        day = label;
        const fresh = !known.current.has(commit.oid);
        const next = shown[index + 1];
        return (
          <li key={commit.oid} className={cn(fresh && 'animate-pop')}>
            {heading && <p className="pt-3 pb-1 pl-[64px] text-[10.5px] font-semibold tracking-wider text-faint uppercase">{heading}</p>}
            <CommitRow
              commit={commit}
              info={info}
              notebook={notebook}
              onGitHub={onGitHub}
              tracks={tracks}
              first={commit.number === 1}
              last={index === shown.length - 1 && rows.length <= limit}
              lineBelow={next ? (next.onGitHub ? 'solid' : 'dashed') : 'solid'}
              open={open === commit.oid}
              current={viewing === commit.oid || compareWith === commit.oid}
              repo={repo}
              writes={rights.writes}
              onToggle={() => setOpen(open === commit.oid ? undefined : commit.oid)}
              onUndone={() => onUndone(commit)}
            />
          </li>
        );
      })}

      {!rows.length && <li className="py-6 text-center text-[13px] text-muted-foreground">{words ? `No commit matches “${query.trim()}”.` : filter === 'ai' ? 'No AI has committed here yet.' : filter === 'section' && !inSection ? 'Looking…' : 'No commits here.'}</li>}
      {rows.length > limit && (
        <li className="pt-2 pl-[64px]">
          <Button size="sm" onClick={() => setLimit(limit + PAGE)}>
            Show {Math.min(PAGE, rows.length - limit)} older
          </Button>
        </li>
      )}
    </ol>
  );
}

/** The line that joins the nodes: solid between commits GitHub has, dashed above the last it has, dotted up to Now. */
function Line({ kind, from = 'top', to = 'bottom' }: { kind: 'solid' | 'dashed' | 'wet'; from?: 'top' | 'middle'; to?: 'bottom' | 'middle' }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'absolute left-[53.5px] w-0 border-l-[1.5px]',
        from === 'top' ? 'top-0' : 'top-1/2',
        to === 'bottom' ? 'bottom-0' : 'bottom-1/2',
        kind === 'solid' ? 'border-solid' : kind === 'dashed' ? 'border-dashed' : 'border-dotted border-brand/50',
      )}
      style={kind === 'wet' ? undefined : { borderColor: 'var(--line-strong)' }}
    />
  );
}

/** A commit's node: a dot for a person, a diamond for an AI; filled once GitHub has it; dashed while it waits for review. */
function Node({ agent, hollow = false, ghost = false, first = false }: { agent: boolean; hollow?: boolean; ghost?: boolean; first?: boolean }) {
  const colour = agent ? 'var(--agent-mark)' : 'var(--accent)';
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
      {agent ? (
        <rect x="3.6" y="3.6" width="8.8" height="8.8" rx="1.6" transform="rotate(45 8 8)" fill={hollow || ghost ? '#fbfafd' : colour} stroke={colour} strokeWidth="1.6" strokeDasharray={ghost ? '2.2 1.8' : undefined} />
      ) : (
        <circle cx="8" cy="8" r="4.6" fill={hollow || ghost ? '#fbfafd' : colour} stroke={colour} strokeWidth="1.6" strokeDasharray={ghost ? '2.2 1.8' : undefined} />
      )}
      {first && <circle cx="8" cy="8" r="1.5" fill="#fff" />}
    </svg>
  );
}

function CommitRow({
  commit,
  info,
  notebook,
  onGitHub,
  tracks,
  first,
  last,
  lineBelow,
  open,
  current,
  repo,
  writes,
  onToggle,
  onUndone,
}: {
  commit: CommitSummary;
  info: RepoInfo;
  notebook: string;
  onGitHub: boolean;
  /** Whether this notebook is backed up to GitHub at all. */
  tracks: boolean;
  first: boolean;
  last: boolean;
  lineBelow: 'solid' | 'dashed';
  open: boolean;
  current: boolean;
  repo?: string;
  writes: boolean;
  onToggle(): void;
  onUndone(): void;
}) {
  const { who, agent, others, people, reviewedBy } = creditOf(commit, info.person.name);
  const date = new Date(commit.at);
  const state = !tracks ? '' : onGitHub ? ', on GitHub' : ', not on GitHub yet';
  return (
    <div className="relative">
      <Line kind={onGitHub ? 'solid' : 'dashed'} to="middle" />
      {!last && <Line kind={lineBelow} from="middle" />}
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={cn(
          'relative grid w-full grid-cols-[44px_20px_minmax(0,1fr)_auto] items-start rounded-xl py-1.5 pr-2 text-left outline-none transition-colors hover:bg-black/[0.03] focus-visible:ring-2 focus-visible:ring-ring',
          (open || current) && 'bg-black/[0.035]',
          current && 'ring-1 ring-brand-tint',
        )}
      >
        <time dateTime={date.toISOString()} title={`${date.toLocaleString()} (${formatAgo(commit.at, Date.now())})`} className="pt-[3px] pr-2 text-right text-[11px] text-faint tabular-nums">
          {date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })}
        </time>
        <span className="relative z-10 mt-[1px] grid place-items-center bg-[#fbfafd] py-0.5">
          <Node agent={Boolean(commit.agent)} hollow={!onGitHub} first={first} />
          <span className="sr-only">
            {commit.agent ? 'AI commit' : 'Commit'}
            {state}
          </span>
        </span>
        <span className="min-w-0 pl-2">
          <span className="line-clamp-2 text-[13px] leading-snug font-medium">{commit.message}</span>
          <span className={cn('mt-0.5 flex items-center gap-1 truncate text-[12px] text-muted-foreground', agent && 'text-agent')} title={others.length || people.length || reviewedBy ? `Made by ${who}${others.length || people.length ? `, with ${listed([...others, ...people])}` : ''}${reviewedBy ? `; reviewed by ${reviewedBy}` : ''}` : undefined}>
            {agent && <AgentMark label="" className="text-[10px]" />}
            <span className="min-w-0 truncate">
              {who}
              {others.length > 0 &&
                (agent ? (
                  `, with ${others.join(', ')}`
                ) : (
                  <span className="text-agent">
                    , with <AgentMark label="" className="text-[10px]" /> {others.join(', ')}
                  </span>
                ))}
              {people.length > 0 && <span className="text-muted-foreground">{others.length ? ` and ${listed(people)}` : `, with ${listed(people)}`}</span>}
            </span>
            {reviewedBy && (
              <span className="inline-flex shrink-0 text-added">
                <BadgeCheck className="size-3.5" aria-hidden="true" />
                <span className="sr-only">, reviewed by {reviewedBy}</span>
              </span>
            )}
            {first ? <span className="shrink-0 text-faint">· started the notebook</span> : tracks && !onGitHub ? <span className="shrink-0 text-faint">· not on GitHub yet</span> : null}
          </span>
        </span>
        <span className="pt-[3px] pl-2 font-mono text-[11px] text-faint">#{commit.number}</span>
      </button>
      {open && <CommitOpen commit={commit} info={info} notebook={notebook} first={first} onGitHub={tracks && onGitHub} repo={repo} writes={writes} onUndone={onUndone} />}
    </div>
  );
}

/** A commit, opened in place: what it touched, and what can be done with it: Undo this commit with Can edit, View on GitHub for the owner. */
function CommitOpen({
  commit,
  info,
  notebook,
  first,
  onGitHub,
  repo,
  writes,
  onUndone,
}: {
  commit: CommitSummary;
  info: RepoInfo;
  notebook: string;
  first: boolean;
  onGitHub: boolean;
  repo?: string;
  writes: boolean;
  onUndone(): void;
}) {
  const route = useRoute();
  const [details, setDetails] = useState<CommitDetails>();
  const [error, setError] = useState<string>();
  const [undone, setUndone] = useState<string[]>();
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const here = new Set(info.sections.map((section) => section.id));
  const onSection = route.page === 'section';

  useEffect(() => {
    let current = true;
    api.commitDetails(commit.oid).then(
      (found) => current && setDetails(found),
      (failure: Error) => current && setError(failure.message),
    );
    return () => {
      current = false;
    };
  }, [commit.oid]);

  const view = (section: string) => {
    navigate({ page: 'section', id: notebook, section });
    useApp.getState().viewCommit(commit.oid);
  };
  const undo = () => {
    setConfirming(false);
    api.undoCommit(commit.oid).then(
      ({ lines }) => {
        setUndone(lines);
        onUndone();
      },
      (failure: Error) => setError(failure.message),
    );
  };
  const other = details ? [details.layout && 'Folders and order', details.instructions && 'AI instructions', details.details && 'The notebook’s name, line or colour'].filter(Boolean) : [];

  const credit = creditOf(commit, info.person.name);
  // Everyone else whose work it holds: the AIs, then the people (named here since 0.13.0; before, its message's own lines did).
  const withThem = [...credit.others.map((name) => ({ name, agent: true })), ...credit.people.map((name) => ({ name, agent: false }))];

  return (
    <div className="relative z-10 mt-1 mb-2 ml-[64px] rounded-xl border border-border bg-background p-2.5 text-[12.5px] shadow-[0_1px_2px_rgb(27_24_38/4%)]">
      {withThem.length > 0 && (
        <p className="mb-1.5 px-1 leading-snug">
          <span className="text-muted-foreground">Made by </span>
          <Who name={credit.agent || credit.who !== 'You' ? credit.who : 'you'} agent={credit.agent} />
          <span className="text-muted-foreground">, with </span>
          {withThem.map(({ name, agent }, index) => (
            <span key={`${name} ${agent}`}>
              {index > 0 && <span className="text-muted-foreground">{index === withThem.length - 1 ? ' and ' : ', '}</span>}
              <Who name={name} agent={agent} />
            </span>
          ))}
        </p>
      )}
      {credit.reviewedBy && (
        <p className="mb-1.5 flex items-center gap-1.5 px-1 leading-snug">
          <BadgeCheck className="size-3.5 shrink-0 text-added" aria-hidden="true" />
          <span>
            <span className="text-muted-foreground">Reviewed by </span>
            {credit.reviewedBy}
          </span>
        </p>
      )}
      {!details && !error && <p className="text-muted-foreground">Looking at what it changed…</p>}
      {details && (
        <ul className="flex flex-col">
          {details.sections.map((section) => {
            const exists = here.has(section.id) && section.what !== 'deleted';
            return (
              <li key={section.id}>
                <button
                  type="button"
                  disabled={!exists}
                  onClick={() => view(section.id)}
                  title={exists ? `See ${section.title} as it was in #${commit.number}` : undefined}
                  className="flex min-h-7 w-full items-center gap-1.5 rounded-md px-1 text-left outline-none enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default touch:min-h-11"
                >
                  <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 truncate">
                    {section.folder && <span className="text-faint">{folderName(info.tree, section.folder)} › </span>}
                    <span className="font-medium">{section.title}</span>
                  </span>
                  {section.what && <span className="shrink-0 rounded bg-secondary px-1 text-[11px] text-muted-foreground">{section.what === 'made' ? 'new' : section.what}</span>}
                  <span className="flex-1" />
                  <Counts counts={{ added: section.added, modified: section.edited, moved: section.moved, removed: section.removed }} />
                </button>
              </li>
            );
          })}
          {other.map((line) => (
            <li key={String(line)} className="flex min-h-7 items-center gap-1.5 px-1 text-muted-foreground">
              <Settings2 className="size-3.5 shrink-0" aria-hidden="true" />
              {line}
            </li>
          ))}
          {!details.sections.length && !other.length && <li className="px-1 text-muted-foreground">It changed no text.</li>}
        </ul>
      )}

      {undone ? (
        <div className="mt-2 rounded-lg bg-brand-soft p-2 leading-snug">
          {undone.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p className="mt-1 text-muted-foreground">These are uncommitted changes now, under Now: look them over, then commit.</p>
        </div>
      ) : confirming ? (
        <div className="mt-2 rounded-lg bg-muted p-2 leading-snug">
          <p>Turn #{commit.number}’s changes back into uncommitted changes? Anything written since stays, and nothing is committed until you commit.</p>
          <div className="mt-2 flex gap-1.5">
            <Button size="sm" variant="primary" onClick={undo}>
              Undo #{commit.number}
            </Button>
            <Button size="sm" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1 border-t border-border pt-2">
          {onSection && (
            <Action icon={Eye} onClick={() => useApp.getState().viewCommit(commit.oid)}>
              View this version
            </Action>
          )}
          {onSection && (
            <Action icon={ArrowLeftRight} onClick={() => useApp.getState().compare(commit.oid)}>
              Compare with now
            </Action>
          )}
          {!first && writes && (
            <Action icon={Undo2} onClick={() => setConfirming(true)}>
              Undo this commit
            </Action>
          )}
          <Action
            icon={copied ? Check : Copy}
            onClick={() =>
              void copy(commit.oid).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            {copied ? 'Copied' : `Copy ID ${commit.oid.slice(0, 7)}`}
          </Action>
          {repo && onGitHub && (
            <a className={ACTION} href={`${repo}/commit/${commit.oid}`} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-3.5" aria-hidden="true" />
              View on GitHub
            </a>
          )}
        </div>
      )}
      {error && <ErrorLine>{error}</ErrorLine>}
    </div>
  );
}

const ACTION = 'flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring touch:h-11';

function Action({ icon: Shape, onClick, children }: { icon: LucideIcon; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" className={ACTION} onClick={onClick}>
      <Shape className="size-3.5" aria-hidden="true" />
      {children}
    </button>
  );
}

/** Today, Yesterday, or the day as "Mon 4 Nov" (with the year when it isn't this one). */
function dayLabel(at: number, now: number): string {
  const date = new Date(at);
  const today = new Date(now);
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) });
}
