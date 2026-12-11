/**
 * The change log (since 0.7.0): every change made to a block in the last week, in the engine's
 * order, with who made it, when, and the block's @hash before and after; and the earlier versions
 * of each block, kept for at least a day. With it:
 *
 * - an AI's edit based on an older version of a block is merged with what changed since, against
 *   the very version it read (core's PatchPast), and a clash says who changed what;
 * - a chat is told what others changed in a section since it read it ('since you read');
 * - the person's commit leaves an AI's work of the last 2 minutes unticked.
 *
 * It is local state, never committed: one JSON file per section in .inklog/log/, written only when
 * that section changes, so a busy section never makes the others' logs be written again. The
 * arrangement (folders and order) has a log of its own, as the section "".
 */
import { type Block, type SectionDiff, blockHash, byId } from '@inklog/core';
import { LAYOUT, type NotebookStore } from './store.js';

export const LOG_DIR = `${LAYOUT.local}/log`;

/** One change to a block, or to the arrangement. */
export interface LogEntry {
  /** Its number on the notebook's change count, which orders every change. */
  n: number;
  /** Who made it, by maker key: a person (`person:<number>`, or plain `person` on a laptop), or an AI as `ai:<connection>` with its visit. */
  by: string;
  /** When, in milliseconds since 1970. */
  at: number;
  how: 'edited' | 'added' | 'deleted';
  /** The block's @hash before; none for a new block. */
  was?: string;
  /** Its @hash after; none for a deleted block. */
  now?: string;
  /** A deleted block: the block before it then that stayed, or null for the top. */
  after?: string | null;
}

/** An earlier version of a block, without its ID, which its file and key already give. */
type Version = Omit<Block, 'id'>;

/** One section's log, as its file keeps it. */
interface SectionLog {
  /** Each block's changes, oldest first. */
  blocks: Record<string, LogEntry[]>;
  /** Each block's earlier versions, by @hash: what it held before a change. */
  versions: Record<string, Record<string, Version>>;
  /** When the section itself was deleted, and by whom. */
  deleted?: { by: string; at: number };
}

const DAY_MS = 24 * 60 * 60_000;
/** Changes are kept this long, and longer while their block has uncommitted changes. */
const ENTRY_KEPT_MS = 7 * DAY_MS;
/** Earlier versions are kept this long after a change replaced them, and longer while their block has uncommitted changes. */
const VERSION_KEPT_MS = DAY_MS;
/** The most changes a notebook keeps; past it, the oldest go first. */
const MAX_ENTRIES = 50_000;
/** The most text a notebook's earlier versions hold, in characters; past it, the oldest go first. */
const MAX_VERSION_CHARS = 2_000_000;
/** How often old changes and versions are looked for. */
const TIDY_MS = 10 * 60_000;
/** The arrangement's log is the section "", kept under this file name, which no section ID can have. */
const ARRANGEMENT_FILE = '_arrangement';

export class ChangeLog {
  private readonly sections = new Map<string, SectionLog>();
  /** Sections whose files must be written, or removed when their log is empty. */
  private readonly dirty = new Set<string>();
  private tidied = 0;

  /** Reads every section's log. A file that can't be read starts afresh, as local state does. */
  static async load(store: NotebookStore): Promise<ChangeLog> {
    const log = new ChangeLog();
    for (const file of await store.list(LOG_DIR, '.json')) {
      const name = file.slice(LOG_DIR.length + 1, -'.json'.length);
      const section = readSectionLog(await store.read(file));
      if (section) log.sections.set(name === ARRANGEMENT_FILE ? '' : name, section);
    }
    return log;
  }

  /** Writes the logs that changed since the last save; an empty log's file is removed. */
  async save(store: NotebookStore): Promise<void> {
    const sections = [...this.dirty];
    this.dirty.clear();
    for (const section of sections) {
      const log = this.sections.get(section);
      const file = `${LOG_DIR}/${section || ARRANGEMENT_FILE}.json`;
      if (log) await store.write(file, `${JSON.stringify(log)}\n`);
      else await store.remove(file);
    }
  }

  /**
   * Notes the changes from `before` to `after` in a section, which `diff` lists, as change `n` by
   * `by`: each block edited, added or deleted, keeping the version each edit or deletion replaced.
   * A move changes no block's content, so it isn't a change here.
   */
  record(section: string, before: readonly Block[], after: readonly Block[], diff: SectionDiff, by: string, n: number, at: number): void {
    const changed = [...diff.changes].filter(([, change]) => change !== 'moved');
    if (!changed.length && !diff.removed.length) return;
    const log = this.open(section);
    delete log.deleted;
    const old = byId(before);
    const fresh = byId(after);
    for (const [id, change] of changed) {
      const now = blockHash(fresh.get(id)!);
      this.add(log, id, change === 'added' ? { n, by, at, how: 'added', now } : { n, by, at, how: 'edited', was: this.keep(log, old.get(id)!), now });
    }
    for (const removal of diff.removed) {
      for (const block of removal.blocks) this.add(log, block.id, { n, by, at, how: 'deleted', was: this.keep(log, block), after: removal.after });
    }
  }

  /** Notes a change to the arrangement: its folders, their names, or the order. */
  recordArrangement(by: string, n: number, at: number): void {
    this.add(this.open(''), 'layout', { n, by, at, how: 'edited' });
  }

  /** Notes that a section was deleted, by whom, and when. */
  recordDeletedSection(section: string, by: string, at: number): void {
    this.open(section).deleted = { by, at };
  }

  /**
   * Takes in a change known only from before 0.7.0, when local state kept the last change to each
   * block (`stamps`), unless the log already has it or a later one. It has no versions.
   */
  takeIn(section: string, block: string, entry: LogEntry): void {
    const last = this.last(section, block);
    if (last && last.n >= entry.n) return;
    this.add(this.open(section), block, entry);
  }

  // Questions -------------------------------------------------------------------

  /** The last change to a block, or to the arrangement as the section "" and the block `layout`. */
  last(section: string, block: string): LogEntry | undefined {
    return this.sections.get(section)?.blocks[block]?.at(-1);
  }

  /** The last change to each block of a section that has one. */
  lastOfEach(section: string): [string, LogEntry][] {
    return Object.entries(this.sections.get(section)?.blocks ?? {}).flatMap(([block, entries]) => (entries.length ? [[block, entries.at(-1)!] as [string, LogEntry]] : []));
  }

  /** The changes to a block after a version of it, oldest first; undefined when that version isn't in the log. */
  since(section: string, block: string, hash: string): LogEntry[] | undefined {
    const entries = this.sections.get(section)?.blocks[block] ?? [];
    const start = startAfter(entries, hash);
    return start === undefined ? undefined : entries.slice(start);
  }

  /**
   * A block's changes since its version at the last commit, or since it was added when it is new
   * since (`committed` null), oldest first; undefined when the log doesn't reach back that far.
   */
  uncommitted(section: string, block: string, committed: string | null): LogEntry[] | undefined {
    if (committed !== null) return this.since(section, block, committed);
    const entries = this.sections.get(section)?.blocks[block] ?? [];
    const added = entries.findLastIndex((entry) => entry.how === 'added');
    return added < 0 ? undefined : entries.slice(added);
  }

  /** Every change to a block that is kept, oldest first. */
  entries(section: string, block: string): readonly LogEntry[] {
    return this.sections.get(section)?.blocks[block] ?? [];
  }

  /** The blocks of a section with changes in the log, by ID: for blocks no longer in it, such as one an AI deleted. */
  blocks(section: string): string[] {
    return Object.keys(this.sections.get(section)?.blocks ?? {});
  }

  /** A block as it was at an earlier version, while that version is kept. */
  version(section: string, block: string, hash: string): Block | undefined {
    const kept = this.sections.get(section)?.versions[block]?.[hash];
    return kept && { id: block, ...kept };
  }

  /** Who deleted a section, and when, while its log is kept. */
  deletedSection(section: string): { by: string; at: number } | undefined {
    return this.sections.get(section)?.deleted;
  }

  /** When a block was added to its section, and by whom, while that change is kept. */
  added(section: string, block: string): LogEntry | undefined {
    return this.sections.get(section)?.blocks[block]?.findLast((entry) => entry.how === 'added');
  }

  /** Who added the blocks of a section, the first change to it that is still kept. */
  firstAdded(section: string): LogEntry | undefined {
    const added = Object.values(this.sections.get(section)?.blocks ?? {}).flatMap((entries) => entries.filter((entry) => entry.how === 'added'));
    return added.sort((a, b) => a.n - b.n)[0];
  }

  /**
   * Renames a maker in every entry, as when a cloud room's plain `person` becomes its owner's
   * `person:<number>` (since 0.8.0). Returns whether anything changed.
   */
  renameMaker(from: string, to: string): boolean {
    let renamed = false;
    for (const [section, log] of this.sections) {
      let here = false;
      for (const entries of Object.values(log.blocks)) {
        for (const entry of entries) {
          if (entry.by !== from) continue;
          entry.by = to;
          here = true;
        }
      }
      if (log.deleted?.by === from) {
        log.deleted.by = to;
        here = true;
      }
      if (here) this.touched(section);
      renamed ||= here;
    }
    return renamed;
  }

  /** Everyone with a change in the log, by maker key, so their names are kept for replies. */
  makers(): Set<string> {
    const keys = new Set<string>();
    for (const log of this.sections.values()) {
      for (const entries of Object.values(log.blocks)) for (const entry of entries) keys.add(entry.by);
      if (log.deleted) keys.add(log.deleted.by);
    }
    return keys;
  }

  // Keeping it small ----------------------------------------------------------------

  /**
   * Forgets changes older than a week and versions replaced more than a day ago, except a block's
   * uncommitted changes and the versions they replaced, which stay however old; then the oldest, past
   * 50,000 changes or 2 million characters of versions. `committed` says which blocks have
   * uncommitted changes: undefined for none, else the block's version at the last commit, or null
   * for a block new since. Runs at most every 10 minutes unless forced.
   */
  tidy(now: number, committed: (section: string, block: string) => string | null | undefined, force = false): void {
    if (!force && now - this.tidied < TIDY_MS) return;
    this.tidied = now;
    for (const [section, log] of this.sections) {
      let changed = false;
      for (const [block, entries] of Object.entries(log.blocks)) {
        // Changes from here on are uncommitted; a version the log no longer reaches back to keeps them all.
        const version = committed(section, block);
        const open = version === undefined ? entries.length : version === null ? 0 : (startAfter(entries, version) ?? 0);
        const kept = entries.filter((entry, index) => index >= open || now - entry.at <= ENTRY_KEPT_MS);
        const needed = new Set(entries.filter((entry, index) => index >= open || now - entry.at <= VERSION_KEPT_MS).map((entry) => entry.was));
        if (kept.length !== entries.length) {
          changed = true;
          if (kept.length) log.blocks[block] = kept;
          else delete log.blocks[block];
        }
        changed = this.forgetVersions(log, block, (hash) => needed.has(hash)) || changed;
      }
      for (const block of Object.keys(log.versions)) if (!log.blocks[block]) changed = this.forgetVersions(log, block, () => false) || changed;
      if (log.deleted && now - log.deleted.at > ENTRY_KEPT_MS) {
        delete log.deleted;
        changed = true;
      }
      if (changed) this.touched(section);
    }
    this.keepWithin();
  }

  /** The oldest changes, then the oldest versions, past the limits on the whole notebook. */
  private keepWithin(): void {
    const all = [...this.sections].flatMap(([section, log]) => Object.entries(log.blocks).flatMap(([block, entries]) => entries.map((entry) => ({ section, block, entry }))));
    if (all.length > MAX_ENTRIES) {
      const gone = new Set(all.sort((a, b) => a.entry.n - b.entry.n).slice(0, all.length - MAX_ENTRIES).map(({ entry }) => entry));
      for (const [section, log] of this.sections) {
        for (const [block, entries] of Object.entries(log.blocks)) {
          if (!entries.some((entry) => gone.has(entry))) continue;
          const kept = entries.filter((entry) => !gone.has(entry));
          if (kept.length) log.blocks[block] = kept;
          else delete log.blocks[block];
          const needed = new Set(kept.map((entry) => entry.was));
          this.forgetVersions(log, block, (hash) => needed.has(hash));
          this.touched(section);
        }
      }
    }
    const versions = [...this.sections].flatMap(([section, log]) =>
      Object.entries(log.versions).flatMap(([block, kept]) =>
        Object.entries(kept).map(([hash, version]) => ({ section, block, hash, size: version.text.length + JSON.stringify(version.attrs ?? {}).length, n: replacedAt(log, block, hash) })),
      ),
    );
    let total = versions.reduce((sum, version) => sum + version.size, 0);
    for (const version of versions.sort((a, b) => a.n - b.n)) {
      if (total <= MAX_VERSION_CHARS) break;
      total -= version.size;
      const log = this.sections.get(version.section)!;
      delete log.versions[version.block][version.hash];
      if (!Object.keys(log.versions[version.block]).length) delete log.versions[version.block];
      this.touched(version.section);
    }
  }

  // Inside ------------------------------------------------------------------------

  private open(section: string): SectionLog {
    let log = this.sections.get(section);
    if (!log) {
      log = { blocks: {}, versions: {} };
      this.sections.set(section, log);
    }
    this.dirty.add(section);
    return log;
  }

  private add(log: SectionLog, block: string, entry: LogEntry): void {
    (log.blocks[block] ??= []).push(entry);
  }

  /** Keeps a block's version, and returns its @hash. */
  private keep(log: SectionLog, block: Block): string {
    const hash = blockHash(block);
    const { id, ...version } = block;
    (log.versions[id] ??= {})[hash] = version;
    return hash;
  }

  /** Forgets a block's versions that `needed` doesn't keep; says whether any went. */
  private forgetVersions(log: SectionLog, block: string, needed: (hash: string) => boolean): boolean {
    const kept = log.versions[block];
    if (!kept) return false;
    const gone = Object.keys(kept).filter((hash) => !needed(hash));
    for (const hash of gone) delete kept[hash];
    if (!Object.keys(kept).length) delete log.versions[block];
    return gone.length > 0;
  }

  /** A section's log changed: it is written next time, or its file removed when nothing is left in it. */
  private touched(section: string): void {
    const log = this.sections.get(section);
    if (log && !Object.keys(log.blocks).length && !Object.keys(log.versions).length && !log.deleted) this.sections.delete(section);
    this.dirty.add(section);
  }
}

/** Where the changes after a version of a block start among its entries: after the last that made it, or at the last that replaced it. */
function startAfter(entries: readonly LogEntry[], hash: string): number | undefined {
  for (let index = entries.length - 1; index >= 0; index--) {
    if (entries[index].now === hash) return index + 1;
    if (entries[index].was === hash) return index;
  }
  return undefined;
}

/** The change that replaced a version: its number, so the oldest versions go first. */
function replacedAt(log: SectionLog, block: string, hash: string): number {
  return log.blocks[block]?.find((entry) => entry.was === hash)?.n ?? 0;
}

/** A section's log from its file; undefined when it can't be read, so it starts afresh. */
function readSectionLog(text: string | undefined): SectionLog | undefined {
  try {
    const value = JSON.parse(text ?? '');
    if (!value || typeof value !== 'object' || typeof value.blocks !== 'object' || !value.blocks) return undefined;
    return { blocks: value.blocks, versions: value.versions && typeof value.versions === 'object' ? value.versions : {}, ...(value.deleted ? { deleted: value.deleted } : {}) };
  } catch {
    return undefined;
  }
}
