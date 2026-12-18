/**
 * Agents: how to connect any AI app (0.6.4), the AI instructions for every notebook (step 3.4c), the connected
 * AIs, the access keys, and which notebook tools use when a chat names none. Each AI app's sign-in
 * is a connection (0.6.0) with the name its work is credited by: a row each, with when it was last
 * used, and a ··· menu to rename it or disconnect it, like the notebook tree's rows. An access key
 * (0.6.3) is a connection too, for a script or an agent that can't sign in: its own card, with
 * rows like those, a ··· menu to rename or delete one, and New key.
 *
 * What each may do (0.7.4): a chip on each row names its mode, its second line its notebooks, and
 * the chip or "What it may do…" opens one dialog for both (dialogs/Rights.tsx); a card at the end
 * lists the latest changes, which only the owner makes; and Connected AIs warns when Workers KV's
 * free daily operations run low. Laid out like Home: the top bar says how many AIs are connected,
 * and each part is a card.
 *
 * By space (since 0.11.0; step T4a of Design: Teams, chosen from previews on 2026-12-18): in an
 * organization, the page shows your AIs as they work there (InOrg): each with its own mode on its
 * chip, the same everywhere, then the organization's notebooks it may use and what it may do in them
 * under the organization's rules and each notebook's own; then the organization's rules for AIs and
 * its instructions for every notebook, which only its Owners and Admins change, in its Settings. In
 * your own space the page is as before. The space chip on the band switches it, staying on Agents.
 */
import {
  type AccessKey,
  type AgentConnection,
  type AiMode,
  AI_RULE_WORDS,
  MAX_ACCESS_KEYS,
  type AgentsData,
  type Org,
  type OrgInstructions,
  type RightsChange,
} from '@inklog/core';
import { ChevronDown, Ellipsis, Eye, Hourglass, KeyRound, PencilLine, Plus, ShieldCheck, SlidersHorizontal, Trash2, TriangleAlert, Unplug } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Problem } from '../App';
import { api } from '../api';
import { ConnectAi } from '../components/ConnectAi';
import { connectedApps } from '../connect';
import { Instructions } from '../dialogs/Instructions';
import { NewKey } from '../dialogs/NewKey';
import { RightsDialog, type RightsTarget } from '../dialogs/Rights';
import { follow } from '../frame/Rail';
import { SpaceChip, useHere } from '../frame/SpaceSwitcher';
import { Band, TopBar } from '../frame/TopBar';
import { cn } from '../lib/cn';
import { listed } from '../makers';
import { type YourAi, aiInOrg, aiInOrgLines, byYou, kvWarning, modeName, notebooksText, rightsText } from '../rights';
import { href, lookAgain } from '../router';
import { notebookLabel, rememberSpace } from '../spaces';
import { loadHome, useShelf } from '../store';
import { Button, ButtonLink } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';
import { AgentMark, Ago } from '../ui/Marks';
import { MenuButton } from '../ui/Menu';
import { Context } from './Home';

export function Agents() {
  const [connections, setConnections] = useState<AgentConnection[]>();
  const [keys, setKeys] = useState<AccessKey[]>();
  const [rights, setRights] = useState<RightsChange[]>();
  const [kv, setKv] = useState<AgentsData['kv']>();
  const [choosing, setChoosing] = useState<RightsTarget>();
  const [error, setError] = useState<Error>();
  const [failure, setFailure] = useState<string>();
  const [renaming, setRenaming] = useState<Renamed>();
  const [disconnecting, setDisconnecting] = useState<AgentConnection>();
  const [making, setMaking] = useState(false);
  const [deleting, setDeleting] = useState<AccessKey>();
  const [instructing, setInstructing] = useState(false);
  const [shared, setShared] = useState<{ text: string; tokens: number }>();
  const cards = useShelf((state) => state.cards);
  const fallback = useShelf((state) => state.default);
  // The space you are in: in an organization the page shows your AIs as they work there (since 0.11.0).
  const here = useHere();
  const org = here.kind === 'org' ? here.org : undefined;
  // Every space's notebooks are listed together, so an organization's carry its name (since 0.9.0).
  const orgs = useShelf((state) => state.orgs);
  const load = () =>
    void api.agents().then((found) => {
      setConnections(found.connections);
      setKeys(found.keys);
      setRights(found.rights);
      setKv(found.kv);
    }, setError);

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
  const titleOf = (id: string) => {
    const card = cards.find((each) => each.id === id);
    return card ? notebookLabel(card, orgs) : id;
  };
  const warning = kvWarning(kv);
  const yours = org && connections && keys ? yourAis(connections, keys).map((ai) => ({ ...ai, found: aiInOrg(ai, org, cards) })) : undefined;
  const working = yours?.filter(({ found }) => !found.out && (!found.notebooks || found.notebooks.length > 0)).length ?? 0;

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <TopBar>
        <Context
          art="/3d/sparkles_3d.png"
          title="Agents"
          figure={
            org ? (
              yours && (
                <>
                  <strong>{working}</strong> {working === 1 ? 'AI works' : 'AIs work'} in {org.name}
                </>
              )
            ) : (
              connections && (
                <>
                  <strong>{signedIn}</strong> {signedIn === 1 ? 'AI' : 'AIs'} connected
                  {keys?.length ? (
                    <>
                      {' · '}
                      <strong>{keys.length}</strong> {keys.length === 1 ? 'key' : 'keys'}
                    </>
                  ) : null}
                </>
              )
            )
          }
        >
          <p className="truncate text-[12.5px] text-muted-foreground max-md:hidden">{org ? `Your AIs as they work in ${org.name}’s notebooks` : 'Your AIs read and write your notebooks through Quillipi'}</p>
        </Context>
      </TopBar>
      <Band>
        <nav aria-label="Where you are" className="flex min-w-0 items-center gap-1.5 text-[14px] font-medium">
          {/* With organizations, the space chip switches the page between them, staying on Agents (since 0.11.0). */}
          {orgs.length > 0 && (
            <>
              <SpaceChip here={here} />
              <span className="text-muted-foreground" aria-hidden="true">
                /
              </span>
            </>
          )}
          <span aria-current="page">Agents</span>
        </nav>
      </Band>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        {org ? (
          <InOrg
            org={org}
            yours={yours}
            failure={failure}
            onRights={setChoosing}
            onRename={setRenaming}
            onDisconnect={setDisconnecting}
            onDelete={setDeleting}
          />
        ) : (
          <div className="mx-auto flex max-w-[860px] flex-col gap-5 px-6 py-7 max-md:px-4 max-md:py-5">
            <Card title="Connect your AI" text="Pick the app you use. It then reads and writes your notebooks from any chat or terminal, on your phone too, with your laptop off, and every change it makes carries its name.">
              <ConnectAi connected={connectedApps(connections, keys)} onNewKey={() => setMaking(true)} />
            </Card>

            <Card
              title="AI instructions for every notebook"
              text={`Your way of working, such as “write completely and correctly”. Your AIs get them at the start of every chat, before ${orgs.length ? 'an organization’s and a notebook’s' : 'a notebook’s'} own instructions, so you don’t have to say them again. Nobody else’s AIs get yours.`}
              action={
                <Button onClick={() => setInstructing(true)}>
                  <PencilLine className="size-4" aria-hidden="true" /> {shared?.text ? 'Edit' : 'Write them'}
                </Button>
              }
            >
              {shared?.text ? (
                <pre className="scroll-quiet max-h-40 overflow-auto rounded-xl border border-border bg-surface px-3.5 py-3 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">{shared.text}</pre>
              ) : (
                <p className="rounded-xl border border-dashed border-input bg-surface px-3.5 py-3 text-[13.5px] text-muted-foreground">None yet. Your AIs get only each notebook’s own instructions.</p>
              )}
              <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <ShieldCheck className="size-3.5 text-added" aria-hidden="true" />
                Only you change these, here. No AI tool can.
                {shared?.text ? ` About ${shared.tokens.toLocaleString()} tokens in every chat.` : ''}
              </p>
            </Card>

            <Card title="Connected AIs" text="Every AI’s changes and commits carry its name. Choose what each may do, rename one to tell two apart, or disconnect one to sign it out.">
              {warning && (
                <p role="status" className="mb-3 flex gap-2.5 rounded-xl border border-[#b45309]/25 bg-[#fff7ed] px-3.5 py-3 text-[13px] leading-snug text-[#92400e]">
                  <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden="true" />
                  <span>{warning.text}</span>
                </p>
              )}
              {!connections ? (
                <p className="text-muted-foreground">Loading…</p>
              ) : connections.length ? (
                <ul aria-label="Connected AIs" className="-mx-2 flex flex-col">
                  {connections.map((connection) => (
                    <AiRow
                      key={connection.id}
                      connection={connection}
                      notebooks={notebooksText(connection.notebooks, titleOf)}
                      onRights={() => setChoosing({ id: connection.id, name: connection.app, mode: connection.mode, ...(connection.notebooks ? { notebooks: connection.notebooks } : {}) })}
                      onRename={() => setRenaming({ id: connection.id, name: connection.app, ...(connection.original ? { original: connection.original } : {}) })}
                      onDisconnect={() => setDisconnecting(connection)}
                    />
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

            <Card
              title="Access keys"
              text="For scripts and agents that can’t sign in, such as n8n or an agent on OpenAI’s or Claude’s API. Each key works as an AI with the name you give it."
              action={
                <Button onClick={() => setMaking(true)} disabled={keys !== undefined && keys.length >= MAX_ACCESS_KEYS}>
                  <Plus className="size-4" aria-hidden="true" /> New key
                </Button>
              }
            >
              {!keys ? (
                <p className="text-muted-foreground">Loading…</p>
              ) : keys.length ? (
                <>
                  <ul aria-label="Access keys" className="-mx-2 flex flex-col">
                    {keys.map((key) => (
                      <KeyRow
                        key={key.id}
                        accessKey={key}
                        notebooks={notebooksText(key.notebooks, titleOf)}
                        onRights={() => setChoosing({ id: key.id, name: key.name, mode: key.mode, key: true, ...(key.notebooks ? { notebooks: key.notebooks } : {}) })}
                        onRename={() => setRenaming({ id: key.id, name: key.name })}
                        onDelete={() => setDeleting(key)}
                      />
                    ))}
                  </ul>
                  <p className="mt-2 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
                    {keys.length} of {MAX_ACCESS_KEYS} keys · Delete stops a key at once
                  </p>
                </>
              ) : (
                <p className="text-[13.5px] text-muted-foreground">No keys yet. A key is shown once, when you make it; only its fingerprint is kept.</p>
              )}
            </Card>

            {notebooks.length > 0 && (
              <Card title="The notebook AIs use when a chat names none" text="A chat can always name a notebook. This one is used when it doesn’t; new chats are told which it is.">
                <select
                  aria-label="The notebook AIs use when a chat names none"
                  value={chosen}
                  onChange={(event) => {
                    const id = event.target.value;
                    void api.setDefault(id).then(() => useShelf.setState({ default: id }), (problem: Error) => setFailure(problem.message));
                  }}
                  className="h-10 w-full max-w-sm cursor-pointer rounded-xl border border-input bg-background px-3 text-[14px] outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-[3px] focus:ring-brand/15 touch:h-11 touch:text-[16px]"
                >
                  {notebooks.map((card) => (
                    <option key={card.id} value={card.id}>
                      {titleOf(card.id)}
                    </option>
                  ))}
                </select>
              </Card>
            )}

            <Card title="Changes to what AIs may do" text="Every AI that connected, every change of mode or notebooks, every disconnect and every key, newest first.">
              {!rights ? (
                <p className="text-muted-foreground">Loading…</p>
              ) : rights.length ? (
                <ul aria-label="Changes to what AIs may do" className="-mx-2 flex flex-col">
                  {rights.map((change) => (
                    <RightsRow key={change.id} change={change} text={rightsText(change, titleOf)} />
                  ))}
                </ul>
              ) : (
                <p className="text-[13.5px] text-muted-foreground">No changes yet.</p>
              )}
              <p className="mt-2.5 flex items-center gap-1.5 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
                <ShieldCheck className="size-3.5 text-added" aria-hidden="true" />
                Only you change these. No AI tool can.
              </p>
            </Card>
          </div>
        )}
      </div>
      {choosing && <RightsDialog target={choosing} cards={cards} onClose={() => setChoosing(undefined)} onDone={load} />}
      {instructing && <Instructions scope="shared" onClose={() => setInstructing(false)} />}
      {renaming && <RenameDialog renamed={renaming} onClose={() => setRenaming(undefined)} onDone={load} />}
      {making && <NewKey onClose={() => setMaking(false)} onMade={load} />}
      {deleting && <DeleteKeyDialog accessKey={deleting} onClose={() => setDeleting(undefined)} onDone={load} />}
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

/** One of your AIs as the page lists it in an organization: a signed-in app or a key, with its own name for the organization's rules. */
type YourRow = YourAi & { id: string; name: string; used?: number; connection?: AgentConnection; accessKey?: AccessKey };

/** Your AIs that can sign in now, then your keys: an app goes by its own name for an organization's list of apps, a key by its name. */
function yourAis(connections: readonly AgentConnection[], keys: readonly AccessKey[]): YourRow[] {
  return [
    ...connections
      .filter((connection) => connection.signedIn)
      .map((connection) => ({
        id: connection.id,
        name: connection.app,
        app: connection.original ?? connection.app,
        mode: connection.mode,
        ...(connection.notebooks ? { notebooks: connection.notebooks } : {}),
        ...(connection.used !== undefined ? { used: connection.used } : {}),
        connection,
      })),
    ...keys.map((accessKey) => ({
      id: accessKey.id,
      name: accessKey.name,
      app: accessKey.name,
      key: true,
      mode: accessKey.mode,
      ...(accessKey.notebooks ? { notebooks: accessKey.notebooks } : {}),
      ...(accessKey.used !== undefined ? { used: accessKey.used } : {}),
      accessKey,
    })),
  ];
}

/**
 * Agents in an organization (since 0.11.0; chosen from previews on 2026-12-18): your AIs as they work
 * there, the organization's rules for AIs and its instructions for every notebook, read-only, which
 * its Owners and Admins change in its Settings; and where the rest of the page is.
 */
function InOrg({
  org,
  yours,
  failure,
  onRights,
  onRename,
  onDisconnect,
  onDelete,
}: {
  org: Org;
  yours: (YourRow & { found: ReturnType<typeof aiInOrg> })[] | undefined;
  failure: string | undefined;
  onRights(target: RightsTarget): void;
  onRename(renamed: Renamed): void;
  onDisconnect(connection: AgentConnection): void;
  onDelete(accessKey: AccessKey): void;
}) {
  const [instructions, setInstructions] = useState<OrgInstructions>();
  const [problem, setProblem] = useState<string>();
  // Only a Guest here has no space of their own (since 0.10.2): the rest of the page is then for all their AIs.
  const own = useShelf((state) => !state.me?.guest || state.cards.some((card) => card.space?.kind !== 'org'));
  useEffect(() => {
    let current = true;
    setInstructions(undefined);
    setProblem(undefined);
    api.orgInstructions(org.id).then(
      (found) => current && setInstructions(found),
      (failed: Error) => current && setProblem(failed.message),
    );
    return () => {
      current = false;
    };
  }, [org.id]);
  const manager = org.role === 'owner' || org.role === 'admin';
  // Guests have no Settings (since 0.10.2), so the links to it are for its own people.
  const settings = (tab: string) => (org.role === 'guest' ? undefined : `${href({ page: 'settings', org: org.slug })}#${tab}`);
  const rules = AI_RULE_WORDS[org.ai.mode];

  return (
    <div className="mx-auto flex max-w-[860px] flex-col gap-5 px-6 py-7 max-md:px-4 max-md:py-5">
      <Card
        title={`Your AIs in ${org.name}`}
        text={`What each may do in ${org.name}’s notebooks. Its chip is its own mode, the same everywhere; ${org.name}’s rules and a notebook’s own can only lower it.`}
      >
        {!yours ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : yours.length ? (
          <ul aria-label={`Your AIs in ${org.name}`} className="-mx-2 flex flex-col">
            {yours.map((ai) => (
              <InOrgRow
                key={ai.id}
                ai={ai}
                lines={aiInOrgLines(ai, ai.found, org)}
                onRights={() => onRights({ id: ai.id, name: ai.name, mode: ai.mode, ...(ai.key ? { key: true } : {}), ...(ai.notebooks ? { notebooks: [...ai.notebooks] } : {}) })}
                onRename={() => onRename({ id: ai.id, name: ai.name, ...(ai.connection?.original ? { original: ai.connection.original } : {}) })}
                onRemove={() => (ai.connection ? onDisconnect(ai.connection) : ai.accessKey && onDelete(ai.accessKey))}
              />
            ))}
          </ul>
        ) : (
          <p className="text-[13.5px] text-muted-foreground">None of your AIs is connected. Connect one on this page for {own ? 'Your notebooks' : 'all your AIs'}: it then works in {org.name}’s notebooks too, as its rules let it.</p>
        )}
        {failure && (
          <p className="mt-2 text-[13px] text-removed" role="alert">
            {failure}
          </p>
        )}
      </Card>

      <Card
        title={`${org.name}’s rules for AIs`}
        text={`For every AI in ${org.name}’s notebooks, whoever it works for. Set by its Owners and Admins; everyone in ${org.name} sees them.`}
        action={
          settings('ais') && (
            <ButtonLink href={settings('ais')} onClick={follow}>
              <SlidersHorizontal className="size-4" aria-hidden="true" /> {manager ? 'Change…' : 'Open in Settings'}
            </ButtonLink>
          )
        }
      >
        <dl aria-label={`${org.name}’s rules for AIs`} className="grid grid-cols-[minmax(0,180px)_1fr] gap-x-4 gap-y-2.5 text-[13.5px] max-sm:grid-cols-1 max-sm:gap-y-1">
          <dt className="text-muted-foreground">What AIs may do</dt>
          <dd className="max-sm:mb-2">
            <span className="font-medium">{rules.name}</span> <span className="text-muted-foreground">{rules.text}</span>
          </dd>
          <dt className="text-muted-foreground">Which AIs may come in</dt>
          <dd className="max-sm:mb-2 font-medium">{org.ai.apps ? (org.ai.apps.length ? `Only ${listed(org.ai.apps)}` : 'No app') : 'Every app'}</dd>
          <dt className="text-muted-foreground">People’s access keys</dt>
          <dd className="font-medium">{org.ai.keys ? 'Let in' : 'Kept out'}</dd>
        </dl>
      </Card>

      <Card
        title={`${org.name}’s instructions for every notebook`}
        text={`Your AIs get them in each of ${org.name}’s notebooks, after your own instructions and before the notebook’s; where they differ, the later ones win.`}
        action={
          manager &&
          settings('instructions') && (
            <ButtonLink href={settings('instructions')} onClick={follow}>
              <PencilLine className="size-4" aria-hidden="true" /> Edit…
            </ButtonLink>
          )
        }
      >
        {problem ? (
          <p className="text-[13px] text-removed" role="alert">
            {problem}
          </p>
        ) : !instructions ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : instructions.text ? (
          <pre className="scroll-quiet max-h-40 overflow-auto rounded-xl border border-border bg-surface px-3.5 py-3 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">{instructions.text}</pre>
        ) : (
          <p className="rounded-xl border border-dashed border-input bg-surface px-3.5 py-3 text-[13.5px] text-muted-foreground">None yet. Your AIs get your own instructions and each notebook’s.</p>
        )}
        <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <ShieldCheck className="size-3.5 shrink-0 text-added" aria-hidden="true" />
          <span>
            Only {org.name}’s Owners and Admins change these, in its Settings. No AI tool can.
            {instructions?.text ? ` About ${instructions.tokens.toLocaleString()} tokens in every chat.` : ''}
          </span>
        </p>
      </Card>

      <p className="flex items-center gap-4 rounded-2xl border border-dashed border-input px-4 py-3 text-[13px] leading-snug text-muted-foreground max-sm:flex-col max-sm:items-start max-sm:gap-2.5">
        <span className="min-w-0 flex-1">Connecting an AI, your own instructions, access keys and the notebook AIs use when a chat names none are on this page for {own ? 'Your notebooks' : 'all your AIs'}.</span>
        <Button
          size="sm"
          onClick={() => {
            rememberSpace(undefined);
            lookAgain();
          }}
        >
          {own ? 'Show Your notebooks' : 'Show all your AIs'}
        </Button>
      </p>
    </div>
  );
}

/**
 * One of your AIs in an organization: its name, the organization's notebooks it may use and what it
 * may do in them, or why it can't work there; its own mode on its chip; its last use; and its ···
 * menu, as on its row for Your notebooks.
 */
function InOrgRow({ ai, lines, onRights, onRename, onRemove }: { ai: YourRow; lines: ReturnType<typeof aiInOrgLines>; onRights(): void; onRename(): void; onRemove(): void }) {
  const out = Boolean(lines.out);
  return (
    <li className="flex min-h-[60px] items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface">
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-[11px] bg-agent-soft text-[15px]', ai.key && 'text-agent-mark dark:text-[#ff9f5a]', out && 'opacity-55 grayscale')}>
        {ai.key ? <KeyRound className="size-4" aria-hidden="true" /> : <AgentMark label="" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('truncate font-medium', out ? 'text-muted-foreground' : 'text-agent')}>{ai.name}</span>
        {lines.out ? (
          <span className="text-[12.5px] leading-snug text-[#b45309]">{lines.out}</span>
        ) : (
          <>
            <span className="text-[12.5px] leading-snug text-muted-foreground">
              {/* On a phone the chip shows only its mark, so the line says its own mode first. */}
              <span className="md:hidden">{modeName(ai.mode)} · </span>
              {lines.reach}
            </span>
            {lines.lower && <span className="text-[12.5px] leading-snug text-muted-foreground">{lines.lower}</span>}
          </>
        )}
      </span>
      <ModeChip mode={ai.mode} name={ai.name} onClick={onRights} />
      <span className="w-[92px] shrink-0 text-right text-[12.5px] whitespace-nowrap text-muted-foreground max-md:hidden">
        {ai.used === undefined ? (ai.key ? 'Never used' : 'Not used yet') : <>Used <Ago at={ai.used} /></>}
      </span>
      <MenuButton
        label={`More for ${ai.name}`}
        align="end"
        items={[
          { label: 'What it may do…', hint: 'Its mode and notebooks', icon: <SlidersHorizontal />, onSelect: onRights },
          { label: 'Rename…', hint: 'The name its changes and commits carry', icon: <PencilLine />, onSelect: onRename },
          ai.key
            ? { label: 'Delete…', hint: 'It stops at once', icon: <Trash2 />, danger: true, onSelect: onRemove }
            : { label: 'Disconnect…', hint: 'Sign it out; it can sign in again', icon: <Unplug />, danger: true, onSelect: onRemove },
        ]}
        className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent touch:size-10"
      >
        <Ellipsis className="size-4" aria-hidden="true" />
      </MenuButton>
    </li>
  );
}

/**
 * One connected AI: its name, what it is and where it signs in from, when it was last used, and its
 * ··· menu. A signed-out one stays listed, greyed, for 30 days after its last use, because its
 * uncommitted changes still carry its name.
 */
function AiRow({ connection, notebooks, onRights, onRename, onDisconnect }: { connection: AgentConnection; notebooks: string; onRights(): void; onRename(): void; onDisconnect(): void }) {
  const { app, original, via, signedIn, mode } = connection;
  const where = via === 'web' ? 'on the web' : via === 'computer' ? 'on a computer' : undefined;
  // What it is (the app's own name, when it was renamed), where it signs in from, and the notebooks it may use.
  const about = [original, where, notebooks].filter(Boolean).join(' · ');
  return (
    <li className="flex min-h-[60px] items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface">
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-[11px] bg-agent-soft text-[15px]', !signedIn && 'opacity-55 grayscale')}>
        <AgentMark label="" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('truncate font-medium', signedIn ? 'text-agent' : 'text-muted-foreground')}>{app}</span>
        <span className="truncate text-[12.5px] text-muted-foreground max-md:hidden">
          {signedIn ? (
            sentence(about)
          ) : (
            <>
              {about ? `${sentence(about)} · last ` : 'Last '}
              <When connection={connection} />
            </>
          )}
        </span>
        {/* On a phone the chip shows only its mark, so this line says the mode and notebooks first, and the time if there is room. */}
        <span className="truncate text-[12.5px] text-muted-foreground md:hidden">
          {modeName(mode)} · {notebooks} ·{' '}
          {signedIn ? (
            <When connection={connection} />
          ) : (
            <>
              signed out, last <When connection={connection} />
            </>
          )}
        </span>
      </span>
      <ModeChip mode={mode} name={app} onClick={onRights} />
      <span className={cn('w-[92px] shrink-0 text-right text-[12.5px] whitespace-nowrap max-md:hidden', signedIn ? 'text-muted-foreground' : 'font-medium text-faint')}>
        {signedIn ? <When connection={connection} start /> : 'Signed out'}
      </span>
      <MenuButton
        label={`More for ${app}`}
        align="end"
        items={[
          { label: 'What it may do…', hint: 'Its mode and notebooks', icon: <SlidersHorizontal />, onSelect: onRights },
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

/** A connected AI or an access key, as Rename needs it: both are connections. `original` is an app's own name, when it was renamed. */
interface Renamed {
  id: string;
  name: string;
  original?: string;
}

/** Renaming a connected AI or a key: new changes and commits carry the new name; commits made before keep theirs. */
function RenameDialog({ renamed, onClose, onDone }: { renamed: Renamed; onClose(): void; onDone(): void }) {
  const [name, setName] = useState(renamed.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.renameAgent(renamed.id, name.trim());
      onDone();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Rename ${renamed.name}`} description="Its changes and commits carry this name from now on. Commits made before keep the name they were made with." onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        <Field label="Name" hint={renamed.original ? `It is ${renamed.original}` : undefined}>
          <input autoFocus required maxLength={60} value={name} placeholder="Such as Claude Code · laptop" onChange={(event) => setName(event.target.value)} className={inputStyles} />
        </Field>
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim() || name.trim() === renamed.name}>
            Rename
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/**
 * One access key: its name in an AI's orange, since its work shows as an AI's; what it may do and
 * when it was made; when it was last used; and its ··· menu.
 */
function KeyRow({ accessKey, notebooks, onRights, onRename, onDelete }: { accessKey: AccessKey; notebooks: string; onRights(): void; onRename(): void; onDelete(): void }) {
  const { name, mode, made, used } = accessKey;
  const lastUse = used === undefined ? 'Never used' : <>Used <Ago at={used} /></>;
  return (
    <li className="flex min-h-[60px] items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface">
      <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-agent-soft text-agent-mark dark:text-[#ff9f5a]">
        <KeyRound className="size-4" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium text-agent">{name}</span>
        <span className="truncate text-[12.5px] text-muted-foreground max-md:hidden">
          Made <Ago at={made} /> · {notebooks}
        </span>
        {/* On a phone the chip shows only its mark, so this line says the mode and notebooks first, and the last use if there is room. */}
        <span className="truncate text-[12.5px] text-muted-foreground md:hidden">
          {modeName(mode)} · {notebooks} · {used === undefined ? 'never used' : <>used <Ago at={used} /></>}
        </span>
      </span>
      <ModeChip mode={mode} name={name} onClick={onRights} />
      <span className="w-[92px] shrink-0 text-right text-[12.5px] whitespace-nowrap text-muted-foreground max-md:hidden">{lastUse}</span>
      <MenuButton
        label={`More for ${name}`}
        align="end"
        items={[
          { label: 'What it may do…', hint: 'Its mode and notebooks', icon: <SlidersHorizontal />, onSelect: onRights },
          { label: 'Rename…', hint: 'The name its changes and commits carry', icon: <PencilLine />, onSelect: onRename },
          { label: 'Delete…', hint: 'It stops at once', icon: <Trash2 />, danger: true, onSelect: onDelete },
        ]}
        className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent touch:size-10"
      >
        <Ellipsis className="size-4" aria-hidden="true" />
      </MenuButton>
    </li>
  );
}

const MODE_ICONS: Record<AiMode, typeof Eye> = { edit: PencilLine, review: Hourglass, read: Eye };

/** An AI's mode on its row, which opens the dialog that changes it and its notebooks. */
function ModeChip({ mode, name, onClick }: { mode: AiMode; name: string; onClick(): void }) {
  const Icon = MODE_ICONS[mode];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${modeName(mode)}. Change what ${name} may do`}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring touch:h-9',
        mode === 'edit' && 'border-border bg-background text-foreground hover:bg-accent',
        mode === 'review' && 'border-agent-mark/30 bg-agent-soft text-agent hover:brightness-[0.98]',
        mode === 'read' && 'border-border bg-muted text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      <span className="max-sm:sr-only">{modeName(mode)}</span>
      <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
    </button>
  );
}

/** One change to what an AI may do: what it was, and when; "you" for the owner's own changes on this page. */
function RightsRow({ change, text }: { change: RightsChange; text: string }) {
  const Icon = change.what === 'connected' ? undefined : change.what === 'disconnected' ? Unplug : change.key ? KeyRound : ShieldCheck;
  return (
    <li className="flex min-h-10 items-center gap-3 rounded-xl px-2 py-1.5 text-[13.5px]">
      <span className="grid size-7 shrink-0 place-items-center rounded-[9px] bg-surface text-muted-foreground">
        {Icon ? <Icon className="size-3.5" aria-hidden="true" /> : <AgentMark label="" />}
      </span>
      <span className="min-w-0 flex-1">{text}</span>
      <span className="shrink-0 text-[12.5px] whitespace-nowrap text-muted-foreground">
        {byYou(change) ? 'you · ' : ''}
        <Ago at={change.at} />
      </span>
    </li>
  );
}

/** Deleting a key: whatever uses it is refused from its next request; what it hasn't committed stays, with its name. */
function DeleteKeyDialog({ accessKey, onClose, onDone }: { accessKey: AccessKey; onClose(): void; onDone(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteKey(accessKey.id);
      onDone();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Delete ${accessKey.name}?`} description="Whatever uses this key is refused from its next request. This can’t be undone; you can make a new key." onClose={onClose}>
      <p className="text-[14px] leading-relaxed">Its uncommitted changes stay in your notebooks, marked with its name, for you to commit or undo.</p>
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <DialogActions>
        <Button onClick={onClose}>Keep</Button>
        <Button variant="danger" disabled={busy} onClick={() => void remove()}>
          Delete
        </Button>
      </DialogActions>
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
