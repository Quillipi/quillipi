/**
 * The library's Durable Object: one in the whole cloud, holding a card for every notebook
 * (library.ts). The door asks it which notebook a call is for, New notebook asks it to make
 * one, and every room tells it how it stands after a change.
 *
 * Home keeps a live connection to it (the app opens it at /api/library/ws, after browser sign-in):
 * it gets every card when it connects and each card that changes after that. The connections use
 * WebSocket hibernation, so the library costs nothing while nothing changes.
 *
 * It also keeps Quillipi's settings (settings.ts). It sees the same variables and secrets as the
 * Worker, so whenever it opens it keeps a copy of the non-secret ones.
 */
import type { AccessKey, AgentActor, AgentConnection, AiMode, KvUsage, NotebookCard, NotebookSummary, Person, RightsChange } from '@inklog/core';
import { DurableObject } from 'cloudflare:workers';
import { durableSql } from './durable-store.js';
import type { Env } from './env.js';
import {
  type Access,
  type AddedNotebook,
  type Caller,
  type Connection,
  type Directory,
  type KeyCaller,
  Library,
  type LibraryChange,
  type NewNotebook,
  type Rights,
  type Route,
  type Via,
} from './library.js';
import type { SettingView, Settings } from './settings.js';
import type { SetupRecord } from './setup.js';
import type { Admission } from './sign-in-limits.js';

export class LibraryObject extends DurableObject<Env> {
  private library?: Library;

  directory(only?: readonly string[]): Directory {
    return this.open().directory(only);
  }

  route(name?: string, withDirectory = false, caller?: Caller): Route {
    return this.open().route(name, withDirectory, caller);
  }

  /** The AI apps' connections (library.ts): the door's caller as an actor, a sign-in, the Agents page, renaming. */
  actorFor(caller: Caller): AgentActor {
    return this.open().actorFor(caller);
  }

  /** What the caller may do, which the door asks on every request (since 0.7.4). */
  access(caller: Caller): Access {
    return this.open().access(caller);
  }

  signedIn(caller: Caller, via: Via, live: readonly string[], mode?: AiMode): Connection {
    return this.open().signedIn(caller, via, live, mode);
  }

  /** What each AI may do (since 0.7.4): the Agents page changes it, and reads the log of changes; a disconnect is logged. */
  setRights(person: string, id: string, rights: Rights): Connection {
    return this.open().setRights(person, id, rights);
  }

  rights(limit?: number): RightsChange[] {
    return this.open().rights(limit);
  }

  rightsSince(since: number | undefined): RightsChange[] {
    return this.open().rightsSince(since);
  }

  disconnected(person: string, id: string): void {
    this.open().disconnected(person, id);
  }

  /** Workers KV's operations by day (since 0.7.4): the Worker adds each request's, and the Agents page shows today's. */
  countKv(used: Partial<Omit<KvUsage, 'day'>>): void {
    this.open().countKv(used);
  }

  kvToday(): KvUsage {
    return this.open().kvToday();
  }

  agents(person: string, grants: readonly { client: string; app: string }[]): AgentConnection[] {
    return this.open().agents(person, grants);
  }

  connection(person: string, id: string): Connection | undefined {
    return this.open().connection(person, id);
  }

  renameConnection(person: string, id: string, name: string, people: readonly (string | undefined)[]): Connection {
    return this.open().renameConnection(person, id, name, people);
  }

  /** Access keys (library.ts, keys.ts): the Agents page's list, making and deleting one, and the door's check of each request's key by its fingerprint. */
  keys(person: string): AccessKey[] {
    return this.open().keys(person);
  }

  makeKey(person: string, name: string, mode: AiMode, secret: string, people: readonly (string | undefined)[]): AccessKey {
    return this.open().makeKey(person, name, mode, secret, people);
  }

  deleteKey(person: string, id: string): void {
    this.open().deleteKey(person, id);
  }

  keyCaller(secret: string): KeyCaller | undefined {
    return this.open().keyCaller(secret);
  }

  create(details: NewNotebook): Promise<NotebookCard> {
    return this.open().create(details);
  }

  add(details: AddedNotebook): Promise<{ card: NotebookCard; status: string }> {
    return this.open().add(details);
  }

  /** Who is calling a notebook's room from the app, when the notebook is here (since 0.8.0): the Worker tells the room. */
  personFor(notebook: string, person: string): Person | undefined {
    return this.open().personFor(notebook, person);
  }

  /** A room's report after a change. */
  update(id: string, summary: NotebookSummary): void {
    this.open().update(id, summary);
  }

  cards(): NotebookCard[] {
    return this.open().cards();
  }

  card(id: string): NotebookCard | undefined {
    return this.open().card(id);
  }

  archive(id: string, archived: boolean): NotebookCard {
    return this.open().archive(id, archived);
  }

  setDefault(id: string): void {
    this.open().setDefault(id);
  }

  instructions(): string {
    return this.open().instructions();
  }

  setInstructions(text: string): void {
    this.open().setInstructions(text);
  }

  instructionHistory(): { version: number; text: string; at: number }[] {
    return this.open().instructionHistory();
  }

  visit(person: string): number | undefined {
    return this.open().visit(person);
  }

  /** Quillipi's settings kept here, secrets included, for the Worker and the rooms. Never sent to a browser. */
  settings(): Settings {
    return this.open().settings();
  }

  /** The settings as the signed-in owner may see them: no secret's value. */
  settingsView(): SettingView[] {
    return this.open().settingsView(this.env);
  }

  aiConnected(): boolean {
    return this.open().aiConnected();
  }

  firstAi(): string | undefined {
    return this.open().firstAi();
  }

  noteAiConnected(name?: string): void {
    this.open().noteAiConnected(name);
  }

  /** The first-time setups in progress (setup.ts). Only the Worker reaches these; it checks the browser's cookie first. */
  startSetup(record: SetupRecord): string {
    return this.open().startSetup(record);
  }

  setup(id: string): SetupRecord | undefined {
    return this.open().setup(id);
  }

  saveSetup(id: string, record: SetupRecord): boolean {
    return this.open().saveSetup(id, record);
  }

  endSetup(id: string): void {
    this.open().endSetup(id);
  }

  finishSetup(id: string, settings: Settings): boolean {
    return this.open().finishSetup(id, settings);
  }

  /** Whether a stranger may start one more sign-in step (sign-in-limits.ts). The Worker lets the signed-in owner through first. */
  admitSignIn(visitor: string): Admission {
    return this.open().admitSignIn(visitor);
  }

  /** Proves the object and its database answer, for /status. */
  ping(): string {
    this.ctx.storage.sql.exec('SELECT 1').toArray();
    return 'ok';
  }

  /** A live connection for Home: every card now, then each change. The Worker checks who it is first. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket.', { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: 'cards', cards: this.open().cards() }));
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Home sends nothing the library needs; the connection is for the library's news. */
  override async webSocketMessage(): Promise<void> {}

  override async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    socket.close(code === 1005 ? 1000 : code, 'Closed');
  }

  private open(): Library {
    if (!this.library) {
      this.library = new Library(durableSql(this.ctx.storage), {
        rooms: {
          create: (id, details) => this.room(id).create(id, details),
          adopt: (id) => this.room(id).adopt(id),
        },
        onChange: (change) => this.broadcast(change),
      });
      this.library.keepSettings(this.env);
    }
    return this.library;
  }

  private room(id: string) {
    return this.env.NOTEBOOK.get(this.env.NOTEBOOK.idFromName(id));
  }

  /** Tells every open Home what changed. A connection that has gone is skipped; Cloudflare closes it. */
  private broadcast(change: LibraryChange): void {
    const message = JSON.stringify(change);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        // closed while sending
      }
    }
  }
}
