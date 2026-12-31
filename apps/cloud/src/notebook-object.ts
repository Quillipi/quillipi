/**
 * The Durable Object that holds one notebook. Cloudflare runs exactly one instance of it per
 * notebook name, anywhere in the world, so it is the notebook's single owner, as one engine per
 * folder is on the laptop. Its SQLite database keeps the notebook when the object sleeps, and its
 * alarm runs the GitHub mirror's steps in the background.
 *
 * The editor reaches it at /api/n/<id>/… (the Worker checks the browser's sign-in first, and says
 * whose request it is and their level here, editor-door.ts): its calls through fetch, and its live
 * connection as a WebSocket that hibernates. Each live connection keeps its person through a nap (its
 * attachment) and is tagged with them, so one person's connections can be found (since 0.8.0), and
 * keeps their level, which the library changes at once when their access changes (since 0.10.0), and
 * says again as the connection opens (since 0.14.0), so nothing above it is ever saved. While a room
 * naps, its memory goes but the connections stay open; the next message wakes it and the engine
 * opens again, and saves based on versions from before are answered as stale (engine.ts), so no
 * words are lost.
 *
 * Its settings (who its commits are made as, and the GitHub App for its mirror) are read when it
 * wakes: the Worker's own variables, and from the library what they don't hold (settings.ts).
 *
 * Since 0.10.3 (step T3c) a deleted notebook's open pages all close when it is deleted, and after its
 * 30 days in Recently deleted the library's alarm asks the room to erase itself: every byte of its
 * storage goes, its alarm too, and one mark stays, so it never holds a notebook again.
 *
 * Since 0.12.0 (step T5a) each live connection's attachment also keeps where its page is, and the
 * room passes on between pages who is where, their text cursors and their live words (presence.ts),
 * before any of it reaches the notebook's engine, which those messages never need.
 */
import { type AgentRef, CLOSE_NO_ACCESS, CLOSE_SIGNED_OUT, type Caret, type Level, type Person, type ServerMessage, isLevel, parseMeta, readLiveMessage } from '@inklog/core';
import { LAYOUT, type Update } from '@inklog/engine';
import { DurableObject } from 'cloudflare:workers';
import { DurableStore, durableSql } from './durable-store.js';
import { answerEditor, asPerson, issuedFrom, levelFrom, personFrom } from './editor-door.js';
import type { Env } from './env.js';
import { GitHubApp } from './github.js';
import { type EraseResult, LIBRARY_NAME, SIGNED_OUT_REASON, closeReason } from './library.js';
import { Mirror } from './mirror.js';
import { ERASED_KEY, type NewNotebookDetails, NotebookHost, type NotebookStatus, type RoomContext } from './notebook-host.js';
import { type Page, type PageSocket, RoomPresence } from './presence.js';
import { withSettings } from './settings.js';

/** The object remembers which notebook it holds, so its alarm knows. */
const NAME_KEY = 'notebook';
/** Who an erased room's store would commit as: nobody, since it never commits again. */
const ERASED_PERSON: Person = { name: 'Quillipi', email: 'noreply@quillipi.app' };

export class NotebookObject extends DurableObject<Env> {
  /** The room's store and settings, and the notebook's host, each made once while the room is awake. */
  private opened?: Promise<{ store: DurableStore; env: Env }>;
  private hosted?: Promise<NotebookHost>;
  /** Who is where (since 0.12.0), made on the first message while awake; and each connection as it sees one, the same object every time. */
  private presence?: RoomPresence;
  private pageSockets = new WeakMap<WebSocket, PageSocket>();

  /** Runs an agent's tool call on the notebook, as its connection, with what the library adds: its person's instructions for every notebook, and the notebooks for map. */
  async runTool(notebook: string, agent: AgentRef, tool: string, args: unknown, context: RoomContext = {}): Promise<string> {
    return (await this.hostFor(notebook)).runTool(agent, tool, args, context);
  }

  /** Starts a new notebook in this room; the library calls it from New notebook. */
  async create(notebook: string, details: NewNotebookDetails): Promise<'made' | 'taken'> {
    return (await this.hostFor(notebook)).create(details);
  }

  /** Links this room to the notebook's repo already on GitHub; the library calls it. */
  async adopt(notebook: string): Promise<string> {
    return (await this.hostFor(notebook)).adopt();
  }

  async status(notebook: string): Promise<NotebookStatus> {
    return (await this.hostFor(notebook)).status();
  }

  /** Lets a stopped or waiting mirror carry on at once. */
  async retryMirror(notebook: string): Promise<string> {
    const { mirror } = await this.hostFor(notebook);
    return mirror ? mirror.retry() : 'The GitHub mirror is not set up here: the GitHub App, its private key and the organization for notebooks are needed.';
  }

  /** The editor's calls and its live connection, at /api/n/<id>/…, by the person the Worker names, at the level it says. */
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const [encoded, ...rest] = url.pathname.slice('/api/n/'.length).split('/');
    const notebook = decodeURIComponent(encoded ?? '');
    const person = personFrom(request);
    if (!person) return Response.json({ error: 'Quillipi didn’t say who this is. Sign in again.' }, { status: 403 });
    const level = levelFrom(request);
    const host = await this.hostFor(notebook);
    if (rest.join('/') === 'ws') {
      if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return Response.json({ error: 'Open this as a WebSocket.' }, { status: 426 });
      const { 0: client, 1: server } = new WebSocketPair();
      // Tagged with the notebook, so a message that wakes the room knows which one it is for, and
      // with its person, whose it stays through naps in its attachment, with their level, and (since
      // 0.12.0) the room's name for the page and when it came, for who is where.
      this.ctx.acceptWebSocket(server, [notebook, personTag(person)]);
      const conn = pageId();
      server.serializeAttachment({ person, level, conn, id: conn, since: Date.now() } satisfies Attachment);
      this.presenceFor(notebook).opened(this.pageSocket(server));
      this.ctx.waitUntil(this.askAgain(notebook, server, person, level, issuedFrom(request)));
      return new Response(null, { status: 101, webSocket: client });
    }
    // A person's AI instructions for every notebook are theirs alone (since 0.9.1), so the editor shows each person their own,
    // with the organization's and each signed (since 0.11.0), as their AIs get them.
    return answerEditor(host, request, person, level, () => this.library().hostInstructionsFor(person.id ?? '', notebook));
  }

  /**
   * Asks the library what the person of a live connection that just opened may do here (since 0.14.0).
   * The Worker asked before it opened, and a change made in between was told to the connections open
   * then, not to this one, which would have kept what they no longer have. If the library can't say,
   * it closes, and the page opens another.
   */
  private async askAgain(notebook: string, socket: WebSocket, person: Person, level: Level, issued: number): Promise<void> {
    try {
      const now = await this.library().levelNow(person.id ?? '', issued, notebook);
      if (now.signedOut) endConnection(socket, CLOSE_SIGNED_OUT, SIGNED_OUT_REASON);
      else if (now.level !== level) await this.accessFor(person.id ?? '', now.level, 'You can’t open this notebook any more.');
    } catch (error) {
      console.error('Could not ask again what someone may do here:', error);
      endConnection(socket, 1013, 'Quillipi is starting anew. Open the notebook again.');
    }
  }

  /**
   * One person's level here changed (since 0.10.0): their live connections keep the new one and hear
   * the notebook's info with it at once, so their pages turn read-only or gain editing; with none,
   * they close, saying why, and their editor keeps any unsaved words on the device.
   */
  async accessFor(person: string, level: Level | undefined, reason: string): Promise<void> {
    const sockets = this.ctx.getWebSockets(`person:${person}`);
    if (!sockets.length) return;
    if (!level) return this.closeFor(person, CLOSE_NO_ACCESS, reason);
    const [notebook] = this.ctx.getTags(sockets[0]!);
    const host = notebook ? await this.hostFor(notebook) : undefined;
    for (const socket of sockets) {
      const page = pageOf(socket);
      if (!page || !host) continue;
      try {
        // Where the page is stays as it was (since 0.12.0); only the level is new.
        socket.serializeAttachment({ ...page, level } satisfies Attachment);
        socket.send(JSON.stringify({ type: 'repo', info: await host.info(page.person, level) } satisfies ServerMessage));
      } catch {
        // closed while it changed
      }
    }
    // Everyone hears whether they only view now: their cursor stays, and their typing makes nothing wait.
    if (notebook) this.presenceFor(notebook).levelChanged();
  }

  /**
   * Closes one person's live connections here, saying why (since 0.9.1): they left or were removed
   * from the notebook's organization, or signed out everywhere. Their editor stops reconnecting and
   * keeps their unsaved words on the device.
   */
  async closeFor(person: string, code: number, reason: string): Promise<void> {
    for (const socket of this.ctx.getWebSockets(`person:${person}`)) endConnection(socket, code, reason);
  }

  /** Closes every live connection here, saying why (since 0.10.3): its notebook was deleted. Their editors keep unsaved words on the device. */
  async closeAll(code: number, reason: string): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) endConnection(socket, code, reason);
  }

  /**
   * Erases this deleted notebook's room (since 0.10.3), when the library's alarm asks, after its 30
   * days in Recently deleted: once GitHub has every commit on its way there, or with `force`, a week
   * later, whatever its backup; else it says what it waits for. Its storage goes whole, its alarm
   * with it, and one mark stays, so the room never starts, imports or serves a notebook again. Asked
   * again, it answers as it did the first time.
   */
  async erase(notebook: string, force: boolean): Promise<EraseResult> {
    const host = await this.hostFor(notebook);
    const done = host.erased();
    if (done) return { erased: true, onGitHub: done.onGitHub };
    const check = host.eraseCheck(force);
    if ('waiting' in check) return check;
    await this.closeAll(CLOSE_NO_ACCESS, 'This notebook was deleted.');
    await host.settleBeforeErase();
    this.hosted = undefined;
    this.opened = undefined;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    const store = new DurableStore(durableSql(this.ctx.storage), ERASED_PERSON);
    store.setMeta(NAME_KEY, notebook);
    store.setMeta(ERASED_KEY, JSON.stringify({ at: Date.now(), onGitHub: check.onGitHub }));
    return { erased: true, onGitHub: check.onGitHub };
  }

  /**
   * A message from an open editor: a save, answered on the same connection, or the typing signal, as
   * its person; or (since 0.12.0) where its page is, its person's cursor or their live words, which
   * the room passes on to the others without opening the notebook (presence.ts). The typing signal
   * goes to both: the others' pages, and the engine, which keeps AIs off the block. A connection that
   * was closed is nobody's (endConnection), so what a page still sends on it is heard no more.
   */
  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const [notebook] = this.ctx.getTags(socket);
    if (!notebook) return;
    const person = personOf(socket);
    if (!person) return endConnection(socket, 1008, 'Open the notebook again.');
    const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
    const parsed = parseJson(text) as { type?: unknown; section?: unknown; blocks?: unknown } | undefined;
    const live = readLiveMessage(parsed);
    if (live) return this.presenceFor(notebook).receive(this.pageSocket(socket), live);
    if (parsed?.type === 'typing') this.presenceFor(notebook).typing(this.pageSocket(socket), parsed.section, parsed.blocks);
    await (await this.hostFor(notebook)).editorMessage(text, socket, person, levelOf(socket), (reply) => socket.send(JSON.stringify(reply)));
  }

  /**
   * Closes our side as the other closed theirs. 1005 (closed with no code) can't be sent back, so
   * it is answered 1000; 1006 says the connection dropped without a word, such as a phone losing its
   * network, and there is nothing left to answer, so nothing is sent (before 0.10.0 sending it threw).
   * Everyone else hears who is left (since 0.12.0).
   */
  override async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    if (code !== 1006) socket.close(code === 1005 ? 1000 : code, 'Closed');
    this.gone(socket);
  }

  /** A connection that failed is gone too, for who is where. */
  override async webSocketError(socket: WebSocket): Promise<void> {
    this.gone(socket);
  }

  private gone(socket: WebSocket): void {
    const [notebook] = this.ctx.getTags(socket);
    if (notebook) this.presenceFor(notebook).closed(this.pageSocket(socket));
  }

  /** Who is where in this room, with the library told who has it open, for Home's tiles (since 0.12.0). */
  private presenceFor(notebook: string): RoomPresence {
    this.presence ??= new RoomPresence({
      sockets: () => this.ctx.getWebSockets().map((socket) => this.pageSocket(socket)),
      report: (here) => this.library().here(notebook, here),
      reported: () => this.ctx.storage.kv.get<{ people: string; until: number }>(HERE_REPORTED_KEY),
      remember: (reported) => {
        if (reported) this.ctx.storage.kv.put(HERE_REPORTED_KEY, reported);
        else this.ctx.storage.kv.delete(HERE_REPORTED_KEY);
      },
    });
    return this.presence;
  }

  /** One connection as presence.ts sees it: its page, from its attachment, and the same object each time, so it can be told apart. */
  private pageSocket(socket: WebSocket): PageSocket {
    let found = this.pageSockets.get(socket);
    if (!found) {
      found = {
        page: () => pageOf(socket),
        keep: (page) => {
          try {
            socket.serializeAttachment(page satisfies Attachment);
          } catch {
            // closed while it moved
          }
        },
        send: (text) => socket.send(text),
      };
      this.pageSockets.set(socket, found);
    }
    return found;
  }

  /** Proves the object and its database answer, for /status. */
  async ping(): Promise<string> {
    this.ctx.storage.sql.exec('SELECT 1').toArray();
    return 'ok';
  }

  /** Runs the mirror's next step (making the repo, an import or a push), and a report that is due. */
  async alarm(): Promise<void> {
    const { store } = await this.open();
    const notebook = store.getMeta(NAME_KEY);
    if (notebook) await (await this.hostFor(notebook)).alarm();
  }

  /** The notebook's host, made on the first call while awake; two calls at once share it. */
  private async hostFor(notebook: string): Promise<NotebookHost> {
    this.hosted ??= this.makeHost(notebook).catch((error: unknown) => {
      this.hosted = undefined; // let the next call try again
      throw error;
    });
    const host = await this.hosted;
    if (host.name !== notebook) throw new Error(`This object holds "${host.name}", not "${notebook}".`);
    return host;
  }

  private async makeHost(notebook: string): Promise<NotebookHost> {
    const { store, env } = await this.open();
    const saved = store.getMeta(NAME_KEY);
    if (saved && saved !== notebook) throw new Error(`This object holds "${saved}", not "${notebook}".`);
    if (!saved) store.setMeta(NAME_KEY, notebook);
    const library = this.library();
    return new NotebookHost(store, notebook, ownerOf(env), this.mirrorFor(env, store, notebook), {
      report: (summary) => library.update(notebook, summary),
      schedule: (time) => this.wakeAt(time),
      broadcast: (update, except) => this.broadcast(update, except),
      reviewed: (person, answer) => library.reviewed(notebook, person, answer),
      wordsKept: (person, words) => library.wordsKept(notebook, person, words),
    });
  }

  /** The room's settings and its store, which makes commits as Quillipi's owner. */
  private open(): Promise<{ store: DurableStore; env: Env }> {
    this.opened ??= withSettings(this.env, () => this.library().settings())
      .then((env) => ({ env, store: new DurableStore(durableSql(this.ctx.storage), ownerOf(env)) }))
      .catch((error: unknown) => {
        this.opened = undefined; // let the next call try again
        throw error;
      });
    return this.opened;
  }

  private library() {
    return this.env.LIBRARY.get(this.env.LIBRARY.idFromName(LIBRARY_NAME));
  }

  /**
   * Tells every open editor but `except`, each as its person sees it at their level, worked out once
   * per person and level. A connection that has gone, or that has no person, is skipped; Cloudflare
   * closes it.
   */
  private broadcast(update: Update, except?: unknown): void {
    const texts = new Map<string, string>();
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except) continue;
      const person = personOf(socket);
      if (!person) continue;
      const level = levelOf(socket);
      const tag = `${personTag(person)} ${level}`;
      const text = texts.get(tag) ?? JSON.stringify(update(person, level) satisfies ServerMessage);
      texts.set(tag, text);
      try {
        socket.send(text);
      } catch {
        // closed while sending
      }
    }
  }

  /** The object has one alarm; keep whichever time comes first. */
  private async wakeAt(time: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > time) await this.ctx.storage.setAlarm(time);
  }

  /** The GitHub mirror, when the GitHub App, its key and the organization for notebooks are set. */
  private mirrorFor(env: Env, store: DurableStore, notebook: string): Mirror | undefined {
    const { GITHUB_APP_ID: appId, GITHUB_APP_PRIVATE_KEY: privateKey, GITHUB_OWNER: owner } = env;
    if (!appId || !privateKey || !owner) return undefined;
    return new Mirror({
      app: new GitHubApp({ appId, privateKey, owner, api: env.GITHUB_API }),
      store,
      notebook,
      // The repo's description on GitHub: the notebook's line about what it is for, as it was made.
      description: async () => parseMeta(await store.read(LAYOUT.meta)).about ?? '',
      schedule: (time) => this.wakeAt(time),
    });
  }
}

/**
 * The notebook's own person in a room: Quillipi's owner, who must be known by now, with their GitHub
 * number and username, by which its engine knows them (since 0.8.0).
 */
function ownerOf(env: Env): Person {
  const { OWNER_NAME: name, OWNER_EMAIL: email, GITHUB_USER_ID: id, GITHUB_USER_LOGIN: login } = env;
  if (!name || !email) throw new Error('Quillipi isn’t set up yet: who owns it (OWNER_NAME and OWNER_EMAIL) isn’t known.');
  return { name, email, ...(id ? { id } : {}), ...(login ? { login } : {}) };
}

/**
 * What a live connection keeps through a room's nap: whose it is (since 0.8.0), and their level here
 * (since 0.10.0); and (since 0.12.0) the room's name for its page, when it came, and where it is,
 * with its person's cursor (presence.ts's Page). Well under the 2 KB an attachment may hold.
 */
type Attachment = Page;

/** Where the room keeps what it last told the library about who has the notebook open (since 0.12.0). */
const HERE_REPORTED_KEY = 'here-reported';

function attachmentOf(socket: WebSocket): Partial<Attachment> {
  return (socket.deserializeAttachment() as Partial<Attachment> | null) ?? {};
}

/**
 * Closes a live connection for good: it is nobody's from then on (since 0.14.0). A page closes its side
 * in answer, but a program made to look like one may not, and would else go on as the person it was.
 */
function endConnection(socket: WebSocket, code: number, reason: string): void {
  try {
    socket.serializeAttachment(null);
    socket.close(code, closeReason(reason));
  } catch {
    // already closed
  }
}

/** A live connection's person, from its attachment; undefined for one that was closed. */
function personOf(socket: WebSocket): Person | undefined {
  return asPerson(attachmentOf(socket).person);
}

/**
 * A live connection's page, for who is where (since 0.12.0): one connected before 0.12.0 has no name
 * for it yet, so it gets one now, kept from then on.
 */
function pageOf(socket: WebSocket): Page | undefined {
  const attachment = attachmentOf(socket);
  const person = asPerson(attachment.person);
  if (!person) return undefined;
  const conn = typeof attachment.conn === 'string' ? attachment.conn : pageId();
  const page: Page = { person, level: levelOf(socket), conn, id: typeof attachment.id === 'string' ? attachment.id : conn, since: typeof attachment.since === 'number' ? attachment.since : Date.now() };
  if (attachment.said) page.said = true;
  if (typeof attachment.section === 'string') page.section = attachment.section;
  if (typeof attachment.active === 'boolean') page.active = attachment.active;
  if (attachment.caret) page.caret = attachment.caret as Caret;
  if (attachment.conn !== page.conn) {
    try {
      socket.serializeAttachment(page satisfies Attachment);
    } catch {
      // closing: its name is needed no longer
    }
  }
  return page;
}

/** A short name for a page's connection, the same kind as a visit's: 'p' and 8 letters or digits. */
function pageId(): string {
  return `p${Array.from(crypto.getRandomValues(new Uint8Array(5)), (byte) => byte.toString(36).padStart(2, '0')).join('').slice(0, 8)}`;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A live connection's level, from its attachment; with nothing a level could be, only reading, so a slip never gives more. */
function levelOf(socket: WebSocket): Level {
  const level = attachmentOf(socket).level;
  return isLevel(level) ? level : 'view';
}

/** The tag that finds one person's live connections: their GitHub number, or their email where they have none. */
function personTag(person: Person): string {
  return person.id ? `person:${person.id}` : `person-email:${person.email}`.slice(0, 256);
}

