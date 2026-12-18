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
 * keeps their level, which the library changes at once when their access changes (since 0.10.0),
 * so nothing above it is ever saved. While a room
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
 */
import { type AgentRef, CLOSE_NO_ACCESS, type Level, type Person, type ServerMessage, isLevel, parseMeta } from '@inklog/core';
import { LAYOUT, type Update } from '@inklog/engine';
import { DurableObject } from 'cloudflare:workers';
import { DurableStore, durableSql } from './durable-store.js';
import { answerEditor, asPerson, levelFrom, personFrom } from './editor-door.js';
import type { Env } from './env.js';
import { GitHubApp } from './github.js';
import { type EraseResult, LIBRARY_NAME, closeReason } from './library.js';
import { Mirror } from './mirror.js';
import { ERASED_KEY, type NewNotebookDetails, NotebookHost, type NotebookStatus, type RoomContext } from './notebook-host.js';
import { withSettings } from './settings.js';

/** The object remembers which notebook it holds, so its alarm knows. */
const NAME_KEY = 'notebook';
/** Who an erased room's store would commit as: nobody, since it never commits again. */
const ERASED_PERSON: Person = { name: 'Quillipi', email: 'noreply@quillipi.app' };

export class NotebookObject extends DurableObject<Env> {
  /** The room's store and settings, and the notebook's host, each made once while the room is awake. */
  private opened?: Promise<{ store: DurableStore; env: Env }>;
  private hosted?: Promise<NotebookHost>;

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
      // with its person, whose it stays through naps in its attachment, with their level.
      this.ctx.acceptWebSocket(server, [notebook, personTag(person)]);
      server.serializeAttachment({ person, level } satisfies Attachment);
      return new Response(null, { status: 101, webSocket: client });
    }
    // A person's AI instructions for every notebook are theirs alone (since 0.9.1), so the editor shows each person their own,
    // with the organization's and each signed (since 0.11.0), as their AIs get them.
    return answerEditor(host, request, person, level, () => this.library().hostInstructionsFor(person.id ?? '', notebook));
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
      const who = personOf(socket);
      if (!who || !host) continue;
      try {
        socket.serializeAttachment({ person: who, level } satisfies Attachment);
        socket.send(JSON.stringify({ type: 'repo', info: await host.info(who, level) } satisfies ServerMessage));
      } catch {
        // closed while it changed
      }
    }
  }

  /**
   * Closes one person's live connections here, saying why (since 0.9.1): they left or were removed
   * from the notebook's organization, or signed out everywhere. Their editor stops reconnecting and
   * keeps their unsaved words on the device.
   */
  async closeFor(person: string, code: number, reason: string): Promise<void> {
    for (const socket of this.ctx.getWebSockets(`person:${person}`)) {
      try {
        socket.close(code, closeReason(reason));
      } catch {
        // already closed
      }
    }
  }

  /** Closes every live connection here, saying why (since 0.10.3): its notebook was deleted. Their editors keep unsaved words on the device. */
  async closeAll(code: number, reason: string): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.close(code, closeReason(reason));
      } catch {
        // already closed
      }
    }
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
   * its person. A connection without one, which only a release before 0.8.0 could have opened, is
   * closed, and the editor opens a new one.
   */
  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const [notebook] = this.ctx.getTags(socket);
    if (!notebook) return;
    const person = personOf(socket);
    if (!person) return socket.close(1008, 'Open the notebook again.');
    const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
    await (await this.hostFor(notebook)).editorMessage(text, socket, person, levelOf(socket), (reply) => socket.send(JSON.stringify(reply)));
  }

  /**
   * Closes our side as the other closed theirs. 1005 (closed with no code) can't be sent back, so
   * it is answered 1000; 1006 says the connection dropped without a word, such as a phone losing its
   * network, and there is nothing left to answer, so nothing is sent (before 0.10.0 sending it threw).
   */
  override async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    if (code !== 1006) socket.close(code === 1005 ? 1000 : code, 'Closed');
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

/** What a live connection keeps through a room's nap: whose it is (since 0.8.0), and their level here (since 0.10.0). */
interface Attachment {
  person: Person;
  level: Level;
}

/** A live connection's person, from its attachment; undefined for one opened before 0.8.0. */
function personOf(socket: WebSocket): Person | undefined {
  const attachment = socket.deserializeAttachment() as Partial<Attachment> | null;
  return asPerson(attachment?.person);
}

/**
 * A live connection's level, from its attachment. One opened before 0.10.0, when everyone who could
 * open a notebook could write in it, keeps that until it reconnects and the Worker says its level.
 */
function levelOf(socket: WebSocket): Level {
  const level = (socket.deserializeAttachment() as Partial<Attachment> | null)?.level;
  return isLevel(level) ? level : 'edit';
}

/** The tag that finds one person's live connections: their GitHub number, or their email where they have none. */
function personTag(person: Person): string {
  return person.id ? `person:${person.id}` : `person-email:${person.email}`.slice(0, 256);
}

