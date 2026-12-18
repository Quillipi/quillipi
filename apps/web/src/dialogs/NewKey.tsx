/**
 * New key (0.6.3): an access key for a script or an agent that can't sign in, such as n8n or an
 * agent on OpenAI's or Claude's API. First its name and what it may do; then, in the same dialog,
 * the key itself, shown this once, with examples that have it and this Quillipi's address filled
 * in (keys.ts). Only that step's own buttons close it, so a stray press can't lose the key. Its
 * look was chosen from previews in step W3. Since 0.7.4 a key has the modes every connection has,
 * and its notebooks are chosen afterwards on its row, as an app's are.
 *
 * Since 0.11.2 (step T4b of Design: Teams, chosen from previews on 2026-12-19) the same dialog makes
 * an organization's own key, for a bot that works for it, with `org`: its Owners and Admins choose
 * its notebooks here too, all of the organization's or only those ticked, and it reaches none until
 * they choose, since a bot usually needs one or two.
 */
import { AI_MODES, type AccessKey, type AiMode, MODE_WORDS, type NotebookCard, ORG_KEY_MODE_WORDS, type Org } from '@inklog/core';
import { Tabs } from 'radix-ui';
import { useState } from 'react';
import { api } from '../api';
import { TAB } from '../components/ConnectAi';
import { keyExamples } from '../keys';
import { CopyButton, CopyLine } from '../pages/Overview';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';

const option =
  'flex cursor-pointer items-start gap-3 rounded-xl border border-border px-3.5 py-2.5 transition-colors hover:bg-muted has-checked:border-brand/45 has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring';

/**
 * `onMade` runs as soon as the key exists, so the list behind the dialog shows it. With `org`, one of
 * that organization's own keys, which may use `cards`, its notebooks.
 */
export function NewKey({ org, cards = [], onClose, onMade }: { org?: Pick<Org, 'id' | 'name'>; cards?: readonly NotebookCard[]; onClose(): void; onMade(): void }) {
  const [name, setName] = useState('');
  const [mode, setMode] = useState<AiMode>('edit');
  // An organization's key reaches no notebook until they are chosen: all of them, or those ticked.
  const [reach, setReach] = useState<'all' | 'some'>('some');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [made, setMade] = useState<{ key: AccessKey; secret: string }>();
  const words = org ? ORG_KEY_MODE_WORDS : MODE_WORDS;
  const offered = cards.filter((card) => !card.archived);
  const ready = name.trim() !== '' && (!org || reach === 'all' || chosen.size > 0);

  const toggle = (id: string, on: boolean) =>
    setChosen((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const make = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      setMade(org ? await api.makeOrgKey(org.id, { name: name.trim(), mode, notebooks: reach === 'all' ? null : [...chosen].sort() }) : await api.makeKey(name.trim(), mode));
      onMade();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  if (made) return <ShowKey made={made} {...(org ? { org: org.name } : {})} onClose={onClose} />;
  return (
    <Dialog
      title={org ? `New key for ${org.name}` : 'New access key'}
      description={
        org
          ? `For a bot that works for ${org.name}, such as n8n or CI. It keeps working when whoever made it leaves.`
          : 'For a script or an agent that can’t sign in, such as n8n or an agent on OpenAI’s or Claude’s API.'
      }
      onClose={onClose}
    >
      <form onSubmit={(event) => void make(event)}>
        <Field label="Name" hint={org ? `Its changes show as “${name.trim() || 'n8n'} (${org.name})”` : 'Its changes and commits carry it'}>
          <input autoFocus required maxLength={60} value={name} placeholder="Such as n8n" onChange={(event) => setName(event.target.value)} className={inputStyles} />
        </Field>
        <fieldset className="mt-4">
          <legend className="mb-2 text-[13px] font-medium">What it may do</legend>
          <div className="flex flex-col gap-2">
            {AI_MODES.map((value) => (
              <label key={value} className={option}>
                <input type="radio" name="access" checked={mode === value} onChange={() => setMode(value)} className="mt-1 size-4 shrink-0 accent-brand" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium">{words[value].name}</span>
                  <span className="block text-[12.5px] leading-snug text-muted-foreground">{words[value].text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {org && (
          <fieldset className="mt-4">
            <legend className="mb-2 text-[13px] font-medium">Notebooks</legend>
            <div className="flex flex-col gap-2">
              <label className={option}>
                <input type="radio" name="reach" checked={reach === 'all'} onChange={() => setReach('all')} className="mt-1 size-4 shrink-0 accent-brand" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium">All of {org.name}’s notebooks, new ones too</span>
                  <span className="block text-[12.5px] leading-snug text-muted-foreground">Including those closed to Members.</span>
                </span>
              </label>
              <label className={option}>
                <input type="radio" name="reach" checked={reach === 'some'} onChange={() => setReach('some')} className="mt-1 size-4 shrink-0 accent-brand" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium">Only these</span>
                  <span className="block text-[12.5px] leading-snug text-muted-foreground">It is told of these alone.</span>
                </span>
              </label>
            </div>
            {reach === 'some' &&
              (offered.length ? (
                <ul aria-label="Notebooks it may use" className="scroll-quiet mt-2 grid max-h-48 grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto rounded-xl border border-border px-3 py-2 max-sm:grid-cols-1">
                  {offered.map((card) => (
                    <li key={card.id}>
                      <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13.5px]">
                        <input type="checkbox" checked={chosen.has(card.id)} onChange={(event) => toggle(card.id, event.target.checked)} className="size-4 shrink-0 accent-brand" />
                        <span className="size-2.5 shrink-0 rounded-full" style={{ background: card.colour }} aria-hidden="true" />
                        <span className="truncate">{card.title}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[12.5px] text-muted-foreground">{org.name} has no notebooks yet.</p>
              ))}
            {reach === 'some' && offered.length > 0 && chosen.size === 0 && <p className="mt-1.5 text-[12.5px] text-muted-foreground">Tick at least one.</p>}
          </fieldset>
        )}
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !ready}>
            {busy ? 'Making…' : 'Make key'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** The new key, this once, and where to put it; `org` names the organization whose key it is. */
function ShowKey({ made: { key, secret }, org, onClose }: { made: { key: AccessKey; secret: string }; org?: string; onClose(): void }) {
  const examples = keyExamples(`${location.origin}/mcp`, secret, org);
  const words = org ? ORG_KEY_MODE_WORDS : MODE_WORDS;
  return (
    <Dialog
      title="Copy your key now"
      description={`You won’t see it again. Anyone who has it can ${key.mode === 'read' ? 'read' : 'read and write'} ${org ? `${org}’s notebooks it may use` : 'your notebooks'}.`}
      onClose={onClose}
      dismissable={false}
      className="w-[min(600px,calc(100vw-32px))]"
    >
      <CopyLine text={secret} />
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">
        <span className="font-medium text-agent">{key.name}</span> · {words[key.mode].name}. Keep it as you would a password: in your tool’s credentials or an environment variable, never in a
        notebook or a chat.
      </p>
      <Tabs.Root defaultValue={examples[0]!.id} className="mt-5">
        <Tabs.List aria-label="Where you use it" className="no-scrollbar flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-secondary p-1 sm:w-fit">
          {examples.map((example) => (
            <Tabs.Trigger key={example.id} value={example.id} className={TAB}>
              {example.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {examples.map((example) => (
          <Tabs.Content key={example.id} value={example.id} className="mt-3 outline-none">
            <p className="text-[13px] leading-relaxed text-foreground/85">{example.intro}</p>
            {example.code && (
              <div className="relative mt-2">
                <pre className="scroll-quiet max-h-56 overflow-auto rounded-xl border border-border bg-surface py-3 pr-24 pl-3.5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {example.code}
                </pre>
                <CopyButton text={example.code} className="absolute top-1.5 right-1.5 bg-surface" />
              </div>
            )}
            {example.values?.map((value) => (
              <div key={value.label} className="mt-2.5">
                <span className="mb-1 block text-[12px] font-medium text-muted-foreground">{value.label}</span>
                <CopyLine text={value.value} />
              </div>
            ))}
          </Tabs.Content>
        ))}
      </Tabs.Root>
      <DialogActions>
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}
