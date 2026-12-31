/**
 * A stand-in for the cloud's Durable Objects in Node: the real library and real notebook rooms,
 * each on its own SQLite database, reaching each other the way the Worker's namespaces do. With a
 * FakeGitHub, every room has its GitHub mirror, and `runAlarms` plays the rooms' alarms.
 */
import { type AgentActor, type AgentRef, type Level, type NotebookSummary, type Person, type ServerMessage, agentActor } from '@inklog/core';
import { DurableStore } from '../src/durable-store.js';
import { answerEditor, levelFrom, personFrom } from '../src/editor-door.js';
import { GitHubApp } from '../src/github.js';
import { type EraseResult, Library } from '../src/library.js';
import { Mirror } from '../src/mirror.js';
import { ERASED_KEY, type NewNotebookDetails, NotebookHost, type RoomContext } from '../src/notebook-host.js';
import type { Settings } from '../src/settings.js';
import type { FakeGitHub } from './fake-github.js';
import { nodeSql } from './node-sql.js';

export const OWNER = { name: 'The Octocat', email: '583231+OctoCat@users.noreply.github.com' };

interface Room {
  host: NotebookHost;
  /** Times the room asked its alarm for, not yet run. */
  alarms: number[];
  /** What the room told its open editors, as the owner's editor hears it, and which editor each message skipped. */
  broadcasts: { message: ServerMessage; except?: unknown }[];
}

export interface FakeCloudOptions {
  github?: FakeGitHub;
  /** The time, which running an alarm moves forward to when it was due. */
  clock?: { now: number };
  /** Answers tool calls in place of the rooms, to test routing alone. */
  answer?: (id: string, agent: string, tool: string, args: unknown) => string;
  /** The Worker's own variables and secrets, which the library sees too and copies when it opens. */
  worker?: Settings;
}

export class FakeCloud {
  readonly library: Library;
  readonly rooms = new Map<string, Room>();
  /** Tool calls that reached a room: notebook, the agent's name, tool, arguments, and the shared instructions when there are some. */
  readonly calls: unknown[][] = [];
  /** Who made each call that reached a room, in the same order: the agent's name and its connection. */
  readonly actors: AgentActor[] = [];
  /** What the library added to each call that reached a room, in the same order. */
  readonly contexts: RoomContext[] = [];
  readonly reports: { id: string; summary: NotebookSummary }[] = [];
  /** How many times the Worker asked the library for the settings it doesn't hold. */
  settingsAsked = 0;
  /** One person's live connections the library closed in a room, saying why (since 0.9.1). */
  readonly closed: { room: string; person: string; code: number; reason: string }[] = [];
  /** One person's new level the library told a room, or none, with why (since 0.10.0). */
  readonly levels: { room: string; person: string; level: Level | undefined; reason: string }[] = [];
  /** Rooms whose every live connection the library closed, saying why (since 0.10.3): their notebook was deleted. */
  readonly closedAll: { room: string; code: number; reason: string }[] = [];
  /** The library's database, as `library`, and each room's, by its ID. */
  readonly databases = new Map<string, ReturnType<typeof nodeSql>>();
  /** Rooms erased, in order, and the times the library asked its alarm for (since 0.10.3). */
  readonly erased: string[] = [];
  readonly libraryAlarms: number[] = [];
  private readonly app?: GitHubApp;

  constructor(private readonly options: FakeCloudOptions = {}) {
    const { github } = options;
    this.clock = options.clock ?? { now: Date.now() };
    if (github) this.app = new GitHubApp({ appId: github.appId, privateKey: github.privateKey, owner: github.owner, fetch: github.fetch, now: this.now });
    this.library = new Library(this.database('library'), {
      rooms: {
        create: (id, details) => this.room(id).host.create(details),
        adopt: (id) => this.room(id).host.adopt(),
        close: async (room, person, code, reason) => void this.closed.push({ room, person, code, reason }),
        access: async (room, person, level, reason) => void this.levels.push({ room, person, level, reason }),
        closeAll: async (room, code, reason) => void this.closedAll.push({ room, code, reason }),
        erase: (room, force) => this.eraseRoom(room, force),
      },
      now: this.now,
      schedule: async (time) => void this.libraryAlarms.push(time),
    });
    // As the library's Durable Object does when it opens (library-object.ts).
    this.library.keepSettings(options.worker ?? {});
  }

  readonly clock: { now: number };
  readonly now = (): number => this.clock.now;

  /** The Worker's bindings for the library and the rooms. */
  get bindings(): { LIBRARY: unknown; NOTEBOOK: unknown } {
    const library = this.library;
    return {
      LIBRARY: {
        idFromName: (name: string) => name,
        get: () =>
          remote({
            ...libraryStub(library),
            settings: async () => {
              this.settingsAsked++;
              return library.settings();
            },
            settingsView: async () => library.settingsView(this.options.worker ?? {}),
          }),
      },
      NOTEBOOK: { idFromName: (name: string) => name, get: (id: string) => remote(this.stub(id)) },
    };
  }

  /** The rooms' own person, as the room's Durable Object makes it from the settings: the owner, with their GitHub number when set (notebook-object.ts). */
  get owner(): Person {
    const { GITHUB_USER_ID: id, GITHUB_USER_LOGIN: login } = this.options.worker ?? {};
    return { ...OWNER, ...(id ? { id } : {}), ...(login ? { login } : {}) };
  }

  private database(name: string): ReturnType<typeof nodeSql> {
    const made = nodeSql();
    this.databases.set(name, made);
    return made;
  }

  /** How many rows have been written so far, in the library and every room: the same after a call that changed nothing. */
  writes(): number {
    let rows = 0;
    for (const sql of this.databases.values()) rows += Number(sql.exec('SELECT total_changes() AS n').toArray()[0]!.n);
    return rows;
  }

  /** A room, made on first use as Cloudflare makes a Durable Object. */
  room(id: string): Room {
    let room = this.rooms.get(id);
    if (!room) {
      const owner = this.owner;
      const store = new DurableStore(this.database(id), OWNER);
      const alarms: number[] = [];
      const broadcasts: Room['broadcasts'] = [];
      const schedule = async (time: number) => void alarms.push(time);
      const mirror = this.app && new Mirror({ app: this.app, store, notebook: id, schedule, now: this.now, description: async () => 'A test notebook' });
      const host = new NotebookHost(store, id, owner, mirror, {
        report: async (summary) => {
          this.reports.push({ id, summary });
          this.library.update(id, summary);
        },
        schedule,
        broadcast: (update, except) => void broadcasts.push({ message: update(owner), except }),
        reviewed: async (person, answer) => this.library.reviewed(id, person, answer),
        wordsKept: async (person, words) => this.library.wordsKept(id, person, words),
        now: this.now,
      });
      room = { host, alarms, broadcasts };
      this.rooms.set(id, room);
    }
    return room;
  }

  /**
   * Runs the rooms' alarms in time order until none is due by `until`, moving the clock to each,
   * as Cloudflare would. A room has one alarm: when it rings, everything it was asked for is
   * cleared, and the room asks again for whatever is still to do.
   */
  async runAlarms(until = Infinity): Promise<void> {
    for (let round = 0; round < 500; round++) {
      const next = [...this.rooms.values()].filter((room) => room.alarms.length).sort((a, b) => Math.min(...a.alarms) - Math.min(...b.alarms))[0];
      if (!next || Math.min(...next.alarms) > until) return;
      this.clock.now = Math.max(this.clock.now, Math.min(...next.alarms));
      next.alarms.length = 0;
      await next.host.alarm();
    }
    throw new Error('The alarms kept asking for more.');
  }

  /**
   * Erases a room as its Durable Object does (notebook-object.ts, erase): once GitHub has every
   * commit, or with `force`; the room is then a fresh store holding only the mark, as Cloudflare's is
   * after deleteAll.
   */
  async eraseRoom(id: string, force: boolean): Promise<EraseResult> {
    const room = this.rooms.get(id);
    const done = room?.host.erased();
    if (done) return { erased: true, onGitHub: done.onGitHub };
    const check = room ? room.host.eraseCheck(force) : { erase: true as const, onGitHub: false };
    if ('waiting' in check) return check;
    await room?.host.settleBeforeErase();
    const store = new DurableStore(nodeSql(), OWNER);
    store.setMeta(ERASED_KEY, JSON.stringify({ at: this.now(), onGitHub: check.onGitHub }));
    this.rooms.set(id, { host: new NotebookHost(store, id, this.owner, undefined, { now: this.now }), alarms: [], broadcasts: [] });
    this.erased.push(id);
    return { erased: true, onGitHub: check.onGitHub };
  }

  private stub(id: string) {
    return {
      runTool: async (notebook: string, agent: AgentRef, tool: string, args: unknown, context: RoomContext = {}) => {
        const actor = agentActor(agent);
        // The person's own instructions for every notebook, when there are any, as the room got them before 0.11.0; the rest is in `contexts`.
        const shared = typeof context.shared === 'string' ? context.shared : context.shared?.person?.text;
        this.calls.push([notebook, actor.agent, tool, args, ...(shared ? [shared] : [])]);
        this.actors.push(actor);
        this.contexts.push(context);
        return this.options.answer ? this.options.answer(notebook, actor.agent, tool, args) : this.room(notebook).host.runTool(actor, tool, args, context);
      },
      create: (notebook: string, details: NewNotebookDetails) => this.room(notebook).host.create(details),
      adopt: (notebook: string) => this.room(notebook).host.adopt(),
      status: (notebook: string) => this.room(notebook).host.status(),
      retryMirror: async (notebook: string) => this.room(notebook).host.mirror?.retry() ?? 'No mirror.',
      closeAll: async (code: number, reason: string) => void this.closedAll.push({ room: id, code, reason }),
      erase: (notebook: string, force: boolean) => this.eraseRoom(notebook, force),
      ping: async () => 'ok',
      /** The editor's calls, as the room's Durable Object answers them (editor-door.ts), as the person the Worker names, at the level it says. */
      fetch: async (request: Request) => {
        const person = personFrom(request);
        if (!person) return Response.json({ error: 'Quillipi didn’t say who this is. Sign in again.' }, { status: 403 });
        return answerEditor(this.room(id).host, request, person, levelFrom(request), async () => this.library.hostInstructionsFor(person.id ?? '', id));
      },
    };
  }
}

/**
 * Calls to another object, as Cloudflare makes them: an Error thrown there arrives as a plain
 * Error with the same message, its class lost, so the Worker can't tell a refusal by its class
 * here either (since 0.10.2). Anything else thrown arrives as it was.
 */
function remote<T extends object>(stub: T): T {
  const calls = Object.entries(stub).map(([name, method]) => [
    name,
    async (...args: unknown[]) => {
      try {
        return await (method as (...args: unknown[]) => unknown)(...args);
      } catch (error) {
        throw error instanceof Error ? new Error(error.message) : error;
      }
    },
  ]);
  return Object.fromEntries(calls) as T;
}

/** The library as the Worker reaches it: every call answered later, as a call to another object is. */
function libraryStub(library: Library) {
  return {
    directory: async (...args: Parameters<Library['directory']>) => library.directory(...args),
    route: async (name?: string, withDirectory?: boolean, caller?: Parameters<Library['route']>[2]) => library.route(name, withDirectory, caller),
    actorFor: async (caller: Parameters<Library['actorFor']>[0]) => library.actorFor(caller),
    access: async (caller: Parameters<Library['access']>[0]) => library.access(caller),
    admit: async (caller: Parameters<Library['admit']>[0]) => library.admit(caller),
    signedIn: async (...args: Parameters<Library['signedIn']>) => library.signedIn(...args),
    setRights: async (...args: Parameters<Library['setRights']>) => library.setRights(...args),
    rights: async (limit?: number, person?: string) => library.rights(limit, person),
    disconnected: async (person: string, id: string) => library.disconnected(person, id),
    countKv: async (used: Parameters<Library['countKv']>[0]) => library.countKv(used),
    kvToday: async () => library.kvToday(),
    agents: async (...args: Parameters<Library['agents']>) => library.agents(...args),
    connection: async (person: string, id: string) => library.connection(person, id),
    renameConnection: async (...args: Parameters<Library['renameConnection']>) => library.renameConnection(...args),
    keys: async (person: string) => library.keys(person),
    makeKey: async (...args: Parameters<Library['makeKey']>) => library.makeKey(...args),
    deleteKey: async (person: string, id: string) => library.deleteKey(person, id),
    keyCaller: async (secret: string) => library.keyCaller(secret),
    create: (details: Parameters<Library['create']>[0]) => library.create(details),
    add: (details: Parameters<Library['add']>[0]) => library.add(details),
    cards: async () => library.cards(),
    card: async (id: string) => library.card(id),
    openFor: async (person: string, address: string) => library.openFor(person, address),
    cardsFor: async (person: string) => library.cardsFor(person),
    orgsOf: async (person: string) => library.orgsOf(person),
    slugCheck: async (person: string, slug: string) => library.slugCheck(person, slug),
    makeOrg: async (...args: Parameters<Library['makeOrg']>) => library.makeOrg(...args),
    changeOrg: async (...args: Parameters<Library['changeOrg']>) => library.changeOrg(...args),
    deleteOrg: (...args: Parameters<Library['deleteOrg']>) => library.deleteOrg(...args),
    // Deleting (since 0.10.3)
    deletePreview: async (...args: Parameters<Library['deletePreview']>) => library.deletePreview(...args),
    deleteNotebook: (...args: Parameters<Library['deleteNotebook']>) => library.deleteNotebook(...args),
    orgDeletePreview: async (...args: Parameters<Library['orgDeletePreview']>) => library.orgDeletePreview(...args),
    deletedFor: async (person: string) => library.deletedFor(person),
    restore: (...args: Parameters<Library['restore']>) => library.restore(...args),
    eraseDue: (at?: number) => library.eraseDue(at),
    mayManage: async (person: string, room: string) => library.mayManage(person, room),
    auditLog: async (...args: Parameters<Library['auditLog']>) => library.auditLog(...args),
    spaceFor: async (...args: Parameters<Library['spaceFor']>) => library.spaceFor(...args),
    move: (...args: Parameters<Library['move']>) => library.move(...args),
    // Who may do what in a notebook (since 0.10.0)
    accessList: async (...args: Parameters<Library['accessList']>) => library.accessList(...args),
    setMembers: (...args: Parameters<Library['setMembers']>) => library.setMembers(...args),
    grant: (...args: Parameters<Library['grant']>) => library.grant(...args),
    setRules: async (...args: Parameters<Library['setRules']>) => library.setRules(...args),
    // AIs in teams (since 0.11.0)
    setAiRules: async (...args: Parameters<Library['setAiRules']>) => library.setAiRules(...args),
    setNotebookAi: async (...args: Parameters<Library['setNotebookAi']>) => library.setNotebookAi(...args),
    // Review (since 0.13.0)
    setReview: async (...args: Parameters<Library['setReview']>) => library.setReview(...args),
    orgAis: async (...args: Parameters<Library['orgAis']>) => library.orgAis(...args),
    // An organization's own keys (since 0.11.2)
    makeOrgKey: async (...args: Parameters<Library['makeOrgKey']>) => library.makeOrgKey(...args),
    changeOrgKey: async (...args: Parameters<Library['changeOrgKey']>) => library.changeOrgKey(...args),
    deleteOrgKey: async (...args: Parameters<Library['deleteOrgKey']>) => library.deleteOrgKey(...args),
    orgInstructions: async (...args: Parameters<Library['orgInstructions']>) => library.orgInstructions(...args),
    setOrgInstructions: async (...args: Parameters<Library['setOrgInstructions']>) => library.setOrgInstructions(...args),
    hostInstructionsFor: async (...args: Parameters<Library['hostInstructionsFor']>) => library.hostInstructionsFor(...args),
    // Guests (since 0.10.2)
    mayShareWithGuestsIn: async (...args: Parameters<Library['mayShareWithGuestsIn']>) => library.mayShareWithGuestsIn(...args),
    shareWith: (...args: Parameters<Library['shareWith']>) => library.shareWith(...args),
    shareInvite: async (...args: Parameters<Library['shareInvite']>) => library.shareInvite(...args),
    visit: async (person: string) => library.visit(person),
    archive: async (id: string, archived: boolean, person?: string) => library.archive(id, archived, person),
    setDefault: async (id: string, person?: string) => library.setDefault(id, person),
    instructions: async (person?: string) => library.instructions(person),
    setInstructions: async (text: string, person?: string) => library.setInstructions(text, person),
    // Who may come in, and the people joining (since 0.9.1)
    standing: async (person: string) => library.standing(person),
    lastOrgDeleted: async (person: string) => library.lastOrgDeleted(person),
    session: async (...args: Parameters<Library['session']>) => library.session(...args),
    levelNow: async (...args: Parameters<Library['levelNow']>) => library.levelNow(...args),
    keepPerson: async (...args: Parameters<Library['keepPerson']>) => library.keepPerson(...args),
    signOutEverywhere: (person: string) => library.signOutEverywhere(person),
    alone: async () => library.alone(),
    peopleNames: async (whose: string) => library.peopleNames(whose),
    aisOf: async (person: string) => library.aisOf(person),
    orgPeople: async (...args: Parameters<Library['orgPeople']>) => library.orgPeople(...args),
    invitePeople: async (...args: Parameters<Library['invitePeople']>) => library.invitePeople(...args),
    inviteLink: async (...args: Parameters<Library['inviteLink']>) => library.inviteLink(...args),
    cancelInvite: async (...args: Parameters<Library['cancelInvite']>) => library.cancelInvite(...args),
    inviteView: async (id: string) => library.inviteView(id),
    waiting: async (person: string) => library.waiting(person),
    join: async (...args: Parameters<Library['join']>) => library.join(...args),
    decline: async (...args: Parameters<Library['decline']>) => library.decline(...args),
    setRole: (...args: Parameters<Library['setRole']>) => library.setRole(...args),
    removePerson: (...args: Parameters<Library['removePerson']>) => library.removePerson(...args),
    leave: (...args: Parameters<Library['leave']>) => library.leave(...args),
    inbox: async (person: string) => library.inbox(person),
    lettersOf: async (person: string, which: Parameters<Library['lettersOf']>[1]) => library.lettersOf(person, which),
    readLetters: async (person: string, id?: number) => library.readLetters(person, id),
    aiConnected: async () => library.aiConnected(),
    appVisibility: async () => library.appVisibility(),
    keepAppVisibility: async (seen: Parameters<Library['keepAppVisibility']>[0]) => library.keepAppVisibility(seen),
    firstAi: async () => library.firstAi(),
    noteAiConnected: async (name?: string) => library.noteAiConnected(name),
    startSetup: async (record: Parameters<Library['startSetup']>[0]) => library.startSetup(record),
    setup: async (id: string) => library.setup(id),
    saveSetup: async (id: string, record: Parameters<Library['saveSetup']>[1]) => library.saveSetup(id, record),
    endSetup: async (id: string) => library.endSetup(id),
    finishSetup: async (id: string, settings: Settings) => library.finishSetup(id, settings),
    admitSignIn: async (visitor: string) => library.admitSignIn(visitor),
    ping: async () => 'ok',
    /** Home's live connection needs a real Durable Object; here it says so. */
    fetch: async () => new Response('Live connections are tested under wrangler dev.', { status: 426 }),
  };
}
