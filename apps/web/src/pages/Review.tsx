/**
 * A commit that waits for review, on a page of its own with a link of its own (since 0.13.0, at
 * /n/<name>/review/<id> or /o/<org>/n/<name>/review/<id>; step T6a of Design: Teams, chosen from
 * previews on 2026-12-24): who asks to commit what, and every change it makes in one scroll. The card
 * in History, the bell and Home all open it.
 *
 * - Someone who can answer it approves it or sends it back with a note, and goes on to the next that
 *   waits for them. Approving puts in exactly what this page shows: it names the version it read, so
 *   a commit asked again with newer words meanwhile is refused, and the page shows those first.
 * - Whoever asked, or whose AI did, can take it back, and ask again once its paragraphs changed since.
 * - Everyone else who can see the notebook reads it, and who can answer it.
 *
 * Once it is answered, the page says how and by whom, for as long as its link is likely to be followed.
 */
import { type AnsweredCommit, type NotebookAccess, type ReviewPage, type WaitingCommit, firstLine } from '@inklog/core';
import { Check, ChevronRight, CornerUpLeft, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Notice } from '../App';
import { AnswerError, api, untilAnswered } from '../api';
import { LayoutChanges, SectionChanges } from '../components/ReviewChanges';
import { SendBack } from '../dialogs/SendBack';
import { folderName } from '../frame/NotebookTree';
import { follow } from '../frame/Rail';
import { cn } from '../lib/cn';
import { plural } from '../news';
import { alsoBy, asks, cutsText, holdsText, whoCanReview, youMayAnswer } from '../review';
import { href } from '../router';
import { cardAt } from '../spaces';
import { useApp, useLevel, useReviewRule, useShelf, useWaitingForYou } from '../store';
import { Button } from '../ui/Button';
import { Ago, Face } from '../ui/Marks';

export function Review({ id }: { id: string }) {
  const info = useApp((state) => state.info)!;
  const notebook = useApp((state) => state.notebook)!;
  const me = info.person.id;
  const level = useLevel();
  const rule = useReviewRule();
  const live = info.waiting?.find((waiting) => waiting.id === id);
  const next = useWaitingForYou().filter((waiting) => waiting.id !== id);
  const [page, setPage] = useState<ReviewPage>();
  const [missing, setMissing] = useState<string>();
  const [asked, setAsked] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  /** What sending it back left in the text, once you did. */
  const [sent, setSent] = useState<{ kept: number; out: boolean }>();
  /** The version this page showed first, so it can say that newer words came while you read. */
  const first = useRef<number>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const after = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);

  // Asked for afresh when it is asked again, when it is answered, and when what it changes is no longer the
  // difference to the last commit, or its paragraphs changed again. Until the answer, the page stays as it was.
  const head = live && info.commits[0]?.oid;
  useEffect(() => {
    const stop = new AbortController();
    untilAnswered((signal) => api.reviewPage(id, signal), stop.signal).then(
      (found) => {
        if ('waiting' in found) first.current ??= found.waiting.version;
        setPage(found);
      },
      (failure: Error) => {
        if (!stop.signal.aborted) setMissing(failure instanceof AnswerError ? 'This commit isn’t here. Its link may be wrong, or it was answered more than a month ago.' : failure.message);
      },
    );
    return () => stop.abort();
  }, [id, live?.version, live?.newer, live === undefined, head, asked]);

  const waiting = page && 'waiting' in page ? page.waiting : undefined;
  const may = waiting !== undefined && youMayAnswer(waiting, level, rule);
  const takesBack = waiting?.yours === true && !may;
  // The buttons on the card scroll away with it; the bar above then has them.
  useEffect(() => {
    const [buttons, root] = [actions.current, scroller.current];
    if (!buttons || !root) return setAway(false);
    const observer = new IntersectionObserver(([entry]) => setAway(!entry!.isIntersecting), { root });
    observer.observe(buttons);
    return () => observer.disconnect();
  }, [may || takesBack]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
      // How it stands now, whether or not it went through: an answer someone else gave first shows too.
      setAsked((times) => times + 1);
    }
  };
  // Answered: the way on takes the focus the button had.
  const answered = page && 'answered' in page ? page.answered : undefined;
  const yours = answered?.answeredBy.kind === 'person' && (me === undefined || answered.answeredBy.id === me);
  useEffect(() => {
    if (yours) after.current?.focus();
  }, [yours]);

  const back = href({ page: 'notebook', id: notebook, folder: '' });
  if (missing && !page) {
    return (
      <Notice title="Nothing to review here">
        <p>{missing}</p>
        <p>
          <a href={back} onClick={follow}>
            Back to {info.name}
          </a>
        </p>
      </Notice>
    );
  }

  const answers = waiting && (may || takesBack) && (
    <>
      {may && (
        <Button variant="primary" disabled={busy} onClick={() => void run(() => api.approve(id, waiting.version))}>
          <Check className="size-4" aria-hidden="true" /> Approve
        </Button>
      )}
      {may && (
        <Button disabled={busy} onClick={() => setSending(true)}>
          <CornerUpLeft className="size-4" aria-hidden="true" /> Send back…
        </Button>
      )}
      {takesBack && (
        <Button disabled={busy} onClick={() => void run(() => api.takeBack(id))}>
          <Undo2 className="size-4" aria-hidden="true" /> Take it back
        </Button>
      )}
    </>
  );

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-5 py-2 text-[14px] max-md:px-3">
        <nav aria-label="Where you are" className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">
          <a href={back} onClick={follow} className="truncate rounded-md px-1 py-0.5 text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            {info.name}
          </a>
          <span className="text-muted-foreground" aria-hidden="true">
            /
          </span>
          <span aria-current="page" className="shrink-0">
            Review
          </span>
        </nav>
        {/* On a wide screen, once the card's own buttons have scrolled away; a phone has them at the bottom instead. */}
        {away && answers && <div className="flex shrink-0 animate-fade items-center gap-2 max-md:hidden">{answers}</div>}
      </div>
      <div ref={scroller} className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[800px] flex-col gap-5 px-6 py-7 max-md:px-3 max-md:py-4">
          {!page ? (
            <p className="py-10 text-center text-[14px] text-muted-foreground">Opening…</p>
          ) : waiting ? (
            <>
              <section aria-label="What waits for review" className="rounded-[20px] border border-border bg-background p-5 shadow-[0_1px_2px_rgb(27_24_38/4%)] max-md:p-4">
                <Asked waiting={waiting} me={me} />
                {first.current !== undefined && waiting.version > first.current && (
                  <p className="mt-3 rounded-xl bg-brand-soft px-3 py-2 text-[13px] leading-snug" role="status">
                    It was asked again, with newer words, while you had this open. The page shows them now.
                  </p>
                )}
                <Newer waiting={waiting} may={may} busy={busy} onAskAgain={() => void run(() => api.askAgain(id))} />
                {error && (
                  <p className="mt-3 text-[13px] leading-snug text-removed" role="alert">
                    {error}
                  </p>
                )}
                {!may && <WhoAnswers notebook={notebook} />}
                {answers && (
                  <div ref={actions} className="mt-4 flex flex-wrap justify-end gap-2 max-md:hidden">
                    {answers}
                  </div>
                )}
              </section>
              <div className="rounded-[20px] border border-border bg-background">
                {'sections' in page && page.sections.map((section) => <SectionChanges key={section.id || 'instructions'} section={section} folder={section.folder ? folderName(info.tree, section.folder) : ''} notebook={notebook} />)}
                {'layout' in page && page.layout.length > 0 && <LayoutChanges lines={page.layout} />}
              </div>
            </>
          ) : (
            answered && (
              <section ref={after} tabIndex={-1} aria-label="How it was answered" className="rounded-[20px] border border-border bg-background p-6 outline-none max-md:p-4" role="status">
                <Answered answered={answered} me={me} sent={sent} />
              </section>
            )
          )}
          <Next waiting={next} notebook={notebook} answered={answered !== undefined} name={info.name} />
        </div>
      </div>
      {answers && <div className="flex shrink-0 justify-end gap-2 border-t border-border bg-background px-3 py-2.5 md:hidden [&>button]:flex-1">{answers}</div>}
      {sending && waiting && (
        <SendBack
          waiting={waiting}
          onClose={() => setSending(false)}
          onSent={(done) => {
            setSent(done);
            setSending(false);
            setAsked((times) => times + 1);
          }}
        />
      )}
    </main>
  );
}

/** Who asks to commit what: the message whole, how much it holds and when it was asked, and what it cuts. */
function Asked({ waiting, me }: { waiting: WaitingCommit; me: string | undefined }) {
  const login = useShelf((state) => state.me?.login);
  const { who, asks: verb } = asks(waiting.by, me);
  const agent = waiting.by.kind === 'agent';
  const title = firstLine(waiting.message, 200);
  const more = waiting.message.trim().split('\n').slice(1).join('\n').trim();
  const cuts = cutsText(waiting.reasons);
  return (
    <>
      <p className="flex items-center gap-2 text-[13.5px]">
        <Face name={waiting.by.name} agent={agent} login={who === 'You' ? login : undefined} size={26} className="ring-0" />
        <span className="min-w-0">
          <strong className={cn('font-semibold', agent && 'text-agent')}>{who}</strong> {verb} to commit
        </span>
      </p>
      <h1 className="mt-2 text-[20px] leading-snug font-semibold tracking-[-0.02em] break-words max-md:text-[18px]">“{title}”</h1>
      {more && <p className="mt-1.5 text-[14px] leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">{more}</p>}
      <p className="mt-2 text-[13.5px] text-muted-foreground">
        {holdsText(waiting, 'count')}
        {alsoBy(waiting, me)}, <Ago at={waiting.at} />
      </p>
      {cuts && <p className="mt-1.5 text-[13.5px] font-medium text-removed">{cuts}</p>}
    </>
  );
}

/** Some of its paragraphs changed again since it was asked: those words aren't in it, and whoever asked can take them in. */
function Newer({ waiting, may, busy, onAskAgain }: { waiting: WaitingCommit; may: boolean; busy: boolean; onAskAgain(): void }) {
  if (!waiting.newer) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted px-3 py-2 text-[13px] leading-snug">
      <p className="min-w-0 flex-1 basis-[260px]">
        {waiting.newer === 1 ? '1 of its paragraphs changed' : `${waiting.newer} of its paragraphs changed`} again since it was asked for. Those words aren’t in it: they stay uncommitted.
      </p>
      {waiting.yours && (
        <Button size="sm" disabled={busy} onClick={onAskAgain}>
          {may ? 'Take them in' : 'Ask again with them'}
        </Button>
      )}
    </div>
  );
}

/** For someone who can't answer it: who can, by name when the notebook's Share says. */
function WhoAnswers({ notebook }: { notebook: string }) {
  const card = useShelf((state) => cardAt(state.cards, notebook));
  const me = useShelf((state) => state.me?.id);
  const [access, setAccess] = useState<NotebookAccess>();
  useEffect(() => {
    if (!card) return;
    let current = true;
    api.access(card.id).then(
      (loaded) => current && setAccess(loaded),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [card?.id]);
  return <p className="mt-3 border-t border-border pt-3 text-[13px] text-muted-foreground">{whoCanReview(access, me) ?? 'Someone who can review this notebook'} can approve it or send it back.</p>;
}

/** How it was answered, by whom and when: the number it went in as, or the note it was sent back with. */
function Answered({ answered, me, sent }: { answered: AnsweredCommit; me: string | undefined; sent?: { kept: number; out: boolean } }) {
  const { how, message, by, answeredBy, at, number, note, out } = answered;
  const you = answeredBy.kind === 'person' && (me === undefined || answeredBy.id === me);
  const who = you ? 'You' : answeredBy.name;
  const what = how === 'approved' ? 'approved it' : how === 'sent-back' ? 'sent it back' : how === 'taken-back' ? 'took it back' : 'deleted what it changed';
  const asker = asks(by, me).who;
  return (
    <>
      <p className="flex items-center gap-2 text-[13.5px]">
        <span className={cn('grid size-[26px] shrink-0 place-items-center rounded-full', how === 'approved' ? 'bg-added/12 text-added' : 'bg-secondary text-muted-foreground')} aria-hidden="true">
          {how === 'approved' ? <Check className="size-4" strokeWidth={2.6} /> : <CornerUpLeft className="size-4" />}
        </span>
        <span>
          <strong className="font-semibold">{who}</strong> {what}, <Ago at={at} />
        </span>
      </p>
      <h1 className="mt-2 text-[20px] leading-snug font-semibold tracking-[-0.02em] break-words max-md:text-[18px]">“{firstLine(message, 200)}”</h1>
      <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">
        {how === 'approved' ? (
          <>
            {number ? `It went in as #${number}. ` : 'The last commit had all of it already. '}
            {asker === 'You' ? 'You stay' : `${asker} stays`} its writer{you && by.kind === 'person' && asker === 'You' ? '.' : `, and ${you ? 'you are' : `${who} is`} named as its reviewer.`}
          </>
        ) : how === 'sent-back' ? (
          out ? (
            `Its changes were taken out of the text${sent?.kept ? `, but for ${sent.kept} that changed again since` : ''}.`
          ) : (
            'Its words stayed in the notebook, uncommitted.'
          )
        ) : how === 'taken-back' ? (
          'Its words are uncommitted changes again, like any others.'
        ) : (
          'So there is nothing left to review.'
        )}
      </p>
      {note && <blockquote className="mt-3 border-l-[3px] border-border pl-3 text-[14px] leading-relaxed break-words whitespace-pre-wrap">{note}</blockquote>}
      {how === 'approved' && number !== undefined && (
        <Button size="sm" className="mt-4" onClick={() => useApp.getState().setHistoryOpen(true)}>
          Open History
        </Button>
      )}
    </>
  );
}

/** The next commit that waits for you, and how many more do; once this one is answered and nothing does, the way back. */
function Next({ waiting, notebook, answered, name }: { waiting: WaitingCommit[]; notebook: string; answered: boolean; name: string }) {
  const [next] = waiting;
  const link = 'inline-flex items-center gap-1 rounded-md text-[14px] font-medium text-brand outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11';
  if (!next) {
    if (!answered) return null;
    return (
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[13.5px] text-muted-foreground">
        Nothing else waits for you here.
        <a className={link} href={href({ page: 'notebook', id: notebook, folder: '' })} onClick={follow}>
          Back to {name}
        </a>
      </p>
    );
  }
  return (
    <p className="flex min-w-0 flex-col items-end gap-0.5 px-1 text-right">
      <a className={link} href={href({ page: 'review', id: notebook, review: next.id })} onClick={follow}>
        Next: {waiting.length} more {waiting.length === 1 ? 'waits' : 'wait'} for you <ChevronRight className="size-4" aria-hidden="true" />
      </a>
      <span className="max-w-full truncate text-[12.5px] text-muted-foreground">“{firstLine(next.message)}”</span>
    </p>
  );
}
