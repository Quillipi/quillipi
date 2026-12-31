/**
 * The Inbox (since 0.13.1, at /inbox; step T6b of Design: Teams, its panel and page chosen from
 * previews on 2026-12-24): what waits for you on top, until someone answers it, and under it your
 * letters by day, kept 90 days, in all or by a tab: Reviews, Invites or AIs. It spans every space, as
 * Agents does, and is live: a new letter comes in at the top, and one read on another device is read
 * here. Every page has the newest letters; older ones come as you ask for them.
 */
import { INBOX_DAYS, type Letter } from '@inklog/core';
import { Inbox as InboxIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Problem } from '../App';
import { api } from '../api';
import { InboxGroup, InboxRow } from '../components/InboxRows';
import { MarkAllRead } from '../frame/Bell';
import { Band, TopBar } from '../frame/TopBar';
import { NO_LETTERS, type Tab, byDay, countOf, letterItem, lettersIn, withNewest, withOlder, withRead } from '../inbox';
import { loadHome, readLetters, useInbox, useShelf } from '../store';
import { Button } from '../ui/Button';
import { SettingsTabs, useSettingsTab } from '../ui/Settings';
import { Context } from './Home';

const TABS: readonly { tab: Tab; label: string }[] = [
  { tab: 'all', label: 'All' },
  { tab: 'reviews', label: 'Reviews' },
  { tab: 'invites', label: 'Invites' },
  { tab: 'ais', label: 'AIs' },
];

/** What each tab is for, where it has nothing yet. */
const EMPTY: Record<Tab, { title: string; text: string }> = {
  all: { title: 'Nothing here yet', text: `Commits to review, invites, and what people do that concerns you come here, and stay for ${INBOX_DAYS} days.` },
  reviews: { title: 'No reviews', text: 'Commits that wait for you to review them come here, and how yours were answered.' },
  invites: { title: 'No invites, and no news of people', text: 'Invites to organizations come here, with who joined or left yours, and changes to what you may do.' },
  ais: { title: 'No news of AIs', text: 'An AI that connects to your account, or starts working in an organization you run, is told of here.' },
};

/** A tab with fewer of the newest letters than this asks for older ones by itself. */
const ENOUGH = 10;

export function Inbox() {
  const { waits, count, unread, known } = useInbox();
  const me = useShelf((state) => state.me?.id);
  const [error, setError] = useState<Error>();
  const [tab, choose] = useSettingsTab(TABS);
  const { letters, more, busy, loadMore, read } = useLetters(tab);
  const now = Date.now();

  useEffect(() => {
    loadHome().catch(setError);
  }, []);
  if (error) return <Problem error={error} />;

  const waiting = waits.filter((item) => tab === 'all' || item.tab === tab);
  const days = byDay(letters.map((letter) => letterItem(letter, me, now)), now);
  const nothing = !waiting.length && !days.length && !more;
  const waitingIn = (each: Tab) => countOf(waits.filter((item) => item.tab === each));

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <TopBar>
        <Context
          icon={<InboxIcon className="size-[19px] text-muted-foreground" />}
          title="Inbox"
          heading
          figure={
            known && (count || unread ? (
              <>
                {count > 0 && (
                  <>
                    <strong>{count}</strong> {count === 1 ? 'waits' : 'wait'}
                    <span className="max-md:sr-only"> for you</span>
                  </>
                )}
                {count > 0 && unread > 0 && ', '}
                {unread > 0 && (
                  <>
                    <strong>{unread}</strong> new
                  </>
                )}
              </>
            ) : (
              'Nothing new'
            ))
          }
        />
      </TopBar>
      <Band className="flex-nowrap">
        <SettingsTabs label="Inbox" tabs={TABS.map((each) => ({ ...each, count: waitingIn(each.tab) }))} shown={tab} onChoose={choose} />
        <span className="flex-1" />
        <MarkAllRead unread={unread} narrow />
      </Band>
      <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-${tab}`} className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[760px] flex-col gap-2 px-4 py-4 max-md:px-1.5">
          {!known ? (
            <Skeleton />
          ) : (
            <>
              {waiting.length > 0 && (
                <InboxGroup title="Waits for you" heading="h2">
                  {waiting.map((item) => (
                    <li key={item.key}>
                      <InboxRow item={item} roomy />
                    </li>
                  ))}
                </InboxGroup>
              )}
              {days.map(({ day, items }) => (
                <InboxGroup key={day} title={day} heading="h2">
                  {items.map((item) => (
                    <li key={item.key}>
                      <InboxRow item={item} onRead={read} roomy />
                    </li>
                  ))}
                </InboxGroup>
              ))}
              {more && (
                <Button className="mt-2 self-center" disabled={busy} onClick={() => void loadMore()}>
                  {busy ? 'Getting older ones…' : 'Show older ones'}
                </Button>
              )}
              {nothing && (
                <section aria-label={EMPTY[tab].title} className="mt-3 grid place-items-center rounded-[24px] border border-dashed border-border px-6 py-14 text-center">
                  <InboxIcon className="size-7 text-faint" aria-hidden="true" />
                  <h2 className="mt-3 text-[16px] font-semibold tracking-[-0.015em]">{EMPTY[tab].title}</h2>
                  <p className="mt-1 max-w-sm text-[13.5px] text-muted-foreground">{EMPTY[tab].text}</p>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

/** Rows where the letters will be, until the library's connection brings them. */
function Skeleton() {
  return (
    <div role="status" aria-label="Opening your Inbox" className="flex flex-col gap-1 pt-4">
      {[62, 48, 70, 54].map((width) => (
        <div key={width} className="flex gap-3 px-2.5 py-2.5">
          <span className="size-[30px] shrink-0 animate-pulse rounded-full bg-secondary" />
          <span className="flex flex-1 flex-col gap-2 pt-1">
            <span className="h-3 animate-pulse rounded bg-secondary" style={{ width: `${width}%` }} />
            <span className="h-2.5 w-1/4 animate-pulse rounded bg-secondary" />
          </span>
        </div>
      ))}
    </div>
  );
}

/** One tab's letters: the newest, which the library keeps live, and older ones as they are asked for (inbox.ts keeps them in order). */
function useLetters(tab: Tab): { letters: Letter[]; more: boolean; busy: boolean; loadMore(): Promise<void>; read(id: number): void } {
  const { letters: newest, older, unread } = useInbox();
  const [page, setPage] = useState(NO_LETTERS);
  const [busy, setBusy] = useState(false);
  const { letters, to, more } = lettersIn(tab, page, { letters: newest, older });

  useEffect(() => setPage((before) => withNewest(before, newest)), [newest]);
  // Mark all read, here or on another device, reads the older ones too.
  useEffect(() => {
    if (!unread) setPage((before) => withRead(before));
  }, [unread]);

  const loadMore = async () => {
    setBusy(true);
    try {
      const got = await api.letters({ before: to, ...(tab === 'all' ? {} : { tab }) });
      setPage((before) => withOlder(before, tab, to, got));
    } catch {
      // Not reached just now: the button is there to press again.
    } finally {
      setBusy(false);
    }
  };
  // Few of the newest may be in a tab, so it asks for its older ones by itself, once.
  const short = more && tab !== 'all' && !page.back[tab] && letters.length < ENOUGH;
  useEffect(() => {
    if (short) void loadMore();
  }, [short, tab]);

  const read = (id: number) => {
    setPage((before) => withRead(before, id));
    readLetters(id);
  };
  return { letters, more, busy, loadMore, read };
}
