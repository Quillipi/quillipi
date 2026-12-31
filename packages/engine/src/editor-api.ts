/**
 * What the editor asks of a notebook, answered the same way wherever the notebook lives: its calls
 * (`/api/n/<notebook>/…`), its files, and the saves and updates on its live connection. Plain
 * values go in and out and nothing here is Node-only, so the laptop's server
 * (apps/inklog/src/server.ts) and the cloud serve the editor with this one module, and the two
 * can't drift apart. Each home keeps only what is its own: sign-in, address checks, the built
 * editor's files and its sockets.
 */
import {
  type Action,
  type Block,
  type HostInstructions,
  type Level,
  type NotebookOverview,
  type PendingChange,
  type Person,
  type PersonActor,
  type RepoInfo,
  type ReviewRule,
  type ServerMessage,
  can,
  estimateTokens,
  mayAnswer,
  readBlocks,
  renderRead,
  reviewNote,
  sameBlocks,
  whyNot,
} from '@inklog/core';
import { ORGANIZE_OPS, mapText, organizeOps, toolList } from './agent.js';
import { type Engine, type SectionEvent, UserError } from './engine.js';
import { LAYOUT, checkPath } from './store.js';

export const MAX_JSON_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const IMAGE_EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
const FILE_TYPES: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  json: 'application/json',
};
/**
 * A notebook's files can come from anywhere (an import, a pull), and an SVG can carry a script. In
 * an <img> it never runs, but opened on its own it would run with the editor's address, so every
 * file is served sandboxed, with nothing allowed to load or run.
 */
const FILE_POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";

/** One call from the editor, as plain values. */
export interface EditorCall {
  method: string;
  /** The address after `/api/n/<notebook>/`, still URL-encoded, such as `section` or `files/assets/9f2c41d0.png`. */
  path: string;
  query: URLSearchParams;
  contentType?: string;
  /** Reads the body, refusing more than `limit` bytes with a UserError. */
  body(limit: number): Promise<Uint8Array>;
}

export type EditorReply = { status: number; json: unknown } | { status: number; bytes: Uint8Array; headers: Record<string, string> };

/**
 * What open editors hear, as a function of whose editor it is (since 0.8.0): a section changed
 * elsewhere is the same for everyone, and the notebook's info is each person's own view of it, with
 * what they may do there (`level`, since 0.10.0), which the host knows for each connection.
 */
export type Update = (viewer: Person, level?: Level) => ServerMessage;

/**
 * What each of the editor's calls needs (since 0.10.0, Design: Teams TD6): reading, writing, other
 * people's work, or the notebook's settings. Committing, ticking, approving and undoing need more
 * when the work is someone else's, which those calls check as they answer. Every call is tried as
 * every role from this list (apps/cloud/test/every-call.test.ts).
 */
export const EDITOR_CALLS: Record<string, Action> = {
  'GET repo': 'read',
  'GET overview': 'read',
  'POST visit': 'read',
  'POST details': 'manage',
  'GET section': 'read',
  'GET snapshot': 'read',
  'GET agent-view': 'read',
  'GET instructions': 'read',
  'POST instructions': 'manage',
  'GET history': 'read',
  'GET commit': 'read',
  // It turns a commit back into the person's own uncommitted work, which they then commit like any other.
  'POST undo': 'write',
  'POST sections': 'write',
  'POST organize': 'write',
  'POST delete': 'write',
  'POST commit': 'write',
  'POST include': 'write',
  // A commit that waits for review (since 0.13.0): everyone who can see the notebook reads it; who answers it, the call checks.
  'GET review': 'read',
  'POST review': 'write',
  // A commit sent back to them: reading its note touches nothing but their own list.
  'POST sent-back': 'read',
  'POST held': 'write',
  'GET undo-ai': 'read',
  'POST undo-ai': 'write',
  'GET conflict': 'read',
  // Dismissing a version kept for them touches nothing but their own list.
  'POST conflict': 'read',
  'POST assets': 'write',
};

export interface EditorApiOptions {
  /** Adds what only this home knows to the notebook's info, such as the laptop's remote access. */
  info?: (info: RepoInfo) => RepoInfo;
  /** The owner's AI instructions for every notebook, kept by the host (the cloud's library, from step 3.3). */
  sharedInstructions?: () => string | HostInstructions | undefined;
}

/**
 * `Connection` is how the host names one open editor, such as its WebSocket. Every call and every
 * message from an editor comes with the person whose editor it is (since 0.8.0): on a laptop its
 * one person, and in the cloud whoever signed in, as the Worker tells the room. In the cloud it also
 * comes with their level here (since 0.10.0), and nothing above it is done; on a laptop there is
 * none, and its one person may do everything. Calls also come with the notebook's own review rule,
 * where it has one (since 0.13.0, core's review.ts), and a commit it covers waits.
 */
export class EditorApi<Connection = unknown> {
  /** The editor whose save is being applied. It gets the result as its reply, not as an update. */
  private saving?: Connection;

  constructor(
    readonly engine: Engine,
    private readonly options: EditorApiOptions = {},
  ) {}

  /** The notebook's info as `viewer` sees it, with their level when the host gives one. */
  info(viewer: Person, level?: Level): RepoInfo {
    const info = this.engine.info(viewer, mayReview(level));
    const shown = this.options.info ? this.options.info(info) : info;
    return level ? { ...shown, level } : shown;
  }

  /**
   * Answers one call by `by`, at `level` when the host gives one, under the notebook's review `rule`
   * when it has one. Mistakes the person can fix come back as 400, calls above their level as 403 with
   * `denied`, and unknown calls as 404; anything else is thrown for the host to log.
   */
  async call(call: EditorCall, by: Person, level?: Level, rule?: ReviewRule): Promise<EditorReply> {
    try {
      if (call.method === 'GET' && call.path.startsWith('files/')) {
        allow(level, 'read');
        return await this.file(call.path.slice('files/'.length));
      }
      return { status: 200, json: await this.answer(call, by, level, rule) };
    } catch (error) {
      if (error instanceof Denied) return { status: 403, json: { error: error.message, denied: true } };
      if (error instanceof NotFound) return { status: 404, json: { error: 'Not found.' } };
      if (error instanceof UserError || error instanceof SyntaxError || (error instanceof Error && error.name === 'ZodError')) {
        return { status: 400, json: { error: errorMessage(error) } };
      }
      throw error;
    }
  }

  private async answer(call: EditorCall, by: Person, level?: Level, rule?: ReviewRule): Promise<unknown> {
    const query = (name: string) => call.query.get(name) ?? '';
    const engine = this.engine;
    const actor: PersonActor = { kind: 'person', person: by };
    const action = EDITOR_CALLS[`${call.method} ${call.path}`];
    if (!action) throw new NotFound();
    allow(level, action);
    // Whether they may take other people's work: commit it, approve it or undo it.
    const review = mayReview(level);
    switch (`${call.method} ${call.path}`) {
      case 'GET repo':
        return { ...this.info(by, level), ...(rule ? { review: rule } : {}) } satisfies RepoInfo;
      case 'GET overview': {
        const last = await engine.lastCommits();
        return { last: Object.fromEntries(last) } satisfies NotebookOverview;
      }
      case 'POST visit':
        // The bell's "since your last visit": when this person opened the notebook before.
        return { before: engine.personVisit(by) ?? null };
      case 'POST details': {
        const { name, about, colour } = await readJson<{ name?: unknown; about?: unknown; colour?: unknown }>(call);
        const text = (value: unknown) => (value === undefined ? undefined : String(value));
        return { commit: (await engine.setDetails({ name: text(name), about: text(about), colour: text(colour) }, by)) ?? null };
      }
      case 'GET section': {
        const section = engine.section(query('id'));
        if (!section) throw new UserError(`No section "${query('id')}".`);
        return section;
      }
      case 'GET snapshot':
        return { sections: Object.fromEntries(await engine.snapshot(query('commit'))) };
      case 'GET agent-view': {
        const section = engine.section(query('section'));
        const instructions = engine.instructionsText(this.options.sharedInstructions?.());
        return { map: `${instructions ? `${instructions}\n\n` : ''}${mapText(engine)}`, read: section ? renderRead({ id: query('section'), blocks: section.blocks }) : '', tools: toolList() };
      }
      case 'GET instructions': {
        // What an AI gets, exactly, and its rough cost in every map.
        const given = engine.instructionsText(this.options.sharedInstructions?.());
        return { text: engine.instructions(), given, tokens: estimateTokens(given) };
      }
      case 'POST instructions': {
        const { text } = await readJson<{ text?: unknown }>(call);
        if (typeof text !== 'string') throw new UserError('Send the instructions as text.');
        await engine.setInstructions(text, by);
        return { ok: true };
      }
      case 'GET history':
        // The commits that changed one section, newest first, for the History panel's "This section".
        return { commits: (await engine.sectionHistory(query('section'), 1000)).map((commit) => commit.oid) };
      case 'GET commit':
        // What a commit changed, for its row in the History panel.
        return await engine.commitDetails(query('commit'));
      case 'POST undo': {
        const { commit } = await readJson<{ commit?: unknown }>(call);
        return { lines: await engine.undoCommit(String(commit ?? ''), by) };
      }
      case 'POST sections': {
        const { title, folder } = await readJson<{ title?: unknown; folder?: unknown }>(call);
        return { id: await engine.createSection(String(title ?? ''), folder === undefined ? '' : String(folder), actor) };
      }
      case 'POST organize': {
        const { ops } = await readJson<{ ops?: unknown }>(call);
        return await engine.organize(organizeOps(ORGANIZE_OPS.parse(ops)), actor);
      }
      case 'POST delete': {
        const { section, folder } = await readJson<{ section?: unknown; folder?: unknown }>(call);
        if (typeof section === 'string') await engine.deleteSection(section, by);
        else if (typeof folder === 'string') return { sections: await engine.deleteFolder(folder, by) };
        else throw new UserError('Say which section or folder to delete.');
        return { ok: true };
      }
      case 'POST commit': {
        // `keys`: the changes the app showed ticked (since 0.6.2), so nothing it showed unticked goes in.
        const { message, keys } = await readJson<{ message?: unknown; keys?: unknown }>(call);
        if (keys !== undefined && !(Array.isArray(keys) && keys.every((key) => typeof key === 'string'))) throw new UserError('Send the ticked changes as a list.');
        const late = keys ? lateChanges(engine.pending(by, review), keys) : '';
        // Under the notebook's review rule it may wait for someone who can review it instead (since 0.13.0): `asked` is then its name.
        const { commit, asked } = await engine.commitOrAsk(String(message ?? ''), keys, by, { review, ...(rule ? { rule } : {}) });
        return { commit: commit ?? null, ...(asked ? { asked } : {}), ...(late ? { note: late } : {}) };
      }
      case 'POST include': {
        const { section, key, included } = await readJson<{ section?: unknown; key?: unknown; included?: unknown }>(call);
        if (included && !review) {
          const change = engine.pending(by, review).find((candidate) => candidate.section === String(section) && candidate.key === String(key));
          if (change?.others) throw new Denied(whyNot(level, 'review'));
        }
        engine.setIncluded(String(section), String(key), Boolean(included), by, review);
        return { ok: true };
      }
      case 'GET review': {
        // A commit that waits, with what it would change, or how it was answered (since 0.13.0).
        const page = engine.reviewPage(query('id'), by);
        if (!page) throw new NotFound();
        return page;
      }
      case 'POST review': {
        const { id, version, answer, note, takeOut } = await readJson<{ id?: unknown; version?: unknown; answer?: unknown; note?: unknown; takeOut?: unknown }>(call);
        const name = String(id ?? '');
        const waiting = engine.waitingCase(name);
        const yours = engine.isTheirsWaiting(name, by);
        if (answer === 'take-back' || answer === 'again') {
          if (waiting && !yours) throw new Denied('Only whoever asked for it, or whose AI did, takes a waiting commit back or asks again.');
          if (answer === 'again') return { asked: engine.askAgain(name, by) ?? null };
          engine.takeBack(name, by);
          return { ok: true };
        }
        if (answer !== 'approve' && answer !== 'send-back') throw new UserError('Say whether to approve it or send it back.');
        // Anyone who can review answers it; the one it belongs to does too, while no rule asks for a reviewer.
        if (waiting && !mayAnswer({ ...(rule ? { rule } : {}), reviews: review, writes: level === undefined || can(level, 'write'), yours, ...waiting })) {
          throw new Denied(yours ? 'Commits here need review, so someone who can review this notebook answers this one.' : whyNot(level, 'review'));
        }
        // The version they read: where newer words were asked for since, nothing happens and they are told.
        if (typeof version !== 'number') throw new UserError('Say which version of it you read.');
        if (answer === 'approve') return { commit: (await engine.approve(name, version, by)) ?? null };
        return await engine.sendBack(name, version, { note: reviewNote(note), takeOut: takeOut === true }, by);
      }
      case 'POST sent-back': {
        const { id } = await readJson<{ id?: unknown }>(call);
        engine.dismissSentBack(String(id ?? ''), by);
        return { ok: true };
      }
      case 'POST held':
        // A page opened before 0.13.0 answered by a change's place in the list, which could be another's by then.
        throw new UserError('This page is from before Quillipi was updated. Load it again, then answer.');
      case 'GET undo-ai':
        // What undoing one AI's uncommitted changes would do, for the History panel's card (since
        // 0.7.3); or one person's, by their GitHub number (since 0.8.0). The AI is named as this person
        // reads it, and `of` is the GitHub number of the person it works for (since 0.11.0).
        return call.query.has('person') ? engine.undoPersonPlan(query('person'), by) : engine.undoAiPlan(query('name'), by, call.query.get('of') || undefined);
      case 'POST undo-ai': {
        const { name, person, of } = await readJson<{ name?: unknown; person?: unknown; of?: unknown }>(call);
        // Their own words, or their own AIs', are theirs to undo; anyone else's need Can review.
        if (typeof person === 'string' && person) {
          if (!review && person !== by.id) throw new Denied(whyNot(level, 'review'));
          return await engine.undoPerson(person, by);
        }
        if (typeof name !== 'string' || !name) throw new UserError('Say which AI’s changes to undo.');
        const whose = typeof of === 'string' && of ? of : undefined;
        if (!review && !engine.aiIsTheirs(name, by, whose)) throw new Denied(whyNot(level, 'review'));
        return await engine.undoAi(name, by, whose);
      }
      case 'GET conflict': {
        // A version kept for this person, in full, for its card (since 0.7.1).
        const conflict = engine.conflict(query('id'), by);
        if (!conflict) throw new UserError('That version is no longer kept.');
        return conflict;
      }
      case 'POST conflict': {
        // The person used it, merged it or dismissed it: it is no longer kept.
        const { id } = await readJson<{ id?: unknown }>(call);
        engine.dismissConflict(String(id ?? ''), by);
        return { ok: true };
      }
      case 'POST assets': {
        const extension = IMAGE_EXTENSIONS[call.contentType ?? ''];
        if (!extension) throw new UserError('Only PNG, JPEG, GIF, WebP and SVG images can be added.');
        return { src: await engine.addAsset(await call.body(MAX_IMAGE_BYTES), extension) };
      }
      default:
        throw new NotFound();
    }
  }

  /** An image or drawing from the notebook's store, so it works wherever the notebook lives. */
  private async file(encoded: string): Promise<EditorReply> {
    let rel: string;
    try {
      rel = checkPath(decodeURIComponent(encoded));
    } catch {
      throw new NotFound(); // not a path inside the notebook
    }
    const folder = rel.split('/')[0];
    const type = FILE_TYPES[rel.slice(rel.lastIndexOf('.') + 1).toLowerCase()];
    const bytes = (folder === LAYOUT.assets || folder === LAYOUT.canvas) && type ? await this.engine.repo.readBytes(rel) : undefined;
    if (!bytes) throw new NotFound();
    // Assets are named by their content, so they never change.
    const cache = folder === LAYOUT.assets ? 'max-age=31536000, immutable' : 'no-cache';
    return { status: 200, bytes, headers: { 'content-type': type!, 'cache-control': cache, 'content-security-policy': FILE_POLICY, 'x-content-type-options': 'nosniff' } };
  }

  /**
   * Answers a message from an editor's live connection, `from`, whose person is `by`, at `level` when
   * the host gives one. Returns the reply for that editor, or nothing for a message that isn't a save,
   * such as the typing signal (since 0.7.1). Someone who may only view gets their save refused with
   * `denied`, and their typing changes nothing, so it never holds a block from AIs (since 0.10.0).
   */
  receive(text: string, from: Connection, by: Person, level?: Level): ServerMessage | undefined {
    let message: { type?: unknown; request?: unknown; section?: unknown; base?: unknown; blocks?: unknown; from?: unknown } | null;
    try {
      message = JSON.parse(text);
    } catch {
      return undefined;
    }
    const writes = level === undefined || can(level, 'write');
    if (message?.type === 'typing') {
      if (writes && Array.isArray(message.blocks)) this.engine.typingIn(String(message.section), message.blocks.filter((block): block is string => typeof block === 'string'), by);
      return undefined;
    }
    if (message?.type !== 'save') return undefined;
    const request = Number(message.request);
    if (!writes) return { type: 'error', request, error: whyNot(level, 'write'), denied: true };
    try {
      if (text.length > MAX_JSON_BYTES) throw new UserError(`That section is too large to save; the limit is ${Math.round(MAX_JSON_BYTES / 1024 / 1024)} MB.`);
      // Checked before the engine sees any of it (since 0.14.0): one save it couldn't write or show would stop the notebook for everyone.
      const blocks = readBlocks(message.blocks);
      if (!blocks) throw new UserError('That save was not a list of blocks.');
      const pins = message.from === undefined ? [] : readBlocks(message.from);
      if (!pins) throw new UserError('That save’s starting versions were not a list of blocks.');
      const section = String(message.section);
      this.saving = from;
      // A base that isn't a version string can't be placed; the engine answers it as stale.
      const reply = this.engine.save(section, typeof message.base === 'string' ? message.base : '', blocks, pins, by);
      // What the check tidied goes back too, so the page shows what Quillipi has.
      const tidied = !reply.blocks && !sameBlocks(blocks, message.blocks as Block[]) ? this.engine.section(section)?.blocks : undefined;
      return { type: 'saved', request, section, ...reply, ...(tidied ? { blocks: tidied } : {}) };
    } catch (error) {
      return { type: 'error', request, error: errorMessage(error) };
    } finally {
      this.saving = undefined;
    }
  }

  /**
   * Calls `send` with every update open editors should get: a section changed elsewhere, or the
   * notebook's info, each as a function of whose editor it is (Update). `except` is the editor whose
   * save caused the update; it already has the result as its reply. Returns a function that stops
   * the updates.
   */
  listen(send: (update: Update, except?: Connection) => void): () => void {
    const onSection = (event: SectionEvent) => {
      const message: ServerMessage = { type: 'section', section: event.id, version: event.version, blocks: event.blocks, actor: event.actor };
      send(() => message, this.saving);
    };
    const onRepo = () => send((viewer, level) => ({ type: 'repo', info: this.info(viewer, level) }));
    this.engine.on('section', onSection).on('repo', onRepo);
    return () => void this.engine.off('section', onSection).off('repo', onRepo);
  }
}

/**
 * Ticked changes that an AI changed again after the app showed them, which a commit leaves out:
 * a sentence saying so, or ''.
 */
function lateChanges(pending: readonly PendingChange[], keys: readonly string[]): string {
  const shown = new Set(keys);
  const late = pending.filter((change) => shown.has(`${change.section} ${change.key}`) && !change.included && change.working !== undefined);
  if (!late.length) return '';
  const names = [...new Set(late.map((change) => change.makers.filter((maker) => maker.kind === 'agent').at(-1)?.name ?? 'An AI'))];
  const who = names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${who} changed ${late.length === 1 ? 'one of them' : `${late.length} of them`} just now, so ${late.length === 1 ? 'it waits' : 'they wait'} for your next commit.`;
}

class NotFound extends Error {}

/** A call above the person's level here (since 0.10.0): answered with 403, saying why. */
class Denied extends Error {}

/** Refuses an action above the level, when there is one; a laptop gives none, and its one person may do everything. */
function allow(level: Level | undefined, action: Action): void {
  if (level !== undefined && !can(level, action)) throw new Denied(whyNot(level, action));
}

/** Whether someone at this level may take other people's work; with no level (a laptop), they may. */
function mayReview(level: Level | undefined): boolean {
  return level === undefined || can(level, 'review');
}

async function readJson<T>(call: EditorCall): Promise<T> {
  const value: unknown = JSON.parse(new TextDecoder().decode(await call.body(MAX_JSON_BYTES)) || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new UserError('Send a JSON object.');
  return value as T;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
