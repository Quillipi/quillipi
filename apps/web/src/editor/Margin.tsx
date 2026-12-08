/**
 * The change margin beside the page: a bar for each added, edited or moved block, and a
 * marker where blocks were removed. Clicking one opens a card that shows the change and can
 * revert it or leave it out of the next commit. A clip marks a version kept for the person
 * (since 0.7.1), where their edit and another's couldn't both stay: its card shows the
 * difference and can use it, merge it or dismiss it. The margin measures block positions; the
 * document changes only through those buttons, as the person's own edits.
 */
import { type Block, type Conflict, type ConflictDetails, type PendingChange, diffBlocks, diffCanvas, mergeBlockKeeping, plainText, removalKey, wordDiff } from '@inklog/core';
import type { Editor } from '@tiptap/core';
import { useEffect, useRef, useState } from 'react';
import { api, untilAnswered } from '../api';
import { clipLabel, keptWords, withBlock } from '../kept';
import { aiNames, lastAi, listed, madeBy } from '../makers';
import { docToBlocks, showBlocks } from './convert';

type Kind = 'added' | 'modified' | 'moved' | 'removed';

interface MarginMark {
  /** The block ID, or for removed blocks the removal key of the first one. */
  key: string;
  kind: Kind;
  top: number;
  height: number;
  /** The block now, or the removed blocks. */
  blocks: Block[];
}

const KIND_NAMES: Record<Kind, string> = { added: 'Added', modified: 'Edited', moved: 'Moved', removed: 'Removed' };
const TYPE_NAMES: Record<Block['type'], string> = {
  p: 'Normal text',
  h1: 'Title',
  h2: 'Heading',
  h3: 'Subheading',
  li: 'Bulleted item',
  ol: 'Numbered item',
  task: 'Checklist item',
  quote: 'Quote',
  callout: 'Callout',
  code: 'Code block',
  hr: 'Divider',
  table: 'Table',
  image: 'Image',
  canvas: 'Drawing',
};

interface MarginProps {
  editor: Editor;
  /** What the margin compares against: the last commit, or a commit chosen to compare with. */
  base: Block[];
  section: string;
  pending: PendingChange[];
  /** Versions kept for the person, in every section; the margin shows this section's. */
  conflicts?: Conflict[];
  /** For a past commit: changes are shown, with no actions. */
  readOnly?: boolean;
  onRevert?: (keys: string[]) => void;
}

/** A kept version's clip, where its block is, or where it was. */
interface Clip {
  conflict: Conflict;
  top: number;
}

export function Margin({ editor, base, section, pending, conflicts = [], readOnly = false, onRevert }: MarginProps) {
  const [marks, setMarks] = useState<MarginMark[]>([]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [openKey, setOpenKey] = useState<string>();
  const column = useRef<HTMLDivElement>(null);
  const kept = readOnly ? [] : conflicts.filter((conflict) => conflict.section === section);
  const keptKey = kept.map((conflict) => `${conflict.id} ${conflict.block} ${conflict.after}`).join(',');

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!column.current) return;
        setMarks(measureMarks(editor, base, column.current));
        setClips(measureClips(editor, kept, column.current));
      });
    };
    measure();
    editor.on('update', measure);
    const resizes = new ResizeObserver(measure);
    resizes.observe(editor.view.dom);
    return () => {
      cancelAnimationFrame(frame);
      editor.off('update', measure);
      resizes.disconnect();
    };
    // `kept` is a new list each time; keptKey says when it really changed.
  }, [editor, base, keptKey]);

  const changes = new Map(pending.filter((change) => change.section === section).map((change) => [change.key, change]));
  const keysOf = (mark: MarginMark) => (mark.kind === 'removed' ? mark.blocks.map((block) => removalKey(block.id)) : [mark.key]);
  const open = marks.find((mark) => mark.key === openKey);
  const openClip = clips.find((clip) => `kept:${clip.conflict.id}` === openKey);

  return (
    <div className="margin" ref={column}>
      {clips.map(({ conflict, top }) => (
        <button
          key={conflict.id}
          type="button"
          className={`kept-clip${conflict.by.kind === 'agent' ? ' by-agent' : ''}`}
          style={{ top }}
          aria-label={clipLabel(conflict)}
          aria-expanded={openKey === `kept:${conflict.id}`}
          onClick={() => setOpenKey(openKey === `kept:${conflict.id}` ? undefined : `kept:${conflict.id}`)}
        >
          <ClipIcon />
        </button>
      ))}
      {marks.map((mark) => {
        const change = changes.get(keysOf(mark)[0]);
        const ais = change ? aiNames(change.makers) : [];
        const classes = ['mark', `mark-${mark.kind}`, ais.length && 'by-agent', change && !change.included && 'left-out'].filter(Boolean).join(' ');
        return (
          <button
            key={mark.key}
            type="button"
            className={classes}
            style={{ top: mark.top, height: mark.height }}
            aria-label={`${KIND_NAMES[mark.kind]}${ais.length ? ` by ${listed(ais)}` : ''}: show the change`}
            aria-expanded={openKey === mark.key}
            onClick={() => setOpenKey(openKey === mark.key ? undefined : mark.key)}
          />
        );
      })}
      {openClip && <KeptCard key={openClip.conflict.id} clip={openClip} editor={editor} onClose={() => setOpenKey(undefined)} />}
      {open && (
        <ChangeCard
          mark={open}
          before={base}
          keys={keysOf(open)}
          changes={changes}
          section={section}
          readOnly={readOnly}
          onRevert={(keys) => {
            onRevert?.(keys);
            setOpenKey(undefined);
          }}
          onClose={() => setOpenKey(undefined)}
        />
      )}
    </div>
  );
}

/** A clip sits this far below its block's top, under the ✦ that marks an AI's change bar; clips stay this far apart. */
const CLIP_DROP = 14;
const CLIP_GAP = 20;

/** Where each kept version's clip goes: by its block, else where its block was, after the block it followed, else at the top. */
function measureClips(editor: Editor, conflicts: readonly Conflict[], column: HTMLElement): Clip[] {
  const origin = column.getBoundingClientRect().top;
  const offsets = new Map<string, number>();
  editor.state.doc.forEach((node, offset) => offsets.set(node.attrs.id, offset));
  const box = (id: string | null | undefined) => {
    const offset = id ? offsets.get(id) : undefined;
    const dom = offset === undefined ? null : editor.view.nodeDOM(offset);
    if (!(dom instanceof HTMLElement)) return undefined;
    return (dom.matches('[data-block-id]') ? dom : (dom.querySelector('[data-block-id]') ?? dom)).getBoundingClientRect();
  };
  const placed = conflicts
    .map((conflict) => {
      const own = box(conflict.block);
      const before = own ? undefined : box(conflict.after);
      return { conflict, top: own ? own.top - origin + CLIP_DROP : before ? before.bottom - origin : CLIP_DROP };
    })
    .sort((a, b) => a.top - b.top);
  // Clips close together go one under the other, so each can be pressed.
  for (let index = 1; index < placed.length; index++) placed[index]!.top = Math.max(placed[index]!.top, placed[index - 1]!.top + CLIP_GAP);
  return placed;
}

/** A paperclip: the other version is kept on a slip clipped to the page. */
function ClipIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5 12.4 20.1a5.5 5.5 0 0 1-7.8-7.8l9-9a3.7 3.7 0 0 1 5.2 5.2l-9 9a1.8 1.8 0 0 1-2.6-2.6l8.3-8.3" />
    </svg>
  );
}

/**
 * A kept version's card: the difference between the page and the kept version, then what can be
 * done with it. Use, Merge, Put it back and Delete it change the page as the person's own edits, so
 * Ctrl+Z undoes them; then the version is no longer kept.
 */
function KeptCard({ clip, editor, onClose }: { clip: Clip; editor: Editor; onClose(): void }) {
  const { conflict } = clip;
  const [details, setDetails] = useState<ConflictDetails>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const stop = new AbortController();
    untilAnswered((signal) => api.conflict(conflict.id, signal), stop.signal).then(setDetails, (failure: Error) => !stop.signal.aborted && setError(failure.message));
    return () => stop.abort();
  }, [conflict.id]);

  const now = docToBlocks(editor.state.doc).find((block) => block.id === conflict.block);
  const theirs = details?.theirs;
  const words = details && keptWords(conflict, (theirs ?? now ?? details.base).type, Date.now());
  /** Changes the page as the person's own edit, from the page as it is at the press, then lets the version go. */
  const done = (change?: (page: Block[], block: Block | undefined) => Block[]) => async () => {
    if (change) {
      const page = docToBlocks(editor.state.doc);
      showBlocks(editor, change(page, page.find((block) => block.id === conflict.block)), { fromElsewhere: false });
    }
    onClose();
    // An error answer means it is already gone, such as dismissed in another window.
    await untilAnswered((signal) => api.dismissConflict(conflict.id, signal)).catch(() => {});
  };

  return (
    <div className="change-card kept-card" role="dialog" aria-label={words?.title ?? 'Kept version'} style={{ top: Math.max(0, clip.top - 8) }}>
      <header>
        <strong className={conflict.by.kind === 'agent' ? 'by-agent-label' : undefined}>
          {conflict.by.kind === 'agent' ? '✦ ' : ''}
          {words?.title ?? 'Kept for you'}
        </strong>
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      {error && <p className="muted">{error}</p>}
      {!details && !error && <p className="muted">Opening…</p>}
      {details && words && (
        <>
          <p className="muted">{words.line}</p>
          {conflict.how === 'replaced' && theirs && now && <KeptDifference page={now} theirs={theirs} legend={words.legend} />}
          {conflict.how === 'deleted' && theirs && <KeptVersion block={theirs} base={details.base} />}
          <footer>
            {words.use && theirs && (
              <button type="button" className="primary" onClick={done((page) => withBlock(page, conflict.block, theirs, conflict.after))}>
                {words.use}
              </button>
            )}
            {words.merge && theirs && now && (
              <button type="button" onClick={done((page, block) => withBlock(page, conflict.block, block ? mergeBlockKeeping(details.base, theirs, block) : theirs, conflict.after))}>
                Merge
              </button>
            )}
            {words.restore && theirs && (
              <button type="button" className="primary" onClick={done((page) => withBlock(page, conflict.block, theirs, conflict.after))}>
                {words.restore}
              </button>
            )}
            {words.remove && now && (
              <button type="button" onClick={done((page) => withBlock(page, conflict.block, null, conflict.after))}>
                {words.remove}
              </button>
            )}
            <button type="button" onClick={done()}>
              Dismiss
            </button>
          </footer>
        </>
      )}
    </div>
  );
}

/** The kept version against the page: red what only the page has, green what only the kept version has. */
function KeptDifference({ page, theirs, legend }: { page: Block; theirs: Block; legend?: string }) {
  if (page.type === 'canvas' || theirs.type === 'canvas') {
    const lines = diffCanvas(page.attrs?.elements ?? [], theirs.attrs?.elements ?? []);
    return <ul className="change-list">{(lines.length ? lines : ['Placed or sized differently']).map((line) => <li key={line}>{line}</li>)}</ul>;
  }
  return (
    <div className="change-text">
      {page.type !== theirs.type && (
        <p className="muted">
          Kept as {TYPE_NAMES[theirs.type]}; {TYPE_NAMES[page.type]} in the page.
        </p>
      )}
      <p>
        {wordDiff(plainText(page), plainText(theirs)).map((part, index) =>
          part.kind === 'same' ? <span key={index}>{part.text}</span> : part.kind === 'added' ? <ins key={index}>{part.text}</ins> : <del key={index}>{part.text}</del>,
        )}
      </p>
      {legend && <p className="muted kept-legend">{legend}</p>}
    </div>
  );
}

/** A deleted block's kept version: its words, or for a drawing what the other changed in it. */
function KeptVersion({ block, base }: { block: Block; base: Block }) {
  if (block.type === 'canvas') {
    const lines = diffCanvas(base.attrs?.elements ?? [], block.attrs?.elements ?? []);
    return <ul className="change-list">{(lines.length ? lines : ['A drawing']).map((line) => <li key={line}>{line}</li>)}</ul>;
  }
  return (
    <div className="change-text">
      <p>
        <ins>{plainText(block) || TYPE_NAMES[block.type]}</ins>
      </p>
    </div>
  );
}

function measureMarks(editor: Editor, base: Block[], column: HTMLElement): MarginMark[] {
  const blocks = docToBlocks(editor.state.doc);
  const { changes, removed } = diffBlocks(base, blocks);
  const origin = column.getBoundingClientRect().top;
  const offsets = new Map<string, number>();
  editor.state.doc.forEach((node, offset) => offsets.set(node.attrs.id, offset));
  const box = (id: string) => {
    const offset = offsets.get(id);
    const dom = offset === undefined ? null : editor.view.nodeDOM(offset);
    if (!(dom instanceof HTMLElement)) return undefined;
    // Node views wrap the block in an element of their own; a floating figure's wrapper has no height.
    const block = dom.matches('[data-block-id]') ? dom : (dom.querySelector('[data-block-id]') ?? dom);
    return block.getBoundingClientRect();
  };
  const current = new Map(blocks.map((block) => [block.id, block]));

  const marks: MarginMark[] = [];
  for (const [id, kind] of changes) {
    const rect = box(id);
    if (rect) marks.push({ key: id, kind, top: rect.top - origin, height: Math.max(rect.height, 12), blocks: [current.get(id)!] });
  }
  for (const removal of removed) {
    const rect = removal.after ? box(removal.after) : undefined;
    marks.push({ key: removalKey(removal.blocks[0].id), kind: 'removed', top: (rect ? rect.bottom - origin : 0) - 6, height: 12, blocks: removal.blocks });
  }
  return marks;
}

interface ChangeCardProps {
  mark: MarginMark;
  before: Block[];
  keys: string[];
  changes: Map<string, PendingChange>;
  section: string;
  readOnly: boolean;
  onRevert(keys: string[]): void;
  onClose(): void;
}

function ChangeCard({ mark, before, keys, changes, section, readOnly, onRevert, onClose }: ChangeCardProps) {
  const change = changes.get(keys[0]);
  const included = keys.every((key) => changes.get(key)?.included ?? true);
  const held = keys.some((key) => changes.get(key)?.held);
  const toggleIncluded = async () => {
    for (const key of keys) await api.include(section, key, !included);
  };

  return (
    <div className="change-card" role="dialog" aria-label={`${KIND_NAMES[mark.kind]} block`} style={{ top: Math.max(0, mark.top - 8) }}>
      <header>
        <strong>{KIND_NAMES[mark.kind]}</strong>
        {change && (change.by.includes('agent') ? <span className="by-agent-label">✦ {madeBy(change.makers)}</span> : <span className="muted">by you</span>)}
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <ChangeDetails mark={mark} before={before} />
      {held && <p className="muted">Held for your review. Approve it from Commit.</p>}
      {change && !held && !included && change.working !== undefined && <p className="muted">{lastAi(change.makers) ?? 'An AI'} is still working here, so it isn’t ticked for your commit yet.</p>}
      {!readOnly && (
        <footer>
          <button type="button" onClick={() => onRevert(keys)}>
            {mark.kind === 'removed' ? 'Restore' : 'Revert'}
          </button>
          {change && !held && (
            <button type="button" onClick={toggleIncluded}>
              {included ? 'Leave out of commit' : 'Include in commit'}
            </button>
          )}
        </footer>
      )}
    </div>
  );
}

function ChangeDetails({ mark, before }: { mark: MarginMark; before: Block[] }) {
  if (mark.kind === 'removed') {
    return (
      <div className="change-text">
        {mark.blocks.map((block) => (
          <p key={block.id}>
            <del>{describe(block)}</del>
          </p>
        ))}
      </div>
    );
  }
  if (mark.kind === 'added') return <p className="muted">A new block.</p>;
  if (mark.kind === 'moved') return <p className="muted">Moved within this section.</p>;

  const now = mark.blocks[0];
  const old = before.find((block) => block.id === now.id)!;
  if (now.type === 'canvas') {
    const lines = diffCanvas(old.attrs?.elements ?? [], now.attrs?.elements ?? []);
    return <ul className="change-list">{(lines.length ? lines : ['Resized or moved on the page']).map((line) => <li key={line}>{line}</li>)}</ul>;
  }
  return (
    <div className="change-text">
      {old.type !== now.type && (
        <p className="muted">
          Changed from {TYPE_NAMES[old.type]} to {TYPE_NAMES[now.type]}.
        </p>
      )}
      <p>
        {wordDiff(plainText(old), plainText(now)).map((part, index) =>
          part.kind === 'same' ? <span key={index}>{part.text}</span> : part.kind === 'added' ? <ins key={index}>{part.text}</ins> : <del key={index}>{part.text}</del>,
        )}
      </p>
    </div>
  );
}

function describe(block: Block): string {
  return plainText(block) || (block.type === 'p' ? 'An empty line' : TYPE_NAMES[block.type]);
}
