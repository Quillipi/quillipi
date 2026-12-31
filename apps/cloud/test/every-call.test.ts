/**
 * Every call Quillipi answers, tried as everyone who might make it (0.14.0, Design: Teams, T7): not
 * signed in, with a cookie or a key that is made up, old or signed out, removed, only invited, a
 * Guest, a Member, an Admin, an Owner, someone only in another organization here, the owner of the
 * Quillipi itself, and each one's AIs, on the real library and real rooms, through the Worker.
 *
 * Like walking round the building with every kind of key card and trying each door. For each it
 * checks three things: the door opens for whoever it should and for nobody else; a refusal writes
 * nothing; and no answer, not even a refusal, says a word of anything its asker can't see. The list
 * of doors is read from the code, so a new call without a line here fails.
 */
import fs from 'node:fs';
import { type Action, type Level, can } from '@inklog/core';
import { EDITOR_CALLS, TOOLS } from '@inklog/engine';
import { beforeAll, describe, expect, it } from 'vitest';
import { fingerprint, newKey } from '../src/keys.js';
import { SESSION_COOKIE, sessionCookie } from '../src/session.js';
import { type Cloud, MCP, ORIGIN, cloud } from './apps.js';

const HOUR = 60 * 60_000;
const person = (id: number, login: string, name: string) => ({ id: String(id), login, name });
/** The owner of the Quillipi, who is in Beta, and was in Acme until he left it. */
const OCTO = person(583231, 'OctoCat', 'The Octocat');
const DANA = person(9001, 'dana', 'Dana Whitfield');
const SANA = person(9002, 'sana', 'Sana Iyer');
const PRIYA = person(9003, 'priya', 'Priya Shah');
const GUS = person(9004, 'gus', 'Gus Pereira');
const LEE = person(9005, 'okapi', 'Lee Okapi');
const REX = person(9006, 'rex', 'Rex Tanner');
const IVY = person(9007, 'ivy', 'Ivy Quince');
const OLLY = person(9008, 'olly', 'Olly Brandt');
const ZED = person(9009, 'zed', 'Zed Novak');

/** Those let in, and what each may do in each notebook. */
const LET_IN = { dana: DANA, sana: SANA, priya: PRIYA, gus: GUS, lee: LEE, octo: OCTO };
type Who = keyof typeof LET_IN;
type Book = 'open' | 'shown' | 'closed' | 'priyas' | 'diary' | 'betas';
const LEVELS: Record<Book, Partial<Record<Who, Level>>> = {
  open: { dana: 'full', sana: 'full', priya: 'edit', gus: 'edit' },
  shown: { dana: 'full', sana: 'full', priya: 'view', gus: 'view' },
  closed: { dana: 'full', sana: 'full', gus: 'review' },
  priyas: { dana: 'full', sana: 'full', priya: 'full' },
  diary: { priya: 'full' },
  betas: { lee: 'edit', octo: 'full' },
};
/** A word planted in each notebook's name and text, and one for each thing only some may know. */
const PLANTED: Record<Book, string> = { open: 'Openbook', shown: 'Showbook', closed: 'Zebra', priyas: 'Priyabook', diary: 'Lynx', betas: 'Quagga' };
const ACMES: Who[] = ['dana', 'sana', 'priya', 'gus'];
const SECRETS: { word: string; known: Who[] }[] = [
  ...(Object.keys(PLANTED) as Book[]).map((book) => ({ word: PLANTED[book], known: Object.keys(LEVELS[book]) as Who[] })),
  { word: 'Beta', known: ['lee', 'octo'] },
  { word: 'Okapi', known: ['lee', 'octo'] },
  { word: 'Ivy Quince', known: ['dana', 'sana'] },
  { word: 'Rex Tanner', known: ['dana', 'sana', 'priya'] },
  { word: 'Olly Brandt', known: ACMES },
  { word: 'Dana Whitfield', known: ACMES },
  { word: 'Priya Shah', known: ACMES },
  { word: 'Acme says', known: ACMES },
  { word: 'My own way', known: ['priya'] },
  // A key that has never been used, so no notebook shows it at work.
  { word: 'quiet-bot', known: ['dana', 'sana'] },
];

interface World {
  c: Cloud;
  acme: string;
  beta: string;
  rooms: Record<Book, string>;
  addresses: Record<Book, string>;
  cookies: Record<string, string | undefined>;
  keys: Record<string, string>;
  /** The names of things calls are made about: an invite waiting, a key, a connection. */
  invite: string;
  orgKey: string;
  own: Record<Who, string>;
  /** Asks for a path as someone, and says how many rows it wrote. */
  ask(cookie: string | undefined, call: string, body?: unknown): Promise<{ status: number; text: string; wrote: number }>;
  /** Calls a tool as an AI with this key, and says how many rows it wrote. */
  tool(key: string | undefined, name: string, args: unknown): Promise<{ status: number; text: string; wrote: number }>;
}
let world: World;

beforeAll(async () => {
  const c = await cloud({}, { rooms: 'real' });
  const { library } = c.notebooks;
  for (const { id, login } of [...Object.values(LET_IN), REX, IVY, OLLY, ZED]) c.github.addAccount(login, Number(id), 'User');
  for (const who of [DANA, SANA, PRIYA, GUS, LEE, REX, IVY, OLLY, ZED]) library.keepPerson(who);
  const acme = library.makeOrg(OCTO.id, { name: 'Acme', slug: 'acme' }).id;
  const beta = library.makeOrg(OCTO.id, { name: 'Beta', slug: 'beta' }).id;
  const join = (org: string, who: typeof DANA, role: 'member' | 'admin') => library.join(who.id, library.invitePeople(OCTO.id, org, [who], role)[0]!.id);
  for (const [who, role] of [[DANA, 'admin'], [SANA, 'admin'], [PRIYA, 'member'], [REX, 'member'], [OLLY, 'member']] as const) join(acme, who, role);
  join(beta, LEE, 'member');
  await library.setRole(OCTO.id, acme, DANA.id, 'owner');
  // A new notebook is nobody's else until it is shared, so nobody has had a letter about one they can't see.
  library.setRules(DANA.id, acme, { newNotebooks: 'none' });

  const make = async (book: Book, by: typeof DANA, org?: string) => (await library.create({ title: PLANTED[book], by: by.name, person: by.id, space: org ? { kind: 'org', id: org } : { kind: 'person', id: by.id } })).id;
  const rooms: Record<Book, string> = {
    open: await make('open', DANA, acme),
    shown: await make('shown', DANA, acme),
    closed: await make('closed', DANA, acme),
    priyas: await make('priyas', PRIYA, acme),
    diary: await make('diary', PRIYA),
    betas: await make('betas', OCTO, beta),
  };
  await library.setMembers(DANA.id, rooms.open, 'edit');
  await library.setMembers(DANA.id, rooms.shown, 'view');
  for (const [book, level] of [['open', 'edit'], ['shown', 'view'], ['closed', 'review']] as const) {
    const { invite } = await library.shareWith(DANA.id, rooms[book], GUS, level);
    if (invite && book === 'closed') library.join(GUS.id, invite.id);
  }
  // Each notebook has a section, committed and with a word in it that nobody else has, and an open change.
  for (const [book, room] of Object.entries(rooms) as [Book, string][]) {
    const { host } = c.notebooks.room(room);
    await host.runTool('Setup', 'organize', { ops: [{ op: 'section', name: `${PLANTED[book]} plan` }] });
    await host.runTool('Setup', 'patch', { path: `${PLANTED[book].toLowerCase()}-plan`, ops: [{ op: 'insert', after: null, type: 'p', text: `Words of ${PLANTED[book]}.` }], commit: `Start ${PLANTED[book]}` });
  }
  library.setInstructions('My own way of writing.', PRIYA.id);
  library.setOrgInstructions(DANA.id, acme, 'Acme says: write simply.');
  const invite = library.invitePeople(DANA.id, acme, [IVY], 'member')[0]!.id;
  const keys: Record<string, string> = {};
  const own = {} as Record<Who, string>;
  for (const [who, { id }] of Object.entries(LET_IN) as [Who, typeof DANA][]) {
    keys[who] = newKey();
    own[who] = library.makeKey(id, `${who}-bot`, 'edit', await fingerprint(keys[who])).id;
  }
  for (const mode of ['read', 'review'] as const) library.makeKey(PRIYA.id, `priya-${mode}`, mode, await fingerprint((keys[`priya-${mode}`] = newKey())));
  const gone = library.makeKey(PRIYA.id, 'gone', 'edit', await fingerprint((keys.deleted = newKey())));
  library.deleteKey(PRIYA.id, gone.id);
  library.makeKey(REX.id, 'rex-bot', 'edit', await fingerprint((keys.removed = newKey())));
  const orgKey = library.makeOrgKey(DANA.id, acme, { name: 'acme-bot', mode: 'edit', notebooks: null }, await fingerprint((keys.acme = newKey()))).id;
  library.makeOrgKey(DANA.id, acme, { name: 'quiet-bot', mode: 'read', notebooks: null }, await fingerprint(newKey()));
  library.makeOrgKey(DANA.id, acme, { name: 'one-bot', mode: 'edit', notebooks: [rooms.open] }, await fingerprint((keys['acme-one'] = newKey())));
  library.makeOrgKey(OCTO.id, beta, { name: 'beta-bot', mode: 'edit', notebooks: null }, await fingerprint((keys.beta = newKey())));
  keys['made-up'] = newKey();

  const now = Date.now();
  const cookieOf = async (who: typeof DANA, at = now) => (await sessionCookie({ user: who.id, login: who.login }, c.env, at)).split(';')[0]!;
  const cookies: World['cookies'] = {};
  for (const [who, account] of Object.entries(LET_IN)) cookies[who] = await cookieOf(account);
  const [body, signature] = cookies.dana!.split('=')[1]!.split('.');
  const claims = JSON.parse(Buffer.from(body!, 'base64url').toString()) as object;
  Object.assign(cookies, {
    'not signed in': undefined,
    'a made-up cookie': `${SESSION_COOKIE}=${Buffer.from(JSON.stringify({ ...claims, user: DANA.id })).toString('base64url')}.${'A'.repeat(43)}`,
    'a changed cookie': `${SESSION_COOKIE}=${Buffer.from(JSON.stringify({ ...claims, login: 'dana2' })).toString('base64url')}.${signature}`,
    'an old cookie': await cookieOf(DANA, now - 400 * 24 * HOUR),
    'signed out everywhere': await cookieOf(OLLY, now - HOUR),
    'removed': await cookieOf(REX),
    'only invited': await cookieOf(IVY),
    'never let in': await cookieOf(ZED),
  });
  await library.signOutEverywhere(OLLY.id);
  await library.removePerson(DANA.id, acme, REX.id);
  await library.leave(OCTO.id, acme);

  const count = async (send: () => Promise<Response>) => {
    for (let tries = 0; ; tries++) {
      const before = c.notebooks.writes();
      const answer = await send();
      const text = await answer.text();
      const wrote = c.notebooks.writes() - before;
      // A room writes some of what a call before this one did a moment later, so what a refusal seems to write is looked at again.
      if (!wrote || tries === 2 || (answer.ok && !text.includes('"isError":true'))) return { status: answer.status, text, wrote };
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  };
  const addresses = Object.fromEntries(Object.entries(rooms).map(([book, room]) => [book, library.addressOf(library.card(room)!)])) as Record<Book, string>;
  world = {
    c,
    acme,
    beta,
    rooms,
    addresses,
    cookies,
    keys,
    invite,
    orgKey,
    own,
    ask: (cookie, call, sent) => {
      const [method, path] = call.split(' ') as [string, string];
      const raw = sent instanceof Uint8Array;
      return count(() =>
        c.fetch(new URL(path, ORIGIN), {
          method,
          redirect: 'manual',
          headers: { ...(cookie ? { cookie } : {}), ...(method === 'POST' ? { origin: ORIGIN, 'content-type': raw ? 'image/png' : 'application/json' } : {}) },
          ...(method === 'POST' ? { body: (raw ? sent : JSON.stringify(sent ?? {})) as BodyInit } : {}),
        }),
      );
    },
    tool: (key, name, args) =>
      count(() =>
        c.fetch(MCP, {
          method: 'POST',
          headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
        }),
      ),
  };
  // Being active, and a key being used, are written once an hour and once a minute, so each has been already.
  for (const who of Object.keys(LET_IN)) await world.ask(cookies[who], 'GET /api/me');
  for (const key of Object.values(keys)) await world.tool(key, 'map', {});
});

/** Whether an answer turns its asker away for who they are, rather than answering, or refusing what they sent. */
const TURNED_AWAY = /^(No notebook |No such organization|No organization |Only |Guests |Members |People |You can |You left |You’re no longer|An organization’s key |A notebook of your own|That isn’t in your Recently deleted|That AI isn’t connected|That key (is|was)|This Quillipi’s settings|Your organization|There is nothing)/;

function said(text: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: string };
    return typeof parsed.error === 'string' ? parsed.error : '';
  } catch {
    return '';
  }
}

/** What an answer tells its asker that they can't see, leaving out what they asked by themselves. */
function told(who: Who | undefined, text: string, asked: string): string[] {
  const own = asked.toLowerCase();
  return SECRETS.filter(({ word, known }) => !(who && known.includes(who)) && text.toLowerCase().includes(word.toLowerCase()) && !own.includes(word.toLowerCase())).map(({ word }) => word);
}

interface Row {
  /** The call as the code names it: `POST /api/orgs/:/rules`. */
  call: string;
  /** Who may make it, on Acme's things or their own. */
  may: Who[];
  /** Who it is tried as, where it isn't everyone. */
  asks?: Who[];
  path?: (w: World, who: Who) => string;
  body?: unknown | ((w: World, who: Who) => unknown);
  /**
   * What whoever may is told, for a call sent so that it changes nothing in who may do what (a wrong
   * name typed, someone who isn't there); else they get 200.
   */
  answer?: RegExp;
}
const EVERYONE = Object.keys(LET_IN) as Who[];
const RUN: Who[] = ['dana', 'sana'];
const inAcme = (rest = '') => (w: World) => `/api/orgs/${w.acme}${rest}`;
const book = (name: Book, rest: string) => (w: World) => `/api/notebooks/${w.rooms[name]}/${rest}`;

const APP: Row[] = [
  { call: 'GET /api/me', may: EVERYONE },
  { call: 'GET /api/home', may: EVERYONE },
  { call: 'GET /api/inbox', may: EVERYONE },
  { call: 'POST /api/inbox/read', may: EVERYONE, body: { id: 1 } },
  { call: 'GET /api/invites', may: EVERYONE },
  { call: 'GET /api/updates', may: EVERYONE },
  { call: 'GET /api/notebooks', may: EVERYONE },
  { call: 'POST /api/notebooks', may: ['dana', 'sana', 'priya'], body: (w: World, who: Who) => ({ title: `Made by ${who}`, org: w.acme }) },
  { call: 'POST /api/notebooks', may: ['octo'], body: { github: 'Not A Name' }, answer: /can't be a notebook's ID/ },
  { call: 'POST /api/default', may: ['dana', 'sana', 'priya', 'gus'], body: (w: World) => ({ id: w.rooms.open }) },
  { call: 'GET /api/orgs/address', may: ['dana', 'sana', 'octo'], path: () => '/api/orgs/address?slug=free-one' },
  { call: 'POST /api/orgs', may: ['octo'], body: { name: '', slug: '' }, answer: /^Give/ },
  { call: 'GET /api/instructions', may: EVERYONE },
  { call: 'POST /api/instructions', may: EVERYONE, body: (_w: World, who: Who) => ({ text: who === 'priya' ? 'My own way of writing.' : `${who} writes.` }) },
  { call: 'GET /api/agents', may: EVERYONE },
  { call: 'POST /api/agents/rights', may: ['priya'], body: (w: World) => ({ id: w.own.priya, mode: 'edit' }) },
  { call: 'POST /api/agents/rename', may: ['priya'], body: (w: World) => ({ id: w.own.priya, name: 'priya-bot' }) },
  { call: 'POST /api/agents/disconnect', may: ['priya'], body: (w: World) => ({ id: w.own.priya }) },
  { call: 'POST /api/keys', may: EVERYONE, body: { name: '', mode: 'read' }, answer: /^Give it a name/ },
  { call: 'POST /api/keys/delete', may: [], body: { id: 'nothere1' } },
  { call: 'GET /api/settings', may: ['octo'] },
  { call: 'GET /api/deleted', may: EVERYONE },
  { call: 'POST /api/deleted/:/restore', may: [], path: (w) => `/api/deleted/${w.rooms.closed}/restore` },
  { call: 'GET /api/notebooks/:/access', may: ['dana', 'sana', 'gus'], path: book('closed', 'access') },
  { call: 'POST /api/notebooks/:/access', may: RUN, path: book('closed', 'access'), body: { members: 'none' } },
  { call: 'POST /api/notebooks/:/access', may: RUN, path: book('closed', 'access'), body: { person: LEE.id, level: 'view' }, answer: /^They aren’t in Acme/ },
  { call: 'POST /api/notebooks/:/access', may: RUN, path: book('closed', 'access'), body: { username: 'nobody-here', level: 'view' }, answer: /^There is no GitHub account/ },
  { call: 'POST /api/notebooks/:/access', may: RUN, path: book('closed', 'access'), body: { invite: 'nothere1', level: 'view' }, answer: /^That invite has already ended/ },
  { call: 'GET /api/notebooks/:/delete', may: RUN, path: book('closed', 'delete') },
  { call: 'POST /api/notebooks/:/delete', may: RUN, path: book('closed', 'delete'), body: { name: 'wrong' }, answer: /^Type / },
  { call: 'POST /api/notebooks/:/backup/retry', may: RUN, path: book('closed', 'backup/retry') },
  { call: 'POST /api/notebooks/:/archive', may: RUN, path: book('closed', 'archive'), body: { archived: false } },
  { call: 'POST /api/notebooks/:/ai', may: RUN, path: book('closed', 'ai'), body: { rule: null } },
  { call: 'POST /api/notebooks/:/review', may: RUN, path: book('closed', 'review'), body: { rule: null } },
  // To another organization of theirs, which none of them has.
  { call: 'POST /api/notebooks/:/move', may: [], path: book('closed', 'move'), body: (w: World) => ({ to: w.beta }) },
  { call: 'POST /api/orgs/:/people/:', may: RUN, path: (w) => `/api/orgs/${w.acme}/people/${SANA.id}`, body: { role: 'admin' } },
  { call: 'POST /api/orgs/:/people/:/remove', may: RUN, path: (w) => `/api/orgs/${w.acme}/people/${LEE.id}/remove`, answer: /^They aren’t in Acme/ },
  { call: 'POST /api/orgs/:/invites/:/cancel', may: RUN, path: (w) => `/api/orgs/${w.acme}/invites/nothere1/cancel`, answer: /^That invite has already ended/ },
  { call: 'POST /api/orgs/:/keys/:', may: RUN, path: (w) => `/api/orgs/${w.acme}/keys/${w.orgKey}`, body: { mode: 'edit' } },
  { call: 'POST /api/orgs/:/keys/:/delete', may: RUN, path: (w) => `/api/orgs/${w.acme}/keys/nothere1/delete`, answer: /^That key is already deleted/ },
  { call: 'POST /api/orgs/:', may: RUN, path: inAcme(), body: { name: 'Acme' } },
  { call: 'GET /api/orgs/:/audit', may: RUN, path: inAcme('/audit') },
  { call: 'GET /api/orgs/:/people', may: ['dana', 'sana', 'priya'], path: inAcme('/people') },
  { call: 'POST /api/orgs/:/invites', may: RUN, path: inAcme('/invites'), body: { usernames: ['nobody-here'], role: 'member' }, answer: /^There is no GitHub account/ },
  { call: 'POST /api/orgs/:/link', may: RUN, path: inAcme('/link') },
  { call: 'POST /api/orgs/:/rules', may: RUN, path: inAcme('/rules'), body: {} },
  { call: 'POST /api/orgs/:/ai', may: RUN, path: inAcme('/ai'), body: {} },
  { call: 'GET /api/orgs/:/ais', may: RUN, path: inAcme('/ais') },
  { call: 'POST /api/orgs/:/keys', may: RUN, path: inAcme('/keys'), body: { name: '', mode: 'read', notebooks: null }, answer: /^Give it a name/ },
  { call: 'GET /api/orgs/:/instructions', may: ACMES, path: inAcme('/instructions') },
  { call: 'POST /api/orgs/:/instructions', may: RUN, path: inAcme('/instructions'), body: { text: 'Acme says: write simply.' } },
  { call: 'GET /api/orgs/:/delete', may: ['dana'], path: inAcme('/delete') },
  { call: 'POST /api/orgs/:/delete', may: ['dana'], path: inAcme('/delete'), body: { name: 'wrong' }, answer: /^Type / },
  // The last Owner can't leave; that the others can is tried last, below.
  { call: 'POST /api/orgs/:/leave', may: ['dana'], asks: ['dana', 'lee', 'octo'], path: inAcme('/leave'), answer: /^You are Acme’s only Owner/ },
];

/** The calls a notebook's room answers, each sent so that it changes nothing for the next; what each needs is the code's own word. */
const ROOM: Record<string, { query?: string; body?: unknown | ((who: Who) => unknown) }> = {
  'GET repo': {},
  'GET overview': {},
  'POST visit': {},
  'POST details': { body: { colour: 'no colour' } },
  'GET section': { query: '?id=about' },
  'GET snapshot': { query: '?commit=none' },
  'GET agent-view': { query: '?section=about' },
  'GET instructions': {},
  'POST instructions': { body: { text: 7 } },
  'GET history': { query: '?section=about' },
  'GET commit': { query: '?commit=none' },
  'POST undo': { body: { commit: 'none' } },
  'POST sections': { body: { title: '' } },
  'POST organize': { body: { ops: 'none' } },
  'POST delete': { body: { section: 'none' } },
  'POST commit': { body: { message: 'x', keys: [] } },
  'POST include': { body: { section: 'none', key: 'none', included: false } },
  'GET review': { query: '?id=none' },
  'POST review': { body: { id: 'none', answer: 'approve', version: 1 } },
  'POST sent-back': { body: { id: 'none' } },
  'POST held': {},
  'GET undo-ai': { query: '?name=Setup' },
  // Their own words, which anyone who writes may undo.
  'POST undo-ai': { body: (who: Who) => ({ person: LET_IN[who].id }) },
  'GET conflict': { query: '?id=none' },
  'POST conflict': { body: { id: 'none' } },
  'POST assets': { body: new Uint8Array(0) },
};

/** Every call the Worker answers under /api, read from its code. */
function appCalls(): string[] {
  const code = fs.readFileSync(new URL('../src/app-api.ts', import.meta.url), 'utf8');
  const calls = [...code.matchAll(/case '((?:GET|POST) [^']+)':/g)].map((match) => match[1]!);
  const org = [...code.matchAll(/method === '(GET|POST)' && org\[2\] === (?:'([^']+)'|undefined)/g)].map((match) => `${match[1]} /api/orgs/:${match[2] ?? ''}`);
  for (const [, name, pattern] of code.matchAll(/const (\w+) = \/\^(.+?)\$\/\.exec\(path\)/g)) {
    const path = pattern!.replaceAll('\\/', '/').replaceAll('([^/]+)', ':');
    const optional = /\(([^)]+)\)\?$/.exec(path);
    const plain = optional ? path.slice(0, optional.index) : path;
    if (name === 'org') {
      expect(new Set(org.map((call) => call.split(' ')[1]!.slice(plain.length)).filter(Boolean)), 'an organization’s calls').toEqual(new Set(optional![1]!.split('|')));
      continue;
    }
    const methods = [...code.matchAll(new RegExp(`if \\(${name} && method === '(GET|POST)'\\)`, 'g'))].map((match) => match[1]!);
    expect(methods.length, name).toBeGreaterThan(0);
    for (const method of methods) for (const end of ['', ...(optional ? optional[1]!.split('|') : [])]) calls.push(`${method} ${plain}${end}`);
  }
  return [...calls, ...org];
}

describe('every call, as everyone', () => {
  it('is in this list: one made without a line here fails', () => {
    expect(new Set(APP.map((row) => row.call))).toEqual(new Set(appCalls()));
    expect(new Set(Object.keys(ROOM))).toEqual(new Set(Object.keys(EDITOR_CALLS)));
  });

  it('gives nothing to anyone who isn’t let in, whatever they ask, and writes nothing', async () => {
    const outside = Object.entries(world.cookies).filter(([who]) => !(who in LET_IN));
    expect(outside).toHaveLength(8);
    const wrong: string[] = [];
    const rooms = Object.entries(ROOM).map(([call, { query = '', body }]): [string, unknown] => [`${call.split(' ')[0]} /api/o/acme/n/openbook/${call.split(' ')[1]}${query}`, body]);
    const calls = [...APP.map((row): [string, unknown] => [`${row.call.split(' ')[0]} ${row.path?.(world, 'dana') ?? row.call.split(' ')[1]}`, typeof row.body === 'function' ? row.body(world, 'dana') : row.body]), ...rooms, ['GET /api/library/ws', undefined], ['GET /api/o/acme/n/openbook/ws', undefined], ['GET /api/o/acme/n/openbook/files/assets/a.png', undefined]] as [string, unknown][];
    for (const [who, cookie] of outside) {
      for (const [call, body] of calls) {
        const { status, text, wrote } = await world.ask(cookie, call, body);
        const leaks = told(undefined, text, call);
        if (![401, 403].includes(status) || wrote || leaks.length) wrong.push(`${who}: ${call} → ${status}, wrote ${wrote}, told ${leaks.join(', ') || 'nothing'}: ${text.slice(0, 200)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('opens for whoever it should and nobody else, a refusal writing nothing and no answer telling what its asker can’t see', async () => {
    const wrong: string[] = [];
    for (const row of APP) {
      for (const who of row.asks ?? EVERYONE) {
        const call = `${row.call.split(' ')[0]} ${row.path?.(world, who) ?? row.call.split(' ')[1]}`;
        const body = typeof row.body === 'function' ? row.body(world, who) : row.body;
        const { status, text, wrote } = await world.ask(world.cookies[who], call, body);
        const error = said(text);
        const answered = row.answer ? row.answer.test(error) : status === 200;
        const away = status >= 400 && TURNED_AWAY.test(error) && !row.answer?.test(error);
        const right = row.may.includes(who) ? answered : away && wrote === 0;
        const leaks = told(who, text, `${call} ${JSON.stringify(body)}`);
        if (!right || leaks.length) wrong.push(`${who} (${row.may.includes(who) ? 'may' : 'may not'}): ${call} ${JSON.stringify(body) ?? ''} → ${status}, wrote ${wrote}, told ${leaks.join(', ') || 'nothing'}: ${text.slice(0, 300)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('answers in each notebook only what the asker’s level there allows, and says nothing of one they can’t see', async () => {
    const wrong: string[] = [];
    for (const book of Object.keys(LEVELS) as Book[]) {
      const [org, name] = world.addresses[book].includes('/') ? world.addresses[book].split('/') : [undefined, world.addresses[book]];
      const at = org ? `/api/o/${org}/n/${name}` : `/api/n/${name}`;
      for (const who of EVERYONE) {
        const level = LEVELS[book][who];
        for (const [sent, { query = '', body: made }] of Object.entries(ROOM)) {
          const [method, path] = sent.split(' ') as [string, string];
          const call = `${method} ${at}/${path}${query}`;
          const body = typeof made === 'function' ? (made as (who: Who) => unknown)(who) : made;
          const { status, text, wrote } = await world.ask(world.cookies[who], call, body);
          const { error = '', denied = false } = (status === 200 ? {} : JSON.parse(text)) as { error?: string; denied?: boolean };
          const unseen = /^(No notebook |You left )/.test(error);
          const right = !level ? unseen && wrote === 0 : can(level, EDITOR_CALLS[sent] as Action) ? !unseen && !denied : status === 403 && denied && wrote === 0;
          const leaks = told(who, text, call);
          if (!right || leaks.length) wrong.push(`${who} (${level ?? 'nothing'} in ${book}): ${call} → ${status}, wrote ${wrote}, told ${leaks.join(', ') || 'nothing'}: ${text.slice(0, 200)}`);
        }
        // Its pictures, and its live connection, which a room in Node can't open but answers.
        for (const path of ['files/assets/none.png', 'ws']) {
          const { text, wrote } = await world.ask(world.cookies[who], `GET ${at}/${path}`);
          if (/^(No notebook |You left )/.test(said(text)) === Boolean(level) || wrote) wrong.push(`${who}: GET ${at}/${path} → ${text}`);
        }
        // Found by its room's own name too, as links from before it moved do.
        const { text: byRoom } = await world.ask(world.cookies[who], `GET /api/n/${world.rooms[book]}/repo`);
        if (/^(No notebook |You left )/.test(said(byRoom)) === Boolean(level)) wrong.push(`${who}: ${world.rooms[book]} by its room → ${byRoom.slice(0, 200)}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

/** Each tool, called so that it does something where it may. */
let sections = 0;
const CALLED: Record<string, (book: Book) => object> = {
  map: () => ({}),
  read: (book) => ({ path: [`${PLANTED[book].toLowerCase()}-plan`] }),
  search: () => ({ query: 'words' }),
  changes: () => ({ since: '#1' }),
  compare: (book) => ({ path: `${PLANTED[book].toLowerCase()}-plan`, from: '#1' }),
  history: () => ({}),
  patch: (book) => ({ path: `${PLANTED[book].toLowerCase()}-plan`, ops: [{ op: 'insert', after: null, type: 'p', text: 'From an AI.' }] }),
  commit: () => ({ message: 'What the AI did' }),
  organize: () => ({ ops: [{ op: 'section', name: `From an AI ${++sections}` }] }),
};

describe('every tool, as everyone’s AI', () => {
  /** Whose words each AI may know: its person's, or for an organization's key what is in its own notebooks. */
  const AIS: { key: string; who?: Who; mode: 'edit' | 'review' | 'read'; only?: Book[] }[] = [
    ...EVERYONE.map((who) => ({ key: who, who, mode: 'edit' as const })),
    { key: 'priya-read', who: 'priya', mode: 'read' },
    { key: 'priya-review', who: 'priya', mode: 'review' },
    { key: 'acme', mode: 'edit', only: ['open', 'shown', 'closed', 'priyas'] },
    { key: 'acme-one', mode: 'edit', only: ['open'] },
    { key: 'beta', mode: 'edit', only: ['betas'] },
  ];

  it('does in each notebook what its person may, and never more; an organization’s key only in its own', async () => {
    expect(new Set(Object.keys(CALLED))).toEqual(new Set(Object.keys(TOOLS)));
    const wrong: string[] = [];
    for (const { key, who, mode, only } of AIS) {
      for (const book of Object.keys(LEVELS) as Book[]) {
        const level = only ? (only.includes(book) ? 'edit' : undefined) : LEVELS[book][who!];
        for (const [name, args] of Object.entries(CALLED)) {
          const readOnly = TOOLS[name as keyof typeof TOOLS].readOnly;
          // By its address, and by its room, which a guess could find.
          for (const notebook of new Set([world.addresses[book], world.rooms[book]])) {
            const sent = { notebook, ...args(book) };
            const { status, text, wrote } = await world.tool(world.keys[key], name, sent);
            const answer = (JSON.parse(text) as { result: { isError?: boolean; content: { text: string }[] } }).result;
            const words = answer.content.map((part) => part.text).join('\n');
            const refused = answer.isError === true;
            const may = Boolean(level) && (readOnly || (mode !== 'read' && can(level, 'write')));
            const right = status === 200 && (may ? !refused || /nothing to commit|No uncommitted|haven’t changed|has no uncommitted/i.test(words) : refused && wrote === 0);
            const leaks = (only ? Object.entries(PLANTED).filter(([other, word]) => !only.includes(other as Book) && words.includes(word)).map(([, word]) => word) : told(who, words, JSON.stringify(sent))).filter((word) => !notebook.toLowerCase().includes(word.toLowerCase()));
            if (!right || leaks.length) wrong.push(`${key} (${level ?? 'nothing'} in ${book}): ${name} ${notebook} → ${refused ? 'refused' : 'done'}, wrote ${wrote}, told ${leaks.join(', ') || 'nothing'}: ${words.slice(0, 300)}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('gets nothing without a key, or with one made up, deleted, or of someone removed', async () => {
    for (const key of [undefined, 'made-up', 'deleted', 'removed']) {
      for (const [name, args] of [...Object.entries(CALLED), ['create_notebook', () => ({ title: 'Mine now' })] as const]) {
        const { status, text, wrote } = await world.tool(key === undefined ? undefined : world.keys[key], name, { notebook: world.addresses.open, ...args('open') });
        // Rex's own key hears that he, by name, isn't in this Quillipi any more.
        const asked = key === 'removed' ? 'openbook, Rex Tanner' : 'openbook';
        expect({ key, name, status, wrote, told: told(undefined, text, asked) }).toEqual({ key, name, status: 401, wrote: 0, told: [] });
      }
    }
  });

  it('makes a notebook only where its person may, and an organization’s key nowhere', async () => {
    const make = async (key: string, args: object) => {
      const { text, wrote } = await world.tool(world.keys[key], 'create_notebook', args);
      const { isError, content } = (JSON.parse(text) as { result: { isError?: boolean; content: { text: string }[] } }).result;
      return isError ? (wrote ? `wrote ${wrote}` : content[0]!.text) : 'made';
    };
    const answers: Record<string, string> = {};
    for (const { key } of AIS) answers[key] = await make(key, { title: `Made by ${key}`, in: 'acme' });
    for (const key of ['dana', 'sana', 'priya']) expect(answers[key], key).toBe('made');
    for (const key of ['gus', 'priya-read', 'priya-review', 'acme', 'acme-one', 'beta', 'lee', 'octo']) expect(answers[key], key).toMatch(/^✗ .*(can’t make notebooks|Guests|No organization "acme" here)/);
    // A Guest has no notebooks of their own here; someone in another organization has.
    expect(await make('gus', { title: 'Mine' })).toMatch(/Guests see only the notebooks shared with them, so they make no notebooks here/);
    expect(await make('lee', { title: 'Mine' })).toBe('made');
  });
});

describe('leaving', () => {
  it('ends it all at once: the same cookie and the same key open nothing more', async () => {
    const at = '/api/o/acme/n/openbook';
    for (const who of ['gus', 'priya', 'sana'] as const) {
      expect((await world.ask(world.cookies[who], `GET ${at}/repo`)).status, who).toBe(200);
      expect((await world.ask(world.cookies[who], `POST /api/orgs/${world.acme}/leave`)).status, who).toBe(200);
      const { status, text } = await world.ask(world.cookies[who], `GET ${at}/repo`);
      expect(status, who).toBe(403);
      expect(told(undefined, text, at), who).toEqual([]);
      const { status: refused, text: why } = await world.tool(world.keys[who], 'read', { notebook: 'acme/openbook', path: ['openbook-plan'] });
      expect(refused === 401 || (JSON.parse(why) as { result: { isError?: boolean } }).result.isError, who).toBe(true);
      expect(why, who).not.toContain('Words of Openbook');
    }
  });
});
