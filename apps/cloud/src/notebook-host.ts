/**
 * One notebook in the cloud: its store, its engine (opened on first use) and its GitHub mirror.
 * The Durable Object (notebook-object.ts) is a thin wrapper around this, so the tests can run it
 * in Node.
 *
 * After every change the room tells the library (library.ts) how it stands: a short summary for
 * the notebook's card on Home, sent at most every few seconds, and at most every half a minute while
 * all it would say is that the same person is still editing the same section (since 0.12.1): every
 * report costs a request on each side and several rows of the free plan's daily limits.
 *
 * Since 0.10.3 (step T3c) a deleted notebook's room is erased after its 30 days in Recently deleted
 * (notebook-object.ts, erase): once GitHub has every commit on its way there, or when it never will.
 * The room then keeps one mark, ERASED_KEY, and never starts, imports or serves a notebook again;
 * unless a release from before 0.10.3, rolled back to, has since started one there, which knows
 * nothing of marks: then the room is that notebook's, and the mark no longer counts.
 */
import { type Actor, type AgentRef, type AiLimit, type AiMode, type AiPerson, type BackupState, type Hold, type HostInstructions, type Level, type NotebookSummary, type PendingChange, type Person, type RecentEdit, type RepoInfo, type ReviewRule, type SectionMark, type ServerMessage, type TreeItem, type WaitingBrief, type WaitingCommit, firstLine, onGitHub, orgWhose, otherSaver } from '@inklog/core';
import { type AnsweredEvent, EditorApi, type EditorCall, type EditorReply, Engine, LAYOUT, type Update, UserError, initNotebook, runTool } from '@inklog/engine';
import type { DurableStore } from './durable-store.js';
import type { Directory, KeptWords, ReviewAnswer } from './library.js';
import type { Mirror } from './mirror.js';

export interface NotebookStatus {
  exists: boolean;
  sections?: number;
  commits?: number;
  uncommitted?: number;
  /** How the GitHub mirror stands, when it is set up. */
  mirror?: string;
  /** Its notebook was deleted, and its storage erased (since 0.10.3). */
  erased?: boolean;
}

/**
 * What the door adds to a tool call: from the library (library.ts, route) the owner's instructions
 * for every notebook, and for map the notebooks there are; and what the caller may do (since 0.7.4;
 * before, only whether an access key may only read), so the room refuses any tool that writes itself
 * for Read only, and holds every commit for the owner's review for Commits wait for you.
 */
export interface RoomContext {
  /** The instructions for every notebook, each with who set them (since 0.11.0; before, the person's own text): its person's own and its organization's. */
  shared?: string | HostInstructions;
  directory?: Directory;
  mode?: AiMode;
  /**
   * What made the caller's mode lower than its own (since 0.11.0; since 0.10.0 a sentence, for its
   * person's level alone): its person's level, its organization's rule for AIs or the notebook's own.
   */
  limits?: AiLimit[];
  /** The notebook's own review rule, when it has one (since 0.13.0): every AI's commit there waits for someone who can review it. */
  review?: ReviewRule;
  /** The notebook's organization's name, which those sentences name (since 0.11.0). */
  org?: string;
  /** The notebook's address, as AIs name it (since 0.9.0): `inklog`, or `acme/roadmap` in an organization. Its room's name when left out. */
  name?: string;
}

/** What New notebook gives a room to start with, and who made it, for its first commit (since 0.9.0; before, the owner). */
export interface NewNotebookDetails {
  title: string;
  about?: string;
  colour?: string;
  by?: Person;
}

export interface NotebookHostOptions {
  /** Sends the room's summary to the library. A failure is retried with the next report. */
  report?: (summary: NotebookSummary) => Promise<void>;
  /** Asks for flushReport() to run no later than `time` (the Durable Object's alarm). */
  schedule?: (time: number) => Promise<void>;
  /**
   * Sends an update to every open editor but `except`: a section changed elsewhere, or the
   * notebook's info, each as its own person sees it (Update, since 0.8.0). In a Durable Object, its
   * hibernating WebSockets, each of which keeps its person.
   */
  broadcast?: (update: Update, except?: unknown) => void;
  /**
   * Tells the library which commit that waited for review a person approved or sent back, for its
   * organization's audit log (since 0.13.0) and the asker's Inbox, and whose words are kept for them,
   * for theirs (since 0.13.1).
   */
  reviewed?: (person: string, answer: ReviewAnswer) => Promise<void>;
  wordsKept?: (person: string, words: KeptWords) => Promise<void>;
  now?: () => number;
}

/** Reports to the library are at least this far apart, so a burst of edits sends one. */
export const REPORT_GAP_MS = 2000;
/**
 * And this far apart when nothing but times would change on the card, such as when a section was
 * last edited (since 0.12.1); the same goes for keeping those times in the room's storage.
 */
export const TIMES_GAP_MS = 30_000;
/** Sections remembered as edited lately; the card shows the newest four that still exist. */
const RECENT_KEPT = 12;
const RECENT_SHOWN = 4;
const AGENT_COMMITS_SHOWN = 10;
/** Sections listed with uncommitted changes on the card, at most, and commits that wait for review (since 0.13.0). */
const MARKED_SHOWN = 20;
const WAITING_SHOWN = 20;
/** The most of a waiting commit's message, and of its sections' titles, that a card carries. */
const TITLES_SHOWN = 5;
const RECENT_KEY = 'recent-edits';
/**
 * The mark an erased room keeps (since 0.10.3): when it was erased and whether GitHub had all of its
 * notebook, as JSON. Its storage held nothing else after that.
 */
export const ERASED_KEY = 'erased';

/** What erasing a room needs to know first: whether it may go now, and whether GitHub has all of it; or what it waits for. */
export type EraseCheck = { erase: true; onGitHub: boolean } | { waiting: string };

export class NotebookHost {
  private engine?: Promise<Engine>;
  private editorApi?: EditorApi;
  /** The instructions for every notebook, as the library gave them for the editor's current call: each person's own and, since 0.11.0, the organization's. */
  private shared?: string | HostInstructions;
  /** The last report to the library: when, and what it said, whole and without its times. */
  private lastReport?: { at: number; text: string; news: string };
  /** When the room last looked whether there was something to report, and the timer for looking again. */
  private lookedAt?: number;
  private look?: ReturnType<typeof setTimeout>;
  /** Who edited which section lately, and when storage last heard the first one's time. */
  private recent?: Omit<RecentEdit, 'title' | 'folder'>[];
  private recentKept = 0;
  /** The library told of the last answered commit (since 0.13.0) and of words kept, which a call waits for before it answers. */
  private logged: Promise<void> = Promise.resolve();

  constructor(
    readonly store: DurableStore,
    readonly name: string,
    /**
     * The Quillipi's owner, with their GitHub number and username where they are set up: the
     * notebook's own person, whom its engine knows by that number (since 0.8.0), and who makes a
     * new notebook's first commit.
     */
    private readonly person: Person,
    /** The GitHub mirror, when the GitHub App is set up. */
    readonly mirror?: Mirror,
    private readonly options: NotebookHostOptions = {},
  ) {}

  /** Whether this room's notebook was deleted and its storage erased (since 0.10.3): it never holds a notebook again. */
  erased(): { at: number; onGitHub: boolean } | undefined {
    const mark = this.store.getMeta(ERASED_KEY);
    // A release from before 0.10.3, rolled back to, may have started a notebook here since, unaware of the mark.
    if (mark === undefined || this.store.commitCount() > 0) return undefined;
    const { at, onGitHub: github } = JSON.parse(mark) as { at?: unknown; onGitHub?: unknown };
    return { at: Number(at), onGitHub: github === true };
  }

  /**
   * Whether this deleted notebook's room may be erased now (since 0.10.3): once GitHub has every
   * commit, and when it never will, as with no backup or a stopped one, which the Delete dialog
   * warned of; while a push or its repo is on its way it waits, unless `force`, a week later.
   */
  eraseCheck(force: boolean): EraseCheck {
    const backup = this.backup();
    const github = this.store.commitCount() === 0 ? 'yes' : onGitHub(backup);
    if (github === 'coming' && !force) return { waiting: backup.text };
    return { erase: true, onGitHub: github === 'yes' };
  }

  /** Waits for the engine to finish writing, before the room's storage goes; nothing is reported after. */
  async settleBeforeErase(): Promise<void> {
    if (this.engine) await (await this.engine).flush();
    if (this.look !== undefined) clearTimeout(this.look);
  }

  /** An erased room serves nothing: it says what happened rather than start an empty notebook or import it again from GitHub. */
  private live(): void {
    if (this.erased()) throw new UserError(`${this.name} was deleted, and its copy here erased. Its history stays in its GitHub repo.`);
  }

  /** The notebook's engine. Without a mirror, a notebook that doesn't exist yet is started, empty. */
  open(): Promise<Engine> {
    this.engine ??= this.load().catch((error: unknown) => {
      this.engine = undefined; // let the next call try again
      throw error;
    });
    return this.engine;
  }

  /**
   * Starts a new notebook here: an About section and a first commit, so it can be written in at
   * once; its GitHub repo is made in the background. 'taken' if this room already holds one.
   */
  async create(details: NewNotebookDetails): Promise<'made' | 'taken'> {
    if (this.erased() || (await this.store.read(LAYOUT.meta)) !== undefined || this.store.commitCount() > 0 || this.engine) return 'taken';
    await initNotebook(this.store, { name: details.title, person: details.by ?? this.person, starter: 'about', about: details.about, colour: details.colour });
    await this.mirror?.begin();
    await this.reportSoon();
    return 'made';
  }

  /** Links this room to the notebook's repo already on GitHub, which is imported in the background. */
  async adopt(): Promise<string> {
    this.live();
    if (!this.mirror) throw new UserError('Adding a notebook from GitHub needs the GitHub App: GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY.');
    const text = await this.mirror.adopt();
    await this.reportSoon();
    return text;
  }

  /**
   * Runs an agent's tool call. Everything it changed is saved before the reply goes back, and any
   * new commit is then pushed to GitHub. With a mirror, the first call imports the notebook.
   */
  async runTool(agent: AgentRef, tool: string, args: unknown, { shared, directory, mode, limits, review, org, name }: RoomContext = {}): Promise<string> {
    this.live();
    await this.mirror?.ready();
    const engine = await this.open();
    // map names the notebooks by their addresses, this one among them.
    const notebooks = directory && { ids: directory.notebooks.map((notebook) => notebook.name), fallback: directory.defaultName, here: name ?? this.name };
    try {
      // map shows how the mirror stands when it needs a person, and names the notebooks.
      const why = { ...(limits?.length ? { limits } : {}), ...(review ? { review } : {}), ...(org ? { org } : {}), address: name ?? this.name };
      return await runTool(engine, agent, tool, args, { sharedInstructions: shared, notice: tool === 'map' ? this.mirror?.notice() : undefined, notebooks, ...(mode ? { mode } : {}), ...why });
    } finally {
      await this.settle();
    }
  }

  /** After a call: everything saved, any new commit on its way to GitHub, and the library told. */
  private async settle(): Promise<void> {
    const engine = await this.open();
    await engine.flush();
    // A push that can't be scheduled is reported by the mirror later; it never fails the call.
    await this.mirror?.changed().catch((error: unknown) => console.error('Could not schedule a push:', error));
    await this.logged;
    await this.reportSoon();
  }

  /** The editor's side of the notebook, made with the engine, so open editors hear agents' changes too. */
  private async editor(): Promise<EditorApi> {
    await this.open();
    return this.editorApi!;
  }

  /**
   * One call from the editor (editor-api.ts), the same calls the laptop answers, by `by`, the person
   * signed in (since 0.8.0), at `level`, what they may do here (since 0.10.0), under the notebook's
   * `review` rule (since 0.13.0). Like a tool call, everything it changed is saved before the reply
   * goes back, and a commit is then pushed.
   */
  async editorCall(call: EditorCall, by: Person, level: Level, sharedInstructions?: string | HostInstructions, review?: ReviewRule): Promise<EditorReply> {
    if (this.erased()) return { status: 410, json: { error: `${this.name} was deleted, and its copy here erased.` } };
    await this.mirror?.ready();
    const editor = await this.editor();
    this.shared = sharedInstructions;
    try {
      return await editor.call(call, by, level, review);
    } finally {
      await this.settle();
    }
  }

  /** The notebook's info as one person sees it at their level, for a live connection whose level just changed (since 0.10.0). */
  async info(viewer: Person, level: Level): Promise<RepoInfo> {
    return (await this.editor()).info(viewer, level);
  }

  /**
   * A message from an open editor's live connection, `from`, whose person is `by` (since 0.8.0) at
   * `level` (since 0.10.0): its
   * reply, or nothing. The reply goes to `send` the moment it is worked out, before anything else
   * can happen in the room, so a save's answer always reaches the editor before news of a change
   * made after it: the editor relies on that to know which changes its save took in
   * (core/after-save.ts). Saves are not flushed one by one; the engine writes a section 300 ms after
   * its last change, and a room doesn't nap while that timer waits. The typing signal has no reply
   * and changes nothing to report.
   */
  async editorMessage(text: string, from: unknown, by: Person, level: Level, send?: (reply: ServerMessage) => void): Promise<ServerMessage | undefined> {
    this.live();
    await this.mirror?.ready();
    const reply = (await this.editor()).receive(text, from, by, level);
    if (!reply) return undefined;
    send?.(reply);
    await this.reportSoon();
    return reply;
  }

  /** The alarm: the mirror's next step, then a report if one is due. Open editors hear how the backup stands. */
  async alarm(): Promise<void> {
    if (this.erased()) return;
    try {
      await this.mirror?.step();
    } finally {
      await this.reportSoon();
      const editor = this.editorApi;
      if (editor) this.options.broadcast?.((viewer, level) => ({ type: 'repo', info: editor.info(viewer, level) }));
    }
  }

  /** A short summary, without starting or importing a notebook that doesn't exist. */
  async status(): Promise<NotebookStatus> {
    if (this.erased()) return { exists: false, erased: true };
    const mirror = this.mirror ? { mirror: this.mirror.status() } : {};
    if ((await this.store.read(LAYOUT.meta)) === undefined) return { exists: false, ...mirror };
    const info = (await this.open()).info();
    return { exists: true, sections: info.sections.length, commits: info.commits.length, uncommitted: info.pending.length, ...mirror };
  }

  /** How the notebook's backup to GitHub stands. */
  backup(): BackupState {
    return this.mirror?.backup() ?? { state: 'off', text: 'Not backed up: the GitHub App is not set up here.' };
  }

  /** What the library keeps on the notebook's card. A notebook still being imported has only its backup state. */
  async summary(): Promise<NotebookSummary> {
    const backup = this.backup();
    if ((await this.store.read(LAYOUT.meta)) === undefined) {
      return { title: this.name, sections: 0, folders: 0, commits: 0, uncommitted: 0, agentUncommitted: 0, held: 0, recent: [], agentCommits: [], backup };
    }
    const engine = await this.open();
    // Every AI by its name alone, with the person it works for beside it, since everyone reads a card alike (since 0.11.0).
    const info = engine.info(engine.owner, true, true);
    const { name: title, about, colour } = engine.details();
    const places = new Map(info.sections.map((section) => [section.id, section]));
    const waits = new Set(info.pending.flatMap((change) => (change.held ? [change.section] : [])));
    const recent: RecentEdit[] = [];
    for (const edit of this.recentEdits()) {
      const section = places.get(edit.id);
      if (section && recent.length < RECENT_SHOWN) recent.push({ ...edit, title: section.title, folder: section.folder, ...(waits.has(edit.id) ? { waits: true as const } : {}) });
    }
    const latest = info.commits[0];
    // Someone's own words, kept when another person saved over them, are told of in their Inbox (since 0.13.1).
    const kept = (info.conflicts ?? []).filter((conflict) => otherSaver(conflict) === undefined).length;
    return {
      title,
      ...(about ? { about } : {}),
      ...(colour ? { colour } : {}),
      sections: info.sections.length,
      folders: countFolders(info.tree),
      commits: info.commits.length,
      ...(latest ? { last: { number: latest.number, message: latest.message, ...(latest.agent ? { agent: latest.agent } : {}), at: latest.at } } : {}),
      uncommitted: info.pending.length,
      agentUncommitted: info.pending.filter((change) => change.by.includes('agent')).length,
      held: info.waiting?.length ?? 0,
      ...(info.waiting?.length ? { waiting: info.waiting.slice(0, WAITING_SHOWN).map(brief) } : {}),
      ...(kept ? { kept } : {}),
      // Blocks held for AIs after an edit war, while the hold lasts: Home's bell says so (since 0.7.3).
      ...(info.holds?.length ? { holds: holdsWith(info.holds, engine.holdPeople(), places) } : {}),
      recent,
      agentCommits: info.commits
        .filter((commit) => commit.agent)
        .slice(0, AGENT_COMMITS_SHOWN)
        .map((commit) => ({ number: commit.number, agent: commit.agent!, message: commit.message, at: commit.at, author: commit.author })),
      pendingSections: marks(info.pending.filter((change) => !change.held || change.newer), places),
      ...(engine.lastAgent() ? { lastAgent: engine.lastAgent() } : {}),
      backup,
    };
  }

  /**
   * Sends the summary to the library if it changed, at most every REPORT_GAP_MS, and every
   * TIMES_GAP_MS while only times in it did. When it has to wait, the room looks again after
   * REPORT_GAP_MS, if it is still awake, and the alarm asks for it TIMES_GAP_MS after the last
   * report whatever happens to the room meanwhile: a room that slept or stopped has no last report,
   * so it sends one. A report that fails goes with the next, and never fails the caller.
   */
  async reportSoon(): Promise<void> {
    const { report, schedule } = this.options;
    if (!report) return;
    const now = this.now();
    // Never before the room looks again: an alarm asked for in the past would come at once, and ask again.
    const askLater = () => schedule?.(Math.max((this.lastReport?.at ?? now) + TIMES_GAP_MS, (this.lookedAt ?? now) + REPORT_GAP_MS));
    if (this.lookedAt !== undefined && now - this.lookedAt < REPORT_GAP_MS) {
      this.look ??= setTimeout(() => void this.reportSoon(), this.lookedAt + REPORT_GAP_MS - now);
      await askLater();
      return;
    }
    if (this.look !== undefined) clearTimeout(this.look);
    this.look = undefined;
    this.lookedAt = now;
    try {
      const summary = await this.summary();
      const text = JSON.stringify(summary);
      const last = this.lastReport;
      if (text === last?.text) return;
      const news = JSON.stringify(summary, (key, value: unknown) => (key === 'at' ? undefined : value));
      if (news === last?.news && now - last.at < TIMES_GAP_MS) {
        await askLater();
        return;
      }
      await report(summary);
      this.lastReport = { at: now, text, news };
    } catch (error) {
      console.error('Could not report to the library:', error);
    }
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private async load(): Promise<Engine> {
    this.live();
    if ((await this.store.read(LAYOUT.meta)) === undefined) {
      await initNotebook(this.store, { name: this.name, person: this.person });
    }
    const engine = await Engine.fromStore(this.store, this.name, { owner: this.person });
    engine.on('section', ({ id, actor }) => this.noteEdit(id, actor));
    this.editorApi = new EditorApi(engine, {
      // The editor shows how the backup stands, beside the notebook's info.
      info: (info) => ({ ...info, backup: this.backup() }),
      sharedInstructions: () => this.shared,
    });
    const { broadcast, reviewed, wordsKept } = this.options;
    if (broadcast) this.editorApi.listen(broadcast);
    // An answer stands, and words stay kept, whether or not the library hears of it.
    const tell = (told: () => Promise<void>) => {
      this.logged = this.logged.then(told).catch((error: unknown) => console.error('Could not tell the library:', error));
    };
    if (reviewed) {
      engine.on('answered', (event) => {
        const [person, answer] = [event.answeredBy.id, forLibrary(event)];
        if (person && answer) tell(() => reviewed(person, answer));
      });
    }
    if (wordsKept) engine.on('kept', ({ person, ...words }) => tell(() => wordsKept(person, words)));
    return engine;
  }

  /**
   * Remembers who edited a section and when, in the room's own storage, so a nap doesn't forget it;
   * for an AI, whom it works for (since 0.11.0): its person, or its organization for an organization key (since 0.11.2).
   * While the same one goes on in the same section only the time changes, which storage hears every
   * TIMES_GAP_MS (since 0.12.1).
   */
  private noteEdit(id: string, actor: Actor): void {
    const by = actor.kind === 'agent' ? actor.agent : (actor.person ?? this.person).name;
    const whose = actor.kind !== 'agent' ? undefined : actor.org ? { id: orgWhose(actor.org.id), name: actor.org.name } : actor.person?.id ? { id: actor.person.id, name: actor.person.name } : undefined;
    const edit = { id, by, agent: actor.kind === 'agent', at: this.now(), ...(whose ? { of: whose } : {}) };
    const [latest] = this.recentEdits();
    const goesOn = latest !== undefined && JSON.stringify({ ...latest, at: 0 }) === JSON.stringify({ ...edit, at: 0 });
    this.recent = [edit, ...this.recentEdits().filter((earlier) => earlier.id !== id)].slice(0, RECENT_KEPT);
    if (goesOn && edit.at - this.recentKept < TIMES_GAP_MS) return;
    this.store.setMeta(RECENT_KEY, JSON.stringify(this.recent));
    this.recentKept = edit.at;
  }

  private recentEdits(): Omit<RecentEdit, 'title' | 'folder'>[] {
    if (!this.recent) {
      const saved = this.store.getMeta(RECENT_KEY);
      this.recent = saved ? (JSON.parse(saved) as Omit<RecentEdit, 'title' | 'folder'>[]) : [];
    }
    return this.recent;
  }
}

/** An answer as the library keeps it (since 0.13.0): approved or sent back, by a person. What someone took back themselves was never answered. */
function forLibrary({ id, how, message, by, number, note }: AnsweredEvent): ReviewAnswer | undefined {
  if (how !== 'approved' && how !== 'sent-back') return undefined;
  const asked = by.kind === 'agent' ? { agent: by.name, asker: by.of?.id } : { asker: by.id };
  // An organization's own key works for nobody who could hear of it.
  const asker = asked.asker?.startsWith('org:') ? undefined : asked.asker;
  return {
    id,
    how,
    message,
    by: by.of ? `${by.name} (${by.of.name})` : by.name,
    ...(asker ? { asker } : {}),
    ...(asked.agent ? { agent: asked.agent } : {}),
    ...(number ? { number } : {}),
    ...(note ? { note } : {}),
  };
}

/** A waiting commit as Home's cards carry it (since 0.13.0): what it is, who asked and whether it holds an AI's work, which say whom it waits for. */
function brief({ id, message, at, by, ai, count, sections }: WaitingCommit): WaitingBrief {
  return { id, message: firstLine(message), at, by, ...(ai ? { ai } : {}), count, sections: sections.slice(0, TITLES_SHOWN).map((section) => section.title) };
}

/**
 * The sections that have changes, with how many, which AIs made any of them, by name, and whether
 * the person did; changes with no section of their own are left out.
 */
function marks(changes: readonly PendingChange[], places: ReadonlyMap<string, { title: string; folder: string }>): SectionMark[] {
  const found = new Map<string, SectionMark & { agents: string[] }>();
  for (const change of changes) {
    const place = places.get(change.section);
    if (!place) continue;
    const mark = found.get(change.section) ?? { id: change.section, title: place.title, folder: place.folder, count: 0, agent: false, agents: [], person: false };
    mark.count += 1;
    for (const maker of change.makers) {
      if (maker.kind === 'person') mark.person = true;
      else if (!(mark.ais ?? []).some((ai) => ai.name === maker.name && ai.of?.id === maker.of?.id)) {
        // By name for apps from before 0.11.0, and with the person each works for, so Home names someone else's with theirs.
        if (!mark.agents.includes(maker.name)) mark.agents.push(maker.name);
        mark.ais = [...(mark.ais ?? []), { name: maker.name, ...(maker.of ? { of: maker.of } : {}) }];
      }
    }
    mark.agent = mark.agents.length > 0;
    found.set(change.section, mark);
  }
  return [...found.values()].slice(0, MARKED_SHOWN);
}

/** The holds for a card: each with its section's title and, since 0.11.0, the person each of its two AIs works for. */
function holdsWith(holds: readonly Hold[], people: readonly (AiPerson | null)[][], places: ReadonlyMap<string, { title: string }>): NonNullable<NotebookSummary['holds']> {
  return holds.map((hold, index) => ({ section: hold.section, title: places.get(hold.section)?.title ?? hold.section, ais: hold.ais, until: hold.until, ...(people[index]?.some(Boolean) ? { of: people[index]! } : {}) }));
}

function countFolders(items: readonly TreeItem[]): number {
  return items.reduce((sum, item) => (typeof item === 'string' ? sum : sum + 1 + countFolders(item.items)), 0);
}
