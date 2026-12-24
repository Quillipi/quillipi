/**
 * What a waiting commit changes, as its reviewer reads it (since 0.13.0, step T6a of Design: Teams;
 * chosen from previews on 2026-12-24): section by section, every change in one scroll. A few words
 * changed show in place, the old struck through beside the new; a paragraph mostly written anew shows as
 * it was and then as it would be; new text, gone text, tables, drawings and pictures show as they look in
 * the page. A link's address shows wherever it changed or is new, since its words may not say it.
 */
import type { InlinePart, ReviewChange, ReviewSection } from '@inklog/core';
import { ArrowUpDown, FolderTree, type LucideIcon, Minus, PenLine, Plus, Sparkles } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { cn } from '../lib/cn';
import { type ChangeLook, type Piece, changeLook, linksIn, pieces } from '../review';
import { href, navigate } from '../router';
import { BlockView, Blocks, Row, Words } from './BlockView';

const KINDS: Record<ReviewChange['kind'], { label: string; icon: LucideIcon; colour: string; strip: string }> = {
  added: { label: 'Added', icon: Plus, colour: 'text-added', strip: 'border-added/45 bg-added/[0.06]' },
  removed: { label: 'Removed', icon: Minus, colour: 'text-removed', strip: 'border-removed/40 bg-removed/[0.05]' },
  edited: { label: 'Edited', icon: PenLine, colour: 'text-edited', strip: 'border-transparent' },
  moved: { label: 'Moved', icon: ArrowUpDown, colour: 'text-moved', strip: 'border-transparent' },
};

/** The changes in one section, under its name, with the way to it. `folder` is the folder it is in, by name. */
export function SectionChanges({ section, folder, notebook }: { section: ReviewSection; folder: string; notebook: string }) {
  const list = useMemo(() => pieces(section.changes), [section.changes]);
  const open = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate({ page: 'section', id: notebook, section: section.id });
    // Its first change that is still in the text, as the History panel shows one.
    const first = section.changes.find((change) => change.after);
    if (first) window.dispatchEvent(new CustomEvent('inklog:show-block', { detail: { section: section.id, id: first.id } }));
  };
  return (
    <section aria-label={section.title} className="border-t border-border px-5 py-5 first:border-t-0 max-md:px-4">
      <header className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold tracking-[-0.01em]">
          {section.id === '' && <Sparkles className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
          <span className="min-w-0 break-words">
            {folder && <span className="font-normal text-faint">{folder} › </span>}
            {section.title}
          </span>
        </h2>
        {section.what && (
          <span className={cn('rounded-md px-1.5 text-[11.5px] font-medium', section.what === 'made' ? 'bg-added/10 text-added' : 'bg-removed/10 text-removed')}>{section.what === 'made' ? 'New section' : 'Deletes the section'}</span>
        )}
        <span className="flex-1" />
        {section.open && (
          <a href={href({ page: 'section', id: notebook, section: section.id })} onClick={open} className="rounded-sm text-[12.5px] font-medium text-brand outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:py-2">
            Open the section
          </a>
        )}
      </header>
      <ul className="flex flex-col gap-2">
        {list.map((piece) => (
          <li key={`${piece.kind}-${piece.changes[0]!.id}`} className="flex flex-col gap-2">
            {piece.under ? <p className="text-[12.5px] text-muted-foreground">Under “{piece.under}”</p> : piece.apart ? <p className="-my-1 pl-1 text-[13px] leading-none text-faint" aria-hidden="true">⋯</p> : null}
            <PieceView piece={piece} />
          </li>
        ))}
        {!list.length && <li className="text-[13.5px] text-muted-foreground">Nothing here changes any more: the last commit already has it.</li>}
      </ul>
    </section>
  );
}

/** What it does to the folders and the order, a line for each thing. */
export function LayoutChanges({ lines }: { lines: string[] }) {
  return (
    <section aria-label="Folders and order" className="border-t border-border px-5 py-5 first:border-t-0 max-md:px-4">
      <h2 className="mb-2 flex items-center gap-1.5 text-[15px] font-semibold tracking-[-0.01em]">
        <FolderTree className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> Folders and order
      </h2>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-[14px] leading-relaxed">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

function PieceView({ piece }: { piece: Piece }) {
  const [first] = piece.changes;
  if (piece.kind === 'added' || piece.kind === 'removed') {
    const blocks = piece.changes.map((change) => (change.after ?? change.before)!);
    return (
      <Strip kind={piece.kind} newer={first!.newer}>
        <Blocks number={first!.number}>
          {blocks.map((block) => (
            <BlockView key={block.id} block={block} />
          ))}
        </Blocks>
        {piece.kind === 'added' && <Links to={linksIn(blocks)} />}
      </Strip>
    );
  }
  if (piece.kind === 'moved') {
    return (
      <Strip kind="moved" notes={['Moved here within the section']} newer={first!.newer}>
        <Blocks number={first!.number}>
          <BlockView block={first!.after!} />
        </Blocks>
      </Strip>
    );
  }
  return <Edited change={first!} />;
}

/** An edited block: its changed words in place, or the block as it was over the block as it would be. */
function Edited({ change }: { change: ReviewChange }) {
  const [before, after] = [change.before!, change.after!];
  const { look, notes } = useMemo(() => changeLook(before, after), [before, after]);
  if (look.as === 'both') {
    return (
      <div className="flex flex-col gap-px">
        <Strip kind="removed" notes={notes}>
          <Blocks number={change.number}>
            <BlockView block={before} />
          </Blocks>
        </Strip>
        <Strip kind="added" newer={change.newer}>
          <Blocks number={change.number}>
            <BlockView block={after} />
          </Blocks>
          <Links to={linksIn([after])} />
        </Strip>
      </div>
    );
  }
  return (
    <Strip kind="edited" notes={notes} newer={change.newer}>
      {look.as === 'lines' ? (
        <Lines lines={look.lines} />
      ) : (
        <Blocks number={change.number}>
          {look.as === 'words' ? (
            <BlockView block={after}>
              <Parts parts={look.parts} />
            </BlockView>
          ) : look.as === 'cells' ? (
            <BlockView block={after}>
              {look.rows.map((row, index) => (
                <Row key={index} head={index === 0}>
                  {row.map((cell, column) => (
                    <Parts key={column} parts={cell} />
                  ))}
                </Row>
              ))}
            </BlockView>
          ) : (
            <BlockView block={after} />
          )}
        </Blocks>
      )}
    </Strip>
  );
}

/** One change's row: its sign and what kind it is at the edge, notes on what else changed, and the text itself. */
function Strip({ kind, notes = [], newer, children }: { kind: ReviewChange['kind']; notes?: string[]; newer?: true; children: ReactNode }) {
  const { label, icon: Icon, colour, strip } = KINDS[kind];
  return (
    <div className={cn('grid grid-cols-[18px_minmax(0,1fr)] gap-x-2.5 rounded-r-lg border-l-[3px] py-2 pr-3 pl-2', strip)}>
      <span className={cn('pt-[5px]', colour)} title={label}>
        <Icon className="size-4" strokeWidth={2.4} aria-hidden="true" />
        <span className="sr-only">{label}:</span>
      </span>
      <div className="min-w-0">
        {(notes.length > 0 || newer) && (
          <p className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] leading-snug text-muted-foreground">
            {notes.map((note) => (
              <span key={note}>{note}</span>
            ))}
            {newer && (
              <span className="rounded-md bg-brand-soft px-1.5 text-[11.5px] font-medium text-brand" title="Someone wrote in it after this was asked for. Those words aren’t in this commit.">
                Changed again since
              </span>
            )}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

/** Words with their changes marked. A link that is new or changed shows its address beside it. */
function Parts({ parts }: { parts: InlinePart[] }) {
  return parts.map((part, index) => {
    if (part.kind === 'same') return <Words key={index} run={part} />;
    const Mark = part.kind === 'added' ? 'ins' : 'del';
    return (
      <Mark key={index}>
        <span className="sr-only">{part.kind === 'added' ? ' added: ' : ' removed: '}</span>
        <Words run={part} />
        {part.href && <span className="review-address"> ({part.href})</span>}
      </Mark>
    );
  });
}

/** Where new links go, for a reader: their words may say anything. */
function Links({ to }: { to: string[] }) {
  if (!to.length) return null;
  const shown = to.slice(0, 5);
  return (
    <p className="mt-1.5 text-[12px] leading-snug break-all text-muted-foreground">
      Links to {shown.join(', ')}
      {to.length > shown.length && ` and ${to.length - shown.length} more`}
    </p>
  );
}

/** Code, line by line, the long runs that stay the same folded away. */
function Lines({ lines }: { lines: Extract<ChangeLook['look'], { as: 'lines' }>['lines'] }) {
  return (
    <pre className="scroll-quiet overflow-x-auto rounded-md bg-surface py-2 font-mono text-[13px] leading-[1.55]">
      {lines.map((line, index) =>
        'fold' in line ? (
          <span key={index} className="block px-3 text-faint">
            ⋯ {line.fold} lines stay the same
          </span>
        ) : (
          <span key={index} className={cn('block px-3', line.kind === 'added' && 'bg-added/10 text-added', line.kind === 'removed' && 'bg-removed/10 text-removed')}>
            <span aria-hidden="true">{line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '− ' : '  '}</span>
            {line.kind !== 'same' && <span className="sr-only">{line.kind}: </span>}
            {line.text || ' '}
          </span>
        ),
      )}
    </pre>
  );
}
