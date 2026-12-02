/**
 * New key (0.6.3): an access key for a script or an agent that can't sign in, such as n8n or an
 * agent on OpenAI's or Claude's API. First its name and what it may do; then, in the same dialog,
 * the key itself, shown this once, with examples that have it and this Quillipi's address filled
 * in (keys.ts). Only that step's own buttons close it, so a stray press can't lose the key. Its
 * look was chosen from previews in step W3.
 */
import type { AccessKey } from '@inklog/core';
import { Tabs } from 'radix-ui';
import { useState } from 'react';
import { api } from '../api';
import { TAB } from '../components/ConnectClaude';
import { keyExamples } from '../keys';
import { CopyButton, CopyLine } from '../pages/Overview';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';

const ACCESS = [
  { readOnly: false, title: 'Read and write', text: 'Reads, edits and commits, as a connected AI does.' },
  { readOnly: true, title: 'Read only', text: 'Only reads: it can’t edit, commit or make notebooks.' },
];

/** `onMade` runs as soon as the key exists, so the list behind the dialog shows it. */
export function NewKey({ onClose, onMade }: { onClose(): void; onMade(): void }) {
  const [name, setName] = useState('');
  const [readOnly, setReadOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [made, setMade] = useState<{ key: AccessKey; secret: string }>();

  const make = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      setMade(await api.makeKey(name.trim(), readOnly));
      onMade();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  if (made) return <ShowKey made={made} onClose={onClose} />;
  return (
    <Dialog title="New access key" description="For a script or an agent that can’t sign in, such as n8n or an agent on OpenAI’s or Claude’s API." onClose={onClose}>
      <form onSubmit={(event) => void make(event)}>
        <Field label="Name" hint="Its changes and commits carry it">
          <input autoFocus required maxLength={60} value={name} placeholder="Such as n8n" onChange={(event) => setName(event.target.value)} className={inputStyles} />
        </Field>
        <fieldset className="mt-4">
          <legend className="mb-2 text-[13px] font-medium">Access</legend>
          <div className="flex flex-col gap-2">
            {ACCESS.map((option) => (
              <label
                key={option.title}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-border px-3.5 py-2.5 transition-colors hover:bg-muted has-checked:border-brand/45 has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring"
              >
                <input type="radio" name="access" checked={readOnly === option.readOnly} onChange={() => setReadOnly(option.readOnly)} className="mt-1 size-4 shrink-0 accent-brand" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium">{option.title}</span>
                  <span className="block text-[12.5px] leading-snug text-muted-foreground">{option.text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            {busy ? 'Making…' : 'Make key'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** The new key, this once, and where to put it. */
function ShowKey({ made: { key, secret }, onClose }: { made: { key: AccessKey; secret: string }; onClose(): void }) {
  const examples = keyExamples(`${location.origin}/mcp`, secret);
  return (
    <Dialog
      title="Copy your key now"
      description={`You won’t see it again. Anyone who has it can ${key.readOnly ? 'read' : 'read and write'} your notebooks.`}
      onClose={onClose}
      dismissable={false}
      className="w-[min(600px,calc(100vw-32px))]"
    >
      <CopyLine text={secret} />
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">
        <span className="font-medium text-agent">{key.name}</span> · {key.readOnly ? 'Read only' : 'Read and write'}. Keep it as you would a password: in your tool’s credentials or an environment variable, never in a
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
