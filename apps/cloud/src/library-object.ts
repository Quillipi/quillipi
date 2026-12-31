/**
 * The library's Durable Object: one in the whole cloud, holding a card for every notebook
 * (library.ts). The door asks it which notebook a call is for, New notebook asks it to make
 * one, and every room tells it how it stands after a change.
 *
 * Home keeps a live connection to it (the app opens it at /api/library/ws, after browser sign-in):
 * it gets every card the person may see and their organizations when it connects, with their Inbox's
 * newest letters and whether invites wait (since 0.13.1), and each change after that which is theirs
 * to see (since 0.9.0; library.ts, messageFor). Each connection keeps its person through a nap, as a
 * notebook's room does. The connections use WebSocket hibernation, so the library costs nothing
 * while nothing changes.
 *
 * It also keeps Quillipi's settings (settings.ts). It sees the same variables and secrets as the
 * Worker, so whenever it opens it keeps a copy of the non-secret ones.
 *
 * Since 0.10.3 (step T3c) its alarm erases what waited 30 days in Recently deleted (library.ts,
 * eraseDue), asking each room to erase itself, and asks for the next run itself; nothing else needs
 * setting up, so a copy has it from its next Update Quillipi.
 */
import type {
  AccessKey,
  AgentActor,
  AgentConnection,
  AiMode,
  HostInstructions,
  NotebookAiRule,
  OrgAis,
  OrgInstructions,
  OrgKey,
  AuditPage,
  DeletePreview,
  DeletedItem,
  OrgDeletePreview,
  Restored,
  InviteRole,
  KvUsage,
  InboxNow,
  InboxTab,
  Letter,
  Level,
  MembersGet,
  NotebookCard,
  NotebookHere,
  NotebookSummary,
  Org,
  OrgRole,
  OrgRules,
  Person,
  ReviewRule,
  RightsChange,
  Space,
} from '@inklog/core';
import { DurableObject } from 'cloudflare:workers';
import { durableSql } from './durable-store.js';
import { issuedFrom, personFrom } from './editor-door.js';
import type { Env } from './env.js';
import type { AppVisibility } from './github.js';
import {
  type Access,
  type AccessView,
  type AddedNotebook,
  type Caller,
  type Connection,
  type Directory,
  ERASE_RETRY_MS,
  type InviteView,
  type KeyCaller,
  type LastOrgDeleted,
  type LevelNow,
  Library,
  type LibraryChange,
  closeReason,
  mayEnter,
  type NewNotebook,
  type Opened,
  type PeopleView,
  type KeptWords,
  type ReviewAnswer,
  type Rights,
  type Route,
  type SessionCheck,
  type Standing,
  type Via,
} from './library.js';
import type { InviteRecord, Invitee, NewOrg, OrgChange, OrgRecord, SlugCheck } from './orgs.js';
import type { SettingView, Settings } from './settings.js';
import type { SetupRecord } from './setup.js';
import type { Admission } from './sign-in-limits.js';

export class LibraryObject extends DurableObject<Env> {
  private library?: Library;

  directory(only?: readonly string[], person?: string, ai?: Pick<Access, 'app' | 'key' | 'org'>): Directory {
    return this.open().directory(only, person, ai);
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

  admit(caller: Caller): { access: Access } | { refused: string } {
    return this.open().admit(caller);
  }

  signedIn(caller: Caller, via: Via, live: readonly string[], mode?: AiMode): Connection {
    return this.open().signedIn(caller, via, live, mode);
  }

  /** What each AI may do (since 0.7.4): the Agents page changes it, and reads the log of changes; a disconnect is logged. */
  setRights(person: string, id: string, rights: Rights): Connection {
    return this.open().setRights(person, id, rights);
  }

  rights(limit?: number, person?: string): RightsChange[] {
    return this.open().rights(limit, person);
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

  renameConnection(person: string, id: string, name: string): Connection {
    return this.open().renameConnection(person, id, name);
  }

  /** Access keys (library.ts, keys.ts): the Agents page's list, making and deleting one, and the door's check of each request's key by its fingerprint. */
  keys(person: string): AccessKey[] {
    return this.open().keys(person);
  }

  makeKey(person: string, name: string, mode: AiMode, secret: string): AccessKey {
    return this.open().makeKey(person, name, mode, secret);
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

  /** What a person reaches at an address in the app, and who they are, which the Worker tells the room (since 0.9.0; 0.8.0's personFor). */
  openFor(person: string, address: string): Opened | undefined {
    return this.open().openFor(person, address);
  }

  /** Every card the person may see, with its address, and their organizations (since 0.9.0). */
  cardsFor(person: string): NotebookCard[] {
    return this.open().cardsFor(person);
  }

  orgsOf(person: string): Org[] {
    return this.open().orgsOf(person);
  }

  /** Organizations (since 0.9.0, orgs.ts): an address checked, one made, changed or deleted, its audit log, and a notebook moved between spaces. */
  slugCheck(person: string, slug: string): SlugCheck {
    return this.open().slugCheck(person, slug);
  }

  makeOrg(person: string, details: NewOrg): Org {
    return this.open().makeOrg(person, details);
  }

  changeOrg(person: string, id: string, change: OrgChange): Org {
    return this.open().changeOrg(person, id, change);
  }

  /** Deleting (since 0.10.3, library.ts): what the Delete dialogs say, deleting a notebook or an organization, Recently deleted and Restore. */
  deletePreview(person: string, room: string): DeletePreview {
    return this.open().deletePreview(person, room);
  }

  deleteNotebook(person: string, room: string, typed: string): Promise<DeletedItem> {
    return this.open().deleteNotebook(person, room, typed);
  }

  orgDeletePreview(person: string, id: string): OrgDeletePreview {
    return this.open().orgDeletePreview(person, id);
  }

  deleteOrg(person: string, id: string, typed: string): Promise<DeletedItem> {
    return this.open().deleteOrg(person, id, typed);
  }

  deletedFor(person: string): DeletedItem[] {
    return this.open().deletedFor(person);
  }

  restore(person: string, id: string): Promise<Restored> {
    return this.open().restore(person, id);
  }

  mayManage(person: string, room: string): void {
    this.open().mayManage(person, room);
  }

  /** Erases what is past its 30 days, as the alarm does; with `at`, as of that time, which only wrangler dev's /dev/erase gives. */
  eraseDue(at?: number): Promise<void> {
    return this.open().eraseDue(at);
  }

  auditLog(person: string, id: string, before?: number): AuditPage {
    return this.open().auditLog(person, id, before);
  }

  spaceFor(person: string | undefined, org?: string): Space {
    return this.open().spaceFor(person, org);
  }

  move(person: string, id: string, to: Space): Promise<NotebookCard> {
    return this.open().move(person, id, to);
  }

  /** Who may do what in a notebook (since 0.10.0, library.ts): Share's list, what everyone gets, each person's own level, and the Members' rules. */
  accessList(person: string, room: string): AccessView {
    return this.open().accessList(person, room);
  }

  setMembers(person: string, room: string, members: MembersGet): Promise<NotebookCard> {
    return this.open().setMembers(person, room, members);
  }

  grant(person: string, room: string, target: string, level: Level | null): Promise<AccessView | undefined> {
    return this.open().grant(person, room, target, level);
  }

  /** Guests (since 0.10.2, library.ts): whether the person may share a notebook outside its organization, sharing it by username, and a Guest's invite changed from Share. */
  mayShareWithGuestsIn(person: string, room: string): { card: NotebookCard; org: OrgRecord } {
    return this.open().mayShareWithGuestsIn(person, room);
  }

  shareWith(person: string, room: string, invitee: Invitee, level: Level): Promise<{ access: AccessView | undefined; invite?: InviteRecord }> {
    return this.open().shareWith(person, room, invitee, level);
  }

  shareInvite(person: string, room: string, invite: string, level: Level | null): AccessView {
    return this.open().shareInvite(person, room, invite, level);
  }

  setRules(person: string, id: string, change: Partial<OrgRules>): Org {
    return this.open().setRules(person, id, change);
  }

  // AIs in teams (since 0.11.0; library.ts and orgs.ts) ----------------------------------------------

  setAiRules(person: string, id: string, change: { mode?: unknown; apps?: unknown; keys?: unknown }): Org {
    return this.open().setAiRules(person, id, change);
  }

  setNotebookAi(person: string, room: string, rule: NotebookAiRule | null): NotebookCard {
    return this.open().setNotebookAi(person, room, rule);
  }

  /** Whose commits need review in a notebook, and a room's word that a waiting one was answered, for the audit log (since 0.13.0). */
  setReview(person: string, room: string, rule: ReviewRule | null): NotebookCard {
    return this.open().setReview(person, room, rule);
  }

  reviewed(room: string, person: string, answer: ReviewAnswer): void {
    this.open().reviewed(room, person, answer);
  }

  /** The Inbox (since 0.13.1): what rooms and people tell it, and what each person reads. */
  wordsKept(room: string, person: string, words: KeptWords): void {
    this.open().wordsKept(room, person, words);
  }

  inbox(person: string): InboxNow {
    return this.open().inbox(person);
  }

  lettersOf(person: string, which: { before?: number; tab?: InboxTab }): { letters: Letter[]; older?: true } {
    return this.open().lettersOf(person, which);
  }

  readLetters(person: string, id?: number): void {
    this.open().readLetters(person, id);
  }

  orgAis(person: string, id: string): OrgAis {
    return this.open().orgAis(person, id);
  }

  /** An organization's own keys, for bots (since 0.11.2): made from a key's fingerprint, changed and deleted by its Owners and Admins. */
  makeOrgKey(person: string, id: string, made: { name: string; mode: AiMode; notebooks: readonly string[] | null }, secret: string): OrgKey {
    return this.open().makeOrgKey(person, id, made, secret);
  }

  changeOrgKey(person: string, id: string, key: string, change: { name?: string; mode?: AiMode; notebooks?: readonly string[] | null }): OrgKey {
    return this.open().changeOrgKey(person, id, key, change);
  }

  deleteOrgKey(person: string, id: string, key: string): void {
    this.open().deleteOrgKey(person, id, key);
  }

  orgInstructions(person: string, id: string): OrgInstructions {
    return this.open().orgInstructions(person, id);
  }

  setOrgInstructions(person: string, id: string, text: string): OrgInstructions {
    return this.open().setOrgInstructions(person, id, text);
  }

  /** What an AI of this person gets for every notebook in a notebook, by its room, for the editor's AI instructions' preview. */
  hostInstructionsFor(person: string, room: string): HostInstructions | undefined {
    return this.open().hostInstructionsFor(person, room);
  }

  /** A room's report after a change. */
  update(id: string, summary: NotebookSummary): void {
    this.open().update(id, summary);
  }

  /** A room's word on who has its notebook open, for Home's tiles (since 0.12.0); nothing when nobody has. */
  here(id: string, here?: NotebookHere): void {
    this.open().here(id, here);
  }

  cards(): NotebookCard[] {
    return this.open().cards();
  }

  card(id: string): NotebookCard | undefined {
    return this.open().card(id);
  }

  archive(id: string, archived: boolean, person?: string): NotebookCard {
    return this.open().archive(id, archived, person);
  }

  setDefault(id: string, person?: string): void {
    this.open().setDefault(id, person);
  }

  /** A person's AI instructions for every notebook, which their own AIs get (since 0.9.1, each person's own); the owner's when no one is named. */
  instructions(person?: string): string {
    return this.open().instructions(person);
  }

  setInstructions(text: string, person?: string): void {
    this.open().setInstructions(text, person);
  }

  instructionHistory(person?: string): { version: number; text: string; at: number }[] {
    return this.open().instructionHistory(person);
  }

  // Who may come in, and the people joining (since 0.9.1; library.ts and orgs.ts) ---------------

  standing(person: string): Standing {
    return this.open().standing(person);
  }

  lastOrgDeleted(person: string): LastOrgDeleted | undefined {
    return this.open().lastOrgDeleted(person);
  }

  /** One request's check of a browser's session: whether it stands, who it is, and the notebook at `address`. */
  session(person: string, issued: number, address?: string): SessionCheck {
    return this.open().session(person, issued, address);
  }

  /** What someone whose live connection just opened in a room may do there now (since 0.14.0). */
  levelNow(person: string, issued: number, room: string): LevelNow {
    return this.open().levelNow(person, issued, room);
  }

  keepPerson(user: { id: string; login: string; name?: string }): Person | undefined {
    return this.open().keepPerson(user);
  }

  signOutEverywhere(person: string): Promise<void> {
    return this.open().signOutEverywhere(person);
  }

  alone(): boolean {
    return this.open().alone();
  }

  peopleNames(whose: string): string[] {
    return this.open().peopleNames(whose);
  }

  aisOf(person: string): number {
    return this.open().aisOf(person);
  }

  orgPeople(person: string, id: string): PeopleView {
    return this.open().orgPeople(person, id);
  }

  invitePeople(person: string, id: string, invitees: readonly Invitee[], role: InviteRole): InviteRecord[] {
    return this.open().invitePeople(person, id, invitees, role);
  }

  inviteLink(person: string, id: string, reset?: boolean): InviteRecord {
    return this.open().inviteLink(person, id, reset);
  }

  cancelInvite(person: string, id: string, invite: string): void {
    this.open().cancelInvite(person, id, invite);
  }

  inviteView(id: string): InviteView | undefined {
    return this.open().inviteView(id);
  }

  waiting(person: string): InviteView[] {
    return this.open().waiting(person);
  }

  join(person: string, id: string, version?: number): Org & { opens?: string } {
    return this.open().join(person, id, version);
  }

  decline(person: string, id: string): void {
    this.open().decline(person, id);
  }

  setRole(person: string, id: string, target: string, role: OrgRole): Promise<Org> {
    return this.open().setRole(person, id, target, role);
  }

  removePerson(person: string, id: string, target: string): Promise<void> {
    return this.open().removePerson(person, id, target);
  }

  leave(person: string, id: string): Promise<void> {
    return this.open().leave(person, id);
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

  appVisibility(): (AppVisibility & { at: number }) | undefined {
    return this.open().appVisibility();
  }

  keepAppVisibility(seen: AppVisibility): void {
    this.open().keepAppVisibility(seen);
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

  /** Whether a stranger may start one more sign-in step (sign-in-limits.ts). The Worker lets people signed in to the app through first. */
  admitSignIn(visitor: string): Admission {
    return this.open().admitSignIn(visitor);
  }

  /**
   * Proves the library opens, for /status. Since 0.13.0 it does open it, so /status says when a newer
   * Quillipi saved it, as the deploy's own check waits to hear; before, the database answering was enough.
   */
  ping(): string {
    this.open();
    return 'ok';
  }

  /**
   * Erasing's run (since 0.10.3): whatever waited 30 days in Recently deleted, as far as one run goes;
   * it asks for the next itself. A run that fails is tried again an hour later, rather than left to
   * Cloudflare's six retries, after which an alarm would never run again.
   */
  override async alarm(): Promise<void> {
    try {
      await this.open().eraseDue();
    } catch (error) {
      console.error('Erasing what waited in Recently deleted failed; trying again in an hour:', error);
      await this.wakeAt(Date.now() + ERASE_RETRY_MS);
    }
  }

  /**
   * A live connection for Home: every card the person may see and their organizations now, then each
   * change that is theirs to see. The Worker checks who it is first and says so, as it does to a
   * notebook's room (editor-door.ts), and the library again as it opens (since 0.14.0), since they may
   * have been let in no more in between; the connection keeps its person through a nap.
   */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket.', { status: 426 });
    const person = personFrom(request)?.id;
    if (!person) return new Response('Quillipi didn’t say who this is. Sign in again.', { status: 403 });
    const library = this.open();
    const { ended, standing } = library.session(person, issuedFrom(request));
    if (ended || !mayEnter(standing)) return new Response('You can’t open this any more. Sign in again.', { status: 403 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [`person:${person}`]);
    server.serializeAttachment({ person } satisfies HomeAttachment);
    server.send(JSON.stringify({ type: 'cards', cards: library.cardsFor(person) }));
    server.send(JSON.stringify({ type: 'orgs', orgs: library.orgsOf(person) }));
    server.send(JSON.stringify({ type: 'inbox', inbox: library.inbox(person) }));
    server.send(JSON.stringify(library.invitesNews(person)));
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Home sends nothing the library needs; the connection is for the library's news. */
  override async webSocketMessage(): Promise<void> {}

  /**
   * Closes our side as the other closed theirs. 1005 (closed with no code) can't be sent back, so
   * it is answered 1000; 1006 says the connection dropped without a word, such as a phone losing its
   * network, and there is nothing left to answer, so nothing is sent (before 0.10.0 sending it threw).
   */
  override async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    if (code !== 1006) socket.close(code === 1005 ? 1000 : code, 'Closed');
  }

  private open(): Library {
    if (!this.library) {
      this.library = new Library(durableSql(this.ctx.storage), {
        rooms: {
          create: (id, details) => this.room(id).create(id, details),
          adopt: (id) => this.room(id).adopt(id),
          close: (id, person, code, reason) => this.room(id).closeFor(person, code, reason),
          access: (id, person, level, reason) => this.room(id).accessFor(person, level, reason),
          closeAll: (id, code, reason) => this.room(id).closeAll(code, reason),
          erase: (id, force) => this.room(id).erase(id, force),
        },
        onChange: (change) => this.broadcast(change),
        schedule: (time) => this.wakeAt(time),
        isHere: (person) => this.ctx.getWebSockets(`person:${person}`).length > 0,
      });
      this.library.keepSettings(this.env);
      // An alarm lost along the way is asked for again whenever the library wakes.
      void this.library.scheduleErase();
    }
    return this.library;
  }

  /** The object has one alarm: keep whichever time comes first. */
  private async wakeAt(time: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > time) await this.ctx.storage.setAlarm(time);
  }

  private room(id: string) {
    return this.env.NOTEBOOK.get(this.env.NOTEBOOK.idFromName(id));
  }

  /**
   * Tells every open Home what changed, each person only what is theirs to see (library.ts,
   * messagesFor), worked out once per person. A connection that has gone, or that is nobody's, is
   * skipped; Cloudflare closes it. One person's connections close, saying why, when they sign out
   * everywhere or can't come in any more (since 0.9.1), and are nobody's from then on (since 0.14.0).
   */
  private broadcast(change: LibraryChange): void {
    const library = this.open();
    if (change.type === 'closed') {
      for (const socket of this.ctx.getWebSockets(`person:${change.person}`)) {
        try {
          socket.serializeAttachment(null);
          socket.close(change.code, closeReason(change.reason));
        } catch {
          // already closed
        }
      }
      return;
    }
    const texts = new Map<string, string[]>();
    for (const socket of this.ctx.getWebSockets()) {
      const person = (socket.deserializeAttachment() as Partial<HomeAttachment> | null)?.person;
      if (!person) continue;
      if (!texts.has(person)) texts.set(person, library.messagesFor(person, change).map((message) => JSON.stringify(message)));
      for (const text of texts.get(person)!) {
        try {
          socket.send(text);
        } catch {
          // closed while sending
        }
      }
    }
  }
}

/** What Home's live connection keeps through the library's nap: whose it is, by GitHub number (since 0.9.0). */
interface HomeAttachment {
  person: string;
}
