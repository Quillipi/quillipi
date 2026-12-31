/**
 * The app: it learns which Quillipi serves it (the cloud, with many notebooks, or the laptop, with
 * one), then shows the page the address names inside the frame (frame/Frame.tsx).
 */
import { Check, Copy } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { daysLeft } from '@inklog/core';
import { AnswerError, type Closed, Deleted, InviteNeeded, LibraryLive, Live, NoAccess, SetupNeeded, SignInNeeded, api, setNotebook, untilAnswered, whenMoved, whichHost } from './api';
import { usePageName } from './aloud';
import { TabBar } from './components/Tabs';
import { moveDrafts, unsavedWords } from './editor/drafts';
import { Frame } from './frame/Frame';
import { FollowBar, FollowingHere, HereAloud } from './components/People';
import { resetHere, useHere } from './here';
import { HISTORY_OVER, HistoryPanel } from './frame/HistoryPanel';
import { TopBar } from './frame/TopBar';
import { startServiceWorker } from './installable';
import { signOut } from './sign-out';
import { copy } from './lib/copy';
import { useMatches } from './lib/media';
import { LiveContext } from './live-context';
import { pageName } from './page-name';
import { Agents } from './pages/Agents';
import { Deleted as RecentlyDeleted } from './pages/Deleted';
import { Home } from './pages/Home';
import { Inbox } from './pages/Inbox';
import { NotebookSettings } from './pages/NotebookSettings';
import { OrgSettings } from './pages/OrgSettings';
import { Overview } from './pages/Overview';
import { Review } from './pages/Review';
import { SectionPage } from './pages/SectionPage';
import { href, inNotebook, navigate, notebookOf, orgOf, parseRoute, useRoute } from './router';
import { rememberSpace, spansSpaces } from './spaces';
import { rememberNotebook, useApp, useShelf } from './store';
import { Button } from './ui/Button';
import { Ago } from './ui/Marks';
import { watchWho } from './who';

export function App() {
  const [error, setError] = useState<Error>();
  const host = useShelf((state) => state.host);
  const route = useRoute();

  useEffect(() => {
    let library: LibraryLive | undefined;
    let stopWatching: (() => void) | undefined;
    whichHost().then((found) => {
      if (found.kind === 'laptop') {
        // The laptop serves one notebook, so its pages are the start.
        if (!notebookOf(route)) navigate({ page: 'notebook', id: found.notebook.id, folder: '' }, { replace: true });
        useShelf.setState({ host: 'laptop' });
        return;
      }
      useShelf.setState({ host: 'cloud', me: found.me });
      if (found.me.id) stopWatching = watchWho(found.me.id);
      void startServiceWorker();
      const shelf = useShelf.getState();
      library = new LibraryLive((message) => {
        if (message.type === 'cards') shelf.setCards(message.cards);
        else if (message.type === 'card') shelf.putCard(message.card);
        else if (message.type === 'removed') shelf.removeCard(message.id);
        else if (message.type === 'ai') shelf.setAiConnected(message.name);
        // Your organizations (since 0.9.0): all when the connection opens, then each change.
        else if (message.type === 'orgs') shelf.setOrgs(message.orgs);
        else if (message.type === 'org') shelf.putOrg(message.org);
        else if (message.type === 'org-removed') shelf.removeOrg(message.id);
        // What you may restore from Recently deleted, all of it, after any change there (since 0.10.3).
        else if (message.type === 'deleted') shelf.setDeleted(message.items);
        // Your Inbox (since 0.13.1): when the connection opens and after any change to your letters or invites.
        else if (message.type === 'inbox') shelf.setInbox(message.inbox);
        else if (message.type === 'invites') {
          if (message.none) shelf.setInvites([]);
          else api.invites().then(({ invites }) => shelf.setInvites(invites), () => {});
        }
        // Quillipi closed it on purpose (since 0.9.1): you signed out everywhere, or may not come in any more.
      }, shelf.setClosed);
    }, setError);
    return () => {
      library?.close();
      stopWatching?.();
    };
    // Once per page load: the host doesn't change.
  }, []);

  const closed = useShelf((state) => state.closed);
  // The notebook open when it closed, if any, whose words not saved yet are offered to copy.
  const open = useApp((state) => state.notebook);
  if (error) return <Problem error={error} full />;
  if (!host) return <Notice full>Opening…</Notice>;
  if (closed) return <ClosedNotice closed={closed} notebook={open} full out />;
  return (
    <Frame>
      <Page />
    </Frame>
  );
}

function Page() {
  const route = useRoute();
  const host = useShelf((state) => state.host);
  const id = notebookOf(route);
  const slug = orgOf(route);
  const info = useApp((state) => (state.notebook === id ? state.info : undefined));
  const orgs = useShelf((state) => state.orgs);
  const { name, within } = pageName(route, { info, orgs });
  usePageName(name, within);
  // The space you are in is remembered for pages that span every space, such as Agents.
  useEffect(() => {
    if (!spansSpaces(route) && route.page !== 'unknown') rememberSpace(slug);
  }, [route.page, slug]);
  // Home's Undo line, after deleting something, lasts until you leave that Home (since 0.10.3).
  useEffect(() => {
    const just = useShelf.getState().justDeleted;
    if (just && href(route) !== just.home) useShelf.getState().setJustDeleted(undefined);
  }, [route]);
  if (route.page === 'home' && host === 'cloud') return <Home key={route.org ?? ''} />;
  if (route.page === 'settings' && host === 'cloud') return <OrgSettings slug={route.org} />;
  if (route.page === 'deleted' && host === 'cloud') return <RecentlyDeleted key={route.org ?? ''} />;
  if (route.page === 'agents' && host === 'cloud') return <Agents />;
  if (route.page === 'inbox' && host === 'cloud') return <Inbox />;
  if (!id) return <NotFound />;
  return (
    <OpenNotebook id={id}>
      {route.page === 'section' ? (
        <SectionPage key={`${id}/${route.section}`} section={route.section} />
      ) : route.page === 'review' ? (
        <Review key={`${id}/${route.review}`} id={route.review} />
      ) : route.page === 'notebook-settings' ? (
        <NotebookSettings key={id} />
      ) : (
        <Overview key={`${id}/${route.page === 'notebook' ? route.folder : ''}`} folder={route.page === 'notebook' ? route.folder : ''} />
      )}
    </OpenNotebook>
  );
}

/**
 * Opens a notebook for the pages inside it: its info, kept live over its own connection, which
 * closes when the address leaves the notebook. The live connection is shared by every page in it.
 */
function OpenNotebook({ id, children }: { id: string; children: ReactNode }) {
  const [error, setError] = useState<Error>();
  const [live, setLive] = useState<Live>();
  const [closed, setClosed] = useState<Closed>();
  const info = useApp((state) => state.info);
  const open = useApp((state) => state.notebook);

  useEffect(() => {
    setNotebook(id);
    useApp.getState().openNotebook(id);
    rememberNotebook(id);
    setError(undefined);
    setClosed(undefined);
    // Opened by its address from before it moved, or by its room: the address bar gets the one it has now (since 0.9.1).
    whenMoved((address) => {
      if (useApp.getState().notebook !== id || address === id) return;
      const route = parseCurrent();
      if (!inNotebook(route)) return;
      // Words this device kept under the old address follow it, so they come back at the new one.
      try {
        moveDrafts(localStorage, id, address);
      } catch {
        // a browser that keeps nothing kept none
      }
      navigate({ ...route, id: address }, { replace: true });
    });
    const { setInfo, setOnline } = useApp.getState();
    resetHere();
    const connection = new Live(id, setOnline);
    setLive(connection);
    api.repo().then(setInfo, (failure: Error) => {
      connection.close();
      // Deleted (since 0.10.3): as when Quillipi closes a notebook on purpose, the side panel lists its space's notebooks.
      if (failure instanceof Deleted) useApp.setState({ ended: true });
      setError(failure);
    });
    // Opening the notebook is a visit; the answer says when the one before was, for the bell.
    api.visit().then(
      ({ before }) => useApp.getState().notebook === id && useApp.setState({ visitedBefore: before }),
      () => {},
    );
    // After the connection came back, or the page did after a while away: the notebook's info again,
    // tried until Quillipi answers, since a phone's first moments back online often fail.
    let catchingUp: AbortController | undefined;
    const catchUp = () => {
      catchingUp?.abort();
      const current = (catchingUp = new AbortController());
      untilAnswered((signal) => api.repo(signal), current.signal).then(
        (fresh) => useApp.getState().notebook === id && setInfo(fresh),
        () => {},
      );
    };
    // The AIs at work here come with the notebook's info, however it came (since 0.12.1).
    const stopAis = useApp.subscribe((state, before) => state.info !== before.info && useHere.getState().setAis(state.info?.ais ?? [], state.infoAt));
    const stop = connection.subscribe((event) => {
      if (event.type === 'repo') {
        // News on the live connection is as fresh as an answer to a call that started before it.
        catchingUp?.abort();
        setInfo(event.info);
      }
      // Who has the notebook open, and where (since 0.12.0).
      if (event.type === 'presence') useHere.getState().set(event.here);
      if (event.type === 'connected' || event.type === 'back') catchUp();
      // Quillipi closed it on purpose: you left, were removed, or signed out everywhere (since 0.9.1),
      // or can't see it any more (since 0.10.0). Its info goes too, so the side panel neither lists
      // its sections nor offers to change it; it lists its space's notebooks instead (since 0.10.2).
      if (event.type === 'closed') {
        catchingUp?.abort();
        setClosed(event);
        useApp.setState({ info: undefined, ended: true });
      }
    });
    return () => {
      stop();
      stopAis();
      catchingUp?.abort();
      connection.close();
      resetHere();
      whenMoved(undefined);
    };
  }, [id]);

  // Everyone else in the notebook sees which section you have open (since 0.12.0).
  const route = useRoute();
  const section = route.page === 'section' ? route.section : undefined;
  useEffect(() => live?.here(section), [live, section]);

  // An AI's work in progress starts unticked for 2 minutes; when that ends, the notebook is asked
  // again, so the History panel and the margin tick it without waiting for the next change.
  const working = info?.pending.reduce((soonest, change) => Math.min(soonest, change.working ?? Infinity), Infinity) ?? Infinity;
  const infoAt = useApp((state) => state.infoAt);
  useEffect(() => {
    if (!Number.isFinite(working)) return;
    const timer = setTimeout(
      () =>
        void api.repo().then(
          (fresh) => useApp.getState().notebook === id && useApp.getState().setInfo(fresh),
          () => {},
        ),
      Math.max(0, working - (Date.now() - infoAt)) + 250,
    );
    return () => clearTimeout(timer);
  }, [id, working, infoAt]);

  if (closed) return <ClosedNotice closed={closed} notebook={id} full={false} />;
  if (error) return <Problem error={error} notebook={id} />;
  if (!info || !live || open !== id) return <Notice bar>Opening…</Notice>;
  return (
    <LiveContext.Provider value={live}>
      <NotebookDesk>{children}</NotebookDesk>
      <FollowingHere notebook={id} />
      <HereAloud />
    </LiveContext.Provider>
  );
}

/**
 * Inside a notebook: the bar of tabs across the top, under it the overview or the open section,
 * and beside that the History panel.
 */
function NotebookDesk({ children }: { children: ReactNode }) {
  // Where History lies over the page, the page waits behind it (since 0.14.0).
  const over = useMatches(HISTORY_OVER);
  const history = useApp((state) => state.historyOpen);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TabBar />
      <FollowBar />
      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col" inert={over && history}>
          {children}
        </div>
        <HistoryPanel />
      </div>
    </div>
  );
}

/**
 * A few words in place of a page: while it opens, or when it can't. In place of the whole app
 * (`full`), before the frame is drawn; in place of a page of its own (`bar`), under the top bar, so
 * the bell and you are there as on any other (since 0.14.0); or else inside an open notebook, whose
 * own bar is above it.
 */
export function Notice({ title, children, full = false, bar = false }: { title?: string; children: ReactNode; full?: boolean; bar?: boolean }) {
  return (
    <main className={full ? 'grid h-dvh place-items-center bg-desk p-6' : 'flex min-h-0 flex-1 flex-col'}>
      {bar && <TopBar />}
      <div className={full ? undefined : 'grid min-h-0 flex-1 place-items-center overflow-y-auto p-6'}>
        <div className="max-w-md text-center">
          {title && <h1 className="mb-2 text-[20px] font-semibold tracking-[-0.02em]">{title}</h1>}
          <div className="flex flex-col gap-2 text-[14px] leading-relaxed text-muted-foreground [&_a]:font-medium [&_a]:text-brand [&_a]:hover:underline">{children}</div>
        </div>
      </div>
    </main>
  );
}

function NotFound() {
  return (
    <Notice title="Nothing is here" bar>
      <p>This address doesn’t lead to a notebook or a page of Quillipi.</p>
      <p>
        <a href="/">Go to the start</a>
      </p>
    </Notice>
  );
}

/** The route the address names now, read afresh (for a change made outside React). */
function parseCurrent() {
  return parseRoute(location.pathname);
}

/**
 * Quillipi closed a page's connection on purpose (since 0.9.1). Signed out everywhere: sign in
 * again. Out of an organization, or of this Quillipi: why, and any words this device still keeps
 * that the notebook never got, to copy before going.
 */
/**
 * Why a page closed: signed out everywhere, or access ended. `out` is for someone let out of every
 * organization here, who can't come in at all, so Sign out is offered rather than Home (since 0.9.2).
 */
function ClosedNotice({ closed, notebook, full, out = false }: { closed: Closed; notebook?: string; full: boolean; out?: boolean }) {
  if (closed.signedOut) {
    return (
      <Notice title="You’re signed out" full={full} bar={!full}>
        <p>{closed.reason}</p>
        <p>
          <a href={`/signin?next=${encodeURIComponent(location.pathname)}`}>Sign in again</a>
        </p>
      </Notice>
    );
  }
  return (
    <Notice title="You can’t open this any more" full={full} bar={!full}>
      <p>{closed.reason}</p>
      {notebook && <Unsaved notebook={notebook} />}
      <p>
        {out ? (
          <button type="button" className="font-medium text-brand hover:underline" onClick={() => void signOut()}>
            Sign out
          </button>
        ) : (
          <HomeLink />
        )}
      </p>
    </Notice>
  );
}

/**
 * The way on from a page that closed (since 0.10.2, from T3a's live check): to the Home of the
 * organization its notebook was in, while you are still in it; else to your own.
 */
function HomeLink() {
  const route = useRoute();
  const slug = orgOf(route);
  const org = useShelf((state) => (slug ? state.orgs.find((each) => each.slug === slug) : undefined));
  return <a href={org ? href({ page: 'home', org: org.slug }) : href({ page: 'home' })}>{org ? `Go to ${org.name}’s Home` : 'Go to your Home'}</a>;
}

/** Words this device keeps that the notebook never got, each section's with Copy (since 0.9.1). */
export function Unsaved({ notebook }: { notebook: string }) {
  const [copied, setCopied] = useState<string>();
  let found: { section: string; text: string }[] = [];
  try {
    found = unsavedWords(localStorage, notebook, useShelf.getState().me?.id);
  } catch {
    // a browser that keeps nothing kept none
  }
  if (!found.length) return null;
  return (
    <div className="mt-2 flex flex-col gap-2 text-left">
      <p>These words weren’t saved before your access ended. They stay on this device; copy them now:</p>
      {found.map(({ section, text }) => (
        <div key={section} className="rounded-xl border border-border bg-surface p-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-[12.5px] font-medium text-foreground">{section}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void copy(text).then(
                  () => setCopied(section),
                  () => setCopied(undefined),
                )
              }
            >
              {copied === section ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />} {copied === section ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p className="max-h-32 overflow-y-auto text-[13px] whitespace-pre-wrap text-foreground">{text}</p>
        </div>
      ))}
    </div>
  );
}

/** Why a page couldn't open; `full` when it stands for the whole app, before the frame is drawn. */
export function Problem({ error, full = false, notebook }: { error: Error; full?: boolean; notebook?: string }) {
  if (error instanceof SignInNeeded || error instanceof SetupNeeded || error instanceof InviteNeeded) return <Notice full>{error.message}</Notice>;
  if (error instanceof Deleted) return <DeletedHere error={error} full={full} />;
  // Out of an organization, or of this Quillipi (since 0.9.1): why, and where to go.
  if (error instanceof NoAccess) {
    return (
      <Notice title="You can’t open this any more" full={full} bar={!full}>
        <p>{error.message}</p>
        {notebook && <Unsaved notebook={notebook} />}
        <p>{error.signedOut ? <a href="/signin">Sign in with another account</a> : <HomeLink />}</p>
      </Notice>
    );
  }
  if (error instanceof AnswerError) {
    return (
      <Notice title="Quillipi couldn’t open this" full={full} bar={!full}>
        <p>{error.message}</p>
      </Notice>
    );
  }
  return <Unreachable full={full} />;
}

/**
 * A notebook that was deleted (since 0.10.3), to someone who could see it: who deleted it and when,
 * for how much longer it can be restored and by whom, and for those who may, the way to Recently
 * deleted.
 */
function DeletedHere({ error, full }: { error: Deleted; full: boolean }) {
  const route = useRoute();
  const slug = orgOf(route);
  const org = useShelf((state) => (slug ? state.orgs.find((each) => each.slug === slug) : undefined));
  const { kind, title, org: orgName, by, at, until, restore } = error.notice;
  const days = daysLeft(until, Date.now());
  const time = `for ${days === 1 ? '1 more day' : `${days} more days`}`;
  // A notebook of an organization you are still in waits in its Recently deleted; anything else in your own.
  const there = href({ page: 'deleted', ...(kind === 'notebook' && org ? { org: org.slug } : {}) });
  return (
    <Notice title={kind === 'org' ? `${orgName ?? title} was deleted` : `${title} was deleted`} full={full} bar={!full}>
      <p>
        {by} deleted {kind === 'org' ? `${orgName ?? title}, with its notebooks,` : 'it'} <Ago at={at} />.{' '}
        {restore ? `You can restore it from Recently deleted ${time}.` : kind === 'org' ? `Its Owners can restore it ${time}.` : `People with Full access to it can restore it ${time}.`}
      </p>
      <p className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        {restore && <a href={there}>Go to Recently deleted</a>}
        <HomeLink />
      </p>
    </Notice>
  );
}

/**
 * An organization's address, when it is none of yours: for someone who was in it, what became of it
 * (since 0.13.1): deleted, who by, and until when it can come back, or that they left or were
 * removed. To anyone else nothing is here, whether or not there is such an organization.
 */
export function NoOrgHere({ slug }: { slug: string }) {
  const [why, setWhy] = useState<Error>();
  useEffect(() => {
    api.whyNoOrg(slug).catch(setWhy);
  }, [slug]);
  if (!why) return <Notice bar>Opening…</Notice>;
  const nothing = why instanceof AnswerError && !(why instanceof Deleted) && !(why instanceof NoAccess);
  if (!nothing) return <Problem error={why} />;
  return (
    <Notice title="Nothing is here" bar>
      <p>This organization isn’t one of yours, or its address changed.</p>
      <p>
        <HomeLink />
      </p>
    </Notice>
  );
}

/** How often a page that couldn't reach Quillipi quietly asks again. */
const ASK_AGAIN_MS = 10_000;

/**
 * Quillipi didn't answer. An installed app has no reload button, so this page has its own, and it
 * opens again by itself: when the device is back online, or when Quillipi answers a quiet question
 * (a device can think it is online while Quillipi can't be reached).
 */
function Unreachable({ full }: { full: boolean }) {
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const back = () => location.reload();
    const away = () => setOnline(false);
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      fetch('/api/me', { cache: 'no-store' }).then(back, () => {});
    };
    const timer = setInterval(ask, ASK_AGAIN_MS);
    window.addEventListener('online', back);
    window.addEventListener('offline', away);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', back);
      window.removeEventListener('offline', away);
    };
  }, []);

  return (
    <Notice title={online ? 'Quillipi isn’t reachable' : 'You’re offline'} full={full} bar={!full}>
      <p>{online ? 'Check your connection, or that Quillipi is still running. It tries again by itself.' : 'Quillipi opens again by itself when this device is connected.'}</p>
      <p className="mt-2">
        <Button variant="outline" onClick={() => location.reload()}>
          Try again
        </Button>
      </p>
    </Notice>
  );
}
