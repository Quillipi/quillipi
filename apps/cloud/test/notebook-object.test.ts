/**
 * A notebook's room as Cloudflare runs it (notebook-object.ts), in Node on its own SQLite
 * database: its settings are the Worker's own and, for what those don't hold, the library's.
 */
import { describe, expect, it } from 'vitest';
import { DurableStore } from '../src/durable-store.js';
import { withPerson } from '../src/editor-door.js';
import type { Env } from '../src/env.js';
import { NotebookObject } from '../src/notebook-object.js';
import type { Settings } from '../src/settings.js';
import { FakeGitHub } from './fake-github.js';
import { nodeSql } from './node-sql.js';

const OWNER = { OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const AGENT = 'Claude via claude.ai';

/**
 * A room whose Worker holds `worker` and whose library keeps `stored`, which a test may change, with
 * the live connections in `sockets` open.
 */
function room(worker: Settings, stored: Settings = {}, sockets: LiveConnection[] = []) {
  const sql = nodeSql();
  let alarm: number | null = null;
  const kv = new Map<string, unknown>();
  const ctx = {
    storage: {
      sql: { exec: (query: string, ...bindings: never[]) => sql.exec(query, ...bindings) },
      transactionSync: <T>(body: () => T) => sql.transaction(body),
      getAlarm: async () => alarm,
      setAlarm: async (time: number) => void (alarm = time),
      kv: { get: (key: string) => kv.get(key), put: (key: string, value: unknown) => void kv.set(key, value), delete: (key: string) => kv.delete(key) },
    },
    acceptWebSocket: () => {},
    getWebSockets: (tag?: string) => (tag ? sockets.filter((socket) => socket.tags.includes(tag)) : sockets),
    getTags: (socket: LiveConnection) => socket.tags,
  };
  const asked = { count: 0 };
  const here: unknown[] = [];
  const library = {
    settings: async () => {
      asked.count++;
      return { ...stored };
    },
    update: async () => {},
    here: async (_room: string, said: unknown) => void here.push(said),
  };
  const env = { COMMIT: 'abc1234', ...worker, LIBRARY: { idFromName: (name: string) => name, get: () => library } } as unknown as Env;
  return { object: new NotebookObject(ctx as never, env), sql, asked, here };
}

/** A hibernating WebSocket as a room sees it: its tags, what it keeps through a nap, and what it was sent. */
class LiveConnection {
  sent: Record<string, unknown>[] = [];
  closed?: { code: number; reason: string };
  constructor(
    readonly tags: string[],
    private attachment: unknown,
  ) {}
  deserializeAttachment(): unknown {
    return this.attachment;
  }
  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }
  send(text: string): void {
    this.sent.push(JSON.parse(text));
  }
  close(code: number, reason: string): void {
    // As Cloudflare does: these codes only describe a close, and can't be sent.
    if ([1005, 1006, 1015].includes(code)) throw new TypeError(`Invalid WebSocket close code: ${code}.`);
    this.closed = { code, reason };
  }
}

/** Who made each commit in a room's database, newest first. */
async function authors(sql: ReturnType<typeof nodeSql>): Promise<string[]> {
  return (await new DurableStore(sql, { name: 'nobody', email: 'nobody@example.com' }).log()).map((commit) => commit.author);
}

describe("a notebook's room", () => {
  it('makes its commits as the owner the library keeps, when the Worker has none, and asks once while awake', async () => {
    const { object, sql, asked } = room({}, OWNER);
    expect(await object.runTool('gym', AGENT, 'map', {})).toContain('gym · 1 sections');
    const reply = await object.runTool('gym', AGENT, 'organize', { ops: [{ op: 'section', name: 'Plan' }], commit: 'Add a plan' });
    expect(reply).toContain('committed #2');
    expect(await authors(sql)).toEqual(['The Octocat', 'The Octocat']);
    expect(asked.count).toBe(1);
  });

  it("uses the Worker's own settings when it holds them all, without asking the library", async () => {
    const github = new FakeGitHub({ owner: 'octo-notebooks' });
    const worker: Settings = {
      ...OWNER,
      PUBLIC_URL: 'https://quillipi.example.workers.dev',
      GITHUB_OWNER: 'octo-notebooks',
      GITHUB_APP_ID: github.appId,
      GITHUB_APP_PRIVATE_KEY: github.privateKey,
      GITHUB_CLIENT_ID: github.clientId,
      GITHUB_CLIENT_SECRET: github.clientSecret,
      GITHUB_USER_ID: '583231',
      GITHUB_USER_LOGIN: 'OctoCat',
      SESSION_SECRET: 'a-session-secret-of-at-least-32-characters',
    };
    const { object, asked } = room(worker, { OWNER_NAME: 'someone else' });
    expect(await object.status('gym')).toEqual({ exists: false, mirror: 'octo-notebooks/gym: not imported yet; the first tool call imports it.' });
    expect(asked.count).toBe(0);
  });

  it('has a GitHub mirror only with the App, its key and the organization for notebooks, wherever each is kept', async () => {
    const github = new FakeGitHub({ owner: 'octo-notebooks' });
    const app = { ...OWNER, GITHUB_APP_ID: github.appId, GITHUB_APP_PRIVATE_KEY: github.privateKey };
    const without = room(app).object;
    expect(await without.status('gym')).toEqual({ exists: false });
    expect(await without.retryMirror('gym')).toBe('The GitHub mirror is not set up here: the GitHub App, its private key and the organization for notebooks are needed.');
    const kept = room(app, { GITHUB_OWNER: 'octo-notebooks' }).object;
    expect(await kept.status('gym')).toMatchObject({ mirror: 'octo-notebooks/gym: not imported yet; the first tool call imports it.' });
  });

  it('starts no notebook while Quillipi doesn’t know who owns it, and does once it knows', async () => {
    const stored: Settings = {};
    const { object, sql } = room({}, stored);
    await expect(object.runTool('gym', AGENT, 'map', {})).rejects.toThrow('Quillipi isn’t set up yet: who owns it (OWNER_NAME and OWNER_EMAIL) isn’t known.');
    expect(await authors(sql)).toEqual([]);
    Object.assign(stored, OWNER);
    expect(await object.runTool('gym', AGENT, 'map', {})).toContain('gym · 1 sections');
    expect(await authors(sql)).toEqual(['The Octocat']);
  });

  it('keeps one engine while awake, so an open editor’s versions stay good from call to call', async () => {
    const { object } = room({}, OWNER);
    await object.runTool('gym', AGENT, 'map', {});
    // As the Worker passes the call on, saying whose it is (since 0.8.0).
    const owner = { name: OWNER.OWNER_NAME, email: OWNER.OWNER_EMAIL };
    const version = async () => ((await (await object.fetch(withPerson(new Request('https://quillipi.example.workers.dev/api/n/gym/section?id=overview'), { person: owner, issued: Date.now() }, 'full'))).json()) as { version: string }).version;
    const [first, second] = [await version(), await version()];
    // A version is <run>.<n>, with a new run each time an engine opens (engine.ts).
    expect(first).toMatch(/\./);
    expect(second).toBe(first);
  });

  it('opens the notebook once when two calls arrive together, and holds only that notebook', async () => {
    const { object, sql, asked } = room({}, OWNER);
    const replies = await Promise.all([object.runTool('gym', AGENT, 'map', {}), object.runTool('gym', 'Claude via Claude Code', 'map', {})]);
    for (const reply of replies) expect(reply).toContain('gym · 1 sections');
    expect(await authors(sql)).toEqual(['The Octocat']);
    expect(asked.count).toBe(1);
    await expect(object.status('kimet')).rejects.toThrow('This object holds "gym", not "kimet".');
  });
});

describe("a notebook's room and its people (0.8.0)", () => {
  const SET_UP: Settings = { ...OWNER, GITHUB_USER_ID: '583231', GITHUB_USER_LOGIN: 'OctoCat' };
  const KARAN = { id: '583231', login: 'OctoCat', name: 'The Octocat', email: OWNER.OWNER_EMAIL };
  const call = (path: string, init: RequestInit = {}) => new Request(`https://quillipi.example.workers.dev/api/n/gym/${path}`, init);

  it('answers only calls the Worker says are a person’s, and acts as them', async () => {
    const { object, sql } = room(SET_UP);
    expect(await object.runTool('gym', AGENT, 'map', {})).toContain('gym · 1 sections');
    const nobody = await object.fetch(call('repo'));
    expect(nobody.status).toBe(403);
    expect(await nobody.json()).toEqual({ error: 'Quillipi didn’t say who this is. Sign in again.' });

    const made = await object.fetch(withPerson(call('sections', { method: 'POST', body: JSON.stringify({ title: 'Plan' }), headers: { 'content-type': 'application/json' } }), { person: KARAN, issued: Date.now() }, 'full'));
    expect(await made.json()).toEqual({ id: 'plan' });
    const repo = (await (await object.fetch(withPerson(call('repo'), { person: KARAN, issued: Date.now() }, 'full'))).json()) as { person: unknown };
    expect(repo.person).toEqual(KARAN);
    // Its engine knows the owner by their GitHub number, which the room's settings give.
    const state = JSON.parse((await new DurableStore(sql, { name: 'nobody', email: 'nobody@example.com' }).read('.inklog/state.json'))!);
    expect(Object.values(state.makers.plan)).toEqual([['person:583231']]);
    expect(state.people['person:583231']).toEqual(KARAN);
  });

  it('keeps each live connection’s person, tells each their own notebook, and closes one that is nobody’s', async () => {
    const PRIYA = { id: '9001', login: 'priya', name: 'Priya', email: 'priya@example.com' };
    const karan = new LiveConnection(['gym', 'person:583231'], { person: KARAN, level: 'full' });
    const priya = new LiveConnection(['gym', 'person:9001'], { person: PRIYA, level: 'edit' });
    const nobodys = new LiveConnection(['gym'], null);
    const { object } = room(SET_UP, {}, [karan, priya, nobodys]);
    type Section = { version: string; blocks: { id: string; type: string; text: string }[] };
    const overview = async () => (await (await object.fetch(withPerson(call('section?id=overview'), { person: KARAN, issued: Date.now() }, 'full'))).json()) as Section;
    await object.runTool('gym', AGENT, 'patch', { path: 'overview', ops: [{ op: 'insert', after: (await overview()).blocks[0]!.id, text: 'From the AI.' }] });
    // Each editor hears of the change, and gets the notebook as its own person sees it.
    for (const [socket, person] of [[karan, KARAN], [priya, PRIYA]] as const) {
      expect(socket.sent.some((message) => message.type === 'section')).toBe(true);
      const infos = socket.sent.filter((message) => message.type === 'repo').map((message) => (message.info as { person: unknown }).person);
      expect(infos.length).toBeGreaterThan(0);
      for (const seen of infos) expect(seen).toEqual(person);
    }
    expect(nobodys.sent).toEqual([]);

    // A save on a connection is that connection's person's.
    const section = await overview();
    const blocks = section.blocks.map((block) => (block.text === 'From the AI.' ? { ...block, text: 'From the AI, and Priya.' } : block));
    await object.webSocketMessage(priya as never, JSON.stringify({ type: 'save', request: 1, section: 'overview', base: section.version, blocks }));
    expect(priya.sent.find((message) => message.type === 'saved')).toMatchObject({ request: 1, section: 'overview' });
    const repo = (await (await object.fetch(withPerson(call('repo'), { person: KARAN, issued: Date.now() }, 'full'))).json()) as { pending: { section: string; makers: unknown[]; included: boolean }[] };
    const edited = repo.pending.find((change) => change.section === 'overview' && change.makers.length === 2)!;
    expect(edited.makers).toEqual([
      expect.objectContaining({ kind: 'agent', name: AGENT }),
      { kind: 'person', name: 'Priya', id: '9001' },
    ]);
    // Priya's words aren't Karan's to commit unless he ticks them.
    expect(edited.included).toBe(false);

    await object.webSocketMessage(nobodys as never, JSON.stringify({ type: 'typing', section: 'overview', blocks: [] }));
    expect(nobodys.closed).toEqual({ code: 1008, reason: 'Open the notebook again.' });
  });

  it('closes its side as the other side closed, and sends nothing to a connection that dropped (0.10.0)', async () => {
    const [clean, unsaid, dropped] = [1001, 1005, 1006].map(() => new LiveConnection(['gym', 'person:583231'], { person: KARAN }));
    const { object } = room(SET_UP, {}, [clean!, unsaid!, dropped!]);
    await object.webSocketClose(clean as never, 1001);
    await object.webSocketClose(unsaid as never, 1005);
    // Before 0.10.0 this threw, and the error was logged for every phone that lost its network.
    await expect(object.webSocketClose(dropped as never, 1006)).resolves.toBeUndefined();
    expect([clean!.closed, unsaid!.closed, dropped!.closed]).toEqual([{ code: 1001, reason: 'Closed' }, { code: 1000, reason: 'Closed' }, undefined]);
  });
});

describe("a notebook's room and who is where (0.12.0)", () => {
  const SET_UP: Settings = { ...OWNER, GITHUB_USER_ID: '583231', GITHUB_USER_LOGIN: 'OctoCat' };
  const KARAN = { id: '583231', login: 'OctoCat', name: 'The Octocat', email: OWNER.OWNER_EMAIL };
  const PRIYA = { id: '9001', login: 'priya', name: 'Priya', email: 'priya@example.com' };
  const page = (person: typeof KARAN, id: string, level = 'edit') => ({ person, level, conn: `c${id}`, id, since: Date.now() });

  it('passes on where pages are and their cursors without opening the notebook', async () => {
    const karan = new LiveConnection(['gym', 'person:583231'], page(KARAN, 'pkaran'));
    const priya = new LiveConnection(['gym', 'person:9001'], page(PRIYA, 'ppriya'));
    const { object, asked, here } = room(SET_UP, {}, [karan, priya]);
    await object.webSocketMessage(karan as never, JSON.stringify({ type: 'here', section: 'plan', active: true }));
    await object.webSocketMessage(priya as never, JSON.stringify({ type: 'here', section: 'plan', active: true }));
    await object.webSocketMessage(karan as never, JSON.stringify({ type: 'caret', section: 'plan', caret: { anchor: { block: 'b1', offset: 3 }, head: { block: 'b1', offset: 3 } } }));
    expect(priya.sent.filter((message) => message.type === 'caret')).toEqual([{ type: 'caret', from: 'pkaran', section: 'plan', caret: { anchor: { block: 'b1', offset: 3 }, head: { block: 'b1', offset: 3 } } }]);
    const presence = karan.sent.filter((message) => message.type === 'presence').at(-1) as { here: { id: string; section?: string }[] };
    expect(presence.here.map((entry) => [entry.id, entry.section])).toEqual([['pkaran', 'plan'], ['ppriya', 'plan']]);
    // Neither the room's settings nor its notebook were needed; the library heard who has it open.
    expect(asked.count).toBe(0);
    expect(here.at(-1)).toMatchObject({ people: [{ name: 'The Octocat' }, { name: 'Priya' }] });
  });

  it('passes the typing signal to the others and to the engine, which keeps AIs off the block', async () => {
    const karan = new LiveConnection(['gym', 'person:583231'], page(KARAN, 'pkaran'));
    const priya = new LiveConnection(['gym', 'person:9001'], page(PRIYA, 'ppriya'));
    const { object } = room(SET_UP, {}, [karan, priya]);
    await object.runTool('gym', AGENT, 'map', {});
    const section = (await (await object.fetch(withPerson(new Request('https://quillipi.example.workers.dev/api/n/gym/section?id=overview'), { person: KARAN, issued: Date.now() }, 'full'))).json()) as { blocks: { id: string }[] };
    const block = section.blocks.at(-1)!.id;
    for (const socket of [karan, priya]) await object.webSocketMessage(socket as never, JSON.stringify({ type: 'here', section: 'overview', active: true }));
    await object.webSocketMessage(karan as never, JSON.stringify({ type: 'typing', section: 'overview', blocks: [block] }));
    expect(priya.sent.filter((message) => message.type === 'typing')).toEqual([{ type: 'typing', from: 'pkaran', section: 'overview', blocks: [block] }]);
    const read = await object.runTool('gym', AGENT, 'read', { path: ['overview'] });
    const hash = read.split('\n').find((line) => line.startsWith(`^${block} `))!.split(' ')[2]!.slice(1);
    expect(await object.runTool('gym', AGENT, 'patch', { path: 'overview', ops: [{ op: 'replace', id: block, base: hash, text: 'Changed by the AI.' }] })).toContain('is typing in it now');
  });

  it('keeps a page’s place when its person’s level changes, and tells everyone', async () => {
    const karan = new LiveConnection(['gym', 'person:583231'], page(KARAN, 'pkaran'));
    const priya = new LiveConnection(['gym', 'person:9001'], page(PRIYA, 'ppriya'));
    const { object } = room(SET_UP, {}, [karan, priya]);
    await object.webSocketMessage(priya as never, JSON.stringify({ type: 'here', section: 'plan', active: true }));
    await object.accessFor('9001', 'view', 'Lowered');
    expect(priya.deserializeAttachment()).toMatchObject({ id: 'ppriya', section: 'plan', level: 'view' });
    const presence = karan.sent.filter((message) => message.type === 'presence').at(-1) as { here: { id: string; viewer?: true }[] };
    expect(presence.here).toEqual([expect.objectContaining({ id: 'ppriya', viewer: true })]);
  });
});
