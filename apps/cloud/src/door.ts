/**
 * The door: /mcp, where every AI app connects, which workers-oauth-provider opens only with a
 * token from sign-in, or with an access key (keys.ts). Each request gets a fresh MCP server on the
 * SDK's web-standard transport, stateless with plain JSON replies, as on the laptop, so nothing is
 * kept between requests. One address serves every notebook: each tool takes `notebook`, the library
 * (library.ts) says which room that is and which connection is calling, and the call goes to that
 * notebook's Durable Object as that connection. The door has one tool of its own, create_notebook.
 * A key that may only read gets only the tools that read, and a call to any other is refused here
 * and again in the room.
 */
import type { OAuthResourceContext } from '@cloudflare/workers-oauth-provider';
import { type AgentRef, agentActor } from '@inklog/core';
import { TOOLS, type ToolName, UserError, VISIT_ARG, createMcpServer, instructions } from '@inklog/engine';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import pkg from '../package.json';
import type { Env } from './env.js';
import { type Caller, type Directory, LIBRARY_NAME, MAX_TITLE } from './library.js';

/** What sign-in stores with an app's grant, and the door gets with each of its requests; or what an access key's check gives (keys.ts). */
export interface DoorProps {
  /** The app's name, as its sign-in credits it, such as "Claude via claude.ai" or "ChatGPT": its connection's first name. For a key, the name it has now. */
  agent: string;
  /** For an access key: the person who made it, its connection's client ID (`key:` and its ID), and whether it may only read. */
  key?: { person: string; client: string; readOnly: boolean };
}

/** What a key that may only read is told when it connects, after the instructions every app gets. */
const READ_ONLY = 'This access key may only read: it has the tools that read, and none that edit, commit, organize or make notebooks.';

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
    const { caller, byKey, readOnly } = callerOf(ctx as OAuthResourceContext<DoorProps>);
    const opening = await openingOf(request);
    // The list of notebooks goes in the instructions, which an app reads once, when it connects.
    let text = instructions();
    if (opening) {
      text = await instructionsFor(env, readOnly);
      // One line per connection, so Cloudflare's logs show which app came, as what, and how.
      const who = typeof caller === 'string' ? caller : caller.app;
      console.log(`Connected: ${who}${byKey ? ' (access key)' : ''}, as ${describeApp(opening)}.`);
    }
    // Calls are made as the caller's connection, which the library names (callTool).
    const server = createMcpServer({ call: (tool, args) => callTool(env, caller, tool, args, readOnly) }, pkg.version, {
      instructions: text,
      extraArgs: { notebook: z.string().optional() },
      tools: readOnly ? {} : { create_notebook: CREATE_NOTEBOOK },
      readOnly,
      // Each copy's own icon, from the app's files, which Cloudflare serves to anyone.
      icon: new URL('/icons/icon-192.png', request.url).href,
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(acceptingJson(request));
  },
} satisfies ExportedHandler<Env>;

export function library(env: Env) {
  return env.LIBRARY.get(env.LIBRARY.idFromName(LIBRARY_NAME));
}

/**
 * Runs a tool: create_notebook in the library, any other in its notebook's room. `notebook` belongs
 * to the door, not to the tool. A caller from the door is made an actor by the library, in the same
 * call that finds the notebook; the dev routes name an agent themselves. A caller that may only read
 * runs only the tools that read, and the room is told too, so it refuses the others itself.
 */
export async function callTool(env: Env, who: Caller | AgentRef, tool: string, args: unknown, readOnly = false): Promise<string> {
  if (readOnly && !TOOLS[tool as ToolName]?.readOnly) throw new UserError(`This access key may only read, so it can’t use ${tool}.`);
  if (tool === 'create_notebook') return createNotebook(env, who, (args ?? {}) as NewNotebook);
  const { notebook, ...toolArgs } = (args ?? {}) as { notebook?: string };
  // map names the notebooks, so an app that kept the instructions from when it connected still learns of new ones.
  const { id, shared, directory, actor } = await library(env).route(notebook, tool === 'map', isCaller(who) ? who : undefined);
  return room(env, id).runTool(id, actor ?? agentActor(who as AgentRef), tool, toolArgs, { shared, directory, ...(readOnly ? { readOnly } : {}) });
}

interface NewNotebook {
  title?: string;
  about?: string;
  github?: string;
  visit?: string;
}

async function createNotebook(env: Env, who: Caller | AgentRef, { title, about, github, visit }: NewNotebook): Promise<string> {
  const actor = isCaller(who) ? await library(env).actorFor(who) : agentActor(who);
  if (github !== undefined) {
    const { card, status } = await library(env).add({ repo: github, by: actor.agent, byAgent: true });
    return `Added notebook ${card.id} from GitHub. ${status} Tools wait until the import is done; pass notebook: "${card.id}".`;
  }
  if (!title?.trim()) throw new Error('Give the new notebook a title, or `github` to add one from GitHub.');
  const card = await library(env).create({ title, ...(about ? { about } : {}), by: actor.agent, byAgent: true });
  const { shared, directory } = await library(env).route(card.id, true);
  // Its map and its About section come with the reply, so the AI can write at once without another
  // call, as the chat's visit when it passed one, which carries on in the new notebook.
  const map = await room(env, card.id).runTool(card.id, actor, 'map', { read: ['about'], ...(visit ? { visit } : {}) }, { shared, directory });
  // The room has a GitHub mirror only with the App, its key and the organization (notebook-object.ts).
  const backup =
    env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.GITHUB_OWNER
      ? `Its private GitHub repo ${env.GITHUB_OWNER}/${card.id} is being made in the background.`
      : 'It isn’t backed up to GitHub: the GitHub App isn’t set up here.';
  return `Made notebook "${card.title}" with the ID ${card.id}. Pass notebook: "${card.id}" to the other tools. ${backup}\n\n${map}`;
}

function room(env: Env, id: string) {
  return env.NOTEBOOK.get(env.NOTEBOOK.idFromName(id));
}

/**
 * Who is calling: the person and the app's client ID, which workers-oauth-provider puts beside
 * every token it checks, those of sign-ins from before 0.6.0 included, and the app's name from its
 * sign-in; or an access key's connection, which its check gives (keys.ts), with whether it may only
 * read. Without either, the app is known by its name alone.
 */
function callerOf(ctx: OAuthResourceContext<DoorProps>): { caller: Caller | string; byKey: boolean; readOnly: boolean } {
  const { agent, key } = ctx.props;
  if (key) return { caller: { person: key.person, client: key.client, app: agent }, byKey: true, readOnly: key.readOnly };
  const { userId, clientId } = ctx.auth ?? {};
  return { caller: userId && clientId ? { person: userId, client: clientId, app: agent } : agent, byKey: false, readOnly: false };
}

function isCaller(who: Caller | AgentRef): who is Caller {
  return typeof who === 'object' && 'client' in who;
}

/**
 * The instructions with the notebooks there are: their IDs in the first paragraph, which some apps
 * read alone, and their titles at the end. A key that may only read is told so last, and not how to
 * make a notebook.
 */
async function instructionsFor(env: Env, readOnly: boolean): Promise<string> {
  const directory = await library(env).directory();
  const text = instructions(notebooksOf(directory));
  const list = directory.notebooks.map((notebook) => `${notebook.id} ("${notebook.title}")`).join(', ');
  const here = list ? `Notebooks here: ${list}. Tools work in ${directory.default} unless you pass \`notebook\`.` : '';
  if (readOnly) return [text, here, READ_ONLY].filter(Boolean).join('\n\n');
  return `${text}\n\n${here ? `${here} To make a new one, use create_notebook.` : 'Make a notebook with create_notebook.'}`;
}

function notebooksOf({ notebooks, default: fallback }: Directory) {
  return { ids: notebooks.map((notebook) => notebook.id), ...(fallback ? { fallback } : {}) };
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
