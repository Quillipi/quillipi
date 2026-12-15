/**
 * The calm line above a notebook you can only view (since 0.10.0, as Karan chose from previews on
 * 2026-12-14): where the editor's tools would be, it says what you can do and who can give you edit
 * access, by name when Quillipi says who has Full access. Nothing else on the page asks to be edited.
 */
import type { NotebookAccess } from '@inklog/core';
import { Eye } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { viewOnlyLine } from '../levels';
import { cardAt, orgOfCard } from '../spaces';
import { useApp, useShelf } from '../store';

export function ViewOnlyLine() {
  const notebook = useApp((state) => state.notebook) ?? '';
  const card = useShelf((state) => cardAt(state.cards, notebook));
  const orgs = useShelf((state) => state.orgs);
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

  const line = viewOnlyLine(access, me, card ? orgOfCard(card, orgs)?.name : undefined);
  return (
    <p className="flex min-w-0 items-center gap-2 px-2 text-[13px] text-muted-foreground" role="note" title={line}>
      <Eye className="size-4 shrink-0 text-brand" aria-hidden="true" />
      <span className="min-w-0 truncate max-md:whitespace-normal max-md:line-clamp-2">{line}</span>
    </p>
  );
}
