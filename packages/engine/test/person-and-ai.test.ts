/**
 * A person and an AI on one block (M5, 0.7.1). The editor's side runs core's after-save rules, as
 * apps/web/src/editor/sync.ts does, over the shared EditorApi, so saves, the typing signal and
 * changes from elsewhere travel as they do in the app. In every order and timing, nobody's words
 * are lost: the AI is held off while the person types, both edits merge word by word, or where
 * they changed the same words the person's stay and the AI's are kept for them, and the AI is told.
 */
import { type AgentActor, type Block, type SaveReply, type ServerMessage, WORKING_MS, afterSave, blockHash, rebase } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { EditorApi } from '../src/editor-api.js';
import { Engine, UserError } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const KARAN = { name: 'Karan', email: 'karan@example.com' };
const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c1aaaaaa' };
const CHATGPT: AgentActor = { kind: 'agent', agent: 'ChatGPT', connection: 'c2bbbbbb' };
const INTRO = 'Quillipi is fast and cheap for small teams.';
const SECOND = 'It keeps every change.';

afterEach(() => {
  vi.useRealTimers();
});

/**
 * One open editor window on the section "plan", with its own live connection: what Quillipi last
 * confirmed, what it shows, its pins, and the changes from elsewhere it has heard but not yet
 * taken in. Offline, it hears nothing, and can't save or say it is typing.
 */
class Window {
  synced: { version: string; blocks: Block[] };
  current: Block[];
  pins = new Map<string, Block>();
  heard: { version: string; blocks: Block[] }[] = [];
  online = true;
  private request = 1;

  constructor(private api: EditorApi<Window>) {
    const data = api.engine.section('plan')!;
    this.synced = { version: data.version, blocks: data.blocks };
    this.current = data.blocks;
  }

  /** The person changes a block's text, or deletes it with null, telling Quillipi they are typing there. */
  type(id: string, text: string | null): void {
    this.current = text === null ? this.current.filter((block) => block.id !== id) : this.current.map((block) => (block.id === id ? { ...block, text } : block));
    if (this.online) this.api.receive(JSON.stringify({ type: 'typing', section: 'plan', blocks: [id] }), this, KARAN);
  }

  /** A save, as the editor sends it; `answer` runs the reply's rules, or the save stays on its way. */
  send(): { sent: { blocks: Block[]; base: Block[]; pinned: string[] }; reply: SaveReply } {
    if (!this.online) throw new Error('offline');
    const sent = { blocks: this.current, base: this.synced.blocks, pinned: [...this.pins.keys()] };
    const message = { type: 'save', request: this.request++, section: 'plan', base: this.synced.version, blocks: sent.blocks, ...(this.pins.size ? { from: [...this.pins.values()] } : {}) };
    const reply = this.api.receive(JSON.stringify(message), this, KARAN) as Extract<ServerMessage, { type: 'saved' }>;
    expect(reply.type).toBe('saved');
    return { sent, reply };
  }

  answer({ sent, reply }: ReturnType<Window['send']>): void {
    const next = afterSave(sent, this.synced.blocks, reply, this.current, this.pins);
    this.synced = next.synced;
    this.pins = next.pins;
    if (next.show) this.current = next.show;
  }

  /** Saves until Quillipi has everything shown, as the editor does after a reply that differs. */
  save(): void {
    for (let round = 0; round < 3; round++) {
      this.answer(this.send());
      if (sameText(this.current, this.synced.blocks)) return;
    }
    throw new Error('still unsaved');
  }

  /** Takes in the changes from elsewhere heard so far. */
  takeIn(): void {
    for (const { version, blocks } of this.heard.splice(0)) this.receive(version, blocks);
  }

  receive(version: string, blocks: Block[]): void {
    const next = rebase(this.synced.blocks, blocks, this.current, this.pins);
    this.synced = { version, blocks };
    this.pins = next.pins;
    this.current = next.blocks;
  }

  /** Back online: the editor asks for the section as Quillipi has it now. */
  reconnect(): void {
    this.online = true;
    const data = this.api.engine.section('plan')!;
    this.receive(data.version, data.blocks);
  }

  text(id: string): string | undefined {
    return this.current.find((block) => block.id === id)?.text;
  }
}

const sameText = (a: readonly Block[], b: readonly Block[]) => JSON.stringify(a) === JSON.stringify(b);

/** A notebook whose section "plan" holds a heading and two paragraphs, committed long ago, with Karan's window open on it. */
async function planned(windows = 1) {
  vi.useFakeTimers({ now: new Date('2026-12-07T10:00:00Z') });
  const store = new MemoryStore(KARAN);
  await initNotebook(store, { name: 'plan', person: KARAN });
  const engine = await Engine.fromStore(store);
  await engine.createSection('Plan');
  const heading = engine.section('plan')!.blocks[0]!.id;
  await runTool(engine, CLAUDE, 'patch', { path: 'plan', ops: [{ op: 'insert', after: heading, text: INTRO }, { op: 'insert', after: heading, text: SECOND }] });
  vi.advanceTimersByTime(WORKING_MS);
  await engine.commit('Plan');
  const [, intro, second] = engine.section('plan')!.blocks.map((block) => block.id);
  const api = new EditorApi<Window>(engine);
  const open = Array.from({ length: windows }, () => new Window(api));
  api.listen((update, except) => {
    const message = update(KARAN);
    if (message.type !== 'section' || message.section !== 'plan') return;
    for (const window of open) if (window !== except && window.online) window.heard.push({ version: message.version, blocks: message.blocks });
  });
  // Each AI starts a chat that read the plan.
  for (const [ai, visit] of [
    [CLAUDE, 'vcla1'],
    [CHATGPT, 'vgpt1'],
  ] as const) {
    await runTool(engine, ai, 'read', { path: ['plan'], visit });
  }
  return { store, engine, api, windows: open, ids: { heading, intro: intro!, second: second! } };
}

const now = (engine: Engine, id: string) => engine.section('plan')!.blocks.find((block) => block.id === id);
const textNow = (engine: Engine, id: string) => now(engine, id)?.text;

/** An AI's edit of one block from the version it read, by its chat. */
function edit(engine: Engine, ai: AgentActor, visit: string, id: string, read: Block, text: string): Promise<string> {
  return runTool(engine, ai, 'patch', { path: 'plan', visit, ops: [{ op: 'replace', id, base: blockHash(read), text }] });
}

/** An AI's next reply, any tool: here a search, which reads nothing new. */
const nextReply = (engine: Engine, ai: AgentActor, visit: string) => runTool(engine, ai, 'search', { query: 'nothing at all', visit });

const makersOf = (engine: Engine, id: string) => engine.pending().find((change) => change.section === 'plan' && change.key === id)?.makers.map((maker) => maker.name);

// ---------------------------------------------------------------------------

describe('the typing signal', () => {
  it('holds AIs off a block while the person types in it, and until 4 seconds after', async () => {
    const { engine, windows, ids } = await planned();
    const [karan] = windows;
    const read = now(engine, ids.intro)!;
    karan!.type(ids.intro, 'Quillipi is quick and cheap for small teams.');
    expect(await edit(engine, CLAUDE, 'vcla1', ids.intro, read, INTRO.replace('small teams', 'solo founders'))).toBe(
      `✗ ^${ids.intro}: Karan is typing in it now, so nothing changed. Try again in a few seconds, or edit other blocks.`,
    );
    // Before 0.7.1 nothing held it off until his first save; still typing, he hasn't saved.
    vi.advanceTimersByTime(3000);
    karan!.type(ids.intro, 'Quillipi is quick and cheap for small teams!');
    vi.advanceTimersByTime(3500);
    expect(await edit(engine, CLAUDE, 'vcla1', ids.intro, read, 'x')).toMatch(/is typing in it now/);
    vi.advanceTimersByTime(600);
    expect(await edit(engine, CLAUDE, 'vcla1', ids.intro, read, INTRO.replace('small teams', 'solo founders'))).toMatch(/^✓/);
  });

  it('names the held ops by number in a call of several, and lets inserts after the block through', async () => {
    const { engine, windows, ids } = await planned();
    windows[0]!.type(ids.intro, 'Quillipi is quick.');
    const read = now(engine, ids.intro)!;
    const reply = await runTool(engine, CHATGPT, 'patch', {
      path: 'plan',
      visit: 'vgpt1',
      ops: [
        { op: 'insert', after: ids.intro, text: 'A new line.' },
        { op: 'replace', id: ids.intro, base: blockHash(read), text: 'Changed.' },
        { op: 'delete', id: ids.intro, base: blockHash(read) },
      ],
    });
    expect(reply).toBe(`✗ op 2 · ^${ids.intro}: Karan is typing in it now.\n✗ op 3 · ^${ids.intro}: Karan is typing in it now.\nNothing was applied. Send the call again in a few seconds, or now without ops 2 and 3.`);
    expect(await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: 'vgpt1', ops: [{ op: 'insert', after: ids.intro, text: 'A new line.' }] })).toMatch(/^✓ inserted/);
  });

  it('ignores blocks a section does not have, and sections that are not there', async () => {
    const { engine, api, ids } = await planned();
    api.receive(JSON.stringify({ type: 'typing', section: 'plan', blocks: ['notthere', 42] }), undefined as never, KARAN);
    api.receive(JSON.stringify({ type: 'typing', section: 'nope', blocks: [ids.intro] }), undefined as never, KARAN);
    expect(api.receive(JSON.stringify({ type: 'typing', section: 'plan', blocks: 'all' }), undefined as never, KARAN)).toBeUndefined();
    expect(await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, 'Fine.')).toMatch(/^✓/);
  });
});

describe('a person and an AI on one paragraph, in every order', () => {
  const CLAUDES = INTRO.replace('small teams', 'solo founders');
  const KARANS = INTRO.replace('fast', 'quick');
  const BOTH = 'Quillipi is quick and cheap for solo founders.';

  it('takes in an edit made before the person typed, under what they type', async () => {
    const { engine, windows, ids } = await planned();
    const [karan] = windows;
    await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, CLAUDES);
    karan!.takeIn();
    karan!.type(ids.intro, BOTH);
    karan!.save();
    expect(textNow(engine, ids.intro)).toBe(BOTH);
    expect(engine.conflicts()).toEqual([]);
    expect(makersOf(engine, ids.intro)).toEqual(['Claude via claude.ai', 'Karan']);
  });

  for (const same of [false, true]) {
    const theirs = same ? INTRO.replace('fast', 'rapid') : CLAUDES;
    const label = same ? 'the same words' : 'other words';

    it(`merges, or keeps for him, an edit of ${label} that lands between a keystroke and its signal`, async () => {
      const { engine, windows, ids } = await planned();
      const [karan] = windows;
      karan!.online = false; // the keystroke's signal hasn't arrived yet
      karan!.type(ids.intro, KARANS);
      karan!.online = true;
      await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, theirs);
      karan!.takeIn();
      expect(karan!.text(ids.intro)).toBe(same ? KARANS : BOTH); // shown at once
      karan!.save();
      expectOutcome(engine, ids.intro, same, theirs);
      if (same) {
        expect(await nextReply(engine, CLAUDE, 'vcla1')).toContain(`Karan's edit replaced yours in plan ^${ids.intro}; your version is kept for Karan.`);
        expect(await nextReply(engine, CLAUDE, 'vcla1')).not.toContain('replaced yours'); // told once
      }
    });

    it(`merges, or keeps for him, an edit of ${label} made while his save was on its way`, async () => {
      const { engine, windows, ids } = await planned();
      const [karan] = windows;
      karan!.online = false;
      karan!.type(ids.intro, KARANS);
      karan!.online = true;
      // Claude's edit is applied first; Karan's save, already sent, comes in after it.
      await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, theirs);
      const out = karan!.send();
      karan!.takeIn(); // the news of Claude's edit came before the reply
      karan!.answer(out);
      if (!sameText(karan!.current, karan!.synced.blocks)) karan!.save();
      expect(karan!.text(ids.intro)).toBe(same ? KARANS : BOTH);
      expectOutcome(engine, ids.intro, same, theirs);
      expect(karan!.pins.size).toBe(0);
    });

    it(`merges, or keeps for him, an edit of ${label} made while he was offline`, async () => {
      const { engine, windows, ids } = await planned();
      const [karan] = windows;
      karan!.online = false;
      karan!.type(ids.intro, KARANS);
      await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, theirs);
      karan!.reconnect();
      expect(karan!.text(ids.intro)).toBe(same ? KARANS : BOTH);
      karan!.save();
      expectOutcome(engine, ids.intro, same, theirs);
    });

    it(`merges, or keeps for him, an edit of ${label} made before the room napped`, async () => {
      const { store, engine, windows, ids } = await planned();
      const [karan] = windows;
      karan!.online = false;
      karan!.type(ids.intro, KARANS);
      await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, theirs);
      await engine.flush();
      // The room wakes for his save: a new engine, which knows no version from before.
      const woken = await Engine.fromStore(store);
      const api = new EditorApi<Window>(woken);
      (karan as unknown as { api: EditorApi<Window> }).api = api;
      karan!.online = true;
      const out = karan!.send();
      expect(out.reply.stale).toBe(true);
      karan!.answer(out);
      expect(karan!.text(ids.intro)).toBe(same ? KARANS : BOTH);
      karan!.save();
      expectOutcome(woken, ids.intro, same, theirs);
      if (same) expect(await nextReply(woken, CLAUDE, 'vcla1')).toContain(`Karan's edit replaced yours in plan ^${ids.intro}`);
    });
  }

  it('holds the AI off for 4 seconds after his save, then shows its edit at once', async () => {
    const { engine, windows, ids } = await planned();
    const [karan] = windows;
    karan!.online = false;
    karan!.type(ids.intro, KARANS);
    karan!.online = true;
    karan!.save();
    const read = now(engine, ids.intro)!;
    expect(await edit(engine, CLAUDE, 'vcla1', ids.intro, read, BOTH)).toMatch(/is typing in it now/);
    vi.advanceTimersByTime(4000);
    expect(await edit(engine, CLAUDE, 'vcla1', ids.intro, read, BOTH)).toMatch(/^✓/);
    karan!.takeIn();
    expect(karan!.text(ids.intro)).toBe(BOTH);
  });

  /** Both versions are somewhere: merged in the text, or Karan's in the text and Claude's kept for him. */
  function expectOutcome(engine: Engine, id: string, same: boolean, theirs: string): void {
    if (same) {
      expect(textNow(engine, id)).toBe(KARANS);
      expect(engine.conflicts()).toEqual([expect.objectContaining({ section: 'plan', block: id, how: 'replaced', by: { kind: 'agent', name: 'Claude via claude.ai' } })]);
      const kept = engine.conflict(engine.conflicts()[0]!.id)!;
      expect(kept.theirs?.text).toBe(theirs);
      expect(kept.base.text).toBe(INTRO);
    } else {
      expect(textNow(engine, id)).toBe(BOTH);
      expect(engine.conflicts()).toEqual([]);
    }
    expect(makersOf(engine, id)).toEqual(['Claude via claude.ai', 'Karan']);
  }
});

describe('deleting and editing one block', () => {
  it("keeps a paragraph Karan deleted deleted, and the AI's change to it for him", async () => {
    const { engine, windows, ids } = await planned();
    const [karan] = windows;
    karan!.online = false;
    karan!.type(ids.second, null);
    karan!.online = true;
    await edit(engine, CHATGPT, 'vgpt1', ids.second, now(engine, ids.second)!, 'It keeps every change, forever.');
    karan!.takeIn();
    expect(karan!.text(ids.second)).toBeUndefined();
    karan!.save();
    expect(now(engine, ids.second)).toBeUndefined();
    const [kept] = engine.conflicts();
    expect(kept).toMatchObject({ block: ids.second, how: 'deleted', after: ids.intro, by: { kind: 'agent', name: 'ChatGPT' } });
    expect(engine.conflict(kept!.id)?.theirs?.text).toBe('It keeps every change, forever.');
    expect(await nextReply(engine, CHATGPT, 'vgpt1')).toContain(`Karan deleted plan ^${ids.second}, which you had changed; your version is kept for Karan.`);
  });

  it('keeps a paragraph Karan was editing when an AI deleted it, and tells the AI', async () => {
    const { engine, windows, ids } = await planned();
    const [karan] = windows;
    karan!.online = false;
    karan!.type(ids.second, 'It keeps every change, and who made it.');
    karan!.online = true;
    await runTool(engine, CHATGPT, 'patch', { path: 'plan', visit: 'vgpt1', ops: [{ op: 'delete', id: ids.second, base: blockHash(now(engine, ids.second)!) }] });
    karan!.takeIn();
    karan!.save();
    expect(textNow(engine, ids.second)).toBe('It keeps every change, and who made it.');
    expect(engine.conflicts()).toEqual([expect.objectContaining({ block: ids.second, how: 'kept', by: { kind: 'agent', name: 'ChatGPT' } })]);
    expect(engine.conflict(engine.conflicts()[0]!.id)?.theirs).toBeUndefined();
    expect(await nextReply(engine, CHATGPT, 'vgpt1')).toContain(`Karan was editing plan ^${ids.second}, which you deleted, so it stays.`);
  });
});

describe('two windows', () => {
  it('merges different words, and keeps the earlier of the same words for the person', async () => {
    const { engine, windows, ids } = await planned(2);
    const [laptop, phone] = windows;
    laptop!.type(ids.intro, INTRO.replace('fast', 'quick'));
    phone!.type(ids.intro, INTRO.replace('small teams', 'solo founders'));
    laptop!.save();
    phone!.takeIn();
    phone!.save();
    laptop!.takeIn();
    expect(textNow(engine, ids.intro)).toBe('Quillipi is quick and cheap for solo founders.');
    expect(laptop!.text(ids.intro)).toBe(textNow(engine, ids.intro));

    laptop!.type(ids.intro, 'Quillipi is speedy and cheap for solo founders.');
    phone!.type(ids.intro, 'Quillipi is swift and cheap for solo founders.');
    laptop!.save();
    phone!.takeIn();
    expect(phone!.text(ids.intro)).toBe('Quillipi is swift and cheap for solo founders.'); // his words, where he is looking
    phone!.save();
    laptop!.takeIn();
    expect(textNow(engine, ids.intro)).toBe('Quillipi is swift and cheap for solo founders.');
    expect(laptop!.text(ids.intro)).toBe(textNow(engine, ids.intro));
    const [kept] = engine.conflicts();
    expect(kept).toMatchObject({ how: 'replaced', by: { kind: 'person', name: 'Karan' } });
    expect(engine.conflict(kept!.id)?.theirs?.text).toBe('Quillipi is speedy and cheap for solo founders.');
  });
});

describe('versions kept for the person', () => {
  /** Karan's save replaces Claude's same words in the intro, `times` times. */
  async function clashed(times = 1) {
    const setup = await planned();
    const { engine, windows, ids } = setup;
    const [karan] = windows;
    for (let round = 0; round < times; round++) {
      karan!.online = false;
      karan!.type(ids.intro, `Quillipi is quick${round} and cheap for small teams.`);
      karan!.online = true;
      await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, now(engine, ids.intro)!.text.replace(/is \S+/, `is rapid${round}`));
      karan!.takeIn();
      karan!.save();
      vi.advanceTimersByTime(5000);
    }
    return setup;
  }

  it('lists them without their text, gives one in full, and lets the person dismiss it', async () => {
    const { engine, api, ids } = await clashed();
    const [kept] = engine.info().conflicts!;
    expect(kept).toEqual({
      id: expect.stringMatching(/^[a-z2-9]{8}$/),
      section: 'plan',
      block: ids.intro,
      after: ids.heading,
      how: 'replaced',
      by: { kind: 'agent', name: 'Claude via claude.ai' },
      savedBy: { kind: 'person', name: 'Karan' },
      at: Date.parse('2026-12-07T10:02:00Z'),
    });
    const call = (method: string, address: string, body = '') => {
      const [path, query = ''] = address.split('?');
      return api.call({ method, path: path!, query: new URLSearchParams(query), body: async () => new TextEncoder().encode(body) }, KARAN);
    };
    expect(await call('GET', `conflict?id=${kept!.id}`)).toMatchObject({ status: 200, json: { theirs: { id: ids.intro, type: 'p', text: 'Quillipi is rapid0 and cheap for small teams.' }, base: { id: ids.intro, text: INTRO } } });
    expect(await call('POST', 'conflict', JSON.stringify({ id: kept!.id }))).toEqual({ status: 200, json: { ok: true } });
    expect(engine.conflicts()).toEqual([]);
    expect(await call('GET', `conflict?id=${kept!.id}`)).toEqual({ status: 400, json: { error: 'That version is no longer kept.' } });
    expect(await call('POST', 'conflict', JSON.stringify({ id: kept!.id }))).toEqual({ status: 400, json: { error: 'That version is no longer kept.' } });
    expect(() => engine.dismissConflict('nope')).toThrow(UserError);
  });

  it("keeps one per block and maker, the newest, and the maker's name after the change log forgets it", async () => {
    const { engine, store, ids } = await clashed(2);
    expect(engine.conflicts()).toHaveLength(1);
    expect(engine.conflict(engine.conflicts()[0]!.id)?.theirs?.text).toBe('Quillipi is rapid1 and cheap for small teams.');
    await engine.commit('Settle the intro');
    vi.advanceTimersByTime(8 * 24 * 60 * 60_000); // the change log keeps a week of committed changes
    await engine.flush();
    const reopened = await Engine.fromStore(store);
    // A commit forgets the names of AIs nothing refers to any more.
    const window = new Window(new EditorApi<Window>(reopened));
    window.type(ids.second, 'It keeps every change, still.');
    window.save();
    await reopened.commit('Later');
    expect(reopened.conflicts()).toEqual([expect.objectContaining({ by: { kind: 'agent', name: 'Claude via claude.ai' } })]);
  });

  it('lets each go by itself after 30 days, and keeps at most 100', async () => {
    const { engine, store } = await clashed();
    vi.advanceTimersByTime(31 * 24 * 60 * 60_000);
    expect(engine.conflicts()).toEqual([]);
    await engine.flush();
    expect(JSON.parse((await store.read('.inklog/state.json'))!).conflicts).toHaveLength(1);
    const reopened = await Engine.fromStore(store);
    await reopened.flush();
    expect(JSON.parse((await store.read('.inklog/state.json'))!).conflicts).toBeUndefined();

    const many = await clashed(1);
    const records = Array.from({ length: 101 }, (_, index) => ({ id: `k${index}`, section: 'plan', block: `b${index}`, how: 'replaced', by: 'person', at: Date.now(), base: { type: 'p', text: '' } }));
    (many.engine as unknown as { state: { conflicts: unknown[] } }).state.conflicts = records;
    (many.engine as unknown as { keepConflicts(records: unknown[]): void }).keepConflicts(records);
    expect(many.engine.conflicts().map((kept) => kept.id)).toEqual(records.slice(1).map((record) => record.id));
  });
});

describe('the AI is told what the person did to its work', () => {
  it('when he undoes its uncommitted change, once, and since-you-read does not say it again', async () => {
    const { engine, windows, ids } = await planned();
    const [karan] = windows;
    await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, INTRO.replace('fast', 'rapid'));
    karan!.takeIn();
    vi.advanceTimersByTime(5000);
    karan!.type(ids.intro, INTRO); // Revert in the margin puts it back as committed
    karan!.save();
    const reply = await nextReply(engine, CLAUDE, 'vcla1');
    expect(reply).toContain(`Karan undid your uncommitted changes to plan ^${ids.intro}.`);
    expect(reply).not.toContain('since you read');
    expect(await nextReply(engine, CLAUDE, 'vcla1')).not.toContain('undid');
    // ChatGPT, which read the plan too, is told the plain way.
    expect(await nextReply(engine, CHATGPT, 'vgpt1')).not.toContain('undid');
  });

  it('once, when his edit both replaced its words and put the paragraph back as committed', async () => {
    const { engine, windows, ids } = await planned();
    const [karan] = windows;
    karan!.type(ids.intro, INTRO.replace('fast', 'quick'));
    karan!.save();
    vi.advanceTimersByTime(5000);
    await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, INTRO.replace('fast', 'rapid'));
    karan!.online = false;
    karan!.type(ids.intro, INTRO); // from before Claude's edit, back to the committed words
    karan!.reconnect();
    karan!.save();
    expect(textNow(engine, ids.intro)).toBe(INTRO);
    const reply = await nextReply(engine, CLAUDE, 'vcla1');
    expect(reply).toContain(`Karan's edit replaced yours in plan ^${ids.intro}; your version is kept for Karan.`);
    expect(reply).not.toContain('undid');
  });

  it('when he sends back its commit that waited for review, and takes it out of the text', async () => {
    const { engine, windows, ids } = await planned();
    const LONG = 'Quillipi keeps notebooks that people and AIs write together, with every change committed.';
    windows[0]!.type(ids.intro, LONG);
    windows[0]!.save();
    await engine.commit('A longer intro');
    vi.advanceTimersByTime(5000);
    await runTool(engine, CLAUDE, 'patch', { path: 'plan', visit: 'vcla1', ops: [{ op: 'delete', id: ids.intro, base: blockHash(now(engine, ids.intro)!) }] });
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Cut the intro', visit: 'vcla1' })).toMatch(/held the changes to plan/);
    await engine.sendBack(engine.info().waiting![0]!.id, 1, { takeOut: true });
    expect(textNow(engine, ids.intro)).toBe(LONG);
    const reply = await nextReply(engine, CLAUDE, 'vcla1');
    expect(reply).toContain('Karan sent back your commit "Cut the intro" without a note. Its changes are out of the text again.');
    // Told once, not again as a change of its undone.
    expect(reply).not.toContain('took them out');
  });

  it('when he undoes its commit, in the chat that made it', async () => {
    const { engine, ids } = await planned();
    await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, INTRO.replace('fast', 'rapid'));
    expect(await runTool(engine, CLAUDE, 'commit', { message: 'Rapid', visit: 'vcla1' })).toMatch(/^✓ committed #3/);
    await engine.undoCommit('#3');
    await engine.undoCommit('#3'); // nothing left to undo, so nothing more to tell
    const reply = await nextReply(engine, CLAUDE, 'vcla1');
    expect(reply).toContain("Karan undid your commit #3; the undo isn't committed yet.");
    expect(reply.split('undid your commit')).toHaveLength(2);
    await runTool(engine, CLAUDE, 'read', { path: ['plan'], visit: 'vcl22' });
    expect(await nextReply(engine, CLAUDE, 'vcl22')).not.toContain('undid');
  });

  it("tells map, in the chat whose version was kept, and not the app's other chats", async () => {
    const { engine, windows, ids } = await planned();
    const [karan] = windows;
    await runTool(engine, CLAUDE, 'read', { path: ['plan'], visit: 'vcla2' });
    karan!.online = false;
    karan!.type(ids.intro, INTRO.replace('fast', 'quick'));
    karan!.online = true;
    await edit(engine, CLAUDE, 'vcla1', ids.intro, now(engine, ids.intro)!, INTRO.replace('fast', 'rapid'));
    karan!.takeIn();
    karan!.save();
    expect(await runTool(engine, CLAUDE, 'map', { visit: 'vcla2' })).not.toContain('replaced yours');
    expect(await runTool(engine, CLAUDE, 'map', { visit: 'vcla1' })).toMatch(/you: Claude via claude.ai · visit vcla1\nKaran's edit replaced yours in plan \^\w+; your version is kept for Karan\./);
  });
});

describe('saves with starting versions', () => {
  it('refuses a save whose starting versions are not blocks, and changes nothing', async () => {
    const { api, engine } = await planned();
    const before = engine.section('plan')!;
    const reply = api.receive(JSON.stringify({ type: 'save', request: 7, section: 'plan', base: before.version, blocks: before.blocks, from: [{ id: 1 }] }), undefined as never, KARAN);
    expect(reply).toEqual({ type: 'error', request: 7, error: 'That save’s starting versions were not a list of blocks.' });
    expect(engine.section('plan')).toEqual(before);
  });
});
