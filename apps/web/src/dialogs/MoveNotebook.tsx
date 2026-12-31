/**
 * Move to… (since 0.9.0): a notebook moves to another of your spaces, from your own notebooks into
 * an organization or back. Only where it lives changes: its history, its GitHub repo and what your
 * AIs may do with it stay as they are. It says who will see it there, and its new name for AIs, whose
 * old name still reaches it. A notebook open at its old address follows it to the new one.
 */
import type { NotebookCard } from '@inklog/core';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { chooseByKeys, tabStop } from '../lib/choose';
import { cn } from '../lib/cn';
import { inNotebook, navigate, notebookOf, parseRoute } from '../router';
import { type Here, addressOf, placesToMove, spaceName } from '../spaces';
import { useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog, DialogActions } from '../ui/Dialog';
import { OrgTile, PersonTile } from '../ui/SpaceTile';

export function MoveNotebook({ card, onClose }: { card: NotebookCard; onClose(): void }) {
  const orgs = useShelf((state) => state.orgs);
  const me = useShelf((state) => state.me);
  const options = placesToMove(card, orgs, me);
  const [chosen, setChosen] = useState<Here | undefined>(options[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const name = card.name ?? card.id;
  const address = chosen?.kind === 'org' ? `${chosen.org.slug}/${name}` : name;

  const move = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(undefined);
    try {
      const before = addressOf(card);
      const moved = await api.move(card.id, chosen.kind === 'org' ? chosen.org.id : null);
      useShelf.getState().putCard(moved);
      onClose();
      // A notebook open at its old address follows it.
      const route = parseRoute(location.pathname);
      if (notebookOf(route) === before) {
        const next = addressOf(moved);
        navigate(inNotebook(route) ? { ...route, id: next } : route, { replace: true });
      }
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog title={`Move ${card.title}`} description="Choose where it lives." onClose={onClose}>
      {options.length ? (
        <>
          <ul role="radiogroup" aria-label="Where it goes" onKeyDown={chooseByKeys} className="flex flex-col gap-1.5">
            {options.map((space, index) => {
              const key = space.kind === 'org' ? space.org.id : 'mine';
              const picked = (chosen?.kind === 'org' ? chosen.org.id : chosen ? 'mine' : undefined) === key;
              return (
                <li key={key} role="none">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={picked}
                    tabIndex={tabStop(picked || (!chosen && index === 0))}
                    onClick={() => setChosen(space)}
                    className={cn(
                      'flex min-h-14 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                      picked ? 'border-brand bg-brand-soft' : 'border-border hover:bg-surface',
                    )}
                  >
                    {space.kind === 'org' ? <OrgTile org={space.org} size={32} /> : <PersonTile size={32} />}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[14px] font-medium">{spaceName(space)}</span>
                      <span className="truncate text-[12.5px] text-muted-foreground">{whoSees(space)}</span>
                    </span>
                    {picked && <Check className="size-4 shrink-0 text-brand" strokeWidth={2.6} aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
            Its history, its GitHub repo and what your AIs may do with it stay as they are. AIs find it as{' '}
            <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[12px] text-foreground">{address}</code> from now on; its old name still reaches it.
          </p>
        </>
      ) : (
        <p className="text-[14px] leading-relaxed text-muted-foreground">There is nowhere else for it yet. Make an organization from the switcher at the top of the rail, then move it there.</p>
      )}
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        {options.length > 0 && (
          <Button variant="primary" disabled={busy || !chosen} onClick={() => void move()}>
            {busy ? 'Moving…' : 'Move'}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/** Who sees a notebook in a space, in a few words. */
function whoSees(space: Here): string {
  if (space.kind === 'person') return 'Only you see it.';
  return space.org.members === 1 ? `Only you are in ${space.org.name} so far.` : `Everyone in ${space.org.name} sees it: ${space.org.members} people.`;
}
