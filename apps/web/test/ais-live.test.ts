/**
 * AIs live in the page and the app (T5b, 0.12.1): an AI's edit on Karan's page through the real engine,
 * its words coming in without ever being the person's or hiding what someone types; its cursor, which
 * stays where it wrote while it is at work there; following one, whose place is kept in sight, and
 * following anyone through a reload, or while you look around yourself (0.12.2); and the faces and the
 * words that say what an AI is doing.
 */
import { AI_HERE_MS, AI_QUIET_MS, type AgentActor, type AiNow, aiChatId, blockHash } from '@inklog/core';
import { type Engine, runTool } from '@inklog/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KARAN, PRIYA, here, nobodyHere, twoPages } from './two-pages';

const { AI_COLOUR, aiFacesOf, aiWords, aisHere, followedNow, keepFollowing, stillComingIn, takeUpFollowing, useHere } = await import('../src/here');
const { togetherIn } = await import('../src/editor/presence');

const CLAUDE: AgentActor = { kind: 'agent', agent: 'Claude via claude.ai', connection: 'c2bbbbbb', person: PRIYA };

afterEach(nobodyHere);

/** Priya's Claude, in a chat of its own, once Karan has stopped typing. */
async function claude(engine: Engine) {
  await vi.advanceTimersByTimeAsync(60_000);
  const visit = /visit (v[0-9a-z]{4}) \(pass visit/.exec(await runTool(engine, CLAUDE, 'map', {}))![1]!;
  const block = (id: string) => engine.section('plan')!.blocks.find((candidate) => candidate.id === id)!;
  return {
    id: aiChatId({ ...CLAUDE, visit }),
    replace: (...edits: [id: string, text: string][]) => runTool(engine, CLAUDE, 'patch', { path: 'plan', visit, ops: edits.map(([id, text]) => ({ op: 'replace', id, base: blockHash(block(id)), text })) }),
    insert: (after: string, texts: string[]) => runTool(engine, CLAUDE, 'patch', { path: 'plan', visit, ops: texts.map((text) => ({ op: 'insert', after, type: 'p', text })) }),
    read: (path: string[]) => runTool(engine, CLAUDE, 'read', { path, visit }),
  };
}

describe('an AI’s edit on an open page', () => {
  it('comes in word by word behind its cursor, all there from the start, and nobody’s but the AI’s', async () => {
    const { engine, karan, hearInfo } = await twoPages();
    const ai = await claude(engine);
    expect(await ai.replace(['bbbbbbbb', 'Price is $29 a month.'])).toMatch(/^✓/);
    expect(karan.text('bbbbbbbb')).toBe('Price is $29 a month.');
    const { writing, carets } = togetherIn(karan.editor.state);
    expect(writing).toMatchObject([{ id: ai.id, blocks: [{ block: 'bbbbbbbb', words: [{ at: 0 }, { at: 80 }] }] }]);
    // Its cursor is there at once, before the notebook's info says so, and named as Karan reads it.
    const end = { block: 'bbbbbbbb', offset: 1 + 'Price is $29 a month'.length };
    const cursor = { from: ai.id, name: 'Claude (Priya Shah)', colour: AI_COLOUR, active: true, caret: { anchor: end, head: end }, ai: true };
    expect(carets).toEqual([cursor]);
    // Nothing of it is Karan's: a save of his says only what he typed.
    karan.type('Then', 'After that');
    await karan.sync.save();
    expect(karan.saves).toHaveLength(1);
    expect(engine.section('plan')!.blocks.map((block) => block.text).slice(1)).toEqual(['Launch for solo founders.', 'Price is $29 a month.', 'After that teams.']);
    // Four seconds after its last word it has faded, and the cursor stays.
    hearInfo();
    await vi.advanceTimersByTimeAsync(4200);
    expect(togetherIn(karan.editor.state)).toMatchObject({ writing: [], carets: [cursor] });
  });

  it('is there at once in a paragraph the person has words of their own in', async () => {
    const { engine, karan } = await twoPages();
    // Karan's connection dropped as he typed: his words wait on his page, and Quillipi has long forgotten he was typing.
    karan.live.offline = true;
    karan.type('solo', 'solo and small');
    const ai = await claude(engine);
    await ai.replace(['aaaaaaaa', 'Launch for solo founders first.'], ['bbbbbbbb', 'Price is $29 a month.']);
    expect(karan.text('aaaaaaaa')).toBe('Launch for solo and small founders first.');
    expect(togetherIn(karan.editor.state).writing[0]!.blocks.map((block) => block.block)).toEqual(['bbbbbbbb']);
  });

  it('fades its cursor after a minute, and takes it away when the AI goes elsewhere or is gone', async () => {
    const { engine, karan, hearInfo } = await twoPages();
    const ai = await claude(engine);
    const cursors = () => togetherIn(karan.editor.state).carets.map(({ name, active }) => [name, active]);
    await ai.replace(['bbbbbbbb', 'Price is $29 a month.']);
    hearInfo();
    await vi.advanceTimersByTimeAsync(AI_QUIET_MS - 1000);
    expect(cursors()).toEqual([['Claude (Priya Shah)', true]]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(cursors()).toEqual([['Claude (Priya Shah)', false]]);
    await vi.advanceTimersByTimeAsync(AI_HERE_MS - AI_QUIET_MS);
    expect(cursors()).toEqual([]);
    // Back in this section, and then reading another.
    await ai.replace(['bbbbbbbb', 'Price is $39 a month.']);
    hearInfo();
    expect(cursors()).toEqual([['Claude (Priya Shah)', true]]);
    await vi.advanceTimersByTimeAsync(2000);
    await ai.read(['overview']);
    hearInfo();
    expect(cursors()).toEqual([]);
    // Gone reading elsewhere while a long edit still comes in here, its cursor stays until the last word.
    await ai.insert('cccccccc', [Array.from({ length: 60 }, (_, word) => `word${word}`).join(' ')]);
    await vi.advanceTimersByTimeAsync(2000);
    await ai.read(['overview']);
    hearInfo();
    expect(cursors()).toEqual([['Claude (Priya Shah)', true]]);
    await vi.advanceTimersByTimeAsync(1000);
    hearInfo();
    expect(cursors()).toEqual([]);
    // Its own person reads it by its name alone.
    await ai.replace(['bbbbbbbb', 'Price is $49 a month.']);
    hearInfo(PRIYA);
    expect(cursors()).toEqual([['Claude', true]]);
  });

  it('shows where it last wrote on a page that opens the section after', async () => {
    const { engine, page, hearInfo } = await twoPages();
    const ai = await claude(engine);
    await ai.insert('cccccccc', ['Guests are free.', 'Always.']);
    hearInfo();
    const late = page(KARAN, 'pkaran');
    late.together.refresh();
    const last = engine.section('plan')!.blocks.at(-1)!;
    expect(last.text).toBe('Always.');
    const spot = { block: last.id, offset: 1 + 'Always.'.length };
    expect(togetherIn(late.editor.state).carets).toMatchObject([{ from: ai.id, caret: { head: spot } }]);
  });

  it('keeps its cursor where it stopped, whatever others write around it (0.13.1)', async () => {
    const { engine, karan, priya, page, hearInfo } = await twoPages();
    const ai = await claude(engine);
    /** A page's paragraph with | where the AI's cursor is. */
    const marked = (who: Pick<typeof karan, 'editor' | 'text'>) => {
      const { block, offset } = togetherIn(who.editor.state).carets.find((caret) => caret.ai)!.caret.head;
      const text = who.text(block)!;
      return `${text.slice(0, offset - 1)}|${text.slice(offset - 1)}`;
    };
    await ai.replace(['bbbbbbbb', 'Price is $29 a month.']);
    hearInfo();
    for (const who of [karan, priya]) expect(marked(who)).toBe('Price is $29 a month|.');
    // Priya goes on after it, and then writes before it: on her page as she types, on Karan's once she saves.
    priya.type('month.', 'month. Cheap for a team.');
    expect(marked(priya)).toBe('Price is $29 a month|. Cheap for a team.');
    await vi.advanceTimersByTimeAsync(2000);
    expect(marked(karan)).toBe('Price is $29 a month|. Cheap for a team.');
    priya.type('Price is', 'The price is');
    expect(marked(priya)).toBe('The price is $29 a month|. Cheap for a team.');
    await vi.advanceTimersByTimeAsync(2000);
    expect(marked(karan)).toBe('The price is $29 a month|. Cheap for a team.');
    // A page that opens the section only now.
    hearInfo();
    const late = page(KARAN, 'pkaran');
    late.together.refresh();
    expect(marked(late)).toBe('The price is $29 a month|. Cheap for a team.');
  });
});

describe('following', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) });
  });

  it('an AI keeps its cursor in sight as its words come in', async () => {
    const { engine, karan, hearInfo } = await twoPages();
    const ai = await claude(engine);
    useHere.getState().follow(ai.id);
    await ai.insert('cccccccc', ['Guests are free, always.', 'And so are viewers.', 'Teams pay for the notebooks they share, not for each person in them.']);
    const [first, , last] = engine.section('plan')!.blocks.slice(-3).map((block) => block.id);
    expect(karan.sought.at(0)).toMatch(new RegExp(`^${first} `));
    hearInfo();
    await vi.advanceTimersByTimeAsync(2000);
    expect(karan.sought.length).toBeGreaterThan(2);
    expect(karan.sought.at(-1)).toBe(`${last} ${1 + 'Teams pay for the notebooks they share, not for each person in them.'.length}`);
    // Nothing more while it stays there.
    const before = karan.sought.length;
    hearInfo();
    await vi.advanceTimersByTimeAsync(5000);
    expect(karan.sought).toHaveLength(before);
  });

  it('someone goes to their cursor when you start, and to a drawing they point at', async () => {
    const { karan } = await twoPages();
    const spot = { block: 'cccccccc', offset: 4 };
    karan.together.receive({ type: 'carets', section: 'plan', carets: [{ from: 'ppriya', caret: { anchor: spot, head: spot } }] });
    expect(karan.sought).toEqual([]);
    useHere.getState().follow('ppriya');
    karan.together.refresh();
    expect(karan.sought).toEqual(['cccccccc 4']);
    karan.together.receive({ type: 'pointer', from: 'ppriya', section: 'plan', block: 'bbbbbbbb', at: { x: 1, y: 1 } });
    karan.together.receive({ type: 'pointer', from: 'ppriya', section: 'plan', block: 'bbbbbbbb', at: { x: 9, y: 9 } });
    expect(karan.sought).toEqual(['cccccccc 4', 'bbbbbbbb 0']);
    // The pointer leaves: your view stays, until their cursor moves.
    karan.together.receive({ type: 'pointer', from: 'ppriya', section: 'plan', block: 'bbbbbbbb', at: null });
    expect(karan.sought).toHaveLength(2);
    const next = { block: 'aaaaaaaa', offset: 1 };
    karan.together.receive({ type: 'caret', from: 'ppriya', section: 'plan', caret: { anchor: next, head: next } });
    expect(karan.sought.at(-1)).toBe('aaaaaaaa 1');
  });

  it('waits while you look around yourself, and goes to where they are then once you go back', async () => {
    const { karan } = await twoPages();
    const move = (block: string) => karan.together.receive({ type: 'caret', from: 'ppriya', section: 'plan', caret: { anchor: { block, offset: 1 }, head: { block, offset: 1 } } });
    move('cccccccc');
    useHere.getState().follow('ppriya');
    karan.together.refresh();
    expect(karan.sought).toEqual(['cccccccc 1']);
    useHere.getState().lookAround();
    karan.together.refresh();
    move('aaaaaaaa');
    move('bbbbbbbb');
    expect(karan.sought).toHaveLength(1);
    expect(karan.together.place()).toEqual({ block: 'bbbbbbbb', offset: 1 });
    useHere.getState().goBack();
    karan.together.refresh();
    expect(karan.sought).toEqual(['cccccccc 1', 'bbbbbbbb 1']);
    // Back where you already were, nothing having moved, still brings them in sight.
    useHere.getState().lookAround();
    karan.together.refresh();
    useHere.getState().goBack();
    karan.together.refresh();
    expect(karan.sought.at(-1)).toBe('bbbbbbbb 1');
    expect(karan.sought).toHaveLength(3);
  });

  it('puts off what it can’t show while you scroll yourself, and looks for it again', async () => {
    const { karan } = await twoPages();
    let scrolling = true;
    // The page says it can't go there now, as it does while you scroll.
    const push = karan.sought.push.bind(karan.sought);
    Object.defineProperty(karan.sought, 'push', { value: (place: string) => (scrolling ? false : push(place)), enumerable: false });
    useHere.getState().follow('ppriya');
    const spot = { block: 'cccccccc', offset: 4 };
    karan.together.receive({ type: 'caret', from: 'ppriya', section: 'plan', caret: { anchor: spot, head: spot } });
    expect(karan.sought).toEqual([]);
    scrolling = false;
    karan.together.refresh();
    expect(karan.sought).toEqual(['cccccccc 4']);
    // Found already: only a scroll of yours that stopped the view on its way asks for it again.
    karan.together.refresh();
    expect(karan.sought).toHaveLength(1);
    karan.together.seekAgain();
    expect(karan.sought).toHaveLength(2);
  });

  it('lets an AI’s words finish before going along', async () => {
    const { engine } = await twoPages();
    const ai = await claude(engine);
    expect(stillComingIn(ai.id)).toBe(0);
    await ai.insert('cccccccc', [Array.from({ length: 60 }, (_, word) => `word${word}`).join(' ')]);
    expect(stillComingIn(ai.id)).toBe(59 * 50);
    await vi.advanceTimersByTimeAsync(2900);
    expect(stillComingIn(ai.id)).toBe(50);
    await vi.advanceTimersByTimeAsync(100);
    expect(stillComingIn(ai.id)).toBe(0);
    expect(stillComingIn(undefined)).toBe(0);
  });

  it('goes on after this window loads again, in the notebook it was in only', () => {
    const priya = { id: '9001-w1a2b3c4', name: 'Priya Shah', colour: '#0369a1' };
    keepFollowing('acme/roadmap', priya);
    takeUpFollowing('inklog');
    expect(useHere.getState().following).toBeUndefined();
    takeUpFollowing('acme/roadmap');
    expect(useHere.getState()).toMatchObject({ following: '9001-w1a2b3c4', paused: false, last: priya });
    // Looking around when the page loaded again, you still are (0.12.2).
    keepFollowing('acme/roadmap', priya, true);
    useHere.getState().follow(undefined);
    takeUpFollowing('acme/roadmap');
    expect(useHere.getState()).toMatchObject({ following: '9001-w1a2b3c4', paused: true });
    // Whom you follow already stays; and nothing is taken up once you stopped.
    keepFollowing('acme/roadmap', undefined);
    useHere.getState().follow(undefined);
    takeUpFollowing('acme/roadmap');
    expect(useHere.getState().following).toBeUndefined();
    store.set('inklog:following', '{"notebook":"acme/roadmap","last":{"id":7}}');
    takeUpFollowing('acme/roadmap');
    expect(useHere.getState().following).toBeUndefined();
  });

  it('finds a person’s page or an AI’s chat by its name', () => {
    const entry = here('ppriya', PRIYA, 'pricing');
    const ai: AiNow = { id: 'ai-1', name: 'Codex', quiet: 0, section: 'plan', sections: ['plan'], doing: 'writing', busy: true, faded: false };
    expect(followedNow('ppriya', [entry], [ai])).toMatchObject({ name: 'Priya Shah', section: 'pricing', entry });
    expect(followedNow('ai-1', [entry], [ai])).toMatchObject({ name: 'Codex', colour: AI_COLOUR, section: 'plan', ai });
    expect(followedNow('gone', [entry], [ai])).toBeUndefined();
    expect(followedNow(undefined, [entry], [ai])).toBeUndefined();
  });
});

describe('AIs’ faces', () => {
  const chat = (extra: Partial<AiNow>): AiNow => ({ id: 'ai-1', name: 'Claude', quiet: 0, sections: [], busy: false, faded: false, ...extra });

  it('are one for each AI, however many chats it has, with the one that called last', () => {
    const [mine, again, theirs] = [chat({ quiet: 9000 }), chat({ id: 'ai-2', quiet: 1000 }), chat({ id: 'ai-3', name: 'Claude (Priya Shah)', of: { id: '9001', name: 'Priya Shah' } })];
    expect(aiFacesOf([mine, theirs, again]).map((face) => [face.name, face.chat.id, face.chats.length])).toEqual([
      ['Claude', 'ai-2', 2],
      ['Claude (Priya Shah)', 'ai-3', 1],
    ]);
  });

  it('say what it is doing, or did', () => {
    const title = (id: string) => ({ plan: 'Plan', pricing: 'Pricing', research: 'Research' })[id];
    const say = (extra: Partial<AiNow>) => aiWords(chat(extra), title);
    expect(say({})).toBe('In the notebook');
    expect(say({ section: 'pricing', sections: ['pricing'], doing: 'writing', busy: true })).toBe('Writing in Pricing');
    expect(say({ section: 'pricing', sections: ['pricing'], doing: 'writing' })).toBe('Wrote in Pricing');
    expect(say({ section: 'pricing', sections: ['plan', 'pricing'], doing: 'reading', busy: true })).toBe('Reading Plan and Pricing');
    expect(say({ section: 'research', sections: ['plan', 'pricing', 'research'], doing: 'reading', busy: true })).toBe('Reading Plan, Pricing and 1 more');
    expect(say({ section: 'research', sections: ['research'], doing: 'reading' })).toBe('Read Research');
  });

  it('count from when the notebook’s info came, by this device’s clock, and go by short names', () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    useHere.getState().setAis([{ id: 'ai-1', name: 'Claude via Claude Code (Priya Shah)', quiet: 50_000 }], 1_000_000);
    expect(aisHere()).toMatchObject([{ name: 'Claude Code (Priya Shah)', faded: false }]);
    vi.setSystemTime(1_010_000);
    expect(aisHere()).toMatchObject([{ faded: true, quiet: 60_000 }]);
    vi.setSystemTime(1_000_000 + AI_HERE_MS);
    expect(aisHere()).toEqual([]);
  });
});
