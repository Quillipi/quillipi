/**
 * The bell (since 0.13.1, chosen from previews on 2026-12-24; before, only "since your last visit"):
 * your Inbox's newest, what waits for you first and then the letters you haven't read, and under it
 * what AIs did since your last visit, on Home across every notebook and inside a notebook in it
 * (news.ts). Its number is what waits for you and what is new; with neither, an orange dot says that
 * an AI was at work. Open Inbox leads to the page with all of it (pages/Inbox.tsx).
 *
 * A panel under the bell, and on a phone a sheet from the bottom. The laptop's program has no Inbox:
 * there it is "What's new", what waits for you and the news of its one notebook.
 */
import { ArrowRight, Bell as BellIcon, CheckCheck } from 'lucide-react';
import { Popover } from 'radix-ui';
import { type ReactNode, useEffect, useState } from 'react';
import { InboxGroup, InboxRow } from '../components/InboxRows';
import { type InboxItem, countOf, letterItem, waitsHere } from '../inbox';
import { cn } from '../lib/cn';
import { type NewsItem, homeNews, localClock, nextHoldEnd, notebookNews } from '../news';
import { navigate, notebookOf, useRoute } from '../router';
import { readLetters, useApp, useInbox, useReviewRule, useShelf } from '../store';
import { ROUND_BUTTON } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { AgentMark, WetDot } from '../ui/Marks';
import { Tooltip } from '../ui/Tooltip';
import { PHONE } from './Frame';
import { follow } from './Rail';

/** The panel names so many of what waits and of what is new; the page has them all. */
const WAITS_SHOWN = 3;
const NEW_SHOWN = 4;

export function Bell() {
  const route = useRoute();
  const cloud = useShelf((state) => state.host) === 'cloud';
  const { waits, count } = useWaits(cloud);
  const news = useNews();
  const { unread } = useInbox();
  // On a phone it is a sheet, as the spaces' list is.
  const [open, setOpen] = useState<'panel' | 'sheet'>();
  const close = () => setOpen(undefined);
  const total = count + unread;
  const title = cloud ? 'Inbox' : 'What’s new';
  const said = [count && `${count} ${count === 1 ? 'waits' : 'wait'} for you`, unread && `${unread} new`].filter(Boolean).join(', ');
  const contents = <BellContents waits={waits} news={news} onOpen={close} />;

  useEffect(close, [route]);

  return (
    <>
      <Popover.Root open={open === 'panel'} onOpenChange={(next) => setOpen(next ? (matchMedia(PHONE).matches ? 'sheet' : 'panel') : undefined)}>
        <Tooltip label={title}>
          <Popover.Trigger asChild>
            <button type="button" className={ROUND_BUTTON} aria-label={`${title}: ${said || (news.length ? `${news.length} ${news.length === 1 ? 'thing' : 'things'} since your last visit` : 'nothing new')}`}>
              <BellIcon className="size-[17px]" aria-hidden="true" />
              {total > 0 ? (
                <span className="absolute -top-1 -right-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 text-[11px] leading-none font-semibold text-white tabular-nums ring-2 ring-background" aria-hidden="true">
                  {total > 99 ? '99+' : total}
                </span>
              ) : (
                news.some((item) => item.ring) && <span className="absolute top-[7px] right-[8px] size-2 rounded-full bg-agent-mark ring-2 ring-background" aria-hidden="true" />
              )}
            </button>
          </Popover.Trigger>
        </Tooltip>
        <Popover.Portal>
          <Popover.Content align="end" sideOffset={8} collisionPadding={8} aria-label={title} className="z-[60] flex max-h-[min(720px,var(--radix-popover-content-available-height))] w-[400px] max-w-[calc(100vw-16px)] animate-pop flex-col rounded-2xl bg-background shadow-pop outline-none">
            <header className="flex min-h-12 items-center gap-3 px-4 pt-2">
              <h2 className="flex-1 text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
              <MarkAllRead unread={unread} />
            </header>
            <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">{contents}</div>
            {cloud && (
              <footer className="border-t border-border p-1.5">
                <OpenInbox />
              </footer>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {open === 'sheet' && (
        <Dialog title={title} onClose={close}>
          <div className="-mx-2.5 -mt-3">{contents}</div>
          {cloud && (
            <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
              <MarkAllRead unread={unread} />
              <OpenInbox />
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}

function BellContents({ waits, news, onOpen }: { waits: InboxItem[]; news: NewsItem[]; onOpen(): void }) {
  const { letters, unread } = useInbox();
  const me = useShelf((state) => state.me?.id);
  const now = Date.now();
  const fresh = letters.filter((letter) => !letter.read).slice(0, NEW_SHOWN);
  const moreWaits = countOf(waits.slice(WAITS_SHOWN));
  const moreNew = unread - fresh.length;
  return (
    <>
      {waits.length > 0 && (
        <InboxGroup title="Waits for you">
          {waits.slice(0, WAITS_SHOWN).map((item) => (
            <li key={item.key}>
              <InboxRow item={item} onOpen={onOpen} />
            </li>
          ))}
          {moreWaits > 0 && <More>{moreWaits} more in the Inbox</More>}
        </InboxGroup>
      )}
      {fresh.length > 0 && (
        <InboxGroup title="New">
          {fresh.map((letter) => (
            <li key={letter.id}>
              <InboxRow item={letterItem(letter, me, now)} onOpen={onOpen} />
            </li>
          ))}
          {moreNew > 0 && <More>{moreNew} more in the Inbox</More>}
        </InboxGroup>
      )}
      {news.length > 0 && (
        <InboxGroup title="Since your last visit">
          {news.map((item) => (
            <li key={item.key}>
              <NewsRow item={item} onOpen={onOpen} />
            </li>
          ))}
        </InboxGroup>
      )}
      {!waits.length && !fresh.length && !news.length && <p className="px-2.5 pt-1 pb-3 text-[13.5px] text-muted-foreground">Nothing new. Everything is as you left it.</p>}
    </>
  );
}

function More({ children }: { children: ReactNode }) {
  return <li className="px-2.5 py-1.5 text-[12.5px] text-muted-foreground">{children}</li>;
}

/** What an AI did, or uncommitted work of yours: smaller than the Inbox's rows, and opening its place as they do. */
function NewsRow({ item, onOpen }: { item: NewsItem; onOpen(): void }) {
  const open = () => {
    onOpen();
    if (item.to === 'history') useApp.getState().setHistoryOpen(true);
    else if (item.to) navigate(item.to);
  };
  return (
    <button type="button" onClick={open} className="flex w-full gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[13.5px] leading-snug outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 touch:py-2.5">
      <span className="mt-[3px] flex w-3.5 shrink-0 justify-center" aria-hidden="true">
        {item.agent ? <AgentMark label="" /> : <WetDot className="mt-1" />}
      </span>
      <span>{item.text}</span>
    </button>
  );
}

/** Marks every letter read; what waits for you still does. Shown while there is one to read; where there is little room, as beside the page's tabs on a phone, by its icon alone (`narrow`). */
export function MarkAllRead({ unread, narrow = false }: { unread: number; narrow?: boolean }) {
  if (!unread) return null;
  return (
    <button type="button" onClick={() => readLetters()} className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-brand outline-none transition-colors hover:bg-brand-soft focus-visible:ring-2 focus-visible:ring-ring touch:h-11 touch:min-w-11 touch:justify-center">
      <CheckCheck className="size-4" aria-hidden="true" />
      <span className={cn(narrow && 'max-md:sr-only')}>Mark all read</span>
    </button>
  );
}

function OpenInbox() {
  return (
    <a href="/inbox" onClick={follow} className="flex h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-[13.5px] font-medium text-brand outline-none transition-colors hover:bg-brand-soft focus-visible:ring-2 focus-visible:ring-ring touch:h-11">
      Open Inbox <ArrowRight className="size-3.5" aria-hidden="true" />
    </a>
  );
}

/** What waits for you, and how much of it: in the cloud from every notebook and your invites; on a laptop, in its one notebook. */
function useWaits(cloud: boolean): { waits: InboxItem[]; count: number } {
  const inbox = useInbox();
  const info = useApp((state) => state.info);
  const notebook = useApp((state) => state.notebook);
  const rule = useReviewRule();
  if (cloud) return inbox;
  const waits = info && notebook ? waitsHere(info, notebook, rule) : [];
  return { waits, count: countOf(waits) };
}

/** Since your last visit: on Home and the pages beside it across every notebook, inside a notebook in it. */
function useNews(): NewsItem[] {
  const notebook = notebookOf(useRoute());
  const cards = useShelf((state) => state.cards);
  const lastVisit = useShelf((state) => state.lastVisit);
  const me = useShelf((state) => state.me);
  const info = useApp((state) => state.info);
  const open = useApp((state) => state.notebook);
  const before = useApp((state) => state.visitedBefore);
  const [, setTick] = useState(0);
  const now = Date.now();
  // A paragraph held for AIs stops being news when its hold ends, though nothing else changes then.
  const ends = nextHoldEnd(notebook ? info?.holds : cards.flatMap((card) => card.summary?.holds ?? []), now);
  useEffect(() => {
    if (ends === undefined) return;
    const timer = setTimeout(() => setTick((tick) => tick + 1), ends - Date.now() + 50);
    return () => clearTimeout(timer);
  }, [ends]);
  if (!notebook) return homeNews(cards, lastVisit, now, localClock, me);
  return info && open === notebook ? notebookNews(info, notebook, before, now) : [];
}
