/**
 * The AI instructions editor (step 3.4c): what every AI is told before it reads or writes. There
 * are two levels. "For this notebook" is kept in the notebook's AGENTS.md and committed like any
 * other change; it opens from the overview. "For every notebook" is kept by the cloud's library;
 * it opens from Agents. An AI gets both at the top of every `map` reply, those for every notebook
 * first.
 *
 * Only this screen changes them. No Quillipi tool can, so an AI can never rewrite its own rules,
 * and text hidden in a page can't make it do so.
 *
 * The editor is a plain text box, with headings and rules to add in one press, how many tokens the
 * instructions cost in every chat (with a warning when they get long), and a preview of exactly
 * what an AI receives. A notebook's own are changed by people with Full access to it (since
 * 0.10.0); anyone else reads them here. The same editor is the AI instructions tab of the notebook's
 * Settings (pages/NotebookSettings.tsx).
 *
 * Since 0.11.0 (step T4a of Design: Teams) an organization has instructions for every notebook in
 * it too, `org`, which its Owners and Admins change in its Settings → Instructions and everyone in it
 * reads; and in the cloud an AI gets them in layers, each signed: its person's own, then the
 * organization's, then the notebook's, where they differ the later winning. The preview shows
 * exactly that, for the person looking (core's renderLayers).
 */
import { MAX_INSTRUCTIONS, type Org, can, estimateTokens, renderInstructions, renderLayers } from '@inklog/core';
import { Check, Eye, PencilLine, Plus, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Said } from '../aloud';
import { api } from '../api';
import { chooseByKeys, tabStop } from '../lib/choose';
import { cn } from '../lib/cn';
import { cardAt } from '../spaces';
import { useApp, useLevel, useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog, DialogActions } from '../ui/Dialog';

const HEADINGS = ['Before you start', 'When reading', 'When writing', 'When committing', 'Never'];
const RULES = [
  'Write completely and correctly.',
  'Say what you didn’t check.',
  'Don’t guess: ask when you are unsure.',
  'Record every decision with what, why and how.',
  'Write simply, in plain words.',
  'Commit with a message that says what changed and why.',
  'After a change, update every other place that states the same fact.',
];
/** Past this the instructions cost enough in every chat to be worth trimming. */
const LONG = 600;

/** Whose instructions: this notebook's own, the person's for every notebook, or an organization's for every notebook in it (since 0.11.0). */
export type InstructionsScope = 'notebook' | 'shared' | 'org';

export function Instructions({ scope, onClose }: { scope: 'notebook' | 'shared'; onClose(): void }) {
  const info = useApp((state) => state.info);
  return (
    <Dialog
      title={scope === 'notebook' ? `AI instructions for ${info?.name ?? 'this notebook'}` : 'AI instructions for every notebook'}
      description={
        scope === 'notebook'
          ? 'What this notebook is and how to work in it. Every AI gets them before it reads or writes here.'
          : 'Your way of working. Every AI gets them in every notebook, before the notebook’s own.'
      }
      onClose={onClose}
      className="w-[min(760px,calc(100vw-32px))]"
    >
      <InstructionsEditor scope={scope} onDone={onClose} />
    </Dialog>
  );
}

/**
 * The instructions themselves: Write and What an AI receives, and Save. In a dialog, `onDone` closes
 * it once saved, beside Cancel; on a page it stays, saying Saved. A notebook's own are read-only to
 * anyone without Full access to it, and an organization's (`org`, since 0.11.0) to anyone but its
 * Owners and Admins.
 */
export function InstructionsEditor({ scope, org, onDone }: { scope: InstructionsScope; org?: Org; onDone?(): void }) {
  const info = useApp((state) => state.info);
  const notebook = useApp((state) => state.notebook) ?? '';
  const card = useShelf((state) => cardAt(state.cards, notebook));
  const orgs = useShelf((state) => state.orgs);
  // For an organization's, the preview is for one of its notebooks, as an AI there gets it.
  const sample = useShelf((state) => (org ? state.cards.find((each) => each.space?.kind === 'org' && each.space.id === org.id && !each.archived)?.address : undefined));
  const me = useShelf((state) => state.me);
  const cloud = useShelf((state) => state.host) === 'cloud';
  const level = useLevel();
  // The organization of the notebook that is open, whose instructions an AI gets there too (since 0.11.0).
  const notebookOrg = card?.space?.kind === 'org' ? orgs.find((each) => each.id === card.space!.id) : undefined;
  const manager = org?.role === 'owner' || org?.role === 'admin';
  const readOnly = (scope === 'notebook' && !can(level, 'manage')) || (scope === 'org' && !manager);
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState<string>();
  const [saved, setSaved] = useState('');
  const [done, setDone] = useState(false);
  /** The other layers' text, for the preview: the person's own and the organization's, which an AI gets with these. */
  const [layers, setLayers] = useState<{ person: string; org: string }>({ person: '', org: '' });
  /** Who saved an organization's last, and when. */
  const [savedBy, setSavedBy] = useState<{ name: string; at: number }>();
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let current = true;
    const load = async () => {
      if (scope === 'org') {
        const kept = await api.orgInstructions(org!.id);
        if (current && kept.by && kept.at) setSavedBy({ name: kept.by.name, at: kept.at });
        return { mine: kept.text, person: '', org: '' };
      }
      if (scope === 'notebook') {
        const mine = await api.instructions();
        const person = cloud ? (await api.sharedInstructions().catch(() => ({ text: '' }))).text : '';
        const theirs = cloud && notebookOrg ? (await api.orgInstructions(notebookOrg.id).catch(() => ({ text: '' }))).text : '';
        return { mine: mine.text, person, org: theirs };
      }
      return { mine: (await api.sharedInstructions()).text, person: '', org: '' };
    };
    load().then(
      (loaded) => {
        if (!current) return;
        setText(loaded.mine);
        setSaved(loaded.mine);
        setLayers({ person: loaded.person, org: loaded.org });
      },
      (failure: Error) => current && setError(failure.message),
    );
    return () => {
      current = false;
    };
  }, [scope, cloud, org?.id, notebookOrg?.id]);

  const value = text ?? '';
  const tokens = estimateTokens(value);
  const given = preview(scope, value, { info, me, cloud, card, notebookOrg, org, sample, layers });
  const dirty = text !== undefined && value.trim() !== saved.trim();
  const tooLong = value.length > MAX_INSTRUCTIONS;

  const add = (line: string) => {
    setText(`${value.trimEnd()}${value.trim() ? '\n' : ''}${line}\n`);
    requestAnimationFrame(() => {
      const area = box.current;
      if (!area) return;
      area.focus();
      area.selectionStart = area.selectionEnd = area.value.length;
      area.scrollTop = area.scrollHeight;
    });
  };
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (scope === 'org') {
        const kept = await api.setOrgInstructions(org!.id, value);
        if (kept.by && kept.at) setSavedBy({ name: kept.by.name, at: kept.at });
      } else {
        await (scope === 'notebook' ? api.setInstructions(value) : api.setSharedInstructions(value));
      }
      if (onDone) return onDone();
      setSaved(value);
      setDone(true);
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  };
  // Who changes them, under the editor: a notebook in an organization may have several people with Full access, and an organization's are its Owners' and Admins'.
  const who =
    scope === 'org'
      ? `Only ${org!.name}’s Owners and Admins change these, here.${savedBy ? ` Saved by ${savedBy.name}, ${new Date(savedBy.at).toLocaleDateString([], { day: 'numeric', month: 'short' })}.` : ''}`
      : scope === 'notebook' && card?.space?.kind === 'org'
        ? 'Only people with Full access to this notebook change these, here.'
        : 'Only you change these, here.';

  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        <div role="tablist" aria-label="Instructions" onKeyDown={chooseByKeys} className="flex gap-0.5 rounded-[10px] bg-secondary p-0.5">
          {(
            [
              ['write', 'Write', PencilLine],
              ['preview', 'What an AI receives', Eye],
            ] as const
          ).map(([key, label, Shape]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              tabIndex={tabStop(tab === key)}
              onClick={() => setTab(key)}
              className="flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-tile touch:h-11"
            >
              <Shape className="size-3.5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <span className={cn('flex items-center gap-1 text-[12.5px] text-muted-foreground tabular-nums', tokens > LONG && 'font-medium text-[#b45309]')} title={scope === 'org' ? `Added to every chat in ${org?.name ?? 'its'}’s notebooks` : 'Added to every chat that uses this notebook'}>
          {tokens > LONG && <TriangleAlert className="size-3.5" aria-hidden="true" />}
          about {tokens.toLocaleString()} tokens in every chat
        </span>
      </div>

      {tab === 'write' ? (
        <>
          <textarea
            ref={box}
            value={value}
            disabled={text === undefined}
            readOnly={readOnly}
            spellCheck
            rows={12}
            aria-label="Instructions"
            placeholder={text === undefined ? 'Opening…' : readOnly ? 'No instructions yet.' : 'Before you start\n- Read Start here first.\n\nWhen writing\n- Write completely and correctly.'}
            onChange={(event) => {
              setText(event.target.value);
              setDone(false);
            }}
            className={cn(
              'scroll-quiet block h-[min(40vh,340px)] w-full resize-none rounded-xl border border-field bg-background px-3.5 py-3 font-mono text-[13px] leading-relaxed outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-brand focus:ring-[3px] focus:ring-brand/15 touch:text-[16px]',
              readOnly && 'bg-surface focus:border-field focus:ring-0',
            )}
          />
          {!readOnly && (
            <>
              <Suggestions label="Add a heading" items={HEADINGS.filter((heading) => !value.includes(heading))} onAdd={(heading) => add(`${value.trim() ? '\n' : ''}${heading}`)} />
              <Suggestions label="Add a rule" items={RULES.filter((rule) => !value.includes(rule))} onAdd={(rule) => add(`- ${rule}`)} />
            </>
          )}
        </>
      ) : (
        <pre className="scroll-quiet h-[min(52vh,460px)] overflow-auto rounded-xl border border-border bg-surface px-3.5 py-3 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">
          {given || emptyText(scope, org)}
        </pre>
      )}

      {tokens > LONG && !tooLong && <p className="mt-3 text-[12.5px] leading-snug text-[#b45309]">These are long. An AI reads them at the start of every chat, so each line costs every time: keep the rules that change what it does.</p>}
      {tooLong && (
        <p className="mt-3 text-[12.5px] text-removed" role="alert">
          Too long by {(value.length - MAX_INSTRUCTIONS).toLocaleString()} characters. Quillipi keeps at most {MAX_INSTRUCTIONS.toLocaleString()}.
        </p>
      )}
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}

      <DialogActions className="justify-between gap-4 max-sm:flex-col max-sm:items-stretch">
        <p className="flex items-start gap-1.5 text-[12.5px] leading-snug text-muted-foreground">
          <ShieldCheck className="mt-px size-3.5 shrink-0 text-added" aria-hidden="true" />
          <span>
            {who} No AI tool can.
            {scope === 'notebook' && !readOnly && ' Saving makes an uncommitted change, to commit like any other.'}
          </span>
        </p>
        <span className="flex shrink-0 items-center justify-end gap-2">
          {done && !dirty && (
            <Said className="flex items-center gap-1 text-[13px] font-medium text-added">
              <Check className="size-3.5" strokeWidth={2.6} aria-hidden="true" /> Saved
            </Said>
          )}
          {onDone && <Button onClick={onDone}>{readOnly ? 'Close' : 'Cancel'}</Button>}
          {!readOnly && (
            <Button variant="primary" disabled={!dirty || busy || tooLong} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          )}
        </span>
      </DialogActions>
    </>
  );
}

/**
 * Exactly what an AI gets, for the preview: on a laptop the one owner's form; in the cloud (since
 * 0.11.0) the layers an AI working for the person looking gets, each signed, with a line standing in
 * for the layers this screen doesn't hold.
 */
function preview(
  scope: InstructionsScope,
  value: string,
  {
    info,
    me,
    cloud,
    card,
    notebookOrg,
    org,
    sample,
    layers,
  }: {
    info: { name: string; person: { name: string } } | undefined;
    me: { name: string } | undefined;
    cloud: boolean;
    card: { address?: string; id: string } | undefined;
    notebookOrg: Org | undefined;
    org: Org | undefined;
    /** One of the organization's notebooks, by address, for its instructions' preview. */
    sample: string | undefined;
    layers: { person: string; org: string };
  },
): string {
  const person = info?.person.name ?? me?.name;
  if (!cloud) return renderInstructions({ owner: person ?? 'the owner', notebook: value });
  // For every notebook, theirs or the organization's: with none written, nothing of them reaches an AI.
  if (scope !== 'notebook' && !value.trim()) return '';
  if (scope === 'org') {
    return renderLayers({
      address: sample ?? `${org!.slug}/a-notebook`,
      person: { ...(person ? { name: person } : {}), text: 'Each person’s own, for their own AIs, come first.' },
      org: { name: org!.name, text: value },
      notebook: 'Each notebook’s own come here.',
    });
  }
  if (scope === 'shared') return renderLayers({ address: 'a notebook of yours', person: { ...(person ? { name: person } : {}), text: value }, notebook: 'This notebook’s own instructions come here.' });
  return renderLayers({
    address: card?.address ?? card?.id ?? info?.name ?? 'this notebook',
    person: { ...(person ? { name: person } : {}), text: layers.person },
    ...(notebookOrg ? { org: { name: notebookOrg.name, text: layers.org } } : {}),
    notebook: value,
  });
}

/** What the preview says when an AI gets none of these. */
function emptyText(scope: InstructionsScope, org: Org | undefined): string {
  if (scope === 'org') return `Nothing from ${org?.name ?? 'the organization'} yet: AIs in its notebooks get their person’s own instructions and each notebook’s.`;
  if (scope === 'shared') return 'Nothing yet: your AIs get each notebook’s own instructions alone.';
  return 'Nothing: there are no instructions yet, so an AI gets only the notebook’s map.';
}

function Suggestions({ label, items, onAdd }: { label: string; items: string[]; onAdd(item: string): void }) {
  if (!items.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      <span className="mr-0.5 text-[12px] font-medium text-muted-foreground">{label}</span>
      {items.map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => onAdd(item)}
          className="flex h-7 items-center gap-1 rounded-full border border-border bg-background pr-2.5 pl-1.5 text-[12.5px] outline-none transition-colors hover:border-brand-tint hover:bg-brand-soft hover:text-brand focus-visible:ring-2 focus-visible:ring-ring touch:h-11"
        >
          <Plus className="size-3 opacity-60" aria-hidden="true" />
          {item}
        </button>
      ))}
    </div>
  );
}
