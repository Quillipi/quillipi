/**
 * The door: /mcp, where every AI app connects, which workers-oauth-provider opens only with a
 * token from sign-in, or with an access key (keys.ts). Each request gets a fresh MCP server on the
 * SDK's web-standard transport, stateless with plain JSON replies, as on the laptop, so nothing is
 * kept between requests. One address serves every notebook: each tool takes `notebook`, the library
 * (library.ts) says which room that is and which connection is calling, and the call goes to that
 * notebook's Durable Object as that connection. The door has one tool of its own, create_notebook.
 *
 * Notebooks are named by their address (since 0.9.0): `inklog` among the person's own, `acme/roadmap`
 * in an organization, and an AI reaches only those its person may see. A name a notebook had before
 * it moved, or before its organization's address changed, still reaches it, and the reply begins by
 * saying its new name.
 *
 * What each connection may do (since 0.7.4; before, only an access key could be read only) is
 * asked of the library on every request, so a change on the Agents page applies from the AI's very
 * next call: Read only gets only the tools that read, and a call to any other is refused here and
 * again in the room; Commits wait for you has every commit held for its person's review in the room;
 * an AI limited to some notebooks is told of those alone and reaches no other. Only an AI that may
 * read and write every notebook can make one, since a new notebook would widen what it may use.
 *
 * An AI never does more than its person (since 0.10.0): where they can only view a notebook, it only
 * reads there, and is told why, whatever its own mode.
 *
 * And never more than its organization's rules for AIs or the notebook's own rule (since 0.11.0, core's
 * ai-rules.ts): the library works out its mode there on every call, an organization's notebooks are
 * left out for an app or an access key it doesn't let in, and every refusal says which rule and who
 * changes it. The instructions an AI gets in a notebook come in layers, each signed: its person's own,
 * its organization's, the notebook's.
 *
 * An organization's own key (since 0.11.2, keys.ts) works for the organization, not for a person: it
 * reaches only its notebooks, is told that its organization's Owners and Admins change what it may
 * do, and makes no notebook, since a new one needs a person to set it up and share it.
 */
import type { OAuthResourceContext } from '@cloudflare/workers-oauth-provider';
import { type AgentRef, type AiLimit, type AiMode, type LimitNames, agentActor, limitRefusal, spaceKey } from '@inklog/core';
import { TOOLS, type ToolName, UserError, VISIT_ARG, createMcpServer, instructions } from '@inklog/engine';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import pkg from '../package.json';
import type { Env } from './env.js';
import { type Access, type Caller, type Directory, LIBRARY_NAME, MAX_TITLE } from './library.js';

/** What sign-in stores with an app's grant, and the door gets with each of its requests; or what an access key's check gives (keys.ts). */
export interface DoorProps {
  /** The app's name, as its sign-in credits it, such as "Claude via claude.ai" or "ChatGPT": its connection's first name. For a key, the name it has now. */
  agent: string;
  /**
   * For an access key: the person who made it, or since 0.11.2 for an organization's own key the
   * organization (`org:<id>`), and its connection's client ID (`key:` and its ID).
   */
  key?: { person: string; client: string };
}

/**
 * Making a notebook from a chat. Kept short: tool definitions ride along in every step of a chat.
 * The app's New notebook runs the same code in the library.
 */
export const CREATE_NOTEBOOK = {
  title: 'New notebook',
  description:
    "Make a new notebook, ready at once, with its own private GitHub repo made in the background. Returns its ID, which other tools take as `notebook`, and its map. With `github`, add a notebook whose repo is already in the notebooks' GitHub organization instead.",
  schema: {
    title: z.string().max(MAX_TITLE).optional().describe('Such as "Gym rollup"'),
    about: z.string().max(300).optional().describe('One line on what it is for'),
    in: z.string().max(60).optional().describe('An organization\'s address, such as "acme", to make it there; else it is yours'),
    github: z.string().optional().describe("A repo's name, to add instead of making one"),
    ...VISIT_ARG,
  },
  readOnly: false,
};

/** The part of an app's first request, `initialize`, that says which app it is and which version of MCP it speaks. */
interface Opening {
  protocolVersion?: unknown;
  clientInfo?: { name?: unknown; version?: unknown; title?: unknown };
}

export const door = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method !== 'POST') return Response.json({ error: 'Use POST.' }, { status: 405, headers: { allow: 'POST' } });
    const { caller, byKey } = callerOf(ctx as OAuthResourceContext<DoorProps>);
    // A sign-in that doesn't say whose it is gets nothing (since 0.14.0): before, it was taken for the owner's.
    if (!caller) return refuse('This sign-in doesn’t say who it is for. Connect Quillipi again from your app.');
    // What it may do, asked on every request: the tools it is shown depend on it. Someone no longer
    // in this Quillipi, or a key deleted after its check let this request in, is told why.
    const admitted = await library(env).admit(caller);
    if ('refused' in admitted) return refuse(admitted.refused);
    const { access } = admitted;
    const { mode } = access;
    // A call to a tool this connection isn't given, as from an app that kept the tools it listed
    // before its mode changed, is answered here with why, not with "Tool not found".
    const refused = await refusedCall(request, access);
    if (refused) return Response.json(refused);
    const opening = await openingOf(request);
    // The list of notebooks goes in the instructions, which an app reads once, when it connects.
    let text = instructions();
    if (opening) {
      text = await instructionsFor(env, access);
      // One line per connection, so Cloudflare's logs show which app came, as what, and how.
      const kind = !byKey ? '' : access.actor.org ? ` (${access.actor.org.name}’s key)` : ' (access key)';
      console.log(`Connected: ${caller.app}${kind}${mode === 'edit' ? '' : `, ${mode}`}, as ${describeApp(opening)}.`);
    }
    // Calls are made as the caller's connection, which the library names (callTool).
    const server = createMcpServer({ call: (tool, args) => callTool(env, caller, tool, args) }, pkg.version, {
      instructions: text,
      extraArgs: { notebook: z.string().optional() },
      tools: canMakeNotebooks(access) ? { create_notebook: CREATE_NOTEBOOK } : {},
      readOnly: mode === 'read',
      // Each copy's own icon, from the app's files, which Cloudflare serves to anyone.
      icon: new URL('/icons/icon-192.png', request.url).href,
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(acceptingJson(request));
  },
} satisfies ExportedHandler<Env>;

/** Turns a request away, as an app is told that its sign-in is no good. */
function refuse(why: string): Response {
  return Response.json({ error: 'invalid_token', error_description: why }, { status: 401 });
}

export function library(env: Env) {
  return env.LIBRARY.get(env.LIBRARY.idFromName(LIBRARY_NAME));
}

/**
 * Runs a tool: create_notebook in the library, any other in its notebook's room. `notebook` belongs
 * to the door, not to the tool. A caller from the door is made an actor by the library, in the same
 * call that finds the notebook and says what the caller may do now; the dev routes name an agent
 * themselves. A caller that may only read runs only the tools that read, and the room is told its
 * mode too, so it refuses the others itself and has every commit of one whose commits wait do so, as
 * it has every AI's where the notebook's own review rule says so (since 0.13.0).
 */
export async function callTool(env: Env, who: Caller | AgentRef, tool: string, args: unknown): Promise<string> {
  if (tool === 'create_notebook') return createNotebook(env, who, (args ?? {}) as NewNotebook);
  const { notebook, ...toolArgs } = (args ?? {}) as { notebook?: string };
  // map names the notebooks, so an app that kept the instructions from when it connected still learns of new ones.
  const { id, name, renamed, shared, directory, actor, mode, limits, review, org } = await library(env).route(notebook, tool === 'map', isCaller(who) ? who : undefined);
  const agent = actor ?? agentActor(who as AgentRef);
  // What limited it, for the sentences that say why (since 0.11.0): its person, the notebook and its organization.
  const names: LimitNames = { person: agent.person?.name ?? agent.org?.name ?? 'The person it works for', address: name, ...(org ? { org } : {}) };
  const refusal = mode && refusalFor(tool, { name: agent.agent, mode, ...(agent.org ? { org: agent.org.name } : {}) }, limits ? { limits, names } : undefined);
  if (refusal) throw new UserError(refusal);
  const reply = await room(env, id).runTool(id, agent, tool, toolArgs, { shared, directory, name, ...(mode ? { mode } : {}), ...(limits ? { limits } : {}), ...(review ? { review } : {}), ...(org ? { org } : {}) });
  // An old name still works, and the AI is told the new one first, so it uses that from now on.
  return renamed ? `Note: "${renamed}" is now called "${name}". Pass notebook: "${name}" from now on.\n\n${reply}` : reply;
}

/**
 * Why this connection may not use a tool, or undefined when it may. `why` says what made it lower
 * than its own mode here, when that isn't its own mode: its person's level (since 0.10.0), its
 * organization's rule for AIs or the notebook's own (since 0.11.0). `org` is the organization an
 * organization's own key works for, by name (since 0.11.2).
 */
function refusalFor(tool: string, who: { name: string; mode: AiMode; notebooks?: string[]; org?: string }, why?: { limits: AiLimit[]; names: LimitNames }): string | undefined {
  const { name, org } = who;
  if (tool === 'create_notebook') {
    if (org !== undefined) return `${name} can’t make notebooks: it is ${org}’s key, and a new notebook needs a person to set it up and share it. Someone in ${org} can make it.`;
    return canMakeNotebooks(who) ? undefined : `${name} can’t make notebooks: ${whyNoNewNotebooks(who.mode)} ${CHOSEN_BY_PEOPLE}`;
  }
  const known = TOOLS[tool as ToolName];
  if (known && !known.readOnly && who.mode === 'read') {
    return why?.limits.length ? limitRefusal(why.limits, why.names, tool, name) : `${name} may only read here, so it can’t use ${tool}. ${chosenBy(org)}`;
  }
  return undefined;
}

/**
 * The answer to a request that calls a tool this connection isn't given, as a tool's own refusal
 * is answered (createMcpServer), or undefined for any other request.
 */
async function refusedCall(request: Request, access: Access): Promise<object | undefined> {
  let body: unknown;
  try {
    body = await request.clone().json();
  } catch {
    return undefined;
  }
  const call = body as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: { name?: unknown } } | null;
  if (!call || Array.isArray(call) || call.method !== 'tools/call' || typeof call.params?.name !== 'string') return undefined;
  const refusal = refusalFor(call.params.name, { name: access.actor.agent, mode: access.mode, ...(access.notebooks ? { notebooks: access.notebooks } : {}), ...(access.actor.org ? { org: access.actor.org.name } : {}) });
  if (!refusal) return undefined;
  return { jsonrpc: '2.0', id: call.id ?? null, result: { content: [{ type: 'text', text: `✗ ${refusal}` }], isError: true } };
}

/** Said whenever an AI is refused for what it may do, so it asks the person rather than trying another way. */
const CHOSEN_BY_PEOPLE = 'Only people change what an AI may do, on the Agents page.';

/** The same for an organization's own key (since 0.11.2), named by its organization: its Owners and Admins change it. */
function chosenBy(org: string | undefined): string {
  return org === undefined ? CHOSEN_BY_PEOPLE : `Only ${org}’s Owners and Admins change what it may do, in its Settings → AIs.`;
}

/**
 * Only an AI that may read and write every notebook can make one: a new notebook would widen what it
 * may use, and its first commit can't wait for review. In an organization its rules for AIs must let
 * AIs read and write too, which the library checks (since 0.11.0). An organization's own key never
 * makes one (since 0.11.2): a new notebook needs a person to set it up and share it.
 */
function canMakeNotebooks(access: Pick<Access, 'mode' | 'notebooks'> & { org?: unknown }): boolean {
  return access.mode === 'edit' && !access.notebooks && access.org === undefined;
}

interface NewNotebook {
  title?: string;
  about?: string;
  github?: string;
  in?: string;
  visit?: string;
}

/**
 * Makes a notebook for an AI: in its person's own notebooks, or in an organization they are in
 * (`in`, its address; since 0.9.0), made by that person as far as the room's first commit and the
 * audit log are concerned, credited to the AI.
 */
async function createNotebook(env: Env, who: Caller | AgentRef, { title, about, github, in: org, visit }: NewNotebook): Promise<string> {
  const access = isCaller(who) ? await library(env).access(who) : undefined;
  const actor = access?.actor ?? agentActor(who as AgentRef);
  const refusal = access && refusalFor('create_notebook', { name: actor.agent, mode: access.mode, ...(access.notebooks ? { notebooks: access.notebooks } : {}), ...(actor.org ? { org: actor.org.name } : {}) });
  if (refusal) throw new UserError(refusal);
  const person = isCaller(who) ? who.person : undefined;
  if (github !== undefined) {
    const { card, status } = await library(env).add({ repo: github, by: actor.agent, byAgent: true, ...(person ? { person } : {}) });
    return `Added notebook ${card.id} from GitHub. ${status} Tools wait until the import is done; pass notebook: "${card.id}".`;
  }
  if (!title?.trim()) throw new Error('Give the new notebook a title, or `github` to add one from GitHub.');
  const space = org === undefined ? undefined : await library(env).spaceFor(person, org);
  // In an organization, only where its rules let AIs read and write and let this AI in (since 0.11.0).
  const ai = access ? { app: access.app, ...(access.key ? { key: true } : {}), name: actor.agent } : undefined;
  const card = await library(env).create({ title, ...(about ? { about } : {}), by: actor.agent, byAgent: true, ...(person ? { person } : {}), ...(space ? { space } : {}), ...(ai ? { ai } : {}) });
  const { name, shared, directory, mode, limits, org: orgName } = await library(env).route(card.id, true, isCaller(who) ? who : undefined);
  // Its map and its About section come with the reply, so the AI can write at once without another
  // call, as the chat's visit when it passed one, which carries on in the new notebook.
  const context = { shared, directory, name, ...(mode ? { mode } : {}), ...(limits ? { limits } : {}), ...(orgName ? { org: orgName } : {}) };
  const map = await room(env, card.id).runTool(card.id, actor, 'map', { read: ['about'], ...(visit ? { visit } : {}) }, context);
  // The room has a GitHub mirror only with the App, its key and the organization (notebook-object.ts).
  const backup =
    env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.GITHUB_OWNER
      ? `Its private GitHub repo ${env.GITHUB_OWNER}/${card.id} is being made in the background.`
      : 'It isn’t backed up to GitHub: the GitHub App isn’t set up here.';
  return `Made notebook "${card.title}" as ${name}. Pass notebook: "${name}" to the other tools. ${backup}\n\n${map}`;
}

function room(env: Env, id: string) {
  return env.NOTEBOOK.get(env.NOTEBOOK.idFromName(id));
}

/**
 * Who is calling: the person and the app's client ID, which workers-oauth-provider puts beside
 * every token it checks, those of sign-ins from before 0.6.0 included, and the app's name from its
 * sign-in; or an access key's connection, which its check gives (keys.ts), with whether it may only
 * read. Nobody, when neither says.
 */
function callerOf(ctx: OAuthResourceContext<DoorProps>): { caller?: Caller; byKey: boolean } {
  const { agent, key } = ctx.props;
  if (key) return { caller: { person: key.person, client: key.client, app: agent }, byKey: true };
  const { userId, clientId } = ctx.auth ?? {};
  return { ...(userId && clientId ? { caller: { person: userId, client: clientId, app: agent } } : {}), byKey: false };
}

function whyNoNewNotebooks(mode: AiMode): string {
  if (mode === 'read') return 'it may only read here.';
  if (mode === 'review') return 'its commits wait for review, and a new notebook’s first commit couldn’t.';
  return 'it may use only some notebooks, and a new one would add to them.';
}

function isCaller(who: Caller | AgentRef): who is Caller {
  return typeof who === 'object' && 'client' in who;
}

/**
 * The instructions with the notebooks there are: their IDs in the first paragraph, which some apps
 * read alone, and their titles at the end; for an AI limited to some notebooks, only those. An AI
 * that may do less than read and write every notebook is told so last, and not how to make a
 * notebook.
 */
async function instructionsFor(env: Env, access: Access): Promise<string> {
  // Never an organization's notebooks that keep its app, or access keys, out (since 0.11.0); an
  // organization's own key is told of its organization's alone (since 0.11.2).
  const whose = access.org !== undefined ? spaceKey({ kind: 'org', id: access.org }) : access.actor.person?.id;
  const directory = await library(env).directory(access.notebooks, whose, { app: access.app, ...(access.key ? { key: true } : {}), ...(access.org !== undefined ? { org: access.org } : {}) });
  const text = instructions(notebooksOf(directory));
  const list = directory.notebooks.map((notebook) => `${notebook.name} ("${notebook.title}")`).join(', ');
  const here = list ? `Notebooks here: ${list}. Tools work in ${directory.defaultName} unless you pass \`notebook\`.` : '';
  if (canMakeNotebooks(access)) return `${text}\n\n${here ? `${here} To make a new one, use create_notebook.` : 'Make a notebook with create_notebook.'}`;
  return [text, here, limits(access)].filter(Boolean).join('\n\n');
}

/**
 * What an AI that may do less than read and write every notebook is told when it connects; its
 * commits wait for the person it works for (since 0.9.1), or for an organization's own key for
 * anyone in it who can review them (since 0.11.2), which never makes notebooks.
 */
function limits({ mode, notebooks, actor }: Access): string {
  const person = actor.person?.name;
  const org = actor.org?.name;
  const waitsFor = org ? `review by someone in ${org} who can review it` : `${person ? `${person}’s` : 'the owner’s'} review`;
  const noNotebooks = org ? `You can’t make notebooks: you are ${org}’s key, and a new notebook needs a person to set it up and share it.` : 'You can’t make notebooks.';
  const what =
    mode === 'read'
      ? 'You may only read here: you have the tools that read, and none that edit, commit, organize or make notebooks.'
      : mode === 'review'
        ? `Every commit you make here waits for ${waitsFor} before it goes into the history: patch and commit as usual, and the reply says what is held. ${noNotebooks}`
        : noNotebooks;
  const only = notebooks ? ' You may use only the notebooks listed above.' : '';
  return `${what}${only} ${chosenBy(org)}`;
}

function notebooksOf({ notebooks, defaultName }: Directory) {
  return { ids: notebooks.map((notebook) => notebook.name), ...(defaultName ? { fallback: defaultName } : {}) };
}

/** An app's `initialize`, which opens a connection and is answered with the instructions; undefined for any other request. */
async function openingOf(request: Request): Promise<Opening | undefined> {
  try {
    const body: unknown = await request.clone().json();
    const first = (Array.isArray(body) ? body : [body]).find((message) => (message as { method?: unknown } | null)?.method === 'initialize') as { params?: Opening } | undefined;
    return first && (first.params ?? {});
  } catch {
    return undefined;
  }
}

/** How an app introduced itself, such as "codex-mcp-client 0.98.0 (Codex), MCP 2025-06-18". Its words are its own, so each is cut short and kept to one line. */
function describeApp({ clientInfo, protocolVersion }: Opening): string {
  const said = (value: unknown) => String(value ?? '?').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').slice(0, 80);
  const title = clientInfo?.title === undefined ? '' : ` (${said(clientInfo.title)})`;
  return `${said(clientInfo?.name)} ${said(clientInfo?.version)}${title}, MCP ${said(protocolVersion)}`;
}

/**
 * The door answers only in plain JSON, so a request need not offer event streams too. The SDK
 * refuses one that doesn't with 406, and some apps send only `Accept: application/json`.
 */
function acceptingJson(request: Request): Request {
  const accept = request.headers.get('accept') ?? '';
  if (accept.includes('application/json') && accept.includes('text/event-stream')) return request;
  const headers = new Headers(request.headers);
  headers.set('accept', 'application/json, text/event-stream');
  return new Request(request, { headers });
}
