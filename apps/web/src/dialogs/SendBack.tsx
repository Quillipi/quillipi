/**
 * Sending a waiting commit back with a note (since 0.13.0, step T6a of Design: Teams; chosen from
 * previews on 2026-12-24). Its words stay in the notebook, uncommitted, for whoever asked to fix and
 * ask again; the note says what should change: an AI reads it on its next call, its person in History.
 * A tick takes the changes out of the text as well, which is where it starts for an AI's cut that
 * waited for nothing else, since saying no to a cut means the words come back.
 */
import { MAX_REVIEW_NOTE, type WaitingCommit, firstLine } from '@inklog/core';
import { useState } from 'react';
import { api } from '../api';
import { noteReadBy, onlyCuts } from '../review';
import { useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field } from '../ui/Dialog';

export function SendBack({ waiting, onClose, onSent }: { waiting: WaitingCommit; onClose(): void; onSent(sent: { kept: number; out: boolean }): void }) {
  const me = useShelf((state) => state.me?.id);
  const [note, setNote] = useState('');
  const [out, setOut] = useState(() => onlyCuts(waiting.reasons));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const send = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const { kept } = await api.sendBack(waiting.id, waiting.version, note, out);
      onSent({ kept, out });
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog title={`Send back “${firstLine(waiting.message, 60)}”`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <Field label="What should change" hint="Optional">
          <textarea
            autoFocus
            rows={4}
            value={note}
            maxLength={MAX_REVIEW_NOTE}
            placeholder="Such as: use rupees, not dollars."
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                if (!busy) void send();
              }
            }}
            className="block w-full resize-y rounded-xl border border-input bg-background px-3 py-2.5 text-[14px] leading-snug outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-brand focus:ring-[3px] focus:ring-brand/15 touch:text-[16px]"
          />
        </Field>
        <p className="mt-1.5 text-[12.5px] leading-snug text-muted-foreground">{noteReadBy(waiting.by, me)}</p>
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-[13.5px] leading-snug">
          <input type="checkbox" checked={out} onChange={(event) => setOut(event.target.checked)} className="mt-px size-4 shrink-0 cursor-pointer rounded-[5px] accent-brand touch:size-5" />
          <span>
            Also take the changes out of the text
            <span className="block text-[12.5px] text-muted-foreground">{out ? 'Those paragraphs go back to the last commit. Any that changed again since stay as they are.' : 'Without this, the words stay in the notebook, uncommitted.'}</span>
          </span>
        </label>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Sending…' : 'Send back'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
