/** Talking to the Quillipi that serves this page, on the laptop or in the cloud. */
import {
  type AccessKey,
  type AgentsData,
  type AiMode,
  type NotebookAiRule,
  type OrgAis,
  type OrgInstructions,
  type OrgKey,
  type AuditPage,
  type Block,
  type Caret,
  type CaretMessage,
  CLOSE_NO_ACCESS,
  CLOSE_SIGNED_OUT,
  type CommitDetails,
  type CommitSummary,
  type ConflictDetails,
  type DeletePreview,
  type DeletedItem,
  type DeletedNotice,
  HERE_EVERY_MS,
  type HereMessage,
  type HomeData,
  type InviteRole,
  type Level,
  type LibraryMessage,
  type LiveClientMessage,
  type LiveMessage,
  type LiveWords,
  type Me,
  type MembersGet,
  type NotebookAccess,
  type NotebookCard,
  type NotebookOverview,
  type Org,
  type OrgInvite,
  type OrgPeople,
  type OrgRole,
  type OrgDeletePreview,
  type OrgRules,
  type PointerMessage,
  type Pointing,
  type RepoInfo,
  type Restored,
  type ReviewPage,
  type ReviewRule,
  type SectionData,
  type ServerMessage,
  type UndoPlan,
  type Updates,
  type InboxTab,
  type Letter,
  type WaitingInvite,
} from '@inklog/core';
import { drafts } from './editor/drafts';

/** The notebook whose calls go out now, by its address; the app sets it when an address in a notebook opens. */
let notebook: string | undefined;

export function setNotebook(id: string | undefined): void {
  notebook = id;
}

/**
 * Where a notebook's calls, files and live connection are, by its address: /api/n/inklog for one of
 * your own, /api/o/acme/n/roadmap for an organization's (since 0.9.0).
 */
export const calls = (id = notebook ?? '') => {
  const at = id.indexOf('/');
  return at < 0 ? `/api/n/${encodeURIComponent(id)}` : `/api/o/${encodeURIComponent(id.slice(0, at))}/n/${encodeURIComponent(id.slice(at + 1))}`;
};

/** Quillipi answered, with an error. Other failures mean it couldn't be reached. */
export class AnswerError extends Error {}

/** The cloud asked the browser to sign in; the page is already on its way there. */
export class SignInNeeded extends AnswerError {}

/** A new Quillipi isn't set up yet; the page is already on its way to the setup. */
export class SetupNeeded extends AnswerError {}

/** Someone only invited so far: the page is on its way to their invite (since 0.9.1). */
export class InviteNeeded extends AnswerError {}

/**
 * Quillipi doesn't let this person in any more, or in this place: they left or were removed from an
 * organization, or from every one (since 0.9.1). `signedOut` when their browser was signed out too.
 */
export class NoAccess extends AnswerError {
  constructor(
    message: string,
    readonly signedOut = false,
  ) {
    super(message);
  }
}

/**
 * Quillipi refused a call or a save above the person's level in the notebook (since 0.10.0): their
 * access changed while the page was open. The app stops trying, and keeps unsaved words on the device.
 */
export class Denied extends AnswerError {}

/**
 * The notebook at this address was deleted (since 0.10.3): who deleted it and when, until when it can
 * be restored, and whether you may. Quillipi says so only to people who could see it.
 */
export class Deleted extends AnswerError {
  constructor(
    message: string,
    readonly notice: DeletedNotice,
  ) {
    super(message);
  }
}

/** The header that names a notebook's address now, when a call came by an older one (app-api.ts in the cloud). */
const ADDRESS_HEADER = 'quillipi-address';
let whenMovedHandler: ((address: string) => void) | undefined;

/** Hears of the open notebook's address now, when a call to it came by its address from before it moved (since 0.9.1). */
export function whenMoved(handler: ((address: string) => void) | undefined): void {
  whenMovedHandler = handler;
}

/** Off to sign in, coming back to this address afterwards. */
export function signIn(): void {
  location.assign(`/signin?next=${encodeURIComponent(location.pathname + location.search)}`);
}

/** What a call that got no answer says, on every page that shows why something failed (since 0.13.0): a browser's own words, such as "Failed to fetch", say nothing to a reader. */
export const NO_ANSWER = 'Quillipi couldn’t be reached. Check your connection, then try again.';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init).catch((failure: unknown) => {
    // Browsers say a dropped connection with a TypeError; a call the page itself gave up stays as it was.
    throw failure instanceof TypeError ? new Error(NO_ANSWER, { cause: failure }) : failure;
  });
  const body = await response.json().catch(() => ({}));
  // The cloud says where to sign in; the laptop's own refusal says to use the link it printed.
  if (response.status === 401 && body.signIn) {
    signIn();
    throw new SignInNeeded('Signing in…');
  }
  if (response.status === 503 && body.setup) {
    location.assign(body.setup);
    throw new SetupNeeded('Opening the setup…');
  }
  if (response.status === 403 && body.invite) {
    location.assign(body.invite);
    throw new InviteNeeded('Opening your invite…');
  }
  if (response.status === 403 && body.gone) throw new NoAccess(body.error ?? 'Quillipi doesn’t let you in here any more.', !path.startsWith('/api/n/') && !path.startsWith('/api/o/'));
  if (response.status === 403 && body.denied) throw new Denied(body.error ?? 'You can’t do that in this notebook.');
  if (response.status === 410 && body.deleted) throw new Deleted(body.error ?? 'This notebook was deleted.', body.deleted as DeletedNotice);
  if (!response.ok) throw new AnswerError(body.error ?? `Quillipi answered with an error (${response.status}).`);
  const moved = response.headers.get(ADDRESS_HEADER);
  if (moved) {
    try {
      whenMovedHandler?.(decodeURIComponent(moved));
    } catch {
      // a malformed address names nowhere to go
    }
  }
  return body as T;
}

function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return request<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
}

/** How long one try of a call may take before it counts as unanswered. */
const TRY_MS = 10_000;
/** The waits between tries: half a second at first, twice as long each time, then every 8 seconds. */
const FIRST_WAIT_MS = 500;
const LAST_WAIT_MS = 8_000;

/**
 * A call tried until Quillipi answers it (since 0.7.2). One that fails without an answer, because
 * the connection dropped or changed (as a phone's does just after it reconnects) or nothing came
 * back within TRY_MS, is tried again after growing waits. An answer ends it, even an error, and so
 * does `signal`, once the page no longer needs it; an answer that comes after that is dropped.
 */
export async function untilAnswered<T>(call: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let wait = FIRST_WAIT_MS; ; wait = Math.min(wait * 2, LAST_WAIT_MS)) {
    signal?.throwIfAborted();
    const attempt = new AbortController();
    const stop = () => attempt.abort();
    const timer = setTimeout(stop, TRY_MS);
    signal?.addEventListener('abort', stop);
    try {
      const answer = await call(attempt.signal);
      signal?.throwIfAborted();
      return answer;
    } catch (error) {
      if (error instanceof AnswerError || signal?.aborted) throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
    await pause(wait, signal);
  }
}

/** Waits `ms`, or until `signal` aborts, which rejects. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', aborted);
    };
    const aborted = () => {
      done();
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      done();
      resolve();
    }, ms);
    signal?.addEventListener('abort', aborted);
  });
}

export interface AgentView {
  map: string;
  read: string;
  tools: { name: string; description: string; tokens: number }[];
}

/** Which Quillipi this is. The cloud has many notebooks, Home and a signed-in person; the laptop program serves one notebook. */
export type Host = { kind: 'cloud'; me: Me } | { kind: 'laptop'; notebook: { id: string; name: string } };

export async function whichHost(): Promise<Host> {
  const answer = await request<Me | { laptop: { id: string; name: string } }>('/api/me');
  return 'laptop' in answer ? { kind: 'laptop', notebook: answer.laptop } : { kind: 'cloud', me: answer };
}

export const api = {
  // The cloud's library and the app around the notebooks
  home: () => request<HomeData>('/api/home'),
  /** A copy's update check alone, which Get started asks while Cloudflare deploys the owner's commit. */
  updates: () => request<{ updates?: Updates }>('/api/updates'),
  notebooks: () => request<{ notebooks: { id: string; name: string }[] }>('/api/notebooks'),
  /** A new notebook, in your own notebooks, or in an organization by its ID (`org`, since 0.9.0). */
  createNotebook: (details: { title: string; about?: string; colour?: string; org?: string }) => post<NotebookCard>('/api/notebooks', details),
  addNotebook: (github: string) => post<NotebookCard>('/api/notebooks', { github }),
  archive: (id: string, archived: boolean) => post<NotebookCard>(`/api/notebooks/${encodeURIComponent(id)}/archive`, { archived }),
  // Deleting (since 0.10.3), a notebook by its room
  /** What its Delete dialog says: who can see it now, its uncommitted work and its backup. */
  deletePreview: (id: string) => request<DeletePreview>(`/api/notebooks/${encodeURIComponent(id)}/delete`),
  deleteNotebook: (id: string, name: string) => post<DeletedItem>(`/api/notebooks/${encodeURIComponent(id)}/delete`, { name }),
  /** What you may restore, in every space; and restoring one, by its ID: a notebook's room, or `org:<id>`. */
  deleted: () => request<{ items: DeletedItem[] }>('/api/deleted'),
  /** What became of an organization that is none of yours, by its address (since 0.13.1): it is refused with why, or as nothing here. */
  whyNoOrg: (slug: string) => request<never>(`/api/o/${encodeURIComponent(slug)}`),
  /** The Inbox (since 0.13.1): older letters than every page has, in one tab or all; one read, or with none named all of them; and the invites that wait for you. */
  letters: ({ before, tab }: { before?: number; tab?: InboxTab }) => request<{ letters: Letter[]; older?: true }>(`/api/inbox?${new URLSearchParams({ ...(before === undefined ? {} : { before: String(before) }), ...(tab ? { tab } : {}) })}`),
  readLetters: (id?: number) => post<{ ok: true }>('/api/inbox/read', id === undefined ? {} : { id }),
  invites: () => request<{ invites: WaitingInvite[] }>('/api/invites'),
  restore: (id: string) => post<Restored>(`/api/deleted/${encodeURIComponent(id)}/restore`, {}),
  /** Its backup to GitHub, tried again at once, for Full access. */
  retryBackup: (id: string) => post<{ text: string }>(`/api/notebooks/${encodeURIComponent(id)}/backup/retry`, {}),
  /** Moves a notebook, by its room, into an organization by its ID, or back to your own notebooks (null). */
  move: (id: string, to: string | null) => post<NotebookCard>(`/api/notebooks/${encodeURIComponent(id)}/move`, { to }),
  // Who may do what in a notebook, by its room (since 0.10.0)
  /** Who can see it and at what level, for Share. */
  access: (id: string) => request<NotebookAccess>(`/api/notebooks/${encodeURIComponent(id)}/access`),
  /** What everyone in its organization gets there. */
  setMembers: (id: string, members: MembersGet) => post<NotebookAccess>(`/api/notebooks/${encodeURIComponent(id)}/access`, { members }),
  /** One person's own level there, or null to take it back; `gone` when you can no longer see it, having taken your own away. */
  grant: (id: string, person: string, level: Level | null) => post<NotebookAccess | { gone: true }>(`/api/notebooks/${encodeURIComponent(id)}/access`, { person, level }),
  /** Shares it with a GitHub username (since 0.10.2): someone outside its organization is invited as a Guest of it. */
  share: (id: string, username: string, level: Level) => post<NotebookAccess | { gone: true }>(`/api/notebooks/${encodeURIComponent(id)}/access`, { username, level }),
  /** A Guest's invite there: their level once they join, or null to take this notebook off it (since 0.10.2). */
  shareInvite: (id: string, invite: string, level: Level | null) => post<NotebookAccess>(`/api/notebooks/${encodeURIComponent(id)}/access`, { invite, level }),
  // Organizations (since 0.9.0)
  /** Whether an address is free, as Make an organization and its settings check while it is typed. */
  orgAddress: (slug: string, signal?: AbortSignal) => request<{ free: boolean; problem?: string; suggestion?: string }>(`/api/orgs/address?slug=${encodeURIComponent(slug)}`, { signal }),
  makeOrg: (details: { name: string; slug: string; colour?: string }) => post<Org>('/api/orgs', details),
  changeOrg: (id: string, change: { name?: string; slug?: string; colour?: string }) => post<Org>(`/api/orgs/${encodeURIComponent(id)}`, change),
  /** What an organization's Delete dialog says, and deleting it with its name typed, whatever it holds (since 0.10.3). */
  orgDeletePreview: (id: string) => request<OrgDeletePreview>(`/api/orgs/${encodeURIComponent(id)}/delete`),
  deleteOrg: (id: string, name: string) => post<DeletedItem>(`/api/orgs/${encodeURIComponent(id)}/delete`, { name }),
  /** A page of its audit log, newest first: the newest, or those older than entry `before` (since 0.14.0). */
  audit: (id: string, before?: number) => request<AuditPage>(`/api/orgs/${encodeURIComponent(id)}/audit${before === undefined ? '' : `?before=${before}`}`),
  // People (since 0.9.1)
  /** Who is in an organization, and for its Owners and Admins the invites waiting, each with its link. */
  people: (id: string) => request<OrgPeople>(`/api/orgs/${encodeURIComponent(id)}/people`),
  invite: (id: string, usernames: string[], role: InviteRole) => post<{ invites: OrgInvite[] }>(`/api/orgs/${encodeURIComponent(id)}/invites`, { usernames, role }),
  /** The organization's invite link, made if it has none; with `reset`, a new one, and the old stops. */
  inviteLink: (id: string, reset = false) => post<OrgInvite>(`/api/orgs/${encodeURIComponent(id)}/link`, { reset }),
  cancelInvite: (id: string, invite: string) => post(`/api/orgs/${encodeURIComponent(id)}/invites/${encodeURIComponent(invite)}/cancel`, {}),
  setRole: (id: string, person: string, role: OrgRole) => post<Org>(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(person)}`, { role }),
  removePerson: (id: string, person: string) => post(`/api/orgs/${encodeURIComponent(id)}/people/${encodeURIComponent(person)}/remove`, {}),
  leave: (id: string) => post(`/api/orgs/${encodeURIComponent(id)}/leave`, {}),
  /** What an organization's Members may do (since 0.10.0): its Owners and Admins change it. */
  setRules: (id: string, change: Partial<OrgRules>) => post<Org>(`/api/orgs/${encodeURIComponent(id)}/rules`, change),
  // AIs in teams (since 0.11.0)
  /** What AIs may do in an organization's notebooks: its Owners and Admins change it; `apps` null for every app. */
  setAiRules: (id: string, change: { mode?: AiMode; apps?: string[] | null; keys?: boolean }) => post<Org>(`/api/orgs/${encodeURIComponent(id)}/ai`, change),
  /** The AIs at work in an organization, for its Owners and Admins, with the apps its people use. */
  orgAis: (id: string) => request<OrgAis>(`/api/orgs/${encodeURIComponent(id)}/ais`),
  /**
   * An organization's own keys, for bots that work for it (since 0.11.2): its Owners and Admins make
   * one, sent this once, with its notebooks (IDs, or null for all of them); change its name, mode or
   * notebooks; and delete it.
   */
  makeOrgKey: (id: string, made: { name: string; mode: AiMode; notebooks: string[] | null }) => post<{ key: OrgKey; secret: string }>(`/api/orgs/${encodeURIComponent(id)}/keys`, made),
  changeOrgKey: (id: string, key: string, change: { name?: string; mode?: AiMode; notebooks?: string[] | null }) => post<OrgKey>(`/api/orgs/${encodeURIComponent(id)}/keys/${encodeURIComponent(key)}`, change),
  deleteOrgKey: (id: string, key: string) => post(`/api/orgs/${encodeURIComponent(id)}/keys/${encodeURIComponent(key)}/delete`, {}),
  /** An organization's instructions for every notebook in it: everyone in it reads them, its Owners and Admins change them. */
  orgInstructions: (id: string) => request<OrgInstructions>(`/api/orgs/${encodeURIComponent(id)}/instructions`),
  setOrgInstructions: (id: string, text: string) => post<OrgInstructions>(`/api/orgs/${encodeURIComponent(id)}/instructions`, { text }),
  /** A notebook's own rule for AIs, by its room: people with Full access change it; null to follow its organization's. */
  setNotebookAi: (room: string, rule: NotebookAiRule | null) => post<NotebookCard>(`/api/notebooks/${encodeURIComponent(room)}/ai`, { rule }),
  /** Whose commits need review in an organization's notebook, by its room (since 0.13.0): people with Full access change it; null for nobody's. */
  setNotebookReview: (room: string, rule: ReviewRule | null) => post<NotebookCard>(`/api/notebooks/${encodeURIComponent(room)}/review`, { rule }),
  setDefault: (id: string) => post('/api/default', { id }),
  agents: () => request<AgentsData>('/api/agents'),
  disconnectAgent: (id: string) => post('/api/agents/disconnect', { id }),
  /** Renames an AI app's connection or an access key: both are connections. */
  renameAgent: (id: string, name: string) => post('/api/agents/rename', { id, name }),
  /** A new access key: the answer's `secret` is the key itself, sent this once and never again. */
  makeKey: (name: string, mode: AiMode) => post<{ key: AccessKey; secret: string }>('/api/keys', { name, mode }),
  /** What an AI or a key may do (since 0.7.4): its mode, its notebooks (null for every one), or both. */
  setRights: (id: string, rights: { mode?: AiMode; notebooks?: string[] | null }) => post('/api/agents/rights', { id, ...rights }),
  deleteKey: (id: string) => post('/api/keys/delete', { id }),
  /** The AI instructions for every notebook, which the cloud's library keeps. */
  sharedInstructions: () => request<{ text: string; tokens: number }>('/api/instructions'),
  setSharedInstructions: (text: string) => post('/api/instructions', { text }),

  // The notebook that is open
  repo: (signal?: AbortSignal) => request<RepoInfo>(`${calls()}/repo`, { signal }),
  overview: () => request<NotebookOverview>(`${calls()}/overview`),
  visit: () => post<{ before: number | null }>(`${calls()}/visit`, {}),
  setDetails: (details: { name?: string; about?: string; colour?: string }) => post<{ commit: CommitSummary | null }>(`${calls()}/details`, details),
  section: (id: string, signal?: AbortSignal) => request<SectionData>(`${calls()}/section?id=${encodeURIComponent(id)}`, { signal }),
  snapshot: (commit: string) => request<{ sections: Record<string, Block[]> }>(`${calls()}/snapshot?commit=${encodeURIComponent(commit)}`),
  agentView: (section = '') => request<AgentView>(`${calls()}/agent-view?section=${encodeURIComponent(section)}`),
  createSection: (title: string, folder?: string) => post<{ id: string }>(`${calls()}/sections`, { title, folder }),
  createFolder: (name: string, folder = '') => post<{ lines: string[] }>(`${calls()}/organize`, { ops: [{ op: 'folder', name, in: folder }] }),
  organize: (ops: object[]) => post<{ lines: string[] }>(`${calls()}/organize`, { ops }),
  renameFolder: (path: string, name: string) => post<{ lines: string[] }>(`${calls()}/organize`, { ops: [{ op: 'rename', id: `${path}/`, name }] }),
  deleteSection: (section: string) => post(`${calls()}/delete`, { section }),
  deleteFolder: (folder: string) => post<{ sections: number }>(`${calls()}/delete`, { folder }),
  /**
   * Commits the changes shown ticked, by `section key`; `note` says when an AI changed one of them again just
   * now, so it waits. Where commits need review it may wait instead (since 0.13.0): `asked` is then its ID.
   */
  commit: (message: string, keys: string[]) => post<{ commit: CommitSummary | null; asked?: string; note?: string }>(`${calls()}/commit`, { message, keys }),
  /** What a commit changed, for its row in the History panel, and the commits that changed one section. */
  commitDetails: (commit: string) => request<CommitDetails>(`${calls()}/commit?commit=${encodeURIComponent(commit)}`),
  sectionHistory: (section: string) => request<{ commits: string[] }>(`${calls()}/history?section=${encodeURIComponent(section)}`),
  undoCommit: (commit: string) => post<{ lines: string[] }>(`${calls()}/undo`, { commit }),
  /** This notebook's AI instructions: its own text, and everything an AI gets (with those for every notebook). */
  instructions: () => request<{ text: string; given: string; tokens: number }>(`${calls()}/instructions`),
  setInstructions: (text: string) => post(`${calls()}/instructions`, { text }),
  include: (section: string, key: string, included: boolean) => post(`${calls()}/include`, { section, key, included }),
  /**
   * A commit that waits for review (since 0.13.0), with every change it makes, or how it was answered.
   * An answer names the version that was read, so newer words asked for since are never approved
   * unread; whoever asked, or whose AI did, takes it back or asks again.
   */
  reviewPage: (id: string, signal?: AbortSignal) => request<ReviewPage>(`${calls()}/review?id=${encodeURIComponent(id)}`, { signal }),
  approve: (id: string, version: number) => post<{ commit: CommitSummary | null }>(`${calls()}/review`, { id, version, answer: 'approve' }),
  sendBack: (id: string, version: number, note: string, takeOut: boolean) => post<{ kept: number }>(`${calls()}/review`, { id, version, answer: 'send-back', note, takeOut }),
  takeBack: (id: string) => post(`${calls()}/review`, { id, answer: 'take-back' }),
  askAgain: (id: string) => post<{ asked: string | null }>(`${calls()}/review`, { id, answer: 'again' }),
  /** You have seen to a commit that was sent back to you: its card goes. */
  seenSentBack: (id: string) => post(`${calls()}/sent-back`, { id }),
  /** A version kept for the person, in full, for its card; and done with it: used, merged or dismissed (since 0.7.1). */
  conflict: (id: string, signal?: AbortSignal) => request<ConflictDetails>(`${calls()}/conflict?id=${encodeURIComponent(id)}`, { signal }),
  /**
   * Undo one AI's uncommitted changes (since 0.7.3): what it would do, then doing it. The AI is named as
   * the person reads it, and `of` is the GitHub number of the person it works for (since 0.11.0), so
   * two people's AIs of one name are never one.
   */
  undoAiPlan: (name: string, of?: string, signal?: AbortSignal) =>
    request<UndoPlan>(`${calls()}/undo-ai?name=${encodeURIComponent(name)}${of ? `&of=${encodeURIComponent(of)}` : ''}`, { signal }),
  undoAi: (name: string, of?: string) => post<UndoPlan>(`${calls()}/undo-ai`, { name, ...(of ? { of } : {}) }),
  dismissConflict: (id: string, signal?: AbortSignal) => post(`${calls()}/conflict`, { id }, signal),
  uploadImage: (file: File) => request<{ src: string }>(`${calls()}/assets`, { method: 'POST', headers: { 'content-type': file.type }, body: file }),
  // Remote access belongs to the laptop program, which serves one notebook.
  disconnectRemote: (id: string) => post('/api/remote/disconnect', { id }),
  denyRemote: () => post('/api/remote/deny', {}),
};

/** A URL the browser can load for a file in the open notebook. Web addresses pass through. */
export function fileUrl(src: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(src) ? src : `${calls()}/files/${src.split('/').map(encodeURIComponent).join('/')}`;
}

/** Commit snapshots never change, so each is fetched once per notebook. */
const snapshots = new Map<string, Promise<Record<string, Block[]>>>();
export function snapshot(commit: string): Promise<Record<string, Block[]>> {
  const key = `${notebook} ${commit}`;
  let cached = snapshots.get(key);
  if (!cached) {
    cached = api.snapshot(commit).then((result) => result.sections);
    cached.catch(() => snapshots.delete(key));
    snapshots.set(key, cached);
  }
  return cached;
}

export type Saved = Extract<ServerMessage, { type: 'saved' }>;
/**
 * `connected`: the connection came back after dropping. `back`: the page came back to the screen
 * after a while away, still connected. `closed`: Quillipi closed it on purpose, and it won't come
 * back (since 0.9.1).
 */
export type LiveEvent = ServerMessage | { type: 'connected' } | { type: 'back' } | ({ type: 'closed' } & Closed);

/**
 * How long a save may wait for its answer. Past it the connection counts as dead, though after a
 * network change the browser may not notice for a minute (seen in the M5 live check).
 */
const SAVE_WAIT_MS = 10_000;
/** Back on the screen after at least this long away, a page checks it is still in step. */
const AWAY_MS = 5_000;
/** How long a page waits for its window's own ID before it says where it is without one. */
const WINDOW_WAIT_MS = 2_000;

/** Quillipi closed a live connection on purpose, saying why: its person signed out everywhere, or may not be here any more (since 0.9.1). */
export interface Closed {
  signedOut: boolean;
  reason: string;
}

/**
 * A WebSocket to Quillipi that reconnects by itself, with growing waits, until it is closed. It
 * doesn't wait when the device says it is back online, and drops a connection at once when the
 * device says it is offline, or when the connection stopped answering (`drop`). Closed by Quillipi
 * on purpose, with CLOSE_SIGNED_OUT or CLOSE_NO_ACCESS, it stops and says why (since 0.9.1).
 */
abstract class Socket<Message> {
  protected socket?: WebSocket;
  private retryDelay = 500;
  /** The next try, while one waits. */
  private retry?: ReturnType<typeof setTimeout>;
  private connectedBefore = false;
  private closed = false;
  /** When the page left the screen, while it is away. */
  private hiddenAt?: number;

  constructor(
    private readonly path: string,
    private readonly onStatus: (online: boolean) => void = () => {},
  ) {
    window.addEventListener('online', this.reconnectNow);
    window.addEventListener('offline', this.offline);
    document.addEventListener('visibilitychange', this.visibility);
  }

  protected start(): void {
    clearTimeout(this.retry);
    if (this.closed) return;
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${this.path}`);
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.retryDelay = 500;
      this.onStatus(true);
      // Quillipi was away and is back, perhaps a new version of it after a deploy (installable.ts).
      if (this.connectedBefore) window.dispatchEvent(new Event('inklog:reconnected'));
      this.opened(this.connectedBefore);
      this.connectedBefore = true;
    };
    // A connection given up on may still deliver, but anything it says is older than the next one's catching up.
    socket.onmessage = (event) => {
      if (this.socket === socket) this.received(JSON.parse(event.data) as Message);
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      // Closed on purpose, saying why: trying again would only be refused, so it stops and says so.
      if (event.code === CLOSE_SIGNED_OUT || event.code === CLOSE_NO_ACCESS) {
        this.socket = undefined;
        this.onStatus(false);
        this.lost();
        this.close();
        this.stopped({ signedOut: event.code === CLOSE_SIGNED_OUT, reason: event.reason || 'Quillipi closed this page’s connection.' });
        return;
      }
      this.gone();
    };
    this.socket = socket;
  }

  /** Quillipi closed the connection on purpose (Closed); it won't reconnect. */
  protected stopped(_closed: Closed): void {}

  /** Stops for good, such as when the page leaves the notebook, or Quillipi refused this page. */
  close(): void {
    this.closed = true;
    clearTimeout(this.retry);
    window.removeEventListener('online', this.reconnectNow);
    window.removeEventListener('offline', this.offline);
    document.removeEventListener('visibilitychange', this.visibility);
    this.socket?.close();
  }

  /** Gives up on a connection that stopped answering, and opens a new one at once. */
  protected drop(): void {
    const socket = this.socket;
    if (!socket) return;
    this.gone(true);
    socket.close();
  }

  /** The connection is gone: whoever waits on it hears so, and a new one opens after a growing wait, or at once. */
  private gone(now = false): void {
    this.socket = undefined;
    this.onStatus(false);
    this.lost();
    if (this.closed) return;
    if (now) return this.start();
    this.retry = setTimeout(() => this.start(), this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 2, 5000);
  }

  /** The device is back online, or the page back on the screen: a connection that isn't open is tried again now. */
  private reconnectNow = (): void => {
    if (this.closed || this.socket?.readyState === WebSocket.OPEN) return;
    const stale = this.socket;
    this.socket = undefined;
    stale?.close();
    this.start();
  };

  /** The device went offline, which an open connection doesn't notice by itself for a while. */
  private offline = (): void => this.drop();

  private visibility = (): void => {
    if (document.visibilityState === 'hidden') {
      this.hiddenAt = Date.now();
      return;
    }
    const away = Date.now() - (this.hiddenAt ?? Date.now());
    this.hiddenAt = undefined;
    if (away < AWAY_MS) return;
    if (this.socket?.readyState === WebSocket.OPEN) this.back();
    else this.reconnectNow();
  };

  protected abstract received(message: Message): void;
  protected opened(_again: boolean): void {}
  protected lost(): void {}
  /** Back on the screen after a while away, and still connected as far as the browser knows. */
  protected back(): void {}
}

/** What the live connection says about one section: a change to it, or what others are doing in it now. */
export type SectionNews = Extract<ServerMessage, { type: 'section' | 'caret' | 'carets' | 'pointer' | 'live' | 'typing' }>;

function isSectionNews(message: ServerMessage): message is SectionNews {
  return ['section', 'caret', 'carets', 'pointer', 'live', 'typing'].includes(message.type);
}

/**
 * The live connection to the open notebook. Saves go out; changes made elsewhere (by agents, other
 * windows, other programs) come in. It reconnects by itself and announces each reconnection, so
 * open sections can catch up on what they missed.
 */
export class Live extends Socket<ServerMessage> {
  private nextRequest = 1;
  private waiting = new Map<number, { resolve: (saved: Saved) => void; reject: (error: Error) => void }>();
  private listeners = new Set<(event: LiveEvent) => void>();
  /** Where this page is in the notebook (since 0.12.0): said again each time the connection opens, and every few minutes. */
  private place?: string;
  /** While the section there is still opening: what came about it, which nothing on the page hears yet (whileOpening). */
  private early?: SectionNews[];
  private heartbeat?: ReturnType<typeof setInterval>;
  /**
   * This browser window's own ID (editor/drafts.ts), which it keeps when it reloads, so the others
   * know it for the same page after a reconnection; nothing is said until it is known.
   */
  private window?: string;
  private windowKnown = false;

  constructor(id: string, onStatus: (online: boolean) => void) {
    super(`${calls(id)}/ws`, onStatus);
    document.addEventListener('visibilitychange', this.sayHere);
    // The room's word to Home that someone is here runs out unless it is renewed (core/live.ts).
    this.heartbeat = setInterval(this.sayHere, HERE_EVERY_MS);
    // Should the window's ID be slow to come, the page says where it is without it.
    const slow = setTimeout(() => known(), WINDOW_WAIT_MS);
    const known = (window?: string) => {
      clearTimeout(slow);
      if (this.windowKnown) return;
      this.window = window;
      this.windowKnown = true;
      this.sayHere();
    };
    drafts.then((kept) => known(kept?.window), () => known());
    this.start();
  }

  protected override opened(again: boolean): void {
    this.sayHere();
    if (again) this.emit({ type: 'connected' });
  }

  override close(): void {
    document.removeEventListener('visibilitychange', this.sayHere);
    clearInterval(this.heartbeat);
    super.close();
  }

  protected override back(): void {
    this.emit({ type: 'back' });
  }

  /** The section this page has open now, or none: everyone else in the notebook sees where you are (since 0.12.0). */
  here(section: string | undefined): void {
    if (this.place === section) return;
    this.place = section;
    this.early = section === undefined ? undefined : [];
    this.sayHere();
  }

  /**
   * The section has opened and hears its own news from now on; this is what came about it before (since
   * 0.12.1). The room answers `here` with the cursors already in a section, often before its text has
   * come, and anyone may type or save in that moment too.
   */
  whileOpening(section: string): SectionNews[] {
    if (this.place !== section) return [];
    const news = this.early ?? [];
    this.early = undefined;
    return news;
  }

  /** Your text cursor moved in the open section; null when it left the page. */
  caret(section: string, caret: Caret | null): void {
    this.sendIfOpen({ type: 'caret', section, caret } satisfies CaretMessage);
  }

  /** Your words as you type them, before they are saved, for the others in the section (core/live.ts); with a drawing's shapes as you move them, and your pointer (since 0.12.1). */
  liveWords(section: string, base: string, words: LiveWords, caret?: Caret, pointer?: Pointing): void {
    this.sendIfOpen({ type: 'live', section, base, ...words, ...(caret ? { caret } : {}), ...(pointer ? { pointer } : {}) } satisfies LiveMessage);
  }

  /** Your pointer moved over a drawing in the open section, or left it (since 0.12.1). */
  pointer(section: string, pointing: Pointing): void {
    this.sendIfOpen({ type: 'pointer', section, ...pointing } satisfies PointerMessage);
  }

  private sayHere = (): void => {
    if (!this.windowKnown) return;
    this.sendIfOpen({ type: 'here', ...(this.window ? { window: this.window } : {}), ...(this.place !== undefined ? { section: this.place } : {}), active: document.visibilityState !== 'hidden' } satisfies HereMessage);
  };

  /** Sent now, or not at all: where you are is said again when the connection opens, and words are on their way in a save. */
  private sendIfOpen(message: LiveClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  protected override stopped(closed: Closed): void {
    this.emit({ type: 'closed', ...closed });
  }

  protected override received(message: ServerMessage): void {
    if (message.type === 'saved' || message.type === 'error') {
      const waiter = this.waiting.get(message.request);
      this.waiting.delete(message.request);
      if (message.type === 'saved') waiter?.resolve(message);
      else waiter?.reject(message.denied ? new Denied(message.error) : new Error(message.error));
    } else {
      if (this.early && isSectionNews(message) && message.section === this.place) this.early.push(message);
      this.emit(message);
    }
  }

  protected override lost(): void {
    for (const waiter of this.waiting.values()) waiter.reject(new Error('The connection to Quillipi was lost.'));
    this.waiting.clear();
  }

  /** Saves a section's blocks, based on `base`; `from` gives the versions pinned blocks started from (core/after-save.ts). */
  save(section: string, base: string, blocks: Block[], from: Block[] = []): Promise<Saved> {
    if (this.socket?.readyState !== WebSocket.OPEN) return Promise.reject(new Error('Not connected to Quillipi.'));
    const request = this.nextRequest++;
    this.socket.send(JSON.stringify({ type: 'save', request, section, base, blocks, ...(from.length ? { from } : {}) }));
    return new Promise((resolve, reject) => {
      // No answer in time: the connection stopped working without the browser noticing yet.
      const timer = setTimeout(() => this.waiting.has(request) && this.drop(), SAVE_WAIT_MS);
      this.waiting.set(request, {
        resolve: (saved) => {
          clearTimeout(timer);
          resolve(saved);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
    });
  }

  /** Says the person is typing in these blocks, so AIs leave them alone. Offline, there is no one to tell. */
  typing(section: string, blocks: string[]): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: 'typing', section, blocks }));
  }

  subscribe(listener: (event: LiveEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: LiveEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

/** Home's live connection to the cloud's library: every card when it connects, then each change; and why, if Quillipi closes it. */
export class LibraryLive extends Socket<LibraryMessage> {
  constructor(
    private readonly onMessage: (message: LibraryMessage) => void,
    private readonly onClosed: (closed: Closed) => void = () => {},
  ) {
    super('/api/library/ws');
    this.start();
  }

  protected override received(message: LibraryMessage): void {
    this.onMessage(message);
  }

  protected override stopped(closed: Closed): void {
    this.onClosed(closed);
  }
}
