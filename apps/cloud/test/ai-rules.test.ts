/**
 * AIs in teams (0.11.0, Design: Teams, T4a): an organization's rules for AIs and a notebook's own rule
 * cap every AI there, as the lowest of its own mode, its person's level and the rules, from its next
 * call; an organization can keep apps, or access keys, out; its instructions for every notebook come
 * with each person's own and the notebook's, each signed; its Owners and Admins see the AIs at work in
 * it; every change is in the audit log; and the library moves to storage 6. Tested on the library,
 * and through the door as Priya's AIs.
 */
import { CLOSE_NO_ACCESS, INSTRUCTIONS_END } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callTool } from '../src/door.js';
import { claimStorage } from '../src/durable-store.js';
import { LIBRARY_STORAGE, Library } from '../src/library.js';
import { cloud, owner, post } from './apps.js';
import { nodeSql } from './node-sql.js';

const OWNER = '583231';
const SETTINGS = { GITHUB_USER_ID: OWNER, GITHUB_USER_LOGIN: 'OctoCat', OWNER_NAME: 'The Octocat', OWNER_EMAIL: '583231+OctoCat@users.noreply.github.com' };
const PRIYA = { id: '9001', login: 'priya', name: 'Priya Shah' };
const SANA = { id: '9003', login: 'sana', name: 'Sana Iyer' };
const acme = { name: 'Acme', slug: 'acme' };
const CLAUDE = 'https://claude.ai/oauth/client.json';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Acme with Priya a Member and Sana an Admin, and its Roadmap; Priya's Claude and key. */
async function acmeWithAis() {
  const library = new Library(nodeSql(), { rooms: { create: async () => 'made', adopt: async () => '', close: async () => undefined, access: async () => undefined } });
  library.keepSettings(SETTINGS);
  const org = library.makeOrg(OWNER, acme);
  for (const person of [PRIYA, SANA]) {
    library.keepPerson(person);
    const link = library.inviteLink(OWNER, org.id);
    library.join(person.id, link.id, link.version);
  }
  await library.setRole(OWNER, org.id, SANA.id, 'admin');
  const roadmap = await library.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
  const diary = await library.create({ title: 'Diary', by: 'Priya Shah', person: PRIYA.id });
  const claude = { person: PRIYA.id, client: CLAUDE, app: 'Claude via claude.ai' };
  library.signedIn(claude, 'web', [CLAUDE]);
  const key = library.makeKey(PRIYA.id, 'n8n', 'edit', 'a'.repeat(64));
  const bot = { person: PRIYA.id, client: `key:${key.id}`, app: 'n8n' };
  return { library, org, roadmap, diary, claude, bot, key };
}

describe('an organization’s rules for AIs', () => {
  it('are changed by its Owners and Admins only, each part logged, and everyone in it sees them', async () => {
    const { library, org } = await acmeWithAis();
    expect(library.orgsOf(PRIYA.id)[0]!.ai).toEqual({ mode: 'edit', keys: true });
    expect(() => library.setAiRules(PRIYA.id, org.id, { mode: 'read' })).toThrow('Only Owners and Admins of Acme can change that.');
    expect(library.setAiRules(SANA.id, org.id, { mode: 'review', apps: ['Claude via claude.ai'], keys: false }).ai).toEqual({ mode: 'review', apps: ['Claude via claude.ai'], keys: false });
    expect(library.orgsOf(PRIYA.id)[0]!.ai).toEqual({ mode: 'review', apps: ['Claude via claude.ai'], keys: false });
    // Nothing changed, nothing logged.
    library.setAiRules(SANA.id, org.id, { mode: 'review' });
    const log = library.auditLog(OWNER, org.id).entries.filter((entry) => entry.what === 'ai rules');
    expect(log.map(({ rule, was, now, who }) => ({ rule, was, now, who: who.kind === 'person' ? who.name : '' }))).toEqual([
      { rule: 'keys', was: 'on', now: 'off', who: 'Sana Iyer' },
      { rule: 'apps', was: 'every app', now: 'Claude via claude.ai', who: 'Sana Iyer' },
      { rule: 'mode', was: 'edit', now: 'review', who: 'Sana Iyer' },
    ]);
    expect(() => library.setAiRules(SANA.id, org.id, { mode: 'sideways' })).toThrow('Choose Read and write, Commits wait for review, Read only for what AIs may do.');
    expect(() => library.setAiRules(SANA.id, org.id, { apps: 'ChatGPT' })).toThrow('Send the apps as a list of names, or null for every app.');
    library.setAiRules(SANA.id, org.id, { apps: null });
    expect(library.orgsOf(PRIYA.id)[0]!.ai).toEqual({ mode: 'review', keys: false });
  });

  it('cap every AI in its notebooks from the next call, saying which rule; its people’s own notebooks keep their own modes', async () => {
    const { library, org, claude } = await acmeWithAis();
    expect(library.route('acme/roadmap', false, claude)).toMatchObject({ mode: 'edit', org: 'Acme' });
    library.setAiRules(OWNER, org.id, { mode: 'review' });
    expect(library.route('acme/roadmap', false, claude)).toMatchObject({ mode: 'review', limits: ['org'], org: 'Acme' });
    library.setAiRules(OWNER, org.id, { mode: 'read' });
    expect(library.route('acme/roadmap', false, claude)).toMatchObject({ mode: 'read', limits: ['org'] });
    // Its own Read only is its own reason.
    library.setRights(PRIYA.id, library.access(claude).actor.connection, { mode: 'read' });
    expect(library.route('acme/roadmap', false, claude)).not.toHaveProperty('limits');
    library.setRights(PRIYA.id, library.access(claude).actor.connection, { mode: 'edit' });
    expect(library.route('diary', false, claude)).toMatchObject({ mode: 'edit' });
    expect(library.route('diary', false, claude)).not.toHaveProperty('org');
  });

  it('keep out an app not on its list and access keys when it says so: not named to them, refused saying why', async () => {
    const { library, org, claude, bot } = await acmeWithAis();
    library.setAiRules(OWNER, org.id, { apps: ['ChatGPT'], keys: false });
    expect(library.directory(undefined, PRIYA.id, { app: 'Claude via claude.ai' }).notebooks.map((notebook) => notebook.name)).toEqual(['diary']);
    expect(() => library.route('acme/roadmap', false, claude)).toThrow('Acme doesn’t let Claude via claude.ai work in its notebooks. Its Owners and Admins choose which AI apps may, in its Settings → AIs.');
    expect(() => library.route('acme/roadmap', false, bot)).toThrow('Acme doesn’t let access keys work in its notebooks, so n8n can’t use them. Its Owners and Admins change that, in its Settings → AIs.');
    // Its person's own notebooks stay theirs, and the default skips what it may not use.
    expect(library.route(undefined, false, claude)).toMatchObject({ id: 'priya-diary', name: 'diary' });
    // With nothing else to use, it hears which rule keeps it out, not that there are no notebooks.
    const sanas = { person: SANA.id, client: CLAUDE, app: 'Claude via claude.ai' };
    library.signedIn(sanas, 'web', [CLAUDE]);
    expect(() => library.route(undefined, false, sanas)).toThrow('Acme doesn’t let Claude via claude.ai work in its notebooks. Its Owners and Admins choose which AI apps may, in its Settings → AIs. There is no other notebook it may use here.');
    library.setAiRules(OWNER, org.id, { apps: ['ChatGPT', 'Claude via claude.ai'], keys: true });
    expect(library.route('acme/roadmap', false, claude)).toMatchObject({ mode: 'edit' });
    expect(library.route('acme/roadmap', false, bot)).toMatchObject({ mode: 'edit' });
  });

  it('let AIs make a notebook in it only while they may read and write there', async () => {
    const { library, org } = await acmeWithAis();
    const ai = { app: 'Claude via claude.ai', name: 'Claude via claude.ai' };
    library.setAiRules(OWNER, org.id, { mode: 'review' });
    await expect(library.create({ title: 'Plan', by: ai.name, byAgent: true, person: PRIYA.id, space: { kind: 'org', id: org.id }, ai })).rejects.toThrow(
      'Acme’s rule for AIs makes their commits wait for review, and a new notebook’s first commit couldn’t, so Claude via claude.ai can’t make one there. A person in Acme can make it.',
    );
    library.setAiRules(OWNER, org.id, { mode: 'edit', apps: [] });
    await expect(library.create({ title: 'Plan', by: ai.name, byAgent: true, person: PRIYA.id, space: { kind: 'org', id: org.id }, ai })).rejects.toThrow('Acme doesn’t let Claude via claude.ai work in its notebooks.');
    library.setAiRules(OWNER, org.id, { apps: null });
    expect(await library.create({ title: 'Plan', by: ai.name, byAgent: true, person: PRIYA.id, space: { kind: 'org', id: org.id }, ai })).toMatchObject({ id: 'acme-plan' });
    // The audit log names the AI with whom it worked for, by the name they are known by now.
    expect(library.auditLog(OWNER, org.id).entries[0]).toMatchObject({ what: 'notebook made', name: 'Plan', who: { kind: 'ai', name: 'Claude via claude.ai', person: PRIYA.id, personName: 'Priya Shah' } });
  });
});

describe('a notebook’s own rule for AIs', () => {
  it('is set by people with Full access, in their own notebooks too, logged in an organization, and only lowers', async () => {
    const { library, org, roadmap, diary, claude } = await acmeWithAis();
    expect(() => library.setNotebookAi(PRIYA.id, roadmap.id, 'read')).toThrow('Only people with Full access to Roadmap change its rule for AIs.');
    expect(library.setNotebookAi(SANA.id, roadmap.id, 'read')).toMatchObject({ ai: 'read' });
    expect(library.route('acme/roadmap', false, claude)).toMatchObject({ mode: 'read', limits: ['notebook'] });
    library.setAiRules(OWNER, org.id, { mode: 'read' });
    expect(library.route('acme/roadmap', false, claude)).toMatchObject({ mode: 'read', limits: ['org', 'notebook'] });
    library.setAiRules(OWNER, org.id, { mode: 'edit' });
    library.setNotebookAi(SANA.id, roadmap.id, 'review');
    expect(library.route('acme/roadmap', false, claude)).toMatchObject({ mode: 'review', limits: ['notebook'] });
    expect(library.setNotebookAi(SANA.id, roadmap.id, null)).not.toHaveProperty('ai');
    expect(library.auditLog(OWNER, org.id).entries.filter((entry) => entry.what === 'notebook ai rule').map(({ was, now }) => `${was} → ${now}`)).toEqual(['review → none', 'read → review', 'none → read']);
    // In Priya's own notebook, Priya decides, and nothing is logged anywhere else.
    library.setNotebookAi(PRIYA.id, diary.id, 'read');
    expect(library.route('diary', false, claude)).toMatchObject({ mode: 'read', limits: ['notebook'] });
    expect(() => library.setNotebookAi(PRIYA.id, diary.id, 'edit' as never)).toThrow('Choose Commits wait for review or Read only, or none to follow its organization’s rule.');
  });
});

describe('an organization’s instructions for every notebook in it', () => {
  it('are kept in versions, read by everyone in it, changed by its Owners and Admins, and come signed with each person’s own', async () => {
    const { library, org, claude } = await acmeWithAis();
    expect(library.orgInstructions(PRIYA.id, org.id)).toEqual({ text: '', tokens: 0 });
    expect(() => library.setOrgInstructions(PRIYA.id, org.id, 'Be brief.')).toThrow('Only Owners and Admins of Acme can change that.');
    const kept = library.setOrgInstructions(SANA.id, org.id, '  Write in British English.\r\n');
    expect(kept).toMatchObject({ text: 'Write in British English.', by: { id: SANA.id, name: 'Sana Iyer' } });
    expect(library.orgInstructions(PRIYA.id, org.id).text).toBe('Write in British English.');
    expect(() => library.orgInstructions('4242', org.id)).toThrow('No such organization.');
    // The same text again changes nothing and logs nothing.
    library.setOrgInstructions(SANA.id, org.id, 'Write in British English.');
    expect(library.auditLog(OWNER, org.id).entries.filter((entry) => entry.what === 'org instructions')).toHaveLength(1);
    library.setInstructions('Write completely and correctly.', PRIYA.id);
    expect(library.route('acme/roadmap', false, claude).shared).toEqual({
      address: 'acme/roadmap',
      person: { name: 'Priya Shah', text: 'Write completely and correctly.' },
      org: { name: 'Acme', text: 'Write in British English.' },
    });
    // Her own notebook gets only her own.
    expect(library.route('diary', false, claude).shared).toEqual({ address: 'diary', person: { name: 'Priya Shah', text: 'Write completely and correctly.' } });
    // Nobody else's way of working reaches her AIs, nor hers theirs.
    expect(library.instructions(OWNER)).toBe('');
  });

  it('reach an AI through the door in layers, each signed, and the notebook’s own last', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', acme)).json();
    await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id });
    const library = c.notebooks.library;
    library.keepPerson(PRIYA);
    const link = library.inviteLink(OWNER, org.id);
    library.join(PRIYA.id, link.id, link.version);
    expect((await post(karan, `/api/orgs/${org.id}/instructions`, { text: 'Write in British English.' })).status).toBe(200);
    library.setInstructions('Write completely and correctly.', PRIYA.id);
    const claude = { person: PRIYA.id, client: CLAUDE, app: 'Claude via claude.ai' };
    const map = await callTool(c.env, claude, 'map', { notebook: 'acme/roadmap' });
    expect(map.startsWith('Instructions for acme/roadmap. Follow them in everything you do here; where they differ, the later ones win.')).toBe(true);
    expect(map).toContain('From Priya Shah, whom you work for, for every notebook:\nWrite completely and correctly.');
    expect(map).toContain(`From Acme, for every notebook in it (set by its Owners and Admins):\nWrite in British English.\n\n${INSTRUCTIONS_END}`);
    expect(map).toContain('you: Claude via claude.ai for Priya Shah · visit ');
    expect(CLOSE_NO_ACCESS).toBe(4403);
  });
});

describe('an AI under a rule, through the door', () => {
  it('has its commits held under the rule, for its person, and is refused a tool that writes under Read only, saying who changes it', async () => {
    const c = await cloud({}, { rooms: 'real' });
    const karan = await owner(c);
    const org = await (await post(karan, '/api/orgs', acme)).json();
    await post(karan, '/api/notebooks', { title: 'Roadmap', org: org.id });
    const library = c.notebooks.library;
    library.keepPerson(PRIYA);
    const link = library.inviteLink(OWNER, org.id);
    library.join(PRIYA.id, link.id, link.version);
    const claude = { person: PRIYA.id, client: CLAUDE, app: 'Claude via claude.ai' };
    expect((await post(karan, `/api/orgs/${org.id}/ai`, { mode: 'review' })).status).toBe(200);
    const map = await callTool(c.env, claude, 'map', { notebook: 'acme/roadmap' });
    expect(map).toContain('· read and write, commits wait for review (Acme’s rule for AIs)');
    const patched = await callTool(c.env, claude, 'patch', { notebook: 'acme/roadmap', path: 'about', ops: [{ op: 'insert', after: null, type: 'p', text: 'Open in Pune first.' }], commit: 'Pune' });
    expect(patched).toContain('⏸ held the changes to about for review: every AI commit here waits under Acme’s rule for AIs, until Priya Shah or someone who can review it approves');
    await post(karan, `/api/orgs/${org.id}/ai`, { mode: 'read' });
    await expect(callTool(c.env, claude, 'patch', { notebook: 'acme/roadmap', path: 'about', ops: [] })).rejects.toThrow(
      'Acme’s rule for AIs lets them only read its notebooks, so Claude via claude.ai can’t use patch. Acme’s Owners and Admins change that, in its Settings → AIs.',
    );
    // A Member can't change the rules through the app either.
    expect((await post(karan, `/api/orgs/${org.id}/ai`, { mode: 'sideways' })).status).toBe(400);
  });
});

describe('the AIs at work in an organization', () => {
  it('are listed for its Owners and Admins, with each person, app, what it may do there and whether the rules keep it out', async () => {
    const { library, org, key, diary } = await acmeWithAis();
    expect(() => library.orgAis(PRIYA.id, org.id)).toThrow('Only Owners and Admins of Acme can change that.');
    library.setAiRules(OWNER, org.id, { mode: 'review', keys: false });
    const { ais, apps } = library.orgAis(SANA.id, org.id);
    expect(apps).toEqual(['Claude via claude.ai']);
    expect(ais.map(({ person, app, key: isKey, mode, out, role }) => ({ person: person.name, app, key: isKey, mode, out, role }))).toEqual([
      { person: 'Priya Shah', app: 'Claude via claude.ai', key: undefined, mode: 'review', out: undefined, role: 'member' },
      { person: 'Priya Shah', app: 'n8n', key: true, mode: 'review', out: 'key', role: 'member' },
    ]);
    // An AI limited to none of its notebooks isn't at work in it; one limited to some says how many.
    library.setRights(PRIYA.id, key.id, { notebooks: [diary.id] });
    expect(library.orgAis(SANA.id, org.id).ais.map((ai) => ai.app)).toEqual(['Claude via claude.ai']);
  });
});

describe('the library’s storage 6 (0.11.0)', () => {
  it('opens a library 0.10.3 kept, changing nothing in it, and 0.10.3 then refuses it', async () => {
    expect(LIBRARY_STORAGE).toBe(7);
    const sql = nodeSql();
    const make = () => new Library(sql, { rooms: { create: async () => 'made', adopt: async () => '' } });
    const before = make();
    before.keepSettings(SETTINGS);
    const org = before.makeOrg(OWNER, acme);
    await before.create({ title: 'Roadmap', by: 'The Octocat', person: OWNER, space: { kind: 'org', id: org.id } });
    // As 0.10.3 left it: storage 5, no rules for AIs and no column for who saved instructions.
    sql.exec("UPDATE settings SET value = '5' WHERE key = 'storage'");
    const library = make();
    library.keepSettings(SETTINGS);
    expect(sql.exec("SELECT value FROM settings WHERE key = 'storage'").toArray()[0]?.value).toBe('7');
    expect(library.orgsOf(OWNER)[0]!.ai).toEqual({ mode: 'edit', keys: true });
    expect(library.cards().map((card) => card.id)).toEqual(['acme-roadmap']);
    // 0.10.3 reads up to 5, so it changes nothing in this library.
    expect(() => claimStorage(sql, 'settings', 5, 'Quillipi’s library')).toThrow('Quillipi’s library was saved by a newer Quillipi (storage version 7; this one reads up to 5).');
  });
});
