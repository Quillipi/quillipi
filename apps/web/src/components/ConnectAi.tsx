/**
 * Connect your AI (0.6.4), on the Agents page and in Home's Get started: this Quillipi's address
 * once, the apps as chips in three groups, and the chosen app's numbered steps below, with copy
 * buttons, a one-click link where the app has one, and a few notes. Its look was chosen from
 * previews in step W3 ("pick an app, see its steps"). The apps and their steps are in connect.ts.
 */
import { Blocks, Check, CircleCheck, CodeXml, ExternalLink, KeyRound, MessageSquare, MessagesSquare, Plus, SquareTerminal } from 'lucide-react';
import { RadioGroup } from 'radix-ui';
import { type ReactNode, useMemo, useState } from 'react';
import { CHECKED, type ConnectApp, type ConnectStep, connectApps, FEEDBACK, GROUPS, pieces } from '../connect';
import { CopyLine } from '../pages/Overview';
import { Button, ButtonLink } from '../ui/Button';

/** A tab in a track like Home's; New key's examples use it. */
export const TAB =
  'flex h-8 shrink-0 items-center rounded-[9px] px-3 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-tile touch:h-10';

/** Plain icons by kind of app: no maker's logo is drawn. */
const ICONS: Record<ConnectApp['id'], typeof MessageSquare> = {
  claude: MessageSquare,
  chatgpt: MessageSquare,
  'chat-other': MessagesSquare,
  'claude-code': SquareTerminal,
  codex: SquareTerminal,
  cursor: CodeXml,
  vscode: CodeXml,
  'tool-other': Blocks,
  key: KeyRound,
};

const CHIP =
  'inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-[13px] font-medium text-foreground/80 outline-none transition-[background-color,border-color,color] hover:border-input hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:border-brand/45 data-[state=checked]:bg-brand-soft data-[state=checked]:text-brand touch:h-10 [&_svg]:size-3.5 [&_svg]:shrink-0';

/**
 * `connected` ticks the apps already connected (connect.ts, connectedApps); `onNewKey` opens New key
 * for the access key's first step.
 */
export function ConnectAi({ connected, onNewKey }: { connected?: ReadonlySet<ConnectApp['id']>; onNewKey(): void }) {
  const door = `${location.origin}/mcp`;
  const apps = useMemo(() => connectApps(door), [door]);
  const [chosen, setChosen] = useState<ConnectApp['id']>('claude');
  const app = apps.find((one) => one.id === chosen)!;

  return (
    <div>
      <span className="mb-1.5 block text-[12.5px] font-medium text-muted-foreground">Your Quillipi’s address, the same for every app</span>
      <CopyLine text={door} />

      <RadioGroup.Root value={chosen} onValueChange={(value) => setChosen(value as ConnectApp['id'])} aria-label="Your AI app" className="mt-4 flex flex-col gap-2.5 max-sm:gap-3.5">
        {GROUPS.map((group) => (
          <div key={group.id} role="group" aria-labelledby={`connect-${group.id}`} className="grid grid-cols-[152px_1fr] items-start gap-3 max-sm:grid-cols-1 max-sm:gap-1.5">
            <span id={`connect-${group.id}`} className="pt-2 text-[11.5px] font-semibold tracking-[0.05em] text-faint uppercase max-sm:pt-0">
              {group.label}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {apps
                .filter((one) => one.group === group.id)
                .map((one) => {
                  const Icon = ICONS[one.id];
                  const on = connected?.has(one.id);
                  return (
                    <RadioGroup.Item key={one.id} value={one.id} className={CHIP}>
                      <Icon aria-hidden="true" />
                      {one.name}
                      {on && (
                        <>
                          <Check className="text-added" strokeWidth={2.6} aria-hidden="true" />
                          <span className="sr-only">, connected</span>
                        </>
                      )}
                    </RadioGroup.Item>
                  );
                })}
            </div>
          </div>
        ))}
      </RadioGroup.Root>

      <section aria-label={`Steps for ${app.name}`} className="mt-4 rounded-xl border border-border bg-surface p-4 max-md:p-3.5">
        <div className="mb-3.5 flex items-start gap-3 max-sm:flex-col max-sm:gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] leading-snug font-semibold">{app.name}</h3>
            <p className="text-[12.5px] leading-snug text-muted-foreground">{app.covers}</p>
          </div>
          {app.tried ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-background px-2.5 py-1 text-[12px] font-medium text-added ring-1 ring-border" title={app.tried}>
              <CircleCheck className="size-3.5" aria-hidden="true" /> Tried with Quillipi
            </span>
          ) : (
            <span className="rounded-full bg-secondary px-2.5 py-1 text-[12px] font-medium text-muted-foreground">Not tried yet</span>
          )}
        </div>

        <ol className="flex flex-col gap-3">
          {app.steps.map((step, index) => (
            <Step key={step.text} n={index + 1}>
              <StepBody step={step} onNewKey={onNewKey} />
            </Step>
          ))}
        </ol>

        {app.notes.length > 0 && (
          <ul className="mt-3.5 flex flex-col gap-1.5 border-t border-border pt-3">
            {app.notes.map((note) => (
              <li key={note.text} className="text-[12.5px] leading-relaxed text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground/85">
                <Rich text={note.text} />
                {note.link && (
                  <>
                    {' '}
                    <a href={note.link.href} target="_blank" rel="noopener noreferrer" className="font-medium text-brand underline-offset-4 hover:underline">
                      {note.link.label}
                    </a>
                  </>
                )}
                {note.copy && <CopyLine text={note.copy} className="mt-1.5" wrap />}
              </li>
            ))}
          </ul>
        )}

        <p className="mt-3.5 text-[12.5px] leading-relaxed text-muted-foreground">
          {status(app)}{' '}
          <a href={`mailto:${FEEDBACK}`} className="font-medium text-brand underline-offset-4 hover:underline">
            {FEEDBACK}
          </a>
          .
        </p>
      </section>
    </div>
  );
}

/** How far the app was tried, and an invitation to say how it went, ending before the address. */
function status(app: ConnectApp): string {
  if (app.tried) return `${app.tried}. If it goes differently for you, please write to`;
  const source = app.id.endsWith('-other') ? 'any app that adds remote MCP servers with OAuth should work' : `these steps follow ${app.name}’s docs, read on ${CHECKED}`;
  return `Not tried with Quillipi yet: ${source}. Whether it works or not, please write to`;
}

function StepBody({ step, onNewKey }: { step: ConnectStep; onNewKey(): void }) {
  return (
    <>
      <Rich text={step.text} />
      {step.copy && <CopyLine text={step.copy} className="mt-2" wrap />}
      {step.link && (
        <ButtonLink size="sm" href={step.link.href} className="mt-2 flex w-fit">
          {step.link.label} <ExternalLink className="size-3.5" aria-hidden="true" />
        </ButtonLink>
      )}
      {step.newKey && (
        <Button size="sm" variant="primary" className="mt-2 flex" onClick={onNewKey}>
          <Plus className="size-4" aria-hidden="true" /> New key
        </Button>
      )}
    </>
  );
}

/** A step's text, with its **bold** and `code`. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {pieces(text).map((piece, index) =>
        piece.kind === 'bold' ? (
          <b key={index}>{piece.text}</b>
        ) : piece.kind === 'code' ? (
          <code key={index} className="rounded-md bg-background px-1 py-px font-mono text-[12.5px] ring-1 ring-border [overflow-wrap:anywhere]">
            {piece.text}
          </code>
        ) : (
          piece.text
        ),
      )}
    </>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3 text-[13.5px] leading-relaxed text-foreground/85 [&_b]:font-semibold [&_b]:text-foreground">
      <span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-brand-soft text-[11.5px] font-semibold text-brand" aria-hidden="true">
        {n}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}
