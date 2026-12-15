/** One open section: the live editor with its margin, or the File, AI or past-commit view of it. */
import { type Block, type SectionData, can, removalKey, sameBlocks, stagedBlocks, takeBack } from '@inklog/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Live, api, snapshot, untilAnswered } from '../api';
import type { Editor } from '@tiptap/core';
import { FROM_ELSEWHERE, blocksToDoc, docToBlocks, showBlocks, touchedBlocks } from '../editor/convert';
import { type SectionDraft, drafts } from '../editor/drafts';
import { Margin } from '../editor/Margin';
import { editorExtensions } from '../editor/schema';
import { SectionSync } from '../editor/sync';
import { Notice, Unsaved } from '../App';
import { useApp, useCan } from '../store';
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
  const found = (await kept?.toTakeBack(notebook, id)) ?? [];
  const { blocks, pins } = takeBack(initial.blocks, found);
  if (!sameBlocks(blocks, initial.blocks)) {
    // For the phone's inspector (chrome://inspect): whether the browser had thrown the page away.
    const discarded = (document as Document & { wasDiscarded?: boolean }).wasDiscarded;
    console.info(`Quillipi: took back unsaved words kept on this device for ${id}${discarded ? ', after the browser discarded the page' : ''}.`);
  }
  return { initial, shown: blocks, pins, draft: kept?.of(notebook, id), taken: found.map((draft) => draft.key) };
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
  const scrollerRef = useRef<HTMLElement>(null);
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
    onUpdate: ({ editor: current, transaction }) => {
      if (!transaction.getMeta(FROM_ELSEWHERE)) {
        sync.current?.edited();
        // AIs leave the blocks the person is typing in alone.
        sync.current?.typing(touchedBlocks(transaction));
      }
      if (transaction.docChanged) publishOutline(id, current);
    },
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
    const current = new SectionSync(id, editor, initial, live, useApp.getState().setSaveState, { draft: opened.draft, pins: opened.pins, writes: writesNow });
    sync.current = current;
    // This window keeps the words taken back now, so the drafts they came from can go; then they are saved.
    void drafts.then((kept) => kept?.forget(opened.taken.filter((key) => key !== opened.draft?.key)));
    if (!sameBlocks(opened.shown, initial.blocks)) void current.save();
    const stop = live.subscribe((event) => {
      if (event.type === 'section' && event.section === id) current.receive(event.version, event.blocks);
      // Back after the connection dropped, or after a while away: what changed meanwhile comes as a save's answer.
      if (event.type === 'connected' || event.type === 'back') void current.catchUp();
    });
    const saveNow = () => void current.save();
    // A drawing open in the drawing editor is being worked on too (FigureView).
    const drawing = (event: Event) => current.typing([(event as CustomEvent<{ id: string }>).detail.id]);
    window.addEventListener('pagehide', saveNow);
    window.addEventListener('inklog:typing', drawing);
    return () => {
      stop();
      window.removeEventListener('pagehide', saveNow);
      window.removeEventListener('inklog:typing', drawing);
      current.close();
      sync.current = undefined;
      useApp.getState().setSaveState('saved');
    };
  }, [editor]);

  // A change pressed in the History panel: its block scrolls into view and flashes once.
  useEffect(() => {
    const show = (event: Event) => {
      const { section, id: block } = (event as CustomEvent<{ section: string; id: string }>).detail;
      if (section !== id) return;
      useApp.getState().setView('doc');
      // After the page has drawn, in case the panel's press also opened this section.
      requestAnimationFrame(() => {
        const element = scrollerRef.current?.querySelector<HTMLElement>(`.document [data-block-id="${CSS.escape(block)}"]`);
        if (!element) return;
        const scroller = scrollerRef.current!;
        element.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        // The flash lies over the block instead of changing it: the editor undoes changes made to its own text from outside.
        const [box, frame] = [element.getBoundingClientRect(), scroller.getBoundingClientRect()];
        const flash = document.createElement('div');
        flash.className = 'block-flash';
        flash.style.cssText = `top:${box.top - frame.top + scroller.scrollTop - 4}px;left:${box.left - frame.left - 8}px;width:${box.width + 16}px;height:${box.height + 8}px`;
        scroller.querySelectorAll('.block-flash').forEach((old) => old.remove());
        scroller.append(flash);
        setTimeout(() => flash.remove(), 1600);
      });
    };
    window.addEventListener('inklog:show-block', show);
    return () => window.removeEventListener('inklog:show-block', show);
  }, [id]);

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
    <>
      <Toolbar editor={editor} onError={setToolError} readOnly={!writes} />
      <main className="editor-main scroll-quiet relative min-h-0 flex-1 overflow-y-auto" ref={scrollerRef}>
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
          <div className="banner" role="status">
            <span>Your unsaved words were kept on this device, and they’re back.</span>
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
            {writes && <SelectionMenu editor={editor} />}
          </div>
        </div>
        {viewing && <CommitView commit={viewing} section={id} onRestore={(blocks) => showBlocks(editor, blocks, { fromElsewhere: false })} />}
        {!viewing && view === 'file' && <FileView editor={editor} section={id} />}
        {!viewing && view === 'agent' && <AgentView section={id} />}
      </main>
    </>
  );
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
