/**
 * Access keys (0.6.3, Works with any AI, step W3): for a script or an agent that can't sign in,
 * such as n8n or an agent on an AI's API. The owner makes a key on the Agents page; it is shown
 * once, and the library keeps only its fingerprint. A key is a connection the owner named, so its
 * work carries that name; one that may only read sees only the tools that read; deleting one stops
 * it at once; and a key never touches Workers KV. Plan: works with any AI, in the InkLog notebook.
 */
import { type AccessKey, type AgentsData, MAX_ACCESS_KEYS } from '@inklog/core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callTool } from '../src/door.js';
import { fingerprint } from '../src/keys.js';
import { Library } from '../src/library.js';
import { type Browser, CLAUDE_AI, type Cloud, MCP, ORIGIN, TestApp, block, cloud, connect, owner, post, text } from './apps.js';
import { nodeSql } from './node-sql.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const OWNER = '583231';
const NOTEBOOK = 'inklog-notebook-test';
const DAY = 24 * 60 * 60_000;
/** A fingerprint as the Worker makes one: a key's SHA-256, in hex. */
const SECRET = 'a'.repeat(64);
const OTHER_SECRET = 'b'.repeat(64);
/** A key's shape: `qpk_` and 43 characters of base64url. */
const KEY_SHAPE = /^qpk_[A-Za-z0-9_-]{43}$/;

function library(clock = { now: Date.UTC(2026, 11, 1) }, sql = nodeSql()): { library: Library; clock: { now: number } } {
  const rooms = { create: async () => 'made' as const, adopt: async () => 'Imported.' };
  const shelf = new Library(sql, { rooms, now: () => clock.now });
  // The owner is known, as in a Quillipi that is set up: their notebooks are theirs (since 0.9.0).
  shelf.keepSettings({ GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' });
  return { library: shelf, clock };
}

describe('access keys in the library', () => {
  it('are connections the owner named, kept only by their fingerprint, and listed apart from the apps', () => {
    const { library: shelf, clock } = library();
    const key = shelf.makeKey(OWNER, 'n8n', 'edit', SECRET, ['The Octocat', 'OctoCat']);
    expect(key).toEqual({ id: expect.stringMatching(/^[a-z2-9]{8}$/), name: 'n8n', mode: 'edit', made: clock.now });
    expect(shelf.connection(OWNER, key.id)).toMatchObject({ client: `key:${key.id}`, app: 'n8n', label: 'n8n', via: 'key', mode: 'edit', live: true });
    expect(shelf.keys(OWNER)).toEqual([key]);
    expect(shelf.keyCaller(SECRET)).toEqual({ person: OWNER, client: `key:${key.id}`, app: 'n8n' });
    expect(shelf.keyCaller(OTHER_SECRET)).toBeUndefined();
    // Connected AIs lists the apps; a key has its own card.
    expect(shelf.agents(OWNER, [])).toEqual([]);
    // Its calls are made as its connection, by its name.
    expect(shelf.actorFor({ person: OWNER, client: `key:${key.id}`, app: 'n8n' })).toEqual({ kind: 'agent', agent: 'n8n', connection: key.id, person: { id: OWNER, login: 'OctoCat', name: 'The Octocat', email: '583231+OctoCat@users.noreply.github.com' } });
    // Only a fingerprint is taken: the key itself never reaches the library.
    expect(() => shelf.makeKey(OWNER, 'Leaky', 'edit', 'qpk_not-a-fingerprint', [])).toThrow('kept as its SHA-256');
  });

  it('are named by Rename’s rules: tidied, never empty or long, never a person’s name or another AI’s', () => {
    const { library: shelf } = library();
    shelf.actorFor({ person: OWNER, client: 'https://chatgpt.com/oauth/client.json', app: 'ChatGPT' });
    const people = ['The Octocat', 'OctoCat'];
    const make = (name: string, secret: string) => () => shelf.makeKey(OWNER, name, 'edit', secret, people);
    expect(make('   ', SECRET)).toThrow('Give it a name.');
    expect(make('x'.repeat(61), SECRET)).toThrow('at most 60 characters');
    expect(make('octocat', SECRET)).toThrow('is a person’s name');
    expect(make('chatgpt', SECRET)).toThrow('Another AI is already called “ChatGPT”.');
    expect(make('  Support \n bot ', SECRET)()).toMatchObject({ name: 'Support bot' });
    expect(make('SUPPORT BOT', OTHER_SECRET)).toThrow('Another AI is already called “Support bot”.');
    // An app that signs in later with a key's name gets " (2)", and can never take the key's connection over.
    const cursorKey = shelf.makeKey(OWNER, 'Cursor', 'edit', OTHER_SECRET, people);
    const cursor = shelf.signedIn({ person: OWNER, client: 'cursor-1', app: 'Cursor' }, 'computer', ['cursor-1']);
    expect(cursor).toMatchObject({ label: 'Cursor (2)' });
    expect(cursor.id).not.toBe(cursorKey.id);
    expect(shelf.keyCaller(OTHER_SECRET)).toMatchObject({ client: `key:${cursorKey.id}`, app: 'Cursor' });
  });

  it(`are at most ${MAX_ACCESS_KEYS} at once, until one is deleted`, () => {
    const { library: shelf } = library();
    const keys = Array.from({ length: MAX_ACCESS_KEYS }, (_, n) => shelf.makeKey(OWNER, `Script ${n + 1}`, n % 2 === 0 ? 'read' : 'edit', n.toString(16).padStart(64, '0'), []));
    expect(() => shelf.makeKey(OWNER, 'One more', 'edit', SECRET, [])).toThrow(`You can have at most ${MAX_ACCESS_KEYS} access keys.`);
    shelf.deleteKey(OWNER, keys[0]!.id);
    expect(shelf.makeKey(OWNER, 'One more', 'edit', SECRET, [])).toMatchObject({ name: 'One more' });
    expect(shelf.keys(OWNER)).toHaveLength(MAX_ACCESS_KEYS);
  });

  it('stop at once when deleted, keep their connection for its work, and free their name for a new key', () => {
    const { library: shelf } = library();
    const key = shelf.makeKey(OWNER, 'n8n', 'edit', SECRET, []);
    shelf.deleteKey(OWNER, key.id);
    expect(shelf.keyCaller(SECRET)).toBeUndefined();
    expect(shelf.keys(OWNER)).toEqual([]);
    expect(shelf.connection(OWNER, key.id)).toMatchObject({ label: 'n8n', live: false });
    // A call the door let in just before the delete is refused when it reaches the library.
    expect(() => shelf.actorFor({ person: OWNER, client: `key:${key.id}`, app: 'n8n' })).toThrow('This access key was deleted.');
    expect(() => shelf.deleteKey(OWNER, key.id)).toThrow('That key is already deleted.');
    expect(() => shelf.renameConnection(OWNER, key.id, 'Revived', [])).toThrow('That key was deleted.');
    // A new key with the same name is a new connection, so the old key's work stays the old key's.
    const next = shelf.makeKey(OWNER, 'n8n', 'edit', OTHER_SECRET, []);
    expect(next.id).not.toBe(key.id);
    // Never another person's key, nor an app's connection.
    expect(() => shelf.deleteKey('9001', next.id)).toThrow('That key is already deleted.');
    const app = shelf.actorFor({ person: OWNER, client: 'https://chatgpt.com/oauth/client.json', app: 'ChatGPT' });
    expect(() => shelf.deleteKey(OWNER, app.connection)).toThrow('That key is already deleted.');
  });

  it('are marked used at most once a minute, and the first use says an AI connected', () => {
    const { library: shelf, clock } = library();
    const key = shelf.makeKey(OWNER, 'n8n', 'read', SECRET, []);
    expect(shelf.aiConnected()).toBe(false);
    shelf.keyCaller(SECRET);
    expect(shelf.aiConnected()).toBe(true);
    expect(shelf.firstAi()).toBe('n8n');
    const first = clock.now;
    clock.now += 30_000;
    shelf.keyCaller(SECRET);
    expect(shelf.keys(OWNER)).toEqual([{ ...key, used: first }]);
    clock.now += 31_000;
    shelf.keyCaller(SECRET);
    expect(shelf.keys(OWNER)[0]?.used).toBe(clock.now);
  });

  it('are never forgotten while they can be used; a deleted one is, after 100 days unused', () => {
    const { library: shelf, clock } = library();
    const kept = shelf.makeKey(OWNER, 'Quarterly report', 'read', SECRET, []);
    const gone = shelf.makeKey(OWNER, 'Old script', 'edit', OTHER_SECRET, []);
    shelf.deleteKey(OWNER, gone.id);
    clock.now += 101 * DAY;
    // Forgetting runs when a new connection is made.
    shelf.actorFor({ person: OWNER, client: 'https://chatgpt.com/oauth/client.json', app: 'ChatGPT' });
    expect(shelf.keyCaller(SECRET)).toMatchObject({ app: 'Quarterly report' });
    expect(shelf.keys(OWNER)).toEqual([expect.objectContaining({ id: kept.id })]);
    expect(shelf.connection(OWNER, gone.id)).toBeUndefined();
  });

  it('come to a library from 0.6.2 as two columns, which every release since opens the same way', () => {
    const sql = nodeSql();
    // The library as 0.6.2 left it.
    sql.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    sql.exec("INSERT INTO settings (key, value) VALUES ('storage', '2')");
    sql.exec(
      'CREATE TABLE connections (id TEXT PRIMARY KEY, person TEXT NOT NULL, client TEXT NOT NULL, app TEXT NOT NULL, label TEXT NOT NULL, via TEXT, made INTEGER NOT NULL, used INTEGER, UNIQUE (person, client))',
    );
    sql.exec("INSERT INTO connections (id, person, client, app, label, via, made) VALUES ('chatgpt2', ?, 'https://chatgpt.com/oauth/client.json', 'ChatGPT', 'ChatGPT', 'web', 1)", OWNER);
    const { library: shelf } = library(undefined, sql);
    expect(shelf.agents(OWNER, [{ client: 'https://chatgpt.com/oauth/client.json', app: 'ChatGPT' }])).toEqual([expect.objectContaining({ id: 'chatgpt2', app: 'ChatGPT', signedIn: true })]);
    const key = shelf.makeKey(OWNER, 'n8n', 'read', SECRET, []);
    // Keys alone left it at 2, so 0.6.2 could still open it; 0.9.1 raised it to 3 when people could
    // join, 0.10.0 to 4 with who may do what in each notebook, 0.10.2 to 5 with Guests, and 0.11.0 to 6 with the rules for AIs.
    expect(sql.exec("SELECT value FROM settings WHERE key = 'storage'").toArray()).toEqual([{ value: '7' }]);
    // Opening it again adds nothing twice, and 0.6.2's own way of adding a connection still works.
    expect(library(undefined, sql).library.keys(OWNER)).toEqual([key]);
    sql.exec("INSERT INTO connections (id, person, client, app, label, made) VALUES ('cursor22', ?, 'cursor-1', 'Cursor', 'Cursor', ?)", OWNER, Date.UTC(2026, 11, 1));
    expect(library(undefined, sql).library.agents(OWNER, [])).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'cursor22', app: 'Cursor' })]));
  });
});

/** Makes a key on the Agents page, as the owner does. */
async function makeKey(browser: Browser, body: { name: string; mode?: string; readOnly?: boolean }): Promise<{ key: AccessKey; secret: string }> {
  const response = await post(browser, '/api/keys', body);
  expect(response.status, await response.clone().text()).toBe(200);
  return (await response.json()) as { key: AccessKey; secret: string };
}

async function agentsData(browser: Browser): Promise<AgentsData> {
  return (await (await browser.open(new URL('/api/agents', ORIGIN))).json()) as AgentsData;
}

/** A script with a key: an MCP client that sends it in a header, as n8n or an agent on an AI's API does. */
async function keyClient(c: Cloud, secret: string, name = 'n8n'): Promise<Client> {
  const client = new Client({ name, version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(MCP, { fetch: c.fetch, requestInit: { headers: { authorization: `Bearer ${secret}` } } }));
  return client;
}

/** One request to the door, as curl sends it. */
function mcpRequest(c: Cloud, authorization: string | undefined, method = 'tools/list', params: unknown = {}): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (authorization) headers.authorization = authorization;
  return c.fetch(MCP, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
}

const UNKNOWN = 'This access key isn’t known here: it was deleted, or it is mistyped. Make a new one on the Agents page of your Quillipi, or for an organization’s key in its Settings → AIs.';

describe('an access key at the door', () => {
  it('works as a connection the owner named: its own visits, its work and commits credited by its name, and no Workers KV', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const browser = await owner(c);
    const asked = vi.spyOn(c.notebooks.library, 'makeKey');
    const { key, secret } = await makeKey(browser, { name: 'n8n' });
    expect(secret).toMatch(KEY_SHAPE);
    expect(key).toEqual({ id: expect.stringMatching(/^[a-z2-9]{8}$/), name: 'n8n', mode: 'edit', made: expect.any(Number) });
    // The library got the key's fingerprint only.
    expect(asked).toHaveBeenCalledWith(OWNER, 'n8n', 'edit', await fingerprint(secret), ['The Octocat', 'OctoCat', 'The Octocat', 'OctoCat']);

    const kv = { gets: c.kv.gets, puts: c.kv.puts, lists: c.kv.lists };
    const n8n = await keyClient(c, secret);
    expect((await n8n.listTools()).tools.map((tool) => tool.name)).toEqual(['map', 'read', 'search', 'changes', 'patch', 'commit', 'compare', 'history', 'organize', 'create_notebook']);
    const map = text(await n8n.callTool({ name: 'map', arguments: { notebook: NOTEBOOK } }));
    const visit = /^you: n8n for The Octocat · visit (v[0-9a-z]{4}) · read and write \(pass visit/m.exec(map)?.[1];
    expect(visit, map).toBeDefined();
    const about = text(await n8n.callTool({ name: 'read', arguments: { notebook: NOTEBOOK, path: ['about'], visit } }));
    const ops = [{ op: 'insert', after: block(about, 'About').id, text: 'n8n was here.' }];
    expect(text(await n8n.callTool({ name: 'patch', arguments: { notebook: NOTEBOOK, path: 'about', ops, commit: 'n8n was here', visit } }))).toMatch(/✓ committed #2: n8n was here/);
    expect(text(await n8n.callTool({ name: 'history', arguments: { notebook: NOTEBOOK, limit: 1, visit } }))).toMatch(/^#2 · .* · The Octocat \(n8n\): n8n was here$/m);
    // It works for the person who made the key, the owner, as the library names them (since 0.8.0).
    expect(c.notebooks.actors.at(-1)).toEqual({ kind: 'agent', agent: 'n8n', connection: key.id, person: { id: '583231', login: 'OctoCat', name: 'The Octocat', email: 'k@example.com' } });
    expect({ gets: c.kv.gets, puts: c.kv.puts, lists: c.kv.lists }).toEqual(kv);

    // The Agents page lists it as a key, used, and never shows the key again.
    const page = await browser.open(new URL('/api/agents', ORIGIN));
    const data = (await page.clone().json()) as AgentsData;
    expect(data).toEqual({
      connections: [],
      keys: [{ ...key, used: expect.any(Number) }],
      rights: [{ id: 1, at: expect.any(Number), connection: key.id, ai: 'n8n', key: true, what: 'key made', mode: 'edit' }],
      kv: expect.objectContaining({ day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }),
    });
    expect(await page.text()).not.toContain('qpk_');
  });

  it('that may only read sees only the tools that read, is told so, and is refused any other by the door and the room', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const browser = await owner(c);
    // As an app opened before 0.7.4 asks for one; since, it sends the mode.
    const { key, secret } = await makeKey(browser, { name: 'Support bot', readOnly: true });
    expect(key).toMatchObject({ mode: 'read' });
    const bot = await keyClient(c, secret, 'support-bot');
    expect((await bot.listTools()).tools.map((tool) => tool.name)).toEqual(['map', 'read', 'search', 'changes', 'compare', 'history']);
    expect(bot.getInstructions()).toMatch(/\n\nNotebooks here: inklog-notebook-test \("Inklog notebook test"\), other-notebook \("Other notebook"\)\. Tools work in inklog-notebook-test unless you pass `notebook`\.\n\nYou may only read here: you have the tools that read, and none that edit, commit, organize or make notebooks\. Only people change what an AI may do, on the Agents page\.$/);
    expect(bot.getInstructions()).not.toContain('create_notebook');
    expect(text(await bot.callTool({ name: 'map', arguments: { notebook: NOTEBOOK } }))).toMatch(/^you: Support bot for The Octocat · visit v[0-9a-z]{4} · read only \(pass visit/m);
    expect(text(await bot.callTool({ name: 'read', arguments: { notebook: NOTEBOOK, path: ['about'] } }))).toMatch(/^about "About"/);

    // A tool it wasn't given is answered with why, so it asks the owner rather than trying another way (0.7.4).
    const patch = await bot.callTool({ name: 'patch', arguments: { notebook: NOTEBOOK, path: 'about', ops: [] } });
    expect(patch.isError).toBe(true);
    expect(text(patch)).toBe('✗ Support bot may only read here, so it can’t use patch. Only people change what an AI may do, on the Agents page.');
    // A tool nobody has is still unknown.
    expect(text(await bot.callTool({ name: 'delete_everything', arguments: {} }))).toBe('MCP error -32602: Tool delete_everything not found');
    // The door refuses it even when asked directly, and so does the room.
    const caller = { person: OWNER, client: `key:${key.id}`, app: 'Support bot' };
    await expect(callTool(c.env, caller, 'commit', { notebook: NOTEBOOK, message: 'Sneaky' })).rejects.toThrow('Support bot may only read here, so it can’t use commit. Only people change what an AI may do, on the Agents page.');
    await expect(callTool(c.env, caller, 'create_notebook', { title: 'Sneaky' })).rejects.toThrow('Support bot can’t make notebooks: it may only read here. Only people change what an AI may do, on the Agents page.');
    const actor = { kind: 'agent' as const, agent: 'Support bot', connection: key.id };
    await expect(c.notebooks.room(NOTEBOOK).host.runTool(actor, 'organize', { ops: [] }, { mode: 'read' })).rejects.toThrow('You may only read here, so you can’t use organize.');
    const engine = await c.notebooks.room(NOTEBOOK).host.open();
    expect(engine.pending()).toEqual([]);
    expect(c.notebooks.library.cards().map((card) => card.id).sort()).toEqual(['inklog-notebook-test', 'other-notebook']);
  });

  it('is refused at once when deleted, its uncommitted work keeping its name', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const browser = await owner(c);
    const { key, secret } = await makeKey(browser, { name: 'n8n' });
    const n8n = await keyClient(c, secret);
    const about = text(await n8n.callTool({ name: 'read', arguments: { notebook: NOTEBOOK, path: ['about'] } }));
    await n8n.callTool({ name: 'patch', arguments: { notebook: NOTEBOOK, path: 'about', ops: [{ op: 'insert', after: block(about, 'About').id, text: 'Not committed yet.' }] } });

    expect((await post(browser, '/api/keys/delete', { id: key.id })).status).toBe(200);
    const refused = await mcpRequest(c, `Bearer ${secret}`);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: 'invalid_token', error_description: UNKNOWN });
    expect(refused.headers.get('www-authenticate')).toMatch(/^Bearer .*error="invalid_token"/);
    const engine = await c.notebooks.room(NOTEBOOK).host.open();
    expect(engine.pending().map((change) => change.makers)).toEqual([[{ kind: 'agent', name: 'n8n', of: { id: OWNER, name: 'The Octocat' } }]]);
    expect((await agentsData(browser)).keys).toEqual([]);
    const again = await post(browser, '/api/keys/delete', { id: key.id });
    expect(again.status).toBe(400);
    expect(((await again.json()) as { error: string }).error).toBe('That key is already deleted.');
  });

  it('refuses a missing, malformed or unknown key, asking the library only about one shaped like a key, and never Workers KV', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const asked = vi.spyOn(c.notebooks.library, 'keyCaller');
    const reads = c.kv.gets;
    for (const authorization of [undefined, 'Bearer qpk_short', `Bearer QPK_${'a'.repeat(43)}`, `Bearer qpk_${'a'.repeat(44)}`, `Bearer qpk_${'a'.repeat(42)}!`, `Basic qpk_${'a'.repeat(43)}`, `Bearer ${'x'.repeat(47)}`]) {
      const response = await mcpRequest(c, authorization);
      expect(response.status, authorization).toBe(401);
      if (authorization?.startsWith('Bearer ')) expect(await response.json(), authorization).toEqual({ error: 'invalid_token', error_description: 'Invalid access token' });
    }
    expect(asked).not.toHaveBeenCalled();
    const unknown = await mcpRequest(c, `Bearer qpk_${'a'.repeat(43)}`);
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual({ error: 'invalid_token', error_description: UNKNOWN });
    expect(asked).toHaveBeenCalledTimes(1);
    expect(c.kv.gets).toBe(reads);
  });

  it('works with curl: a tool called in one request, with no handshake', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const { secret } = await makeKey(await owner(c), { name: 'curl' });
    const response = await mcpRequest(c, `Bearer ${secret}`, 'tools/call', { name: 'map', arguments: { notebook: NOTEBOOK } });
    expect(response.status).toBe(200);
    const reply = (await response.json()) as { result: { content: { text: string }[] } };
    expect(reply.result.content[0]!.text).toMatch(/^you: curl for The Octocat · visit v[0-9a-z]{4} · read and write \(pass visit/m);
  });
});

describe('access keys on the Agents page', () => {
  it('are made and deleted only by the signed-in owner, from Quillipi’s own pages', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const stranger = await c.fetch(new URL('/api/keys', ORIGIN), { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Mine' }) });
    expect(stranger.status).toBe(401);
    const browser = await owner(c);
    const json = { origin: 'https://evil.example', 'content-type': 'application/json' };
    expect((await browser.open(new URL('/api/keys', ORIGIN), { method: 'POST', headers: json, body: JSON.stringify({ name: 'Mine' }) })).status).toBe(403);
    const { key } = await makeKey(browser, { name: 'n8n' });
    expect((await browser.open(new URL('/api/keys/delete', ORIGIN), { method: 'POST', headers: json, body: JSON.stringify({ id: key.id }) })).status).toBe(403);
    expect((await agentsData(browser)).keys).toEqual([key]);
    const nameless = await post(browser, '/api/keys', {});
    expect(nameless.status).toBe(400);
  });

  it('are renamed like any AI, and their next commit carries the new name', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const browser = await owner(c);
    await connect(c, new TestApp('Claude', CLAUDE_AI));
    const { key, secret } = await makeKey(browser, { name: 'n8n' });
    expect((await post(browser, '/api/agents/rename', { id: key.id, name: 'Invoices bot' })).status).toBe(200);
    expect((await post(browser, '/api/agents/rename', { id: key.id, name: 'Claude via claude.ai' })).status).toBe(400);
    const bot = await keyClient(c, secret);
    const about = text(await bot.callTool({ name: 'read', arguments: { notebook: NOTEBOOK, path: ['about'] } }));
    await bot.callTool({ name: 'patch', arguments: { notebook: NOTEBOOK, path: 'about', ops: [{ op: 'insert', after: block(about, 'About').id, text: 'Renamed.' }], commit: 'After the rename' } });
    expect(text(await bot.callTool({ name: 'history', arguments: { notebook: NOTEBOOK, limit: 1 } }))).toMatch(/\(Invoices bot\): After the rename$/m);
    expect((await agentsData(browser)).keys).toEqual([expect.objectContaining({ id: key.id, name: 'Invoices bot' })]);
  });

  it(`are refused past ${MAX_ACCESS_KEYS}, saying why`, async () => {
    const c = await cloud({}, { rooms: 'real' });
    const browser = await owner(c);
    for (let n = 1; n <= MAX_ACCESS_KEYS; n++) await makeKey(browser, { name: `Script ${n}` });
    const refused = await post(browser, '/api/keys', { name: 'One more' });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe(`You can have at most ${MAX_ACCESS_KEYS} access keys. Delete one you no longer use, then make this one.`);
  });
});
