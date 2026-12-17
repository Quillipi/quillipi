/**
 * Deleting a notebook (since 0.10.3, step T3c of Design: Teams; chosen from previews on 2026-12-16):
 * one dialog that says who loses it now, that it waits 30 days in Recently deleted, that Quillipi then
 * erases its copy while its history stays on GitHub, how many uncommitted changes go with it, and in
 * red when it isn't backed up; then its name typed, as GitHub asks for a repo's. Deleting it takes you
 * to its space's Home, where a line offers Undo. Opened from the notebook's Settings, its overview's
 * ··· and its card's on Home, for people with Full access.
 */
import { type DeletePreview, type NotebookCard, nameTyped } from '@inklog/core';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { eraseLine, losesLine, notBackedUp, waitsLine } from '../deleting';
import { follow } from '../frame/Rail';
import { href, navigate } from '../router';
import { addressOf, homeOf, orgOfCard, spaceOfCard } from '../spaces';
import { useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';

export function DeleteNotebook({ card, onClose }: { card: NotebookCard; onClose(): void }) {
  const me = useShelf((state) => state.me);
  const orgs = useShelf((state) => state.orgs);
  const org = orgOfCard(card, orgs);
  const [preview, setPreview] = useState<DeletePreview>();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    api.deletePreview(card.id).then(setPreview, (failure: Error) => setError(failure.message));
  }, [card.id]);

  // Until the library answers, the card's own summary says how it stands.
  const backup = preview ? preview.backup : card.summary?.backup;
  const warning = notBackedUp(card.title, backup);
  const uncommitted = preview?.uncommitted ?? card.summary?.uncommitted ?? 0;
  const repo = me?.github ? `${me.github}/${card.id}` : undefined;

  const remove = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const item = await api.deleteNotebook(card.id, typed);
      const shelf = useShelf.getState();
      const home = href(homeOf(spaceOfCard(card, orgs)));
      shelf.removeCard(card.id);
      shelf.addDeleted(item);
      shelf.setJustDeleted({ item, home });
      onClose();
      navigate(home);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog title={`Delete ${card.title}?`} onClose={onClose}>
      <form onSubmit={(event) => void remove(event)}>
        <div className="flex flex-col gap-3 text-[13.5px] leading-relaxed">
          <p>{preview || !org ? losesLine(preview?.people ?? 1, org?.name) : `Everyone in ${org.name} who can see it loses it now, with their AIs. Open pages close, and AIs are told why.`}</p>
          <p>{waitsLine(org?.name)}</p>
          <p>{eraseLine(backup, uncommitted, repo)}</p>
          {warning && (
            <p className="rounded-xl bg-removed/8 px-3 py-2.5 text-removed" role="alert">
              ⚠ {warning}
              {backup?.state === 'stopped' && (
                <>
                  {' '}
                  To keep its history,{' '}
                  <a
                    className="font-medium underline underline-offset-2"
                    href={href({ page: 'notebook-settings', id: addressOf(card), tab: 'backup' })}
                    onClick={(event) => {
                      onClose();
                      follow(event);
                    }}
                  >
                    try its backup again in Settings → Backup
                  </a>{' '}
                  first.
                </>
              )}
            </p>
          )}
        </div>
        <div className="mt-5">
          <Field label={`Type ${card.title} to confirm`}>
            <input autoFocus value={typed} onChange={(event) => setTyped(event.target.value)} className={inputStyles} autoComplete="off" spellCheck={false} />
          </Field>
        </div>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" disabled={!nameTyped(typed, card.title) || busy}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
