/**
 * What an AI may do (0.7.4): one dialog for an AI app's connection or an access key, with its mode
 * (Read and write, Commits wait for you, Read only) and the notebooks it may use (every one, new
 * ones too, or only those ticked). Opened from the chip on its row or "What it may do…" in its ···
 * menu, as Karan chose from previews in M6b. Only the signed-in owner can change these; the library
 * logs every change, and the AI is held to it from its next call.
 *
 * Since 0.11.2, with `org`, for one of an organization's own keys, which its Owners and Admins
 * change: its notebooks are the organization's, and the audit log keeps each change.
 */
import { AI_MODES, type AiMode, MODE_WORDS, type NotebookCard, ORG_KEY_MODE_WORDS, type Org } from '@inklog/core';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { reconnectsFor } from '../rights';
import { Button } from '../ui/Button';
import { notebookLabel } from '../spaces';
import { useShelf } from '../store';
import { Dialog, DialogActions } from '../ui/Dialog';

/** The connection the dialog is for: an app's or a key's. */
export interface RightsTarget {
  id: string;
  name: string;
  mode: AiMode;
  notebooks?: string[];
  key?: boolean;
}

const option =
  'flex cursor-pointer items-start gap-3 rounded-xl border border-border px-3.5 py-2.5 transition-colors hover:bg-muted has-checked:border-brand/45 has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring';

export function RightsDialog({ target, cards, org, onClose, onDone }: { target: RightsTarget; cards: readonly NotebookCard[]; org?: Pick<Org, 'id' | 'name'>; onClose(): void; onDone(): void }) {
  const orgs = useShelf((state) => state.orgs);
  const [mode, setMode] = useState<AiMode>(target.mode);
  const [all, setAll] = useState(!target.notebooks);
  const [chosen, setChosen] = useState(() => new Set(target.notebooks ?? []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // Archived notebooks are offered only when it may use one already, so it can be taken away.
  const offered = cards.filter((card) => !card.archived || chosen.has(card.id) || target.notebooks?.includes(card.id));
  const notebooks = all ? null : [...chosen].sort();
  const notebooksChanged = all ? target.notebooks !== undefined : !target.notebooks || target.notebooks.join() !== notebooks!.join();
  const changed = mode !== target.mode || notebooksChanged;
  const words = org ? ORG_KEY_MODE_WORDS : MODE_WORDS;

  const toggle = (id: string, on: boolean) =>
    setChosen((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const change = { ...(mode !== target.mode ? { mode } : {}), ...(notebooksChanged ? { notebooks } : {}) };
      await (org ? api.changeOrgKey(org.id, target.id, change) : api.setRights(target.id, change));
      onDone();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog title={`What ${target.name} may do`} description={`Applies from its next call. ${org ? `${org.name}’s Owners and Admins change this` : 'Only you change this'}; no AI tool can.`} onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium">Mode</legend>
          <div className="flex flex-col gap-2">
            {AI_MODES.map((value) => (
              <label key={value} className={option}>
                <input type="radio" name="mode" checked={mode === value} onChange={() => setMode(value)} className="mt-1 size-4 shrink-0 accent-brand" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium">{words[value].name}</span>
                  <span className="block text-[12.5px] leading-snug text-muted-foreground">{words[value].text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-4">
          <legend className="mb-2 text-[13px] font-medium">Notebooks</legend>
          <div className="flex flex-col gap-2">
            <label className={option}>
              <input type="radio" name="notebooks" checked={all} onChange={() => setAll(true)} className="mt-1 size-4 shrink-0 accent-brand" />
              <span className="min-w-0">
                <span className="block text-[14px] font-medium">{org ? `All of ${org.name}’s notebooks, new ones too` : 'All notebooks, new ones too'}</span>
                <span className="block text-[12.5px] leading-snug text-muted-foreground">{org ? 'Including those closed to Members.' : 'It can make notebooks when it may read and write.'}</span>
              </span>
            </label>
            <label className={option}>
              <input type="radio" name="notebooks" checked={!all} onChange={() => setAll(false)} className="mt-1 size-4 shrink-0 accent-brand" />
              <span className="min-w-0">
                <span className="block text-[14px] font-medium">Only these</span>
                <span className="block text-[12.5px] leading-snug text-muted-foreground">{org ? 'It is told of these alone.' : 'It is told of these alone, and can’t make notebooks.'}</span>
              </span>
            </label>
          </div>
          {!all && (
            <ul aria-label="Notebooks it may use" className="scroll-quiet mt-2 grid max-h-48 grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto rounded-xl border border-border px-3 py-2 max-sm:grid-cols-1">
              {offered.map((card) => (
                <li key={card.id}>
                  <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13.5px]">
                    <input type="checkbox" checked={chosen.has(card.id)} onChange={(event) => toggle(card.id, event.target.checked)} className="size-4 shrink-0 accent-brand" />
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: card.colour }} aria-hidden="true" />
                    <span className="truncate">
                      {/* An organization's key may use only its notebooks, so their titles say enough, as in New key. */}
                      {org ? card.title : notebookLabel(card, orgs)}
                      {card.archived && <span className="text-muted-foreground"> · archived</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {!all && chosen.size === 0 && <p className="mt-1.5 text-[12.5px] text-muted-foreground">Tick at least one.</p>}
        </fieldset>

        {!target.key && reconnectsFor(target.mode, mode) && (
          <p className="mt-3 flex gap-2 text-[12.5px] leading-snug text-[#b45309]">
            <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
            Some apps, such as claude.ai, keep the tools they listed first. If it still can’t write, remove the connector in the app, add it again and start a new chat.
          </p>
        )}
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !changed || (!all && chosen.size === 0)}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
