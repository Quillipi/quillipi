/**
 * The change margin beside the page: a bar for each added, edited or moved block, and a
 * marker where blocks were removed. Clicking one opens a card that shows the change and can
 * revert it or leave it out of the next commit. A clip marks a version kept for the person
 * (since 0.7.1), where their edit and another's couldn't both stay: its card shows the
 * difference and can use it, merge it or dismiss it. A ⏸ marks a paragraph held for AIs after
 * two of them kept undoing each other (since 0.7.3), until AIs may change it again. The margin
 * measures block positions; the document changes only through those buttons, as the person's
 * own edits.
 */
import { type Block, type Conflict, type ConflictDetails, type Hold, type PendingChange, diffBlocks, diffCanvas, mergeBlockKeeping, plainText, firstLine, removalKey, wordDiff } from '@inklog/core';
import type { Editor } from '@tiptap/core';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api, untilAnswered } from '../api';
import { follow } from '../frame/Rail';
import { clipLabel, keptWords, withBlock } from '../kept';
import { goTo, useWayBack } from '../lib/way-back';
import { aiNames, lastAi, listed, madeBy } from '../makers';
import { holdSentence, holdWords, holdsNow, nextHoldEnd } from '../news';
import { href } from '../router';
import { useApp, useCan } from '../store';
import { Tooltip } from '../ui/Tooltip';
import { docToBlocks, showBlocks } from './convert';
import { TYPE_NAMES } from './names';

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

interface MarginProps {
  editor: Editor;
  /** What the margin compares against: the last commit, or a commit chosen to compare with. */
  base: Block[];
  section: string;
  pending: PendingChange[];
  /** Versions kept for the person, in every section; the margin shows this section's. */
  conflicts?: Conflict[];
  /** Paragraphs held for AIs after an edit war, in every section; the margin shows this section's while they last. */
  holds?: Hold[];
  /** For a past commit: changes are shown, with no actions. */
  readOnly?: boolean;
  onRevert?: (keys: string[]) => void;
}

/** A kept version's clip, where its block is, or where it was; or a held paragraph's ⏸, by it. */
type Clip = { conflict: Conflict; top: number } | { hold: Hold; top: number };

export function Margin({ editor, base, section, pending, conflicts = [], holds = [], readOnly = false, onRevert }: MarginProps) {
  const [marks, setMarks] = useState<MarginMark[]>([]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [openKey, setOpenKey] = useState<string>();
  const [, setTick] = useState(0);
  const column = useRef<HTMLDivElement>(null);
  const now = Date.now();
  const kept = readOnly ? [] : conflicts.filter((conflict) => conflict.section === section);
  const held = readOnly ? [] : holdsNow({ holds }, now).filter((hold) => hold.section === section);
  const keptKey = [...kept.map((conflict) => `${conflict.id} ${conflict.block} ${conflict.after}`), ...held.map((hold) => `${hold.block} ${hold.until}`)].join(',');
  // A ⏸ goes when its hold ends, though nothing else changes then.
  const ends = nextHoldEnd(held, now);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!column.current) return;
        setMarks(measureMarks(editor, base, column.current));
        setClips(measureClips(editor, kept, held, column.current));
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
    // `kept` and `held` are new lists each time; keptKey says when they really changed.
  }, [editor, base, keptKey]);

  useEffect(() => {
    if (ends === undefined) return;
    const timer = setTimeout(() => setTick((tick) => tick + 1), ends - Date.now() + 50);
    return () => clearTimeout(timer);
  }, [ends]);

  const changes = new Map(pending.filter((change) => change.section === section).map((change) => [change.key, change]));
  const keysOf = (mark: MarginMark) => (mark.kind === 'removed' ? mark.blocks.map((block) => removalKey(block.id)) : [mark.key]);
  const open = marks.find((mark) => mark.key === openKey);
  const openClip = clips.find((clip): clip is Extract<Clip, { conflict: Conflict }> => 'conflict' in clip && `kept:${clip.conflict.id}` === openKey);
  const openHold = clips.find((clip): clip is Extract<Clip, { hold: Hold }> => 'hold' in clip && `hold:${clip.hold.block}` === openKey && clip.hold.until > now);

  return (
    <div className="margin" ref={column}>
      {clips.map((clip) =>
        'conflict' in clip ? (
          <button
            key={clip.conflict.id}
            type="button"
            className={`kept-clip${clip.conflict.by.kind === 'agent' ? ' by-agent' : ''}`}
            style={{ top: clip.top }}
            aria-label={clipLabel(clip.conflict)}
            aria-expanded={openKey === `kept:${clip.conflict.id}`}
            onClick={() => setOpenKey(openKey === `kept:${clip.conflict.id}` ? undefined : `kept:${clip.conflict.id}`)}
          >
            <ClipIcon />
          </button>
        ) : clip.hold.until > now ? (
          <Tooltip key={`hold:${clip.hold.block}`} label={holdSentence(clip.hold)} side="left">
            <button
              type="button"
              className="hold-mark"
              style={{ top: clip.top }}
              aria-label={holdSentence(clip.hold)}
              aria-expanded={openKey === `hold:${clip.hold.block}`}
              onClick={() => setOpenKey(openKey === `hold:${clip.hold.block}` ? undefined : `hold:${clip.hold.block}`)}
            >
              <PauseIcon />
            </button>
          </Tooltip>
        ) : null,
      )}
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
            aria-label={`${KIND_NAMES[mark.kind]}${ais.length ? ` by ${listed(ais)}` : ''}: “${firstLine(describe(mark.blocks[0]!), 40)}”. Show the change`}
            aria-expanded={openKey === mark.key}
            onClick={() => setOpenKey(openKey === mark.key ? undefined : mark.key)}
          />
        );
      })}
      {openClip && <KeptCard key={openClip.conflict.id} clip={openClip} editor={editor} onClose={() => setOpenKey(undefined)} />}
      {openHold && <HoldCard hold={openHold.hold} top={openHold.top} onClose={() => setOpenKey(undefined)} />}
      {open && (
        <ChangeCard
          key={open.key}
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

/**
 * The card that a mark, a clip or a ⏸ opens beside the text. It has the keyboard as it opens, and what
 * opened it has it again when the card closes, by Escape too (since 0.14.0).
 */
function Card({ label, top, className = '', heading, onClose, children }: { label: string; top: number; className?: string; heading: ReactNode; onClose(): void; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const goBack = useWayBack();
  useEffect(() => {
    const element = card.current;
    goTo(element);
    return () => {
      // Not when you went on to the text yourself while it was open.
      if (document.activeElement === document.body || element?.contains(document.activeElement)) goBack();
    };
  }, []);
  return (
    <div
      ref={card}
      tabIndex={-1}
      className={`change-card ${className}`}
      role="dialog"
      aria-label={label}
      style={{ top: Math.max(0, top - 8) }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        {heading}
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      {children}
    </div>
  );
}

/** A clip sits this far below its block's top, under the ✦ that marks an AI's change bar; clips stay this far apart. */
const CLIP_DROP = 14;
const CLIP_GAP = 20;

/**
 * Where each kept version's clip goes: by its block, else where its block was, after the block it
 * followed, else at the top; and each held paragraph's ⏸, by its block, while it is in the page.
 */
function measureClips(editor: Editor, conflicts: readonly Conflict[], holds: readonly Hold[], column: HTMLElement): Clip[] {
  const origin = column.getBoundingClientRect().top;
  const offsets = new Map<string, number>();
  editor.state.doc.forEach((node, offset) => offsets.set(node.attrs.id, offset));
  const box = (id: string | null | undefined) => {
    const offset = id ? offsets.get(id) : undefined;
    const dom = offset === undefined ? null : editor.view.nodeDOM(offset);
    if (!(dom instanceof HTMLElement)) return undefined;
    return (dom.matches('[data-block-id]') ? dom : (dom.querySelector('[data-block-id]') ?? dom)).getBoundingClientRect();
  };
  const placed: Clip[] = [
    ...conflicts.map((conflict) => {
      const own = box(conflict.block);
      const before = own ? undefined : box(conflict.after);
      return { conflict, top: own ? own.top - origin + CLIP_DROP : before ? before.bottom - origin : CLIP_DROP };
    }),
    ...holds.flatMap((hold) => {
      const own = box(hold.block);
      return own ? [{ hold, top: own.top - origin + CLIP_DROP }] : [];
    }),
  ].sort((a, b) => a.top - b.top);
  // Clips close together go one under the other, so each can be pressed.
  for (let index = 1; index < placed.length; index++) placed[index]!.top = Math.max(placed[index]!.top, placed[index - 1]!.top + CLIP_GAP);
  return placed;
}

/** Two bars, as on a pause button: AIs are paused on this paragraph. */
function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill="currentColor">
      <rect x="6" y="5" width="4.2" height="14" rx="1.4" />
      <rect x="13.8" y="5" width="4.2" height="14" rx="1.4" />
    </svg>
  );
}

/** A paperclip: the other version is kept on a slip clipped to the page. */
function ClipIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5 12.4 20.1a5.5 5.5 0 0 1-7.8-7.8l9-9a3.7 3.7 0 0 1 5.2 5.2l-9 9a1.8 1.8 0 0 1-2.6-2.6l8.3-8.3" />
    </svg>
  );
}

/** The card a ⏸ opens: until when the paragraph is held for AIs, and why. */
function HoldCard({ hold, top, onClose }: { hold: Hold; top: number; onClose(): void }) {
  const words = holdWords(hold);
  return (
    <Card
      label={words.title}
      top={top}
      className="hold-card"
      onClose={onClose}
      heading={
        <strong className="by-agent-label hold-title">
          <PauseIcon />
          {words.title}
        </strong>
      }
    >
      <p>{words.line}</p>
    </Card>
  );
}

/**
 * A kept version's card: the difference between the page and the kept version, then what can be
 * done with it. Use, Merge, Put it back and Delete it change the page as the person's own edits, so
 * Ctrl+Z undoes them; then the version is no longer kept.
 */
function KeptCard({ clip, editor, onClose }: { clip: Extract<Clip, { conflict: Conflict }>; editor: Editor; onClose(): void }) {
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
    <Card
      label={words?.title ?? 'Kept version'}
      top={clip.top}
      className="kept-card"
      onClose={onClose}
      heading={
        <strong className={conflict.by.kind === 'agent' ? 'by-agent-label' : undefined}>
          {conflict.by.kind === 'agent' ? '✦ ' : ''}
          {words?.title ?? 'Kept for you'}
        </strong>
      }
    >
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
    </Card>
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
  // The commit it waits in, if it does (since 0.13.0), read and answered on a page of its own.
  const waits = keys.map((key) => changes.get(key)?.waits).find(Boolean);
  const waiting = useApp((state) => (waits ? state.info?.waiting?.find((commit) => commit.id === waits) : undefined));
  const newer = keys.some((key) => changes.get(key)?.newer);
  const notebook = useApp((state) => state.notebook);
  const me = useApp((state) => state.info?.person.id);
  // Someone else's work goes into a commit only from someone who can review (since 0.10.0).
  const review = useCan('review');
  const theirs = keys.some((key) => changes.get(key)?.others);
  const toggleIncluded = async () => {
    for (const key of keys) await api.include(section, key, !included);
  };

  return (
    <Card
      label={`${KIND_NAMES[mark.kind]} block`}
      top={mark.top}
      onClose={onClose}
      heading={
        <>
          <strong>{KIND_NAMES[mark.kind]}</strong>
          {change && (change.by.includes('agent') ? <span className="by-agent-label">✦ {madeBy(change.makers, me)}</span> : <span className="muted">by {madeBy(change.makers, me)}</span>)}
        </>
      }
    >
      <ChangeDetails mark={mark} before={before} />
      {held && (
        <p className="muted">
          It waits for review{waiting ? ` in “${firstLine(waiting.message, 60)}”` : ''}.{newer && ' It changed again since that was asked for, and those words aren’t in it.'}{' '}
          {waiting && notebook && (
            <a href={href({ page: 'review', id: notebook, review: waiting.id })} onClick={follow}>
              See the commit
            </a>
          )}
        </p>
      )}
      {change && !held && !included && change.working !== undefined && <p className="muted">{lastAi(change.makers) ?? 'An AI'} is still working here, so it isn’t ticked for your commit yet.</p>}
      {!readOnly && (
        <footer>
          <button type="button" onClick={() => onRevert(keys)}>
            {mark.kind === 'removed' ? 'Restore' : 'Revert'}
          </button>
          {change && !held && (included || !theirs || review) && (
            <button type="button" onClick={toggleIncluded}>
              {included ? 'Leave out of commit' : 'Include in commit'}
            </button>
          )}
        </footer>
      )}
    </Card>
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
