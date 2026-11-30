/**
 * Agents: how to connect Claude, the AI instructions for every notebook (step 3.4c), the connected
 * AIs, and which notebook tools use when a chat names none. Each AI app's sign-in is a connection
 * (0.6.0) with the name its work is credited by: a row each, with when it was last used, and a ···
 * menu to rename it or disconnect it, like the notebook tree's rows. Each AI's mode comes later.
 * Laid out like Home: the top bar says how many AIs are connected, and each part is a card.
 */
import type { AgentConnection } from '@inklog/core';
import { Ellipsis, PencilLine, ShieldCheck, Unplug } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Problem } from '../App';
import { api } from '../api';
import { ConnectClaude } from '../components/ConnectClaude';
import { Instructions } from '../dialogs/Instructions';
import { Band, TopBar } from '../frame/TopBar';
import { cn } from '../lib/cn';
import { loadHome, useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';
import { AgentMark, Ago } from '../ui/Marks';
import { MenuButton } from '../ui/Menu';
import { Context } from './Home';

export function Agents() {
  const [connections, setConnections] = useState<AgentConnection[]>();
  const [error, setError] = useState<Error>();
  const [failure, setFailure] = useState<string>();
  const [renaming, setRenaming] = useState<AgentConnection>();
  const [disconnecting, setDisconnecting] = useState<AgentConnection>();
  const [instructing, setInstructing] = useState(false);
  const [shared, setShared] = useState<{ text: string; tokens: number }>();
  const cards = useShelf((state) => state.cards);
  const fallback = useShelf((state) => state.default);
  const load = () => void api.agents().then(({ connections: found }) => setConnections(found), setError);

  useEffect(load, []);
  // The default notebook comes with Home's data.
  useEffect(() => {
    loadHome().catch(setError);
  }, []);
  useEffect(() => {
    if (!instructing) void api.sharedInstructions().then(setShared, () => setShared(undefined));
  }, [instructing]);

  if (error) return <Problem error={error} />;
  const notebooks = cards.filter((card) => !card.archived);
  const chosen = fallback ?? [...notebooks].sort((a, b) => a.createdAt - b.createdAt)[0]?.id;
  const signedIn = connections?.filter((connection) => connection.signedIn).length ?? 0;

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <TopBar>
        <Context
          art="/3d/sparkles_3d.png"
          title="Agents"
          figure={
            connections && (
              <>
                <strong>{signedIn}</strong> {signedIn === 1 ? 'AI' : 'AIs'} connected
              </>
            )
          }
        >
          <p className="truncate text-[12.5px] text-muted-foreground max-md:hidden">Claude reads and writes your notebooks through Quillipi</p>
        </Context>
      </TopBar>
      <Band>
        <nav aria-label="Where you are" className="text-[14px] font-medium">
          <span aria-current="page">Agents</span>
        </nav>
      </Band>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[860px] flex-col gap-5 px-6 py-7 max-md:px-4 max-md:py-5">
          <Card title="Connect Claude" text="Claude then reads and writes your notebooks from any chat, on the phone and in Claude Code, with your laptop off.">
            <ConnectClaude />
          </Card>

          <Card
            title="AI instructions for every notebook"
            text="Your way of working, such as “write completely and correctly”. Every AI gets them at the start of every chat, before a notebook’s own instructions, so you don’t have to say them again."
            action={
              <Button onClick={() => setInstructing(true)}>
                <PencilLine className="size-4" aria-hidden="true" /> {shared?.text ? 'Edit' : 'Write them'}
              </Button>
            }
          >
            {shared?.text ? (
              <pre className="scroll-quiet max-h-40 overflow-auto rounded-xl border border-border bg-surface px-3.5 py-3 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">{shared.text}</pre>
            ) : (
              <p className="rounded-xl border border-dashed border-input bg-surface px-3.5 py-3 text-[13.5px] text-muted-foreground">None yet. An AI gets only each notebook’s own instructions.</p>
            )}
            <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
              <ShieldCheck className="size-3.5 text-added" aria-hidden="true" />
              Only you change these, here. No AI tool can.
              {shared?.text ? ` About ${shared.tokens.toLocaleString()} tokens in every chat.` : ''}
            </p>
          </Card>

          <Card title="Connected AIs" text="Every AI’s changes and commits carry its name. Rename one to tell two apart, or disconnect one to sign it out.">
            {!connections ? (
              <p className="text-muted-foreground">Loading…</p>
            ) : connections.length ? (
              <ul aria-label="Connected AIs" className="-mx-2 flex flex-col">
                {connections.map((connection) => (
                  <AiRow key={connection.id} connection={connection} onRename={() => setRenaming(connection)} onDisconnect={() => setDisconnecting(connection)} />
                ))}
              </ul>
            ) : (
              <p className="text-[13.5px] text-muted-foreground">No AI is connected yet.</p>
            )}
            {failure && (
              <p className="mt-2 text-[13px] text-removed" role="alert">
                {failure}
              </p>
            )}
          </Card>

          {notebooks.length > 0 && (
            <Card title="The notebook Claude uses when a chat names none" text="A chat can always name a notebook. This one is used when it doesn’t; new chats are told which it is.">
              <select
                aria-label="The notebook Claude uses when a chat names none"
                value={chosen}
                onChange={(event) => {
                  const id = event.target.value;
                  void api.setDefault(id).then(() => useShelf.setState({ default: id }), (problem: Error) => setFailure(problem.message));
                }}
                className="h-10 w-full max-w-sm cursor-pointer rounded-xl border border-input bg-background px-3 text-[14px] outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-[3px] focus:ring-brand/15 touch:h-11 touch:text-[16px]"
              >
                {notebooks.map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.title}
                  </option>
                ))}
              </select>
            </Card>
          )}
        </div>
      </div>
      {instructing && <Instructions scope="shared" onClose={() => setInstructing(false)} />}
      {renaming && <RenameDialog connection={renaming} onClose={() => setRenaming(undefined)} onDone={load} />}
      {disconnecting && (
        <DisconnectDialog
          connection={disconnecting}
          onClose={() => setDisconnecting(undefined)}
          onDone={() => {
            setFailure(undefined);
            load();
          }}
        />
      )}
    </main>
  );
}

/**
 * One connected AI: its name, what it is and where it signs in from, when it was last used, and its
 * ··· menu. A signed-out one stays listed, greyed, for 30 days after its last use, because its
 * uncommitted changes still carry its name.
 */
function AiRow({ connection, onRename, onDisconnect }: { connection: AgentConnection; onRename(): void; onDisconnect(): void }) {
  const { app, original, via, signedIn } = connection;
  const where = via === 'web' ? 'on the web' : via === 'computer' ? 'on a computer' : undefined;
  // What it is (the app's own name, when it was renamed) and where it signs in from.
  const about = [original, where].filter(Boolean).join(' · ');
  return (
    <li className="flex min-h-[60px] items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface">
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-[11px] bg-agent-soft text-[15px]', !signedIn && 'opacity-55 grayscale')}>
        <AgentMark label="" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('truncate font-medium', signedIn ? 'text-agent' : 'text-muted-foreground')}>{app}</span>
        <span className="truncate text-[12.5px] text-muted-foreground max-sm:hidden">
          {signedIn ? (
            sentence(about)
          ) : (
            <>
              {about ? `${sentence(about)} · last ` : 'Last '}
              <When connection={connection} />
            </>
          )}
        </span>
        {/* On a phone there is no room beside it, so the time comes first on this line. */}
        <span className="truncate text-[12.5px] text-muted-foreground sm:hidden">
          {signedIn ? (
            <>
              <When connection={connection} start />
              {about && ` · ${about}`}
            </>
          ) : (
            <>
              Signed out · last <When connection={connection} />
            </>
          )}
        </span>
      </span>
      <span className={cn('shrink-0 text-[12.5px] whitespace-nowrap max-sm:hidden', signedIn ? 'text-muted-foreground' : 'font-medium text-faint')}>
        {signedIn ? <When connection={connection} start /> : 'Signed out'}
      </span>
      <MenuButton
        label={`More for ${app}`}
        align="end"
        items={[
          { label: 'Rename…', hint: 'The name its changes and commits carry', icon: <PencilLine />, onSelect: onRename },
          ...(signedIn ? [{ label: 'Disconnect…', hint: 'Sign it out; it can sign in again', icon: <Unplug />, danger: true, onSelect: onDisconnect }] : []),
        ]}
        className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent touch:size-10"
      >
        <Ellipsis className="size-4" aria-hidden="true" />
      </MenuButton>
    </li>
  );
}

/** When an AI last used the notebooks, or when it connected if it hasn't yet: "used 2h ago". */
function When({ connection, start = false }: { connection: AgentConnection; start?: boolean }) {
  const [word, at] = connection.used === undefined ? ['connected', connection.since] : ['used', connection.used];
  return (
    <>
      {start ? sentence(word) : word} <Ago at={at} />
    </>
  );
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Renaming a connected AI: new changes and commits carry the new name; commits made before keep theirs. */
function RenameDialog({ connection, onClose, onDone }: { connection: AgentConnection; onClose(): void; onDone(): void }) {
  const [name, setName] = useState(connection.app);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.renameAgent(connection.id, name.trim());
      onDone();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Rename ${connection.app}`} description="Its changes and commits carry this name from now on. Commits made before keep the name they were made with." onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        <Field label="Name" hint={connection.original ? `It is ${connection.original}` : undefined}>
          <input autoFocus required maxLength={60} value={name} placeholder="Such as Claude Code · laptop" onChange={(event) => setName(event.target.value)} className={inputStyles} />
        </Field>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim() || name.trim() === connection.app}>
            Rename
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** Disconnecting an AI: every sign-in it has ends, within about a minute; what it hasn't committed stays, with its name. */
function DisconnectDialog({ connection, onClose, onDone }: { connection: AgentConnection; onClose(): void; onDone(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const disconnect = async () => {
    setBusy(true);
    try {
      await api.disconnectAgent(connection.id);
      onDone();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Disconnect ${connection.app}?`} description="It stops within about a minute, and has to sign in again to use your notebooks." onClose={onClose}>
      <p className="text-[14px] leading-relaxed">Its uncommitted changes stay in your notebooks, marked with its name, for you to commit or undo.</p>
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <DialogActions>
        <Button onClick={onClose}>Keep</Button>
        <Button variant="danger" disabled={busy} onClick={() => void disconnect()}>
          Disconnect
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function Card({ title, text, action, children }: { title: string; text?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-2xl border border-border bg-background p-5 shadow-[0_1px_2px_rgb(27_24_38/4%)] max-md:p-4">
      <div className="mb-3.5 flex items-start gap-4 max-sm:flex-col max-sm:gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-semibold tracking-[-0.01em]">{title}</h2>
          {text && <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{text}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
