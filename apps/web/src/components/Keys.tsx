/**
 * An access key's row and its dialogs: your own keys on the Agents page (0.6.3), and since 0.11.2 an
 * organization's own keys, for bots that work for it, in its Settings → AIs (step T4b of Design:
 * Teams). A key's name is in an AI's orange, since its work shows as an AI's; its chip says what it
 * may do and opens the dialog that changes it and its notebooks; its second line says when it was
 * made, and by whom for an organization's, and its notebooks; then when it was last used, and its
 * ··· menu: What it may do…, Rename… and Delete…. The mode chip and Rename are an AI app's too.
 */
import { type AiMode, MODE_WORDS } from '@inklog/core';
import { ChevronDown, Ellipsis, Eye, Hourglass, KeyRound, PencilLine, SlidersHorizontal, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { cn } from '../lib/cn';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';
import { Ago } from '../ui/Marks';
import { MenuButton } from '../ui/Menu';

/** Each mode as a row's chip names it: a person's AIs' words, or an organization key's (since 0.11.2), whose commits wait for anyone who can review them. */
type ModeWords = Record<AiMode, { name: string }>;

export const MODE_ICONS: Record<AiMode, typeof Eye> = { edit: PencilLine, review: Hourglass, read: Eye };

/** An AI's mode on its row, which opens the dialog that changes it and its notebooks. */
export function ModeChip({ mode, name, words = MODE_WORDS, onClick }: { mode: AiMode; name: string; words?: ModeWords; onClick(): void }) {
  const Icon = MODE_ICONS[mode];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${words[mode].name}. Change what ${name} may do`}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring touch:h-11',
        mode === 'edit' && 'border-border bg-background text-foreground hover:bg-accent',
        mode === 'review' && 'border-agent-mark/30 bg-agent-soft text-agent hover:brightness-[0.98]',
        mode === 'read' && 'border-border bg-muted text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      <span className="max-sm:sr-only">{words[mode].name}</span>
      <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
    </button>
  );
}

/**
 * One access key. `made` begins its second line: "Made 2h ago" for your own, "Made by Ravi Rao, Dec
 * 18" for an organization's; `notebooks` follows it.
 */
export function KeyRow({
  name,
  mode,
  made,
  notebooks,
  used,
  words = MODE_WORDS,
  onRights,
  onRename,
  onDelete,
}: {
  name: string;
  mode: AiMode;
  made: ReactNode;
  notebooks: string;
  used?: number;
  words?: ModeWords;
  onRights(): void;
  onRename(): void;
  onDelete(): void;
}) {
  const lastUse = used === undefined ? 'Never used' : <>Used <Ago at={used} /></>;
  return (
    <li className="flex min-h-[60px] items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface">
      <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-agent-soft text-agent-mark dark:text-[#ff9f5a]">
        <KeyRound className="size-4" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium text-agent">{name}</span>
        <span className="truncate text-[12.5px] text-muted-foreground max-md:hidden">
          {made} · {notebooks}
        </span>
        {/* On a phone the chip shows only its mark, so this line says the mode and notebooks first, and the last use if there is room. */}
        <span className="truncate text-[12.5px] text-muted-foreground md:hidden">
          {words[mode].name} · {notebooks} · {used === undefined ? 'never used' : <>used <Ago at={used} /></>}
        </span>
      </span>
      <ModeChip mode={mode} name={name} words={words} onClick={onRights} />
      <span className="w-[118px] shrink-0 text-right text-[12.5px] whitespace-nowrap text-muted-foreground max-md:hidden">{lastUse}</span>
      <MenuButton
        label={`More for ${name}`}
        align="end"
        items={[
          { label: 'What it may do…', hint: 'Its mode and notebooks', icon: <SlidersHorizontal />, onSelect: onRights },
          { label: 'Rename…', hint: 'The name its changes and commits carry', icon: <PencilLine />, onSelect: onRename },
          { label: 'Delete…', hint: 'It stops at once', icon: <Trash2 />, danger: true, onSelect: onDelete },
        ]}
        className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent touch:size-11"
      >
        <Ellipsis className="size-4" aria-hidden="true" />
      </MenuButton>
    </li>
  );
}

/** Renaming a connected AI or a key: new changes and commits carry the new name; commits made before keep theirs. `save` renames it. */
export function RenameDialog({
  name: current,
  original,
  placeholder = 'Such as Claude Code · laptop',
  save,
  onClose,
  onDone,
}: {
  name: string;
  original?: string;
  placeholder?: string;
  save(name: string): Promise<unknown>;
  onClose(): void;
  onDone(): void;
}) {
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const rename = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await save(name.trim());
      onDone();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Rename ${current}`} description="Its changes and commits carry this name from now on. Commits made before keep the name they were made with." onClose={onClose}>
      <form onSubmit={(event) => void rename(event)}>
        <Field label="Name" hint={original ? `It is ${original}` : undefined}>
          <input autoFocus required maxLength={60} value={name} placeholder={placeholder} onChange={(event) => setName(event.target.value)} className={inputStyles} />
        </Field>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim() || name.trim() === current}>
            Rename
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/**
 * Deleting a key: whatever uses it is refused from its next request; what it hasn't committed stays,
 * with its name, as `kept` says where. `remove` deletes it.
 */
export function DeleteKeyDialog({ name, kept, remove, onClose, onDone }: { name: string; kept: string; remove(): Promise<unknown>; onClose(): void; onDone(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const confirm = async () => {
    setBusy(true);
    try {
      await remove();
      onDone();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Delete ${name}?`} description="Whatever uses this key is refused from its next request. This can’t be undone; you can make a new key." onClose={onClose}>
      <p className="text-[14px] leading-relaxed">{kept}</p>
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <DialogActions>
        <Button onClick={onClose}>Keep</Button>
        <Button variant="danger" disabled={busy} onClick={() => void confirm()}>
          Delete
        </Button>
      </DialogActions>
    </Dialog>
  );
}
