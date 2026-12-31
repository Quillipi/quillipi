/** One open section: the live editor with its margin, or the File, AI or past-commit view of it. */
import { type Actor, type Block, type SectionData, type Spot, can, removalKey, sameBlocks, stagedBlocks, takeBack } from '@inklog/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Said } from '../aloud';
import { type Live, api, snapshot, untilAnswered } from '../api';
import type { Editor } from '@tiptap/core';
import { Carets } from '../editor/Carets';
import { FROM_ELSEWHERE, blocksToDoc, docToBlocks, showBlocks, touchedBlocks } from '../editor/convert';
import { type SectionDraft, drafts } from '../editor/drafts';
import { type OwnMoves, watchMoves } from '../editor/following';
import { Margin } from '../editor/Margin';
import { posOf } from '../editor/presence';
import { editorExtensions, namedAs } from '../editor/schema';
import { SectionSync } from '../editor/sync';
import { TogetherInSection } from '../editor/together';
import { Notice, Unsaved } from '../App';
import { isMine, useHere, watched } from '../here';
import { stillness } from '../lib/motion';
import { showsBlocks } from '../show-block';
import { useApp, useCan, useShelf } from '../store';
import type { Heading } from '../tree/model';
import { AgentView } from './AgentView';
import { Breadcrumb } from './Breadcrumb';
import { CommitView } from './CommitView';
import { FileView } from './FileView';
import { SelectionMenu } from './SelectionMenu';
import { Toolbar } from './Toolbar';

export function SectionView({ id, live }: { id: string; live: Live }) {
  const [opened, setOpened] = useState<Opened>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const stop = new AbortController();
    openSection(id, stop.signal).then(setOpened, (failure: Error) => !stop.signal.aborted && setError(failure.message));
    return () => stop.abort();
  }, [id]);
  if (error) return <Notice title="This section couldn’t be opened">{error}</Notice>;
  if (!opened) {
    return (
      <>
        <Toolbar onError={() => {}} />
        <Notice>Opening…</Notice>
      </>
    );
  }
  return <LiveSection id={id} opened={opened} live={live} />;
}

/** A section as it opens: Quillipi's text, and words this device kept for it, if any. */
interface Opened {
  initial: SectionData;
  /** What the page starts with: Quillipi's text, with the kept words taken back. */
  shown: Block[];
  pins: Map<string, Block>;
  /** This window's draft of the section, which keeps the words from now on. */
  draft?: SectionDraft;
  /** The drafts taken back, which go once this window keeps their words. */
  taken: string[];
}

/** Opens a section, tried until Quillipi answers, with any words kept on this device merged in (since 0.7.2). */
async function openSection(id: string, signal: AbortSignal): Promise<Opened> {
  const initial = await untilAnswered((attempt) => api.section(id, attempt), signal);
  const notebook = useApp.getState().notebook ?? '';
  const kept = await drafts;
  // Theirs alone (since 0.14.0): someone else may have written on this computer before them.
  const me = useShelf.getState().me?.id;
  const found = (await kept?.toTakeBack(notebook, id, me)) ?? [];
  const { blocks, pins } = takeBack(initial.blocks, found);
  if (!sameBlocks(blocks, initial.blocks)) {
    // For the phone's inspector (chrome://inspect): whether the browser had thrown the page away.
    const discarded = (document as Document & { wasDiscarded?: boolean }).wasDiscarded;
    console.info(`Quillipi: took back unsaved words kept on this device for ${id}${discarded ? ', after the browser discarded the page' : ''}.`);
  }
  return { initial, shown: blocks, pins, draft: kept?.of(notebook, id, me), taken: found.map((draft) => draft.key) };
}

function LiveSection({ id, opened, live }: { id: string; opened: Opened; live: Live }) {
  const { initial } = opened;
  const view = useApp((state) => state.view);
  const viewing = useApp((state) => state.viewing);
  const compareWith = useApp((state) => state.compareWith);
  const compare = useApp((state) => state.compare);
  const pending = useApp((state) => state.info?.pending);
  const conflicts = useApp((state) => state.info?.conflicts);
  const holds = useApp((state) => state.info?.holds);
  const headCommit = useApp((state) => state.info?.commits[0]?.oid);
  const [head, setHead] = useState(initial.head);
  const [compareBase, setCompareBase] = useState<Block[]>();
  const [toolError, setToolError] = useState<string>();
  const [tookBack, setTookBack] = useState(() => !sameBlocks(opened.shown, initial.blocks));
  const sync = useRef<SectionSync>(undefined);
  const together = useRef<TogetherInSection>(undefined);
  const scrollerRef = useRef<HTMLDivElement>(null);
  /** While you follow someone: your own moves in the page, where following last put your view, and until when it is on its way there. */
  const moves = useRef<OwnMoves>(undefined);
  const put = useRef({ top: 0, until: 0 });
  // What you may do here (since 0.10.0): someone who can only view reads it, live, with nothing to edit.
  const writes = useCan('write');
  const denied = useApp((state) => state.saveState) === 'denied';
  const notebook = useApp((state) => state.notebook) ?? '';

  const extensions = useMemo(editorExtensions, []);
  const editor = useEditor({
    extensions,
    content: blocksToDoc(opened.shown),
    editable: writes,
    shouldRerenderOnTransaction: false,
    editorProps: namedAs(() => titleOf(id), () => can(useApp.getState().info?.level ?? 'full', 'write')),
    onUpdate: ({ editor: current, transaction }) => {
      if (!transaction.getMeta(FROM_ELSEWHERE)) {
        // AIs leave the blocks the person is typing in alone; and the blocks go first in live words (since 0.12.0).
        sync.current?.typing(touchedBlocks(transaction));
        sync.current?.edited();
        if (current.isFocused) useHere.getState().lookAround();
      }
      if (transaction.docChanged) publishOutline(id, current);
    },
    // A cursor moved without the text changing goes out by itself; a change of text carries it (since 0.12.0).
    // Either is you at work in the page, so following someone waits (since 0.12.2).
    onSelectionUpdate: ({ editor: current, transaction }) => {
      if (transaction.docChanged || transaction.getMeta(FROM_ELSEWHERE)) return;
      together.current?.caretMoved();
      if (current.isFocused) useHere.getState().lookAround();
    },
    onFocus: () => together.current?.caretMoved(),
  });

  // The tree shows this section's headings, and which one is being read as the page scrolls.
  useEffect(() => {
    if (!editor) return;
    publishOutline(id, editor, true);
    const scroller = scrollerRef.current;
    let frame = 0;
    const scrolled = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => useApp.getState().setReading(headingInView(scroller)));
    };
    scroller?.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller?.removeEventListener('scroll', scrolled);
      clearTimeout(outlineTimer);
      useApp.setState({ outline: undefined, reading: undefined });
    };
  }, [editor, id]);

  // Access can change while the page is open: it turns read-only, or editable, at once. Given edit
  // access again after a refused save, the words kept on the device go in now.
  useEffect(() => {
    if (!editor) return;
    if (editor.isEditable !== writes) editor.setEditable(writes);
    if (writes && useApp.getState().saveState === 'denied') void sync.current?.catchUp();
  }, [editor, writes]);

  useEffect(() => {
    if (!editor) return;
    const writesNow = () => can(useApp.getState().info?.level ?? 'full', 'write');
    const me = () => useApp.getState().info?.person;
    // Someone else has this section in front of them: words and the cursor go out as you type (since 0.12.0).
    const watchedNow = () => watched(useHere.getState().entries, id, me());
    const current = new SectionSync(id, editor, initial, live, useApp.getState().setSaveState, { draft: opened.draft, pins: opened.pins, writes: writesNow, watched: watchedNow, onLive: () => together.current?.refresh() });
    sync.current = current;
    // Where whom you follow is comes in sight, but not while you scroll yourself: a moment after (since 0.12.2).
    const people = new TogetherInSection(id, editor, current, live, me, (place) => {
      if (moves.current?.lately()) return false;
      keepInSight(editor, scrollerRef.current, place, (top) => (put.current = { top, until: Date.now() + ARRIVES_MS }));
      return true;
    });
    together.current = people;
    people.presence(useHere.getState().entries);
    const stopHere = useHere.subscribe((state, before) => {
      if (state.entries !== before.entries) people.presence(state.entries);
      else if (state.ais !== before.ais || state.following !== before.following || state.paused !== before.paused) people.refresh();
    });
    // This window keeps the words taken back now, so the drafts they came from can go; then they are saved.
    void drafts.then((kept) => kept?.forget(opened.taken.filter((key) => key !== opened.draft?.key)));
    if (!sameBlocks(opened.shown, initial.blocks)) void current.save();
    const stop = live.subscribe((event) => {
      if (event.type === 'section' && event.section === id) {
        const before = editor.state.doc;
        // A person's save brings in the words their pages showed live, which go then.
        current.receive(event.version, event.blocks, pagesOf(event.actor));
        // An AI's comes in word by word, behind its cursor (since 0.12.1).
        if (event.actor.kind === 'agent') people.aiWrote(event.actor, before);
      }
      // Back after the connection dropped, or after a while away: what changed meanwhile comes as a save's answer.
      else if (event.type === 'connected' || event.type === 'back') void current.catchUp();
      else people.receive(event);
    });
    // What came about this section while it opened (since 0.12.1): the cursors already in it, words
    // being typed, and a change its text may not have yet, which comes as a save's answer.
    for (const news of live.whileOpening(id)) {
      if (news.type === 'section') void current.catchUp();
      else people.receive(news);
    }
    const saveNow = () => void current.save();
    window.addEventListener('pagehide', saveNow);
    return () => {
      stop();
      stopHere();
      window.removeEventListener('pagehide', saveNow);
      people.close();
      together.current = undefined;
      current.close();
      sync.current = undefined;
      useApp.getState().setSaveState('saved');
    };
  }, [editor]);

  // Following someone (since 0.12.0) waits once you scroll them out of sight, or click or write here
  // (since 0.12.2; before, any scroll, click or key ended it).
  const following = useHere((state) => state.following !== undefined && !state.paused);
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!following || !scroller || !editor) return;
    put.current = { ...put.current, top: scroller.scrollTop };
    const shows = () => showsNow(editor, scroller, together.current?.place(), put.current.top);
    const watching = watchMoves(scroller, {
      // On its way there, the view isn't there yet: that is no move of yours.
      inSight: () => Date.now() < put.current.until || shows(),
      pause: () => useHere.getState().lookAround(),
      calm: () => (shows() ? together.current?.refresh() : together.current?.seekAgain()),
    });
    moves.current = watching;
    return () => {
      watching.stop();
      moves.current = undefined;
    };
  }, [following, editor]);

  // A paragraph asked for elsewhere, as a change pressed in the History panel: it scrolls into view and flashes once.
  useEffect(() => {
    if (!editor) return;
    return showsBlocks(id, (block) => {
      useHere.getState().lookAround();
      useApp.getState().setView('doc');
      // After the page has drawn, in case the panel's press also opened this section.
      requestAnimationFrame(() => {
        const element = scrollerRef.current?.querySelector<HTMLElement>(`.document [data-block-id="${CSS.escape(block)}"]`);
        if (!element) return;
        const scroller = scrollerRef.current!;
        element.scrollIntoView({ block: 'center', behavior: stillness() ? 'auto' : 'smooth' });
        // The flash lies over the block instead of changing it: the editor undoes changes made to its own text from outside.
        const [box, frame] = [element.getBoundingClientRect(), scroller.getBoundingClientRect()];
        const flash = document.createElement('div');
        flash.className = 'block-flash';
        flash.style.cssText = `top:${box.top - frame.top + scroller.scrollTop - 4}px;left:${box.left - frame.left - 8}px;width:${box.width + 16}px;height:${box.height + 8}px`;
        scroller.querySelectorAll('.block-flash').forEach((old) => old.remove());
        scroller.append(flash);
        setTimeout(() => flash.remove(), 1600);
      });
    });
  }, [id, editor]);

  // After a commit, the margin compares against the new last commit.
  useEffect(() => {
    if (!headCommit) return;
    const stop = new AbortController();
    untilAnswered((signal) => api.section(id, signal), stop.signal).then(
      (latest) => setHead(latest.head),
      () => {},
    );
    return () => stop.abort();
  }, [headCommit, id]);

  useEffect(() => {
    if (!compareWith) return setCompareBase(undefined);
    let current = true;
    void snapshot(compareWith).then((sections) => current && setCompareBase(sections[id] ?? []));
    return () => {
      current = false;
    };
  }, [compareWith, id]);

  const base = compareBase ?? head;
  const comparedCommit = useApp((state) => state.info?.commits.find((commit) => commit.oid === compareWith));

  const revert = (keys: string[]) => {
    if (!editor) return;
    const inBase = new Set(base.map((block) => block.id));
    // Reverting is a partial commit in reverse: from what is here now back to the base.
    const reverse = new Set(keys.map((key) => (key.startsWith('removed:') ? key.slice('removed:'.length) : inBase.has(key) ? key : removalKey(key))));
    showBlocks(editor, stagedBlocks(docToBlocks(editor.state.doc), base, (key) => reverse.has(key)), { fromElsewhere: false });
  };

  if (!editor) return null;
  const showingDocument = view === 'doc' && !viewing;
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <Toolbar editor={editor} onError={setToolError} readOnly={!writes} />
      {/* The file, what an AI sees and a past commit have nothing to press, so the page itself takes the keys that scroll it. */}
      <div className="editor-main scroll-quiet relative min-h-0 flex-1 overflow-y-auto focus-visible:-outline-offset-2" ref={scrollerRef} {...(showingDocument ? {} : { tabIndex: 0, role: 'region', 'aria-label': titleOf(id) })}>
        {toolError && (
          <div className="banner" role="alert">
            <span>{toolError}</span>
            <button type="button" onClick={() => setToolError(undefined)}>
              Dismiss
            </button>
          </div>
        )}
        {denied && (
          <div className="banner flex-col items-start" role="alert">
            <span>You can only view this notebook now, so your latest words weren’t saved.</span>
            <Unsaved notebook={notebook} />
          </div>
        )}
        {tookBack && showingDocument && (
          <div className="banner">
            <Said>Your unsaved words were kept on this device, and they’re back.</Said>
            <button type="button" onClick={() => setTookBack(false)}>
              Dismiss
            </button>
          </div>
        )}
        {showingDocument && comparedCommit && (
          <div className="banner">
            <span>
              The margin shows changes since #{comparedCommit.number}, “{comparedCommit.message}”.
            </span>
            <button type="button" onClick={() => compare(undefined)}>
              Show changes since the last commit
            </button>
          </div>
        )}
        <div className="workspace" hidden={!showingDocument}>
          <div className="page">
            <Breadcrumb section={id} />
            <Margin editor={editor} base={base} section={id} pending={pending ?? []} conflicts={conflicts ?? []} holds={holds ?? []} readOnly={!writes} onRevert={revert} />
            <EditorContent editor={editor} className="document" />
            <Carets editor={editor} />
            {writes && <SelectionMenu editor={editor} />}
          </div>
        </div>
        {/* The document has its title at its top; these have none. */}
        {!showingDocument && <h1 className="sr-only">{titleOf(id)}</h1>}
        {viewing && <CommitView commit={viewing} section={id} onRestore={(blocks) => showBlocks(editor, blocks, { fromElsewhere: false })} />}
        {!viewing && view === 'file' && <FileView editor={editor} section={id} />}
        {!viewing && view === 'agent' && <AgentView section={id} />}
      </div>
    </main>
  );
}

/** A section's title as the notebook has it now. */
function titleOf(id: string): string {
  return useApp.getState().info?.sections.find((section) => section.id === id)?.title ?? id;
}

/** The level-2 headings of the section in the editor (the first heading is its title), for the tree. */
function headingsIn(editor: Editor): Heading[] {
  const headings: Heading[] = [];
  editor.state.doc.forEach((node) => {
    if (node.type.name === 'heading' && node.attrs.level === 2 && node.attrs.id && node.textContent.trim()) headings.push({ id: node.attrs.id as string, text: node.textContent.trim() });
  });
  return headings;
}

let outlineTimer: ReturnType<typeof setTimeout> | undefined;

/** Tells the tree the section's headings, a moment after typing stops, and only when they changed. */
function publishOutline(section: string, editor: Editor, now = false): void {
  clearTimeout(outlineTimer);
  const publish = () => {
    const headings = headingsIn(editor);
    const before = useApp.getState().outline;
    const same = before?.section === section && before.headings.length === headings.length && before.headings.every((heading, index) => heading.id === headings[index]!.id && heading.text === headings[index]!.text);
    if (!same) useApp.getState().setOutline({ section, headings });
  };
  if (now) publish();
  else outlineTimer = setTimeout(publish, 300);
}

/** The heading whose part of the page is being read: the last one above the top of the view. */
function headingInView(scroller: HTMLElement | null): string | undefined {
  if (!scroller) return undefined;
  const top = scroller.getBoundingClientRect().top + 96;
  let reading: string | undefined;
  for (const element of scroller.querySelectorAll<HTMLElement>('.document h2[data-block-id]')) {
    if (element.getBoundingClientRect().top > top) break;
    reading = element.dataset.blockId;
  }
  return reading;
}

/** The pages of the person whose save this is (since 0.12.0): their live words came in with it. An AI's change brings none. */
function pagesOf(actor: Actor): string[] {
  if (actor.kind !== 'person' || !actor.person) return [];
  const person = actor.person;
  return useHere
    .getState()
    .entries.filter((entry) => isMine(entry.person, person))
    .map((entry) => entry.id);
}

/** How long a smooth scroll to whom you follow may take, at most. */
const ARRIVES_MS = 800;

/** Where a place in the page is on the screen; none when it isn't in the page. */
function boxOf(editor: Editor, place: Spot): { top: number; bottom: number } | undefined {
  if (editor.isDestroyed) return undefined;
  const pos = posOf(editor.state.doc, place);
  if (pos === undefined) return undefined;
  try {
    return editor.view.coordsAtPos(pos);
  } catch {
    return undefined;
  }
}

/** Keeps the place whom you follow is at in sight, scrolling only when it has left the view; `going` hears where to. */
function keepInSight(editor: Editor, scroller: HTMLElement | null, place: Spot, going: (top: number) => void): void {
  if (!scroller) return;
  requestAnimationFrame(() => {
    const box = boxOf(editor, place);
    if (!box) return;
    const view = scroller.getBoundingClientRect();
    const margin = 96;
    if (box.top >= view.top + margin && box.bottom <= view.bottom - margin) return;
    const top = Math.max(0, Math.min(scroller.scrollTop + box.top - view.top - view.height / 3, scroller.scrollHeight - scroller.clientHeight));
    going(top);
    scroller.scrollTo({ top, behavior: stillness() ? 'auto' : 'smooth' });
  });
}

/**
 * Whether the place whom you follow is at shows on the screen, all of a drawing or any of it (since
 * 0.12.2). With no place known, as for someone who hasn't clicked in the page, whether you are still
 * within half a screen of where following put your view.
 */
function showsNow(editor: Editor, scroller: HTMLElement, place: Spot | undefined, from: number): boolean {
  const view = scroller.getBoundingClientRect();
  // At a drawing or an image they are at all of it, not at its first line.
  const whole = place?.offset === 0 ? scroller.querySelector(`.document [data-block-id="${CSS.escape(place.block)}"]`)?.getBoundingClientRect() : undefined;
  const box = whole ?? (place && boxOf(editor, place));
  if (!box) return Math.abs(scroller.scrollTop - from) <= view.height / 2;
  return box.bottom > view.top && box.top < view.bottom;
}
