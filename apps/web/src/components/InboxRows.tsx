/**
 * The Inbox's rows (since 0.13.1), the same in the panel under the bell and on its page: a face, one
 * sentence, and under it where and when. The whole row opens its place, and a letter opened is read;
 * what waits for you has its button beside it, which is the row's own link drawn as one, so there is
 * one stop for the keyboard and one name for a screen reader.
 */
import type { MouseEvent, ReactNode } from 'react';
import type { InboxItem } from '../inbox';
import { cn } from '../lib/cn';
import { navigate } from '../router';
import { openAtBlock } from '../show-block';
import { readLetters } from '../store';
import { buttonStyles } from '../ui/Button';
import { Ago, Face } from '../ui/Marks';
import { NotebookTile } from '../ui/NotebookTile';
import { OrgTile } from '../ui/SpaceTile';

const ROW = 'relative flex w-full gap-3 rounded-xl px-2.5 py-2.5 text-left text-[13.5px] leading-snug outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring touch:py-3';

/** `onRead` marks a letter read: the Inbox's page has older ones than the bell knows of. On that page a row is `roomy`, and says more. */
export function InboxRow({ item, onOpen, onRead = readLetters, roomy = false }: { item: InboxItem; onOpen?(): void; onRead?(letter: number): void; roomy?: boolean }) {
  const read = () => item.unread && item.letter !== undefined && onRead(item.letter);
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    read();
    // An invite's page is the Worker's, so the browser goes there; and a new tab is the browser's to open.
    if (item.key.startsWith('invite:') || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (item.block) openAtBlock(item.block.notebook, item.block.section, item.block.block);
    else navigate(item.to!);
    onOpen?.();
  };
  const body = (
    <>
      <RowFace face={item.face} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-3 break-words">
          <strong className={cn('font-semibold', item.face.kind === 'ai' && 'text-agent')}>{item.name}</strong> {item.text}
        </span>
        <span className="mt-0.5 flex text-[12.5px] text-muted-foreground">
          {item.detail && (
            <span className="truncate">
              {item.detail}
              {roomy && item.more && <span className="max-md:hidden">, {item.more}</span>}
            </span>
          )}
          {item.at !== undefined && (
            <span className="shrink-0 whitespace-pre">
              {item.detail && ' · '}
              <Ago at={item.at} />
            </span>
          )}
        </span>
      </span>
      {item.button && (
        <span className={cn(buttonStyles({ variant: item.button === 'Review' ? 'primary' : 'outline', size: 'sm' }), 'self-center')} aria-hidden="true">
          {item.button}
        </span>
      )}
      {item.unread && (
        <span className="mt-[11px] size-2 shrink-0 rounded-full bg-brand">
          <span className="sr-only">New</span>
        </span>
      )}
    </>
  );
  if (item.to) {
    return (
      <a href={item.to} onClick={open} className={ROW}>
        {body}
      </a>
    );
  }
  // With nowhere to go, as when you were removed, pressing it only marks it read.
  return item.unread ? (
    <button type="button" onClick={read} className={ROW}>
      {body}
    </button>
  ) : (
    <div className={cn(ROW, 'hover:bg-transparent')}>{body}</div>
  );
}

function RowFace({ face }: Pick<InboxItem, 'face'>) {
  switch (face.kind) {
    case 'org':
      return <OrgTile org={face} size={30} />;
    case 'notebook':
      return <NotebookTile colour={face.colour} size={30} />;
    default:
      return <Face name={face.name} agent={face.kind === 'ai'} id={face.kind === 'person' ? face.id : undefined} size={30} className="ring-0" />;
  }
}

/** Rows under a small heading, such as "Waits for you" or "Yesterday": the page's own headings there, and under the panel's title in the panel. */
export function InboxGroup({ title, heading: Heading = 'h3', children }: { title: string; heading?: 'h2' | 'h3'; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <Heading className="px-2.5 pt-3 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{title}</Heading>
      <ul>{children}</ul>
    </section>
  );
}
