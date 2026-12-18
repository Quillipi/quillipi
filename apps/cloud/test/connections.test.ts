/**
 * Who is who (0.6.0, M1): every AI app's sign-in is a connection in the library, with the name its
 * work is credited by. Two apps in one notebook are told apart, and each commits only its own work;
 * the owner renames and disconnects them on the Agents page. Design: many AIs and people at once, in
 * the InkLog notebook.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Library, SIGNED_OUT_SHOWN_MS } from '../src/library.js';
import { type Browser, CLAUDE_AI, ORIGIN, TestApp, block, cloud, connect, continueToGitHub, owner, post, startConnecting, text } from './apps.js';
import { nodeSql } from './node-sql.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const OWNER = '583231';
const CHATGPT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const DAY = 24 * 60 * 60_000;

function library(clock = { now: Date.UTC(2026, 11, 1) }): { library: Library; clock: { now: number } } {
  const rooms = { create: async () => 'made' as const, adopt: async () => 'Imported.' };
  const shelf = new Library(nodeSql(), { rooms, now: () => clock.now });
  // The owner is known, as in a Quillipi that is set up: their notebooks are theirs (since 0.9.0).
  shelf.keepSettings({ GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' });
  return { library: shelf, clock };
}

const chatgpt = { person: OWNER, client: 'https://chatgpt.com/oauth/client.json', app: 'ChatGPT' };

describe('connections in the library', () => {
  it('makes one for an app on its first call, finds it again by its client, and marks it used at most once a minute', () => {
    const { library: shelf, clock } = library();
    const first = shelf.actorFor(chatgpt);
    expect(first).toEqual({ kind: 'agent', agent: 'ChatGPT', connection: expect.stringMatching(/^[a-z2-9]{8}$/), person: { id: OWNER, login: 'OctoCat', name: 'The Octocat', email: '583231+OctoCat@users.noreply.github.com' } });
    expect(shelf.actorFor(chatgpt)).toEqual(first);
    const made = clock.now;
    clock.now += 30_000;
    shelf.actorFor(chatgpt);
    expect(shelf.connection(OWNER, first.connection)).toMatchObject({ made, used: made });
    clock.now += 31_000;
    shelf.actorFor(chatgpt);
    expect(shelf.connection(OWNER, first.connection)?.used).toBe(clock.now);
  });

  it('gives a second connection of the same name " (2)", ignoring case, and only among one person’s', () => {
    const { library: shelf } = library();
    // Another person, let in by being in an organization here (since 0.9.1).
    const org = shelf.makeOrg(OWNER, { name: 'Acme', slug: 'acme' });
    shelf.join('9001', shelf.inviteLink(OWNER, org.id).id, 1);
    const names = [
      shelf.actorFor({ person: OWNER, client: 'cursor-1', app: 'Cursor' }),
      shelf.actorFor({ person: OWNER, client: 'cursor-2', app: 'cursor' }),
      shelf.actorFor({ person: OWNER, client: 'cursor-3', app: 'Cursor' }),
      shelf.actorFor({ person: '9001', client: 'cursor-4', app: 'Cursor' }),
    ].map((actor) => actor.agent);
    expect(names).toEqual(['Cursor', 'cursor (2)', 'Cursor (3)', 'Cursor']);
  });

  it('keeps a connection through a new sign-in, and says where the app signs in from', () => {
    const { library: shelf } = library();
    const first = shelf.signedIn(chatgpt, 'web', [chatgpt.client]);
    expect(shelf.signedIn(chatgpt, 'web', [chatgpt.client])).toMatchObject({ id: first.id, label: 'ChatGPT', via: 'web' });
    expect(shelf.aiConnected()).toBe(true);
    expect(shelf.firstAi()).toBe('ChatGPT');
  });

  it('lets an app that registers anew take over its earlier connection of the same name, once that one can no longer sign in', () => {
    const { library: shelf } = library();
    const cursor = (client: string) => ({ person: OWNER, client, app: 'Cursor' });
    const first = shelf.signedIn(cursor('cursor-1'), 'computer', ['cursor-1']);
    // While the first can still sign in, a second registration is a second connection.
    const second = shelf.signedIn(cursor('cursor-2'), 'computer', ['cursor-1', 'cursor-2']);
    expect(second).toMatchObject({ label: 'Cursor (2)' });
    expect(second.id).not.toBe(first.id);
    // Once the first can't sign in, a new registration carries on as it, with its name.
    const third = shelf.signedIn(cursor('cursor-3'), 'computer', ['cursor-2', 'cursor-3']);
    expect(third).toMatchObject({ id: first.id, label: 'Cursor', client: 'cursor-3' });
    expect(shelf.actorFor(cursor('cursor-3'))).toMatchObject({ connection: first.id, agent: 'Cursor' });
  });

  it('never lets a published identity take over another connection', () => {
    const { library: shelf } = library();
    const registered = shelf.signedIn({ person: OWNER, client: 'chatgpt-registered', app: 'ChatGPT' }, 'web', ['chatgpt-registered']);
    const published = shelf.signedIn(chatgpt, 'web', [chatgpt.client]);
    expect(published.id).not.toBe(registered.id);
    expect(published.label).toBe('ChatGPT (2)');
  });

  it('lists them for the Agents page: signed in or not, renamed or not, and drops one signed out for 30 days', () => {
    const { library: shelf, clock } = library();
    shelf.signedIn(chatgpt, 'web', [chatgpt.client]);
    const codex = shelf.signedIn({ person: OWNER, client: 'https://chatgpt.com/oauth/codex/client.json', app: 'Codex' }, 'computer', []);
    shelf.renameConnection(OWNER, codex.id, 'Codex · laptop', ['The Octocat', 'OctoCat']);
    clock.now += 60_000;
    shelf.actorFor(chatgpt);
    // A grant from before 0.6.0, whose app hasn't called since, gets its connection now, under its grant's name.
    const grants = [
      { client: chatgpt.client, app: 'ChatGPT' },
      { client: 'https://claude.ai/oauth/claude-code-client-metadata', app: 'Claude via Claude Code' },
    ];
    expect(shelf.agents(OWNER, grants)).toEqual([
      { id: expect.any(String), app: 'ChatGPT', via: 'web', since: clock.now - 60_000, used: clock.now, signedIn: true, mode: 'edit' },
      { id: expect.any(String), app: 'Claude via Claude Code', since: clock.now, signedIn: true, mode: 'edit' },
      { id: codex.id, app: 'Codex · laptop', original: 'Codex', via: 'computer', since: clock.now - 60_000, signedIn: false, mode: 'edit' },
    ]);
    clock.now += SIGNED_OUT_SHOWN_MS;
    expect(shelf.agents(OWNER, grants).map((agent) => agent.app)).toEqual(['ChatGPT', 'Claude via Claude Code']);
    // Another person's are theirs alone.
    expect(shelf.agents('9001', [])).toEqual([]);
  });

  it('forgets a connection unused for 100 days, after its sign-ins have ended', () => {
    const { library: shelf, clock } = library();
    const old = shelf.actorFor({ person: OWNER, client: 'old', app: 'Old app' });
    clock.now += 101 * DAY;
    shelf.actorFor({ person: OWNER, client: 'new', app: 'New app' });
    expect(shelf.connection(OWNER, old.connection)).toBeUndefined();
  });

  it('renames one, but never to a person’s name, another AI’s, or nothing', () => {
    const { library: shelf } = library();
    const people = ['The Octocat', 'OctoCat', undefined];
    const { connection } = shelf.actorFor(chatgpt);
    shelf.actorFor({ person: OWNER, client: 'claude', app: 'Claude via claude.ai' });
    expect(shelf.renameConnection(OWNER, connection, '  ChatGPT\n at   work ', people)).toMatchObject({ label: 'ChatGPT at work' });
    expect(shelf.actorFor(chatgpt).agent).toBe('ChatGPT at work');
    expect(() => shelf.renameConnection(OWNER, connection, 'octocat', people)).toThrow('“octocat” is a person’s name.');
    expect(() => shelf.renameConnection(OWNER, connection, 'claude VIA claude.ai', people)).toThrow('Another AI is already called “Claude via claude.ai”.');
    expect(() => shelf.renameConnection(OWNER, connection, '  ', people)).toThrow('Give it a name.');
    expect(() => shelf.renameConnection(OWNER, connection, 'x'.repeat(61), people)).toThrow('at most 60 characters');
    expect(() => shelf.renameConnection('9001', connection, 'Mine', people)).toThrow('That AI isn’t connected any more.');
  });

  it('names the caller in the same call that finds the notebook', async () => {
    const { library: shelf } = library();
    await shelf.create({ title: 'Plan', by: 'The Octocat' });
    expect(shelf.route('plan', false, chatgpt)).toMatchObject({ id: 'plan', actor: { kind: 'agent', agent: 'ChatGPT' } });
    expect(shelf.route('plan')).not.toHaveProperty('actor');
  });
});

async function agentsOf(browser: Browser): Promise<{ id: string; app: string; signedIn: boolean }[]> {
  return ((await (await browser.open(new URL('/api/agents', ORIGIN))).json()) as { connections: { id: string; app: string; signedIn: boolean }[] }).connections;
}

const NOTEBOOK = 'inklog-notebook-test';

describe('two AI apps in one notebook', () => {
  it('are each credited by name, and each commits only its own work', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const gpt = await connect(c, new TestApp('ChatGPT', CHATGPT));
    const claude = await connect(c, new TestApp('Claude', CLAUDE_AI));
    const about = text(await gpt.callTool({ name: 'read', arguments: { notebook: NOTEBOOK, path: ['about'] } }));
    const { id: heading } = block(about, 'About');
    const insert = (words: string) => ({ notebook: NOTEBOOK, path: 'about', ops: [{ op: 'insert', after: heading, text: words }] });
    await gpt.callTool({ name: 'patch', arguments: insert('ChatGPT was here.') });
    await claude.callTool({ name: 'patch', arguments: insert('Claude was here.') });
    // Home's tables are told which AIs changed the section, by name.
    const { pendingSections } = await c.notebooks.room(NOTEBOOK).host.summary();
    // Since 0.11.0 with the person each works for, so Home names someone else's AI with theirs.
    const of = { id: OWNER, name: 'The Octocat' };
    expect(pendingSections).toEqual([
      { id: 'about', title: 'About', folder: '', count: 2, agent: true, agents: ['Claude via claude.ai', 'ChatGPT'], person: false, ais: [{ name: 'Claude via claude.ai', of }, { name: 'ChatGPT', of }] },
    ]);

    expect(text(await claude.callTool({ name: 'commit', arguments: { notebook: NOTEBOOK, message: 'Claude was here' } }))).toBe('✓ committed #2: Claude was here');
    // ChatGPT read the section before Claude's line came, so it is told, once, by Claude's name.
    expect(text(await gpt.callTool({ name: 'commit', arguments: { notebook: NOTEBOOK, message: 'ChatGPT was here' } }))).toMatch(
      /^✓ committed #3: ChatGPT was here\n\nsince you read: about \^[a-z2-9]{8} new by Claude via claude\.ai$/,
    );
    const history = text(await gpt.callTool({ name: 'history', arguments: { notebook: NOTEBOOK } }));
    expect(history).toMatch(/^#3 · .* · The Octocat \(ChatGPT\): ChatGPT was here$/m);
    expect(history).toMatch(/^#2 · .* · The Octocat \(Claude via claude\.ai\): Claude was here$/m);
    const engine = await c.notebooks.room(NOTEBOOK).host.open();
    expect((await engine.snapshot(engine.commitList()[1]!.oid)).get('about')!.map((one) => one.text)).not.toContain('ChatGPT was here.');

    // The rooms were called as each app's connection, which the library made at sign-in.
    const connections = new Set(c.notebooks.actors.map((actor) => `${actor.agent} ${actor.connection}`));
    expect([...connections].map((entry) => entry.split(' ').slice(0, -1).join(' ')).sort()).toEqual(['ChatGPT', 'Claude via claude.ai']);
    expect(c.notebooks.actors.every((actor) => /^[a-z2-9]{8}$/.test(actor.connection))).toBe(true);
  });

  it('gives an app whose sign-in found no connection one on its first call, as one that signed in before 0.6.0', async () => {
    const c = await cloud({}, { rooms: 'real' });
    // As before 0.6.0, when a sign-in noted nothing in the library.
    vi.spyOn(c.notebooks.library, 'signedIn').mockImplementation((caller) => ({ id: 'none', ...caller, label: caller.app, made: 0, mode: 'edit' }));
    // Its first request makes one, as the door asks what it may do (0.7.4); before, its first call did.
    const gpt = await connect(c, new TestApp('ChatGPT', CHATGPT));
    await gpt.callTool({ name: 'map', arguments: {} });
    expect(c.notebooks.library.agents(OWNER, [])).toEqual([expect.objectContaining({ app: 'ChatGPT', used: expect.any(Number) })]);
  });

  it('stops a sign-in the library can’t note, so what the owner chose on the consent page is never lost (0.7.4)', async () => {
    const c = await cloud({}, { rooms: 'real' });
    vi.spyOn(c.notebooks.library, 'signedIn').mockImplementation(() => {
      throw new Error('The library is busy.');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { browser, html } = await startConnecting(c, new TestApp('ChatGPT', CHATGPT));
    const { back } = await continueToGitHub(c, browser, html, 'read');
    expect(back.status).toBe(503);
    expect(await back.text()).toContain('Its library didn’t answer, so the app wasn’t signed in. Connect again from the app in a minute.');
    expect(c.notebooks.library.agents(OWNER, [])).toEqual([]);
    expect(new URL(back.headers.get('location') ?? 'https://nowhere.example/').searchParams.get('code')).toBeNull();
  });

  it('credits an app that names itself after the owner by its site, or as an app', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const app = await connect(c, new TestApp('The Octocat', CHATGPT));
    await app.callTool({ name: 'map', arguments: {} });
    expect(c.notebooks.actors.at(-1)).toMatchObject({ agent: 'An app' });
  });
});

describe('the Agents page', () => {
  it('renames an AI, whose next commit carries its new name, and refuses a person’s name', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const gpt = await connect(c, new TestApp('ChatGPT', CHATGPT));
    await connect(c, new TestApp('Claude', CLAUDE_AI));
    const browser = await owner(c);
    const id = (await agentsOf(browser)).find((agent) => agent.app === 'ChatGPT')!.id;

    expect((await post(browser, '/api/agents/rename', { id, name: 'ChatGPT at work' })).status).toBe(200);
    expect((await agentsOf(browser)).map((agent) => agent.app).sort()).toEqual(['ChatGPT at work', 'Claude via claude.ai']);
    const about = text(await gpt.callTool({ name: 'read', arguments: { path: ['about'] } }));
    await gpt.callTool({ name: 'patch', arguments: { path: 'about', ops: [{ op: 'insert', after: block(about, 'About').id, text: 'Renamed.' }], commit: 'After the rename' } });
    expect(text(await gpt.callTool({ name: 'history', arguments: { limit: 1 } }))).toMatch(/\(ChatGPT at work\): After the rename$/);

    const refused = await post(browser, '/api/agents/rename', { id, name: 'OctoCat' });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toContain('is a person’s name');
    expect((await post(browser, '/api/agents/rename', { id, name: 'Claude via claude.ai' })).status).toBe(400);
    // Only from Quillipi's own pages.
    const elsewhere = await browser.open(new URL('/api/agents/rename', ORIGIN), { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: JSON.stringify({ id, name: 'Mine now' }) });
    expect(elsewhere.status).toBe(403);
  });

  it('disconnects an AI, whose uncommitted work stays, credited to it', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const gpt = await connect(c, new TestApp('ChatGPT', CHATGPT));
    const about = text(await gpt.callTool({ name: 'read', arguments: { path: ['about'] } }));
    await gpt.callTool({ name: 'patch', arguments: { path: 'about', ops: [{ op: 'insert', after: block(about, 'About').id, text: 'Not committed yet.' }] } });
    const browser = await owner(c);
    const [chat] = await agentsOf(browser);
    expect((await post(browser, '/api/agents/disconnect', { id: chat!.id })).status).toBe(200);

    await expect(gpt.callTool({ name: 'map', arguments: {} })).rejects.toThrow();
    expect(await agentsOf(browser)).toEqual([expect.objectContaining({ app: 'ChatGPT', signedIn: false })]);
    const engine = await c.notebooks.room(NOTEBOOK).host.open();
    expect(engine.pending().map((change) => change.makers)).toEqual([[{ kind: 'agent', name: 'ChatGPT', of: { id: OWNER, name: 'The Octocat' } }]]);
  });

  it('keeps an app that registers anew at each sign-in as one connection, once its earlier one is disconnected', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const cursor = () => new TestApp('Cursor', 'http://localhost:8787/callback');
    await connect(c, cursor());
    const browser = await owner(c);
    await connect(c, cursor());
    const before = await agentsOf(browser);
    expect(before.map((agent) => agent.app).sort()).toEqual(['Cursor', 'Cursor (2)']);
    for (const agent of before) await post(browser, '/api/agents/disconnect', { id: agent.id });
    await connect(c, cursor());
    // The new registration carries on as one of them, the one used last, under its name: no third.
    const after = await agentsOf(browser);
    expect(after.map((agent) => agent.id).sort()).toEqual(before.map((agent) => agent.id).sort());
    expect(after.filter((agent) => agent.signedIn)).toHaveLength(1);
  });
});

describe('two chats of one app (M2, visits)', () => {
  it('are told apart through the door by the visit map hands out: each keeps its own commits, and hears of the other’s changes', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const claude = await connect(c, new TestApp('Claude', CLAUDE_AI));
    const visitIn = (map: string) => /^you: Claude via claude\.ai for The Octocat · visit (v[0-9a-z]{4}) · read and write \(pass visit/m.exec(map)![1]!;
    const one = visitIn(text(await claude.callTool({ name: 'map', arguments: { notebook: NOTEBOOK, read: ['about'] } })));
    const two = visitIn(text(await claude.callTool({ name: 'map', arguments: { notebook: NOTEBOOK } })));
    expect(one).not.toBe(two);

    const about = text(await claude.callTool({ name: 'read', arguments: { notebook: NOTEBOOK, path: ['about'], visit: two } }));
    const insert = (words: string, visit: string) => ({ notebook: NOTEBOOK, visit, path: 'about', ops: [{ op: 'insert', after: block(about, 'About').id, text: words }] });
    await claude.callTool({ name: 'patch', arguments: insert('The first chat was here.', one) });
    // The second chat read the section before the first chat's line came, so its next reply says so.
    expect(text(await claude.callTool({ name: 'patch', arguments: insert('The second chat was here.', two) }))).toMatch(
      new RegExp(`\\n\\nsince you read: about \\^[a-z2-9]{8} new by your other chat ${one}$`),
    );
    // The first chat read it with its first map, under the visit that map handed out, so it hears of the second's line too.
    expect(text(await claude.callTool({ name: 'commit', arguments: { notebook: NOTEBOOK, visit: one, message: 'The first chat' } }))).toMatch(
      new RegExp(`^✓ committed #2: The first chat\\n\\nsince you read: about \\^[a-z2-9]{8} new by your other chat ${two}$`),
    );
    expect(text(await claude.callTool({ name: 'commit', arguments: { notebook: NOTEBOOK, visit: two, message: 'The second chat' } }))).toMatch(/^✓ committed #3: The second chat/);
  });

  it('carry a chat’s visit into a notebook it makes', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const claude = await connect(c, new TestApp('Claude', CLAUDE_AI));
    const made = text(await claude.callTool({ name: 'create_notebook', arguments: { title: 'Gym rollup', visit: 'v7k2a' } }));
    expect(made).toMatch(/\nyou: Claude via claude\.ai for The Octocat · visit v7k2a · read and write\n/);
    // Without one, the new notebook's map hands one out.
    expect(text(await claude.callTool({ name: 'create_notebook', arguments: { title: 'Gym plan' } }))).toMatch(/\nyou: Claude via claude\.ai for The Octocat · visit v[0-9a-z]{4} · read and write \(pass visit/);
  });
});
