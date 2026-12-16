/**
 * A stand-in for the cloud's Durable Objects in Node: the real library and real notebook rooms,
 * each on its own SQLite database, reaching each other the way the Worker's namespaces do. With a
 * FakeGitHub, every room has its GitHub mirror, and `runAlarms` plays the rooms' alarms.
 */
import { type AgentActor, type AgentRef, type Level, type NotebookSummary, type Person, type ServerMessage, agentActor } from '@inklog/core';
import { DurableStore } from '../src/durable-store.js';
import { answerEditor, levelFrom, personFrom } from '../src/editor-door.js';
import { GitHubApp } from '../src/github.js';
import { Library } from '../src/library.js';
import { Mirror } from '../src/mirror.js';
import { type NewNotebookDetails, NotebookHost, type RoomContext } from '../src/notebook-host.js';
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
  private readonly app?: GitHubApp;

  constructor(private readonly options: FakeCloudOptions = {}) {
    const { github } = options;
    this.clock = options.clock ?? { now: Date.now() };
    if (github) this.app = new GitHubApp({ appId: github.appId, privateKey: github.privateKey, owner: github.owner, fetch: github.fetch, now: this.now });
    this.library = new Library(nodeSql(), {
      rooms: {
        create: (id, details) => this.room(id).host.create(details),
        adopt: (id) => this.room(id).host.adopt(),
        close: async (room, person, code, reason) => void this.closed.push({ room, person, code, reason }),
        access: async (room, person, level, reason) => void this.levels.push({ room, person, level, reason }),
      },
      now: this.now,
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

  /** A room, made on first use as Cloudflare makes a Durable Object. */
  room(id: string): Room {
    let room = this.rooms.get(id);
    if (!room) {
      const owner = this.owner;
      const store = new DurableStore(nodeSql(), OWNER);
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

  private stub(id: string) {
    return {
      runTool: async (notebook: string, agent: AgentRef, tool: string, args: unknown, context: RoomContext = {}) => {
        const actor = agentActor(agent);
        this.calls.push([notebook, actor.agent, tool, args, ...(context.shared ? [context.shared] : [])]);
        this.actors.push(actor);
        this.contexts.push(context);
        return this.options.answer ? this.options.answer(notebook, actor.agent, tool, args) : this.room(notebook).host.runTool(actor, tool, args, context);
      },
      create: (notebook: string, details: NewNotebookDetails) => this.room(notebook).host.create(details),
      adopt: (notebook: string) => this.room(notebook).host.adopt(),
      status: (notebook: string) => this.room(notebook).host.status(),
      retryMirror: async (notebook: string) => this.room(notebook).host.mirror?.retry() ?? 'No mirror.',
      ping: async () => 'ok',
      /** The editor's calls, as the room's Durable Object answers them (editor-door.ts), as the person the Worker names, at the level it says. */
      fetch: async (request: Request) => {
        const person = personFrom(request);
        if (!person) return Response.json({ error: 'Quillipi didn’t say who this is. Sign in again.' }, { status: 403 });
        return answerEditor(this.room(id).host, request, person, levelFrom(request), async () => this.library.instructions(person.id));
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
    directory: async (only?: readonly string[], person?: string) => library.directory(only, person),
    route: async (name?: string, withDirectory?: boolean, caller?: Parameters<Library['route']>[2]) => library.route(name, withDirectory, caller),
    actorFor: async (caller: Parameters<Library['actorFor']>[0]) => library.actorFor(caller),
    access: async (caller: Parameters<Library['access']>[0]) => library.access(caller),
    admit: async (caller: Parameters<Library['admit']>[0]) => library.admit(caller),
    signedIn: async (...args: Parameters<Library['signedIn']>) => library.signedIn(...args),
    setRights: async (...args: Parameters<Library['setRights']>) => library.setRights(...args),
    rights: async (limit?: number, person?: string) => library.rights(limit, person),
    rightsSince: async (since: number | undefined, person?: string) => library.rightsSince(since, person),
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
    slugCheck: async (slug: string) => library.slugCheck(slug),
    makeOrg: async (...args: Parameters<Library['makeOrg']>) => library.makeOrg(...args),
    changeOrg: async (...args: Parameters<Library['changeOrg']>) => library.changeOrg(...args),
    deleteOrg: async (...args: Parameters<Library['deleteOrg']>) => library.deleteOrg(...args),
    auditLog: async (...args: Parameters<Library['auditLog']>) => library.auditLog(...args),
    spaceFor: async (...args: Parameters<Library['spaceFor']>) => library.spaceFor(...args),
    move: (...args: Parameters<Library['move']>) => library.move(...args),
    // Who may do what in a notebook (since 0.10.0)
    accessList: async (...args: Parameters<Library['accessList']>) => library.accessList(...args),
    setMembers: (...args: Parameters<Library['setMembers']>) => library.setMembers(...args),
    grant: (...args: Parameters<Library['grant']>) => library.grant(...args),
    setRules: async (...args: Parameters<Library['setRules']>) => library.setRules(...args),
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
    session: async (...args: Parameters<Library['session']>) => library.session(...args),
    keepPerson: async (...args: Parameters<Library['keepPerson']>) => library.keepPerson(...args),
    signOutEverywhere: (person: string) => library.signOutEverywhere(person),
    alone: async () => library.alone(),
    peopleNames: async () => library.peopleNames(),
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
    peopleNews: async (...args: Parameters<Library['peopleNews']>) => library.peopleNews(...args),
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
