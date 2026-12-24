/**
 * What each AI may do (0.7.4, Many AIs at once, M6b): every connection, an app's sign-in or an access
 * key, has a mode (Read and write, Commits wait for you, Read only) and the notebooks it may use,
 * chosen by the owner on the consent page and the Agents page, never by an AI. The door asks the
 * library on every request, so a change applies from the next call. Every change is logged; an AI
 * connecting and a key being made ring the bell. And Quillipi counts its Workers KV operations, for
 * the free plan's daily limits. Design: many AIs and people at once, M6b, in the InkLog notebook.
 */
import { type AgentsData, type HomeData, MAX_RIGHTS_KEPT } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { countedKv, kvCounts } from '../src/kv-usage.js';
import { Library } from '../src/library.js';
import { type Browser, ORIGIN, TestApp, block, cloud, connect, owner, post, signedIn, text } from './apps.js';
import { FakeKV } from './fake-kv.js';
import { nodeSql } from './node-sql.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const OWNER = '583231';
const DAY = 24 * 60 * 60_000;
const CHATGPT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const chatgpt = { person: OWNER, client: 'https://chatgpt.com/oauth/client.json', app: 'ChatGPT' };
const codex = { person: OWNER, client: 'https://chatgpt.com/oauth/codex/client.json', app: 'Codex' };

async function shelf(clock = { now: Date.UTC(2026, 11, 10, 12) }, sql = nodeSql()) {
  const rooms = { create: async () => 'made' as const, adopt: async () => 'Imported.' };
  const library = new Library(sql, { rooms, now: () => clock.now });
  // The owner is known, as in a Quillipi that is set up: their notebooks are theirs (since 0.9.0).
  library.keepSettings({ GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' });
  for (const title of ['Plan', 'KiMet Docs', 'AIVA']) await library.create({ title, by: 'The Octocat' });
  library.setDefault('plan');
  return { library, clock, sql };
}

describe('what a connection may do, in the library', () => {
  it('is Read and write for a new app unless the consent page said otherwise, and a connected app keeps its own', async () => {
    const { library } = await shelf();
    expect(library.signedIn(chatgpt, 'web', [chatgpt.client], 'read')).toMatchObject({ label: 'ChatGPT', mode: 'read' });
    expect(library.access(chatgpt)).toEqual({
      actor: { kind: 'agent', agent: 'ChatGPT', connection: expect.any(String), person: { id: OWNER, login: 'OctoCat', name: 'The Octocat', email: '583231+OctoCat@users.noreply.github.com' } },
      mode: 'read',
      app: 'ChatGPT',
    });
    // Signing in again with another choice keeps what was chosen for it: the page can't show that before GitHub says who it is.
    expect(library.signedIn(chatgpt, 'web', [chatgpt.client], 'edit')).toMatchObject({ mode: 'read' });
    // A connection made by a call, as for an app that signed in before 0.6.0, may read and write, as it could then.
    expect(library.access(codex)).toMatchObject({ mode: 'edit' });
    expect(library.agents(OWNER, []).map(({ app, mode }) => ({ app, mode }))).toEqual([
      { app: 'ChatGPT', mode: 'read' },
      { app: 'Codex', mode: 'edit' },
    ]);
  });

  it('changes only by the owner, each part logged with what it was, and a deleted key never', async () => {
    const { library, clock } = await shelf();
    const id = library.signedIn(chatgpt, 'web', [chatgpt.client]).id;
    clock.now += 60_000;
    expect(library.setRights(OWNER, id, { mode: 'review', notebooks: ['kimet-docs', 'aiva', 'kimet-docs'] })).toMatchObject({ mode: 'review', notebooks: ['aiva', 'kimet-docs'] });
    // Nothing changed: nothing logged.
    library.setRights(OWNER, id, { mode: 'review', notebooks: ['aiva', 'kimet-docs'] });
    clock.now += 60_000;
    library.setRights(OWNER, id, { notebooks: null });
    expect(library.access(chatgpt)).toEqual({ actor: expect.objectContaining({ agent: 'ChatGPT' }), mode: 'review', app: 'ChatGPT' });
    expect(library.rights()).toEqual([
      { id: 4, at: clock.now, connection: id, ai: 'ChatGPT', what: 'notebooks', wasNotebooks: ['aiva', 'kimet-docs'] },
      { id: 3, at: clock.now - 60_000, connection: id, ai: 'ChatGPT', what: 'notebooks', notebooks: ['aiva', 'kimet-docs'] },
      { id: 2, at: clock.now - 60_000, connection: id, ai: 'ChatGPT', what: 'mode', mode: 'review', was: 'edit' },
      { id: 1, at: clock.now - 120_000, connection: id, ai: 'ChatGPT', what: 'connected', mode: 'edit' },
    ]);
    expect(() => library.setRights(OWNER, id, { notebooks: [] })).toThrow('Choose at least one notebook, or every notebook.');
    expect(() => library.setRights(OWNER, id, { notebooks: ['nowhere'] })).toThrow('No notebook "nowhere".');
    expect(() => library.setRights(OWNER, id, { mode: 'admin' as never })).toThrow('Choose Read and write, Commits wait for you, or Read only.');
    expect(() => library.setRights('9001', id, { mode: 'read' })).toThrow('That AI isn’t connected any more.');

    const key = library.makeKey(OWNER, 'n8n', 'read', 'a'.repeat(64), []);
    library.setRights(OWNER, key.id, { mode: 'edit', notebooks: ['plan'] });
    expect(library.keys(OWNER)).toEqual([expect.objectContaining({ name: 'n8n', mode: 'edit', notebooks: ['plan'] })]);
    library.deleteKey(OWNER, key.id);
    expect(() => library.setRights(OWNER, key.id, { mode: 'read' })).toThrow('That key was deleted.');
    expect(library.rights(4).map(({ ai, key: isKey, what }) => `${ai}${isKey ? ' (key)' : ''} ${what}`)).toEqual(['n8n (key) key deleted', 'n8n (key) notebooks', 'n8n (key) mode', 'n8n (key) key made']);
  });

  it('limits an AI to its notebooks: it is told of those alone, reaches no other, and its default is one of them', async () => {
    const { library } = await shelf();
    const { id } = library.signedIn(chatgpt, 'web', [chatgpt.client]);
    library.setRights(OWNER, id, { notebooks: ['kimet-docs', 'aiva'] });
    // The owner's default, plan, isn't one of its own, so its first by title is.
    expect(library.route(undefined, true, chatgpt)).toMatchObject({
      id: 'aiva',
      mode: 'edit',
      directory: { notebooks: expect.arrayContaining([{ id: 'aiva', name: 'aiva', title: 'AIVA' }, { id: 'kimet-docs', name: 'kimet-docs', title: 'KiMet Docs' }]), default: 'aiva', defaultName: 'aiva' },
    });
    expect(library.route(undefined, true, chatgpt).directory!.notebooks).toHaveLength(2);
    expect(library.route('KiMet Docs', false, chatgpt).id).toBe('kimet-docs');
    expect(() => library.route('plan', false, chatgpt)).toThrow(/^ChatGPT may use only these notebooks: (aiva, kimet-docs|kimet-docs, aiva)\. Only people choose which, on the Agents page\.$/);
    // An unknown name is answered with its own notebooks only.
    expect(() => library.route('secret-plans', false, chatgpt)).toThrow(/^No notebook "secret-plans"\. The notebooks here are: (aiva, kimet-docs|kimet-docs, aiva)\.$/);
    // When it may use the owner's default, that is its default too.
    library.setRights(OWNER, id, { notebooks: ['plan', 'aiva'] });
    expect(library.route(undefined, false, chatgpt).id).toBe('plan');
    // Every other AI, and the app, still sees every notebook.
    expect(library.route(undefined, true, codex).directory!.notebooks).toHaveLength(3);
    expect(library.directory().notebooks).toHaveLength(3);
  });

  it('logs a disconnect, and a sign-in after it as connecting again, keeping what it may do', async () => {
    const { library } = await shelf();
    const { id } = library.signedIn(chatgpt, 'web', [chatgpt.client], 'review');
    library.disconnected(OWNER, id);
    library.disconnected(OWNER, id);
    expect(library.signedIn(chatgpt, 'web', [chatgpt.client], 'edit')).toMatchObject({ mode: 'review' });
    expect(library.rights().map(({ what, again, mode }) => ({ what, ...(again ? { again } : {}), ...(mode ? { mode } : {}) }))).toEqual([
      { what: 'connected', again: true, mode: 'review' },
      { what: 'disconnected' },
      { what: 'connected', mode: 'review' },
    ]);
  });

  it(`keeps the latest ${MAX_RIGHTS_KEPT} changes, and rings the bell only for an AI connecting or a key made since the last visit`, async () => {
    const { library, clock } = await shelf();
    const { id } = library.signedIn(chatgpt, 'web', [chatgpt.client]);
    const visit = clock.now;
    clock.now += 1_000;
    library.setRights(OWNER, id, { mode: 'read' });
    library.signedIn(codex, 'computer', [codex.client]);
    library.makeKey(OWNER, 'n8n', 'edit', 'a'.repeat(64), []);
    expect(library.rightsSince(visit).map(({ ai, what }) => `${ai} ${what}`)).toEqual(['n8n key made', 'Codex connected']);
    expect(library.rightsSince(undefined)).toEqual([]);
    for (let n = 0; n < MAX_RIGHTS_KEPT; n++) library.setRights(OWNER, id, { mode: n % 2 ? 'read' : 'edit' });
    expect(library.rights(1000)).toHaveLength(MAX_RIGHTS_KEPT);
  });

  it('counts Workers KV’s operations by day, UTC, keeping a week', async () => {
    const { library, clock } = await shelf();
    library.countKv({ reads: 3, writes: 2 });
    library.countKv({ writes: 1, deletes: 1, lists: 2 });
    expect(library.kvToday()).toEqual({ day: '2026-12-10', reads: 3, writes: 3, deletes: 1, lists: 2 });
    clock.now += DAY;
    expect(library.kvToday()).toEqual({ day: '2026-12-11', reads: 0, writes: 0, deletes: 0, lists: 0 });
    library.countKv({ writes: -5, reads: 1.7 });
    expect(library.kvToday()).toMatchObject({ reads: 1, writes: 0 });
  });

  it('comes to a library from 0.7.3 as two columns and two tables, which every release since opens the same way', async () => {
    const sql = nodeSql();
    sql.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    sql.exec("INSERT INTO settings (key, value) VALUES ('storage', '2')");
    sql.exec(
      'CREATE TABLE connections (id TEXT PRIMARY KEY, person TEXT NOT NULL, client TEXT NOT NULL, app TEXT NOT NULL, label TEXT NOT NULL, via TEXT, made INTEGER NOT NULL, used INTEGER, secret TEXT, mode TEXT, UNIQUE (person, client))',
    );
    sql.exec("INSERT INTO connections (id, person, client, app, label, via, made) VALUES ('chatgpt2', ?, ?, 'ChatGPT', 'ChatGPT', 'web', 1)", OWNER, chatgpt.client);
    sql.exec("INSERT INTO connections (id, person, client, app, label, via, made, secret, mode) VALUES ('n8nkey22', ?, 'key:n8nkey22', 'n8n', 'n8n', 'key', 1, ?, 'read')", OWNER, 'c'.repeat(64));
    const { library } = await shelf(undefined, sql);
    expect(library.access(chatgpt)).toMatchObject({ mode: 'edit' });
    expect(library.keys(OWNER)).toEqual([expect.objectContaining({ id: 'n8nkey22', mode: 'read' })]);
    // Modes alone left it at 2; 0.9.1 raised it to 3 when people could join, 0.10.0 to 4 with who
    // may do what in each notebook, 0.10.2 to 5 with Guests, and 0.11.0 to 6 with the rules for AIs.
    expect(sql.exec("SELECT value FROM settings WHERE key = 'storage'").toArray()).toEqual([{ value: '7' }]);
    // A list it can't read gives no notebook, never every one.
    sql.exec("UPDATE connections SET notebooks = 'not json' WHERE id = 'chatgpt2'");
    expect(library.access(chatgpt)).toMatchObject({ notebooks: [] });
    expect(() => library.route(undefined, false, chatgpt)).toThrow('ChatGPT may use no notebook now. Only people choose which, on the Agents page.');
  });
});

describe('Workers KV, counted as the Worker uses it', () => {
  it('counts each operation by kind as it starts, a get of several keys as one each', async () => {
    const counts = kvCounts();
    const kv = countedKv(new FakeKV() as unknown as KVNamespace, counts);
    await kv.put('a', '1');
    await kv.get('a');
    await (kv.get as unknown as (keys: string[]) => Promise<unknown>)(['a', 'b']).catch(() => undefined);
    await kv.list();
    await kv.delete('a');
    expect(counts).toEqual({ reads: 3, writes: 1, deletes: 1, lists: 1 });
    // What isn't one of KV's operations isn't counted.
    expect((kv as unknown as FakeKV).gets).toBe(2);
  });

  it('adds up sign-in’s operations in the library, as the Agents page shows them', async () => {
    const c = await cloud();
    await connect(c, new TestApp('ChatGPT', CHATGPT));
    const browser = await owner(c);
    const { kv } = (await (await browser.open(new URL('/api/agents', ORIGIN))).json()) as AgentsData;
    // The Agents page lists the sign-ins, so it lists Workers KV too; this request's own are added after it answers.
    expect(kv).toEqual({ day: expect.any(String), reads: expect.any(Number), writes: c.kv.puts, deletes: expect.any(Number), lists: c.kv.lists - 1 });
    expect(c.notebooks.library.kvToday()).toMatchObject({ reads: c.kv.gets, writes: c.kv.puts, lists: c.kv.lists });
    expect(c.kv.puts).toBeGreaterThan(0);
  });
});

/** The Agents page's data, as the owner's browser gets it. */
async function agentsData(browser: Browser): Promise<AgentsData> {
  return (await (await browser.open(new URL('/api/agents', ORIGIN))).json()) as AgentsData;
}

describe('what an AI may do, at the door', () => {
  it('takes the mode chosen on the consent page: Read only lists only the tools that read, and says so', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const gpt = await connect(c, new TestApp('ChatGPT', CHATGPT), undefined, 'read');
    expect((await gpt.listTools()).tools.map((tool) => tool.name)).toEqual(['map', 'read', 'search', 'changes', 'compare', 'history']);
    expect(gpt.getInstructions()).toMatch(/You may only read here: you have the tools that read, and none that edit, commit, organize or make notebooks\. Only people change what an AI may do, on the Agents page\.$/);
    expect(text(await gpt.callTool({ name: 'map', arguments: {} }))).toMatch(/^you: ChatGPT for The Octocat · visit v[0-9a-z]{4} · read only \(pass visit/m);
    const browser = await owner(c);
    const data = await agentsData(browser);
    expect(data.connections).toEqual([expect.objectContaining({ app: 'ChatGPT', mode: 'read' })]);
    expect(data.rights).toEqual([expect.objectContaining({ ai: 'ChatGPT', what: 'connected', mode: 'read' })]);
  });

  it('applies a change on the Agents page from the AI’s next call: commits that wait, then read only, then read and write again', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const gpt = await connect(c, new TestApp('ChatGPT', CHATGPT));
    const browser = await owner(c);
    const { id } = (await agentsData(browser)).connections[0]!;

    expect((await post(browser, '/api/agents/rights', { id, mode: 'review' })).status).toBe(200);
    const map = text(await gpt.callTool({ name: 'map', arguments: { read: ['about'] } }));
    const visit = /visit (v[0-9a-z]{4})/.exec(map)![1]!;
    expect(map).toMatch(/^you: ChatGPT for The Octocat · visit v[0-9a-z]{4} · read and write, commits wait for The Octocat's review \(pass visit/m);
    const ops = [{ op: 'insert', after: block(map, 'About').id, text: 'Waits for review.' }];
    const reply = text(await gpt.callTool({ name: 'patch', arguments: { path: 'about', ops, commit: 'Waiting', visit } }));
    expect(reply).toContain("⏸ held the changes to about for The Octocat to review: every commit of yours here waits for The Octocat's review");
    const engine = await c.notebooks.room('inklog-notebook-test').host.open();
    expect(engine.info().waiting).toEqual([expect.objectContaining({ by: expect.objectContaining({ kind: 'agent', name: 'ChatGPT' }), yours: true, message: 'Waiting', reasons: ['is set to Commits wait for you'] })]);
    // It can't make a notebook either: its first commit couldn't wait.
    const made = await gpt.callTool({ name: 'create_notebook', arguments: { title: 'Sneaky' } });
    expect(text(made)).toBe('✗ ChatGPT can’t make notebooks: its commits wait for review, and a new notebook’s first commit couldn’t. Only people change what an AI may do, on the Agents page.');

    await post(browser, '/api/agents/rights', { id, mode: 'read' });
    // The app keeps the tools it listed, but a write is refused, and nothing changes.
    const refused = await gpt.callTool({ name: 'commit', arguments: { message: 'Sneaky', visit } });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toBe('✗ ChatGPT may only read here, so it can’t use commit. Only people change what an AI may do, on the Agents page.');

    await post(browser, '/api/agents/rights', { id, mode: 'edit' });
    expect(text(await gpt.callTool({ name: 'map', arguments: { visit } }))).toMatch(/^you: ChatGPT for The Octocat · visit v[0-9a-z]{4} · read and write$/m);
    expect((await agentsData(browser)).rights.map(({ what, mode, was }) => `${what} ${was ?? ''}→${mode}`)).toEqual(['mode read→edit', 'mode review→read', 'mode edit→review', 'connected →edit']);
  });

  it('limits an AI to its notebooks: map and the instructions name those alone, and no other is reached or made', async () => {
    const c = await cloud();
    const app = new TestApp('ChatGPT', CHATGPT);
    const gpt = await connect(c, app);
    const browser = await owner(c);
    const { id } = (await agentsData(browser)).connections[0]!;
    expect((await post(browser, '/api/agents/rights', { id, notebooks: ['other-notebook'] })).status).toBe(200);

    expect(text(await gpt.callTool({ name: 'map', arguments: {} }))).toBe('other-notebook answered map');
    const elsewhere = await gpt.callTool({ name: 'read', arguments: { path: ['about'], notebook: 'inklog-notebook-test' } });
    expect(text(elsewhere)).toBe('✗ ChatGPT may use only these notebooks: other-notebook. Only people choose which, on the Agents page.');
    expect(c.calls.map(([notebook]) => notebook)).toEqual(['other-notebook']);
    // A new chat of the same app is told only of its notebooks, and isn't offered create_notebook.
    const again = await signedIn(c, app);
    expect(again.getInstructions()).toMatch(/Notebooks: other-notebook \(the default\)\./);
    expect(again.getInstructions()).not.toContain('inklog-notebook-test');
    expect(again.getInstructions()).toMatch(/You can’t make notebooks\. You may use only the notebooks listed above\. Only people change what an AI may do, on the Agents page\.$/);
    expect((await again.listTools()).tools.map((tool) => tool.name)).not.toContain('create_notebook');
    expect(text(await again.callTool({ name: 'create_notebook', arguments: { title: 'Sneaky' } }))).toContain('ChatGPT can’t make notebooks: it may use only some notebooks, and a new one would add to them.');
    expect(c.notebooks.library.cards()).toHaveLength(2);
  });

  it('changes only from Quillipi’s own pages, for the signed-in owner, and says what was wrong', async () => {
    const c = await cloud();
    await connect(c, new TestApp('ChatGPT', CHATGPT));
    const stranger = await c.fetch(new URL('/api/agents/rights', ORIGIN), { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: '{}' });
    expect(stranger.status).toBe(401);
    const browser = await owner(c);
    const { id } = (await agentsData(browser)).connections[0]!;
    const elsewhere = await browser.open(new URL('/api/agents/rights', ORIGIN), { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: JSON.stringify({ id, mode: 'edit' }) });
    expect(elsewhere.status).toBe(403);
    for (const [body, error] of [
      [{ id, mode: 'owner' }, 'Send the mode as edit, review or read.'],
      [{ id, notebooks: 'all' }, 'Send the notebooks as a list of IDs, or null for every notebook.'],
      [{ id, notebooks: [] }, 'Choose at least one notebook, or every notebook.'],
      [{ id: 'nobody00', mode: 'read' }, 'That AI isn’t connected any more.'],
    ] as const) {
      const refused = await post(browser, '/api/agents/rights', body);
      expect(refused.status).toBe(400);
      expect(((await refused.json()) as { error: string }).error).toBe(error);
    }
    expect((await agentsData(browser)).connections[0]).toMatchObject({ mode: 'edit' });
    expect((await agentsData(browser)).connections[0]!.notebooks).toBeUndefined();
  });

  it('rings Home’s bell for an AI that connected and a key made while the owner was away, and logs a disconnect', async () => {
    const c = await cloud();
    const browser = await owner(c);
    const home = async () => (await (await browser.open(new URL('/api/home', ORIGIN))).json()) as HomeData;
    await home();
    c.notebooks.clock.now += 60_000;
    await connect(c, new TestApp('ChatGPT', CHATGPT), undefined, 'review');
    await post(browser, '/api/keys', { name: 'n8n', mode: 'read' });
    expect((await home()).rights?.map(({ ai, what, mode }) => `${ai} ${what} ${mode}`)).toEqual(['n8n key made read', 'ChatGPT connected review']);
    expect((await home()).rights).toBeUndefined();
    const { id } = (await agentsData(browser)).connections[0]!;
    expect((await post(browser, '/api/agents/disconnect', { id })).status).toBe(200);
    expect((await agentsData(browser)).rights[0]).toMatchObject({ ai: 'ChatGPT', what: 'disconnected' });
  });
});
