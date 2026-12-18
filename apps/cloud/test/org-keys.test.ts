/**
 * Organization keys (0.11.2, Design: Teams, T4b): an organization's Owners and Admins make keys of its
 * own, for bots such as n8n or CI. Such a key works for the organization, not a person: it reaches
 * only its notebooks, all of them or those chosen, as Can edit would, under its own mode, the
 * organization's rule for AIs and each notebook's own rule, but never the rules for people's keys or
 * apps; it works on when whoever made it leaves; it stops while the organization is deleted and goes
 * when it is erased; its work goes as "n8n (Acme)" and its commits as Acme's; it makes no notebooks;
 * and every change to it is in the audit log. Tested on the library, and through the door and the
 * app's calls.
 */
import { type OrgAis, type OrgKey, isoDay } from '@inklog/core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callTool } from '../src/door.js';
import { fingerprint } from '../src/keys.js';
import { Library, keyOrg } from '../src/library.js';
import { type Browser, type Cloud, MCP, ORIGIN, block, cloud, owner, post, text } from './apps.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const PRIYA = { id: '9001', login: 'priya', name: 'Priya Shah' };
const SANA = { id: '9003', login: 'sana', name: 'Sana Iyer' };
const PEOPLE = ['The Octocat', 'OctoCat', 'Priya Shah', 'priya', 'Sana Iyer', 'sana'];
const acme = { name: 'Acme', slug: 'acme' };
const DAY = 24 * 60 * 60_000;
const NOW = Date.UTC(2026, 11, 19, 6);
/** Fingerprints as the Worker makes them: a key's SHA-256, in hex. */
const SECRET = 'c'.repeat(64);
const OTHER = 'd'.repeat(64);
const KEY_SHAPE = /^qpk_[A-Za-z0-9_-]{43}$/;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Acme with Priya a Member and Sana an Admin, and its Roadmap, Pricing and Board (closed to Members); Priya's own Diary. */
async function acmeWithKeys() {
  const clock = { now: NOW };
  const rooms = { create: async () => 'made' as const, adopt: async () => '', close: async () => undefined, access: async () => undefined, closeAll: async () => undefined, erase: async () => ({ erased: true as const, onGitHub: true }) };
  const library = new Library(nodeSql(), { rooms, now: () => clock.now });
  library.keepSettings(SETTINGS);
  const org = library.makeOrg(OWNER, acme);
  for (const person of [PRIYA, SANA]) {
    library.keepPerson(person);
    const link = library.inviteLink(OWNER, org.id);
    library.join(person.id, link.id, link.version);
  }
  await library.setRole(OWNER, org.id, SANA.id, 'admin');
  const space = { kind: 'org' as const, id: org.id };
  const made = (title: string) => {
    clock.now += 1000;
    return library.create({ title, by: 'The Octocat', person: OWNER, space });
  };
  const roadmap = await made('Roadmap');
  const pricing = await made('Pricing');
  const board = await made('Board');
  await library.setMembers(OWNER, board.id, 'none');
  const diary = await library.create({ title: 'Diary', by: 'Priya Shah', person: PRIYA.id });
  return { library, clock, org, roadmap, pricing, board, diary };
}

describe('an organization’s own keys in the library', () => {
  it('are made by its Owners and Admins from a fingerprint, named by Rename’s rules among its keys, and listed with who made each', async () => {
    const { library, org, roadmap, diary } = await acmeWithKeys();
    expect(() => library.makeOrgKey(PRIYA.id, org.id, { name: 'n8n', mode: 'edit', notebooks: null }, SECRET, PEOPLE)).toThrow('Only Owners and Admins of Acme can change that.');
    const key = library.makeOrgKey(SANA.id, org.id, { name: '  n8n ', mode: 'edit', notebooks: [roadmap.id] }, SECRET, PEOPLE);
    expect(key).toEqual({ id: expect.stringMatching(/^[a-z2-9]{8}$/), name: 'n8n', mode: 'edit', notebooks: [roadmap.id], made: NOW + 3000, by: { id: SANA.id, name: 'Sana Iyer', login: 'sana' } });
    expect(library.orgKeys(OWNER, org.id)).toEqual([key]);
    expect(() => library.orgKeys(PRIYA.id, org.id)).toThrow('Only Owners and Admins of Acme can change that.');
    // It is nobody's own: no person's Agents page lists it, and it belongs to Acme.
    expect([library.keys(SANA.id), library.keys(OWNER)]).toEqual([[], []]);
    expect(library.keyCaller(SECRET)).toEqual({ person: `org:${org.id}`, client: `key:${key.id}`, app: 'n8n' });
    expect(keyOrg(`org:${org.id}`)).toBe(org.id);
    expect(keyOrg(PRIYA.id)).toBeUndefined();
    // Named once among Acme's keys, never as a person; its notebooks are Acme's, at least one.
    const make = (name: string, notebooks: string[] | null = null) => library.makeOrgKey(OWNER, org.id, { name, mode: 'edit', notebooks }, OTHER, PEOPLE);
    expect(() => make('N8N')).toThrow('Another AI is already called “n8n”.');
    expect(() => make('Priya Shah')).toThrow('“Priya Shah” is a person’s name.');
    expect(() => make('ci', [diary.id])).toThrow(`No notebook "${diary.id}".`);
    expect(() => make('ci', [])).toThrow('Choose at least one notebook, or every notebook.');
    expect(() => library.makeOrgKey(OWNER, org.id, { name: 'ci', mode: 'sideways' as never, notebooks: null }, OTHER, PEOPLE)).toThrow('Choose Read and write, Commits wait for review, or Read only.');
    expect(() => library.makeOrgKey(OWNER, org.id, { name: 'ci', mode: 'edit', notebooks: null }, 'qpk_not-a-fingerprint', PEOPLE)).toThrow('kept as its SHA-256');
    // A person's own key may have the same name: it is another AI, "n8n (Priya Shah)".
    expect(library.makeKey(PRIYA.id, 'n8n', 'edit', OTHER, PEOPLE)).toMatchObject({ name: 'n8n' });
    // The audit log says who made it, what it may do and where.
    expect(library.auditLog(OWNER, org.id)[0]).toMatchObject({ what: 'org key made', name: 'n8n', now: 'edit', notebooks: ['Roadmap'], who: { kind: 'person', id: SANA.id, name: 'Sana Iyer' } });
  });

  it('are at most 20, and listed among the AIs at work in it, with no person', async () => {
    const { library, org } = await acmeWithKeys();
    for (let n = 0; n < 20; n++) library.makeOrgKey(OWNER, org.id, { name: `bot ${n}`, mode: 'edit', notebooks: null }, n.toString(16).padStart(64, '0'), PEOPLE);
    expect(() => library.makeOrgKey(OWNER, org.id, { name: 'one more', mode: 'edit', notebooks: null }, SECRET, PEOPLE)).toThrow('Acme can have at most 20 keys. Delete one it no longer uses, then make this one.');
    const { ais, keys } = library.orgAis(SANA.id, org.id) as OrgAis;
    expect(keys).toHaveLength(20);
    expect(ais.filter((ai) => ai.own)).toHaveLength(20);
    expect(ais[0]).toEqual({ id: expect.any(String), own: true, app: expect.stringMatching(/^bot /), key: true, mode: 'edit' });
  });

  it('work for the organization: all of its notebooks, those closed to Members too, as Can edit would, and nothing else', async () => {
    const { library, org, roadmap, pricing, board } = await acmeWithKeys();
    const key = library.makeOrgKey(OWNER, org.id, { name: 'n8n', mode: 'edit', notebooks: null }, SECRET, PEOPLE);
    const bot = library.keyCaller(SECRET)!;
    expect(library.access(bot)).toEqual({ actor: { kind: 'agent', agent: 'n8n', connection: key.id, org: { id: org.id, name: 'Acme', email: `${org.id}+acme@quillipi.invalid` } }, mode: 'edit', app: 'n8n', key: true, org: org.id });
    const ai = { app: 'n8n', key: true, org: org.id };
    expect(library.directory(undefined, bot.person, ai).notebooks.map((notebook) => notebook.name).sort()).toEqual(['acme/board', 'acme/pricing', 'acme/roadmap']);
    // A name alone is one of Acme's; the board closed to Members too.
    expect(library.route('roadmap', false, bot)).toMatchObject({ id: roadmap.id, name: 'acme/roadmap', mode: 'edit', org: 'Acme' });
    expect(library.route('acme/board', false, bot)).toMatchObject({ id: board.id, mode: 'edit' });
    expect(library.route(undefined, false, bot)).toMatchObject({ id: roadmap.id });
    // Nobody's own notebooks, as if they weren't there.
    expect(() => library.route('diary', false, bot)).toThrow('No notebook "diary".');
    expect(() => library.route('inklog', false, bot)).toThrow('No notebook "inklog".');
    // Acme's instructions, and no person's.
    library.setOrgInstructions(OWNER, org.id, 'Write in British English.');
    library.setInstructions('The owner’s own way.', OWNER);
    expect(library.route('acme/pricing', false, bot).shared).toEqual({ address: 'acme/pricing', org: { name: 'Acme', text: 'Write in British English.' } });
    expect(pricing.id).toBe('acme-pricing');
  });

  it('do what the organization’s rule for AIs and each notebook’s own allow, never kept out by the rules for people’s keys or apps', async () => {
    const { library, org, roadmap, pricing } = await acmeWithKeys();
    const key = library.makeOrgKey(OWNER, org.id, { name: 'n8n', mode: 'edit', notebooks: null }, SECRET, PEOPLE);
    const bot = library.keyCaller(SECRET)!;
    library.setAiRules(OWNER, org.id, { mode: 'review', apps: ['ChatGPT'], keys: false });
    expect(library.route('acme/roadmap', false, bot)).toMatchObject({ mode: 'review', limits: ['org'], org: 'Acme' });
    library.setNotebookAi(OWNER, pricing.id, 'read');
    expect(library.route('acme/pricing', false, bot)).toMatchObject({ mode: 'read', limits: ['notebook'] });
    // Its own mode is its own reason.
    library.changeOrgKey(OWNER, org.id, key.id, { mode: 'read' }, PEOPLE);
    expect(library.route('acme/roadmap', false, bot)).toMatchObject({ mode: 'read' });
    expect(library.route('acme/roadmap', false, bot)).not.toHaveProperty('limits');
    // Only the notebooks chosen, and refusals say who chooses them.
    library.changeOrgKey(OWNER, org.id, key.id, { notebooks: [roadmap.id] }, PEOPLE);
    expect(() => library.route('acme/pricing', false, bot)).toThrow('n8n may use only these notebooks: acme/roadmap. Acme’s Owners and Admins choose which, in its Settings → AIs.');
    // A notebook moved out of Acme leaves its reach at once.
    await library.move(OWNER, roadmap.id, { kind: 'person', id: OWNER });
    expect(() => library.route(undefined, false, bot)).toThrow('n8n may use no notebook now. Acme’s Owners and Admins choose which, in its Settings → AIs.');
    expect(library.orgKeys(OWNER, org.id)[0]).toMatchObject({ notebooks: [] });
  });

  it('work on when whoever made them leaves, listed with who made each', async () => {
    const { library, org } = await acmeWithKeys();
    library.makeOrgKey(SANA.id, org.id, { name: 'n8n', mode: 'edit', notebooks: null }, SECRET, PEOPLE);
    await library.removePerson(OWNER, org.id, SANA.id);
    expect(library.access(library.keyCaller(SECRET)!).mode).toBe('edit');
    expect(library.orgKeys(OWNER, org.id)[0]!.by).toEqual({ id: SANA.id, name: 'Sana Iyer', login: 'sana' });
    // And their personal AIs don't: Sana isn't in this Quillipi any more.
    library.makeKey(SANA.id, 'sana-bot', 'edit', OTHER, PEOPLE);
    expect(() => library.access(library.keyCaller(OTHER)!)).toThrow('Sana Iyer isn’t in this Quillipi any more');
  });

  it('are renamed, changed and deleted by its Owners and Admins, each change in the audit log, and a deleted one is refused at once', async () => {
    const { library, org, roadmap, pricing } = await acmeWithKeys();
    const key = library.makeOrgKey(OWNER, org.id, { name: 'n8n', mode: 'edit', notebooks: null }, SECRET, PEOPLE);
    const bot = library.keyCaller(SECRET)!;
    expect(() => library.changeOrgKey(PRIYA.id, org.id, key.id, { mode: 'read' }, PEOPLE)).toThrow('Only Owners and Admins of Acme can change that.');
    expect(library.changeOrgKey(SANA.id, org.id, key.id, { name: 'release-bot', mode: 'review', notebooks: [roadmap.id, pricing.id] }, PEOPLE)).toMatchObject({
      name: 'release-bot',
      mode: 'review',
      notebooks: [pricing.id, roadmap.id],
    });
    // A refused part changes nothing at all.
    expect(() => library.changeOrgKey(SANA.id, org.id, key.id, { name: 'Sana Iyer', mode: 'read' }, PEOPLE)).toThrow('is a person’s name');
    expect(library.orgKeys(OWNER, org.id)[0]).toMatchObject({ name: 'release-bot', mode: 'review' });
    library.changeOrgKey(SANA.id, org.id, key.id, { notebooks: null }, PEOPLE);
    const changes = library.auditLog(OWNER, org.id).filter((entry) => entry.what.startsWith('org key'));
    expect(changes.map(({ what, name, was, now, notebooks, wasNotebooks }) => ({ what, name, was, now, notebooks, wasNotebooks }))).toEqual([
      { what: 'org key notebooks', name: 'release-bot', was: undefined, now: undefined, notebooks: undefined, wasNotebooks: ['Pricing', 'Roadmap'] },
      { what: 'org key notebooks', name: 'release-bot', was: undefined, now: undefined, notebooks: ['Pricing', 'Roadmap'], wasNotebooks: undefined },
      { what: 'org key mode', name: 'release-bot', was: 'edit', now: 'review', notebooks: undefined, wasNotebooks: undefined },
      { what: 'org key renamed', name: 'release-bot', was: 'n8n', now: 'release-bot', notebooks: undefined, wasNotebooks: undefined },
      { what: 'org key made', name: 'n8n', was: undefined, now: 'edit', notebooks: undefined, wasNotebooks: undefined },
    ]);
    expect(() => library.deleteOrgKey(PRIYA.id, org.id, key.id)).toThrow('Only Owners and Admins of Acme can change that.');
    library.deleteOrgKey(SANA.id, org.id, key.id);
    expect(library.keyCaller(SECRET)).toBeUndefined();
    expect(() => library.access(bot)).toThrow('This key of Acme was deleted. Its Owners and Admins make keys in its Settings → AIs.');
    expect(() => library.deleteOrgKey(SANA.id, org.id, key.id)).toThrow('That key is already deleted.');
    expect(() => library.changeOrgKey(SANA.id, org.id, key.id, { mode: 'edit' }, PEOPLE)).toThrow('That key was deleted.');
    expect(library.orgKeys(OWNER, org.id)).toEqual([]);
    expect(library.auditLog(OWNER, org.id)[0]).toMatchObject({ what: 'org key deleted', name: 'release-bot', who: { kind: 'person', id: SANA.id } });
    // Its name is free for a new key.
    expect(library.makeOrgKey(OWNER, org.id, { name: 'release-bot', mode: 'edit', notebooks: null }, OTHER, PEOPLE)).toMatchObject({ name: 'release-bot' });
  });

  it('stop while the organization is deleted, saying who deleted it and until when, work again when it is restored, and go when it is erased', async () => {
    const { library, clock, org } = await acmeWithKeys();
    library.makeOrgKey(OWNER, org.id, { name: 'n8n', mode: 'edit', notebooks: null }, SECRET, PEOPLE);
    const bot = library.keyCaller(SECRET)!;
    await library.deleteOrg(OWNER, org.id, 'Acme');
    expect(() => library.access(bot)).toThrow(
      `Acme was deleted by The Octocat on ${isoDay(clock.now)}, so its key n8n can’t use its notebooks. Its Owners can restore it from Recently deleted until ${isoDay(clock.now + 30 * DAY)} (UTC).`,
    );
    await library.restore(OWNER, `org:${org.id}`);
    expect(library.access(bot).mode).toBe('edit');
    await library.deleteOrg(OWNER, org.id, 'Acme');
    clock.now += 31 * DAY;
    await library.eraseDue();
    expect(library.keyCaller(SECRET)).toBeUndefined();
    expect(() => library.access(bot)).toThrow('n8n is a key of an organization that isn’t here any more.');
  });

  it('is told a notebook of its organization was deleted, and can’t restore it', async () => {
    const { library, org, pricing } = await acmeWithKeys();
    library.makeOrgKey(OWNER, org.id, { name: 'n8n', mode: 'edit', notebooks: null }, SECRET, PEOPLE);
    const bot = library.keyCaller(SECRET)!;
    await library.deleteNotebook(OWNER, pricing.id, 'Pricing');
    expect(() => library.route('acme/pricing', false, bot)).toThrow(`Pricing (acme/pricing) was deleted by The Octocat on ${isoDay(NOW)}. People with Full access to it can restore it`);
    expect(library.deletedFor(bot.person)).toEqual([]);
  });

  it('never make notebooks', async () => {
    const { library, org } = await acmeWithKeys();
    library.makeOrgKey(OWNER, org.id, { name: 'n8n', mode: 'edit', notebooks: null }, SECRET, PEOPLE);
    const bot = library.keyCaller(SECRET)!;
    await expect(library.create({ title: 'Plan', by: 'n8n', byAgent: true, person: bot.person, space: { kind: 'org', id: org.id }, ai: { app: 'n8n', key: true, org: org.id, name: 'n8n' } })).rejects.toThrow(
      'An organization’s key can’t make notebooks: a new notebook needs a person to set it up and share it.',
    );
  });
});

/** Makes one of Acme's keys from the app, as an Owner or Admin does in its Settings → AIs. */
async function makeOrgKey(browser: Browser, org: string, body: { name: string; mode: string; notebooks: string[] | null }): Promise<{ key: OrgKey; secret: string }> {
  const response = await post(browser, `/api/orgs/${org}/keys`, body);
  expect(response.status, await response.clone().text()).toBe(200);
  return (await response.json()) as { key: OrgKey; secret: string };
}

/** A bot with a key: an MCP client that sends it in a header. */
async function keyClient(c: Cloud, secret: string): Promise<Client> {
  const client = new Client({ name: 'n8n', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(MCP, { fetch: c.fetch, requestInit: { headers: { authorization: `Bearer ${secret}` } } }));
  return client;
}

describe('an organization’s own key at the door', () => {
  it('works for the organization: its notebooks alone, "n8n for Acme", its instructions with no person’s, and its commits as Acme’s', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', acme)).json();
    await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id });
    await post(karan, `/api/orgs/${org.id}/instructions`, { text: 'Write in British English.' });
    await post(karan, '/api/instructions', { text: 'The owner’s own way.' });
    const asked = vi.spyOn(c.notebooks.library, 'makeOrgKey');
    const { key, secret } = await makeOrgKey(karan, org.id, { name: 'n8n', mode: 'edit', notebooks: null });
    expect(secret).toMatch(KEY_SHAPE);
    expect(key).toEqual({ id: expect.stringMatching(/^[a-z2-9]{8}$/), name: 'n8n', mode: 'edit', made: expect.any(Number), by: { id: OWNER, name: 'The Octocat', login: 'OctoCat' } });
    // The library got the key's fingerprint only.
    expect(asked).toHaveBeenCalledWith(OWNER, org.id, { name: 'n8n', mode: 'edit', notebooks: null }, await fingerprint(secret), expect.any(Array));

    const n8n = await keyClient(c, secret);
    expect((await n8n.listTools()).tools.map((tool) => tool.name)).toEqual(['map', 'read', 'search', 'changes', 'patch', 'commit', 'compare', 'history', 'organize']);
    expect(n8n.getInstructions()).toContain('Notebooks here: acme/roadmap ("Roadmap"). Tools work in acme/roadmap unless you pass `notebook`.');
    expect(n8n.getInstructions()).toContain('You can’t make notebooks: you are Acme’s key, and a new notebook needs a person to set it up and share it. Only Acme’s Owners and Admins change what it may do, in its Settings → AIs.');
    const map = text(await n8n.callTool({ name: 'map', arguments: { notebook: 'roadmap', read: ['about'] } }));
    expect(map.startsWith('Instructions for acme/roadmap. Follow them in everything you do here.')).toBe(true);
    expect(map).toContain('From Acme, for every notebook in it (set by its Owners and Admins):\nWrite in British English.');
    expect(map).not.toContain('The owner’s own way.');
    const visit = /^you: n8n for Acme · visit (v[0-9a-z]{4}) · read and write \(pass visit/m.exec(map)?.[1];
    expect(visit, map).toBeDefined();
    // The owner's own notebooks aren't there for it.
    const elsewhere = await n8n.callTool({ name: 'map', arguments: { notebook: 'inklog-notebook-test' } });
    expect(text(elsewhere)).toContain('No notebook "inklog-notebook-test". The notebooks here are: acme/roadmap.');
    const ops = [{ op: 'insert', after: block(map, 'About').id, text: 'n8n was here.' }];
    expect(text(await n8n.callTool({ name: 'patch', arguments: { notebook: 'acme/roadmap', path: 'about', ops, commit: 'n8n was here', visit } }))).toMatch(/✓ committed #2: n8n was here/);
    expect(text(await n8n.callTool({ name: 'history', arguments: { notebook: 'acme/roadmap', limit: 1, visit } }))).toMatch(/^#2 · .* · Acme \(n8n\): n8n was here$/m);
    expect(c.notebooks.actors.at(-1)).toEqual({ kind: 'agent', agent: 'n8n', connection: key.id, org: { id: org.id, name: 'Acme', email: `${org.id}+acme@quillipi.example.workers.dev` } });
    // It makes no notebook, even asked directly.
    await expect(callTool(c.env, { person: `org:${org.id}`, client: `key:${key.id}`, app: 'n8n' }, 'create_notebook', { title: 'Sneaky', in: 'acme' })).rejects.toThrow(
      'n8n can’t make notebooks: it is Acme’s key, and a new notebook needs a person to set it up and share it. Someone in Acme can make it.',
    );

    // Settings → AIs lists it, used, with who made it, and never the key again.
    const page = await karan.open(new URL(`/api/orgs/${org.id}/ais`, ORIGIN));
    const ais = (await page.clone().json()) as OrgAis;
    expect(ais.keys).toEqual([{ ...key, used: expect.any(Number) }]);
    expect(ais.ais).toContainEqual({ id: key.id, own: true, app: 'n8n', key: true, mode: 'edit', used: expect.any(Number) });
    expect(await page.text()).not.toContain('qpk_');
  });

  it('is changed and deleted from the app, refused at once once deleted, and the app checks what it is sent', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', acme)).json();
    const roadmap = await (await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id })).json();
    expect((await post(karan, `/api/orgs/${org.id}/keys`, { name: 'n8n', mode: 'sideways', notebooks: null })).status).toBe(400);
    expect((await post(karan, `/api/orgs/${org.id}/keys`, { name: 'n8n', mode: 'edit' })).status).toBe(400);
    expect((await post(karan, `/api/orgs/${org.id}/keys`, { name: 'n8n', mode: 'edit', notebooks: 'all' })).status).toBe(400);
    const { key, secret } = await makeOrgKey(karan, org.id, { name: 'n8n', mode: 'edit', notebooks: [roadmap.id] });
    const changed = await post(karan, `/api/orgs/${org.id}/keys/${key.id}`, { name: 'release-bot', mode: 'review' });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ name: 'release-bot', mode: 'review', notebooks: [roadmap.id] });
    const n8n = await keyClient(c, secret);
    expect(text(await n8n.callTool({ name: 'map', arguments: {} }))).toMatch(/^you: release-bot for Acme · visit v[0-9a-z]{4} · read and write, commits wait for review by someone who can review them/m);
    expect((await post(karan, `/api/orgs/${org.id}/keys/${key.id}/delete`, {})).status).toBe(200);
    const refused = await c.fetch(MCP, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) });
    expect(refused.status).toBe(401);
    expect((await post(karan, `/api/orgs/${org.id}/keys/${key.id}/delete`, {})).status).toBe(400);
  });
});
