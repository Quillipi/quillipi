/**
 * Drawings live (T5b, 0.12.1), between Karan's and Priya's pages of one section: the shapes Priya moves
 * in the drawing editor on Karan's page as she moves them, with her pointer, and nowhere else until she
 * presses Done; the drawing waiting for him meanwhile; Cancel taking it all back; and two people who
 * had it open at once, where nobody's drawing is lost.
 */
import { type Block, CARET_EVERY_MS, type CanvasElement, LIVE_KEPT_MS, WAIT_MS } from '@inklog/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KARAN, PRIYA, here, nobodyHere, p, twoPages } from './two-pages';

const { blockIndex, refusedNow, togetherIn } = await import('../src/editor/presence');
const { usePointers } = await import('../src/editor/pointing');
const { between, boardPoint } = await import('../src/editor/Pointers');
const { useHere } = await import('../src/here');

afterEach(nobodyHere);

const box = (id: string, x: number, label = id): CanvasElement => ({ id, kind: 'box', label, x, y: 20, w: 112, h: 44 });
const drawing = (elements: CanvasElement[]): Block => ({ id: 'dddddddd', type: 'canvas', text: 'Map', attrs: { wrap: 'inline', width: 100, aspect: 1.6, elements } });

/** Both have a section with a drawing of two boxes open, and nobody has typed for a while. */
async function withDrawing() {
  const pages = await twoPages([p('aaaaaaaa', 'Above.'), drawing([box('k1', 20), box('k2', 200)])]);
  await vi.advanceTimersByTimeAsync(10_000);
  type Page = typeof pages.karan;
  const look = (...elements: CanvasElement[]) => ({ elements, aspect: 1.6 });
  /** What the drawing editor tells the section as it opens, and every second while it is open (FigureView). */
  const open = (page: Page) => {
    page.sync.draw('dddddddd', look(box('k1', 20), box('k2', 200)));
    page.sync.typing(['dddddddd']);
  };
  /** Done: what was drawn goes on the page, and the editor closes. */
  const done = (page: Page, ...elements: CanvasElement[]) => {
    const { state, view } = page.editor;
    const place = blockIndex(state.doc).get('dddddddd')!;
    const before = page.editor.state;
    view.dispatch(state.tr.setNodeMarkup(place.pos, undefined, { ...place.node.attrs, ...look(...elements) }));
    page.sync.typing(['dddddddd']);
    page.sync.edited();
    page.sync.drawn('dddddddd');
    return page.editor.state !== before;
  };
  const xs = (page: { blocks(): Block[] }) => page.blocks().find((block) => block.id === 'dddddddd')!.attrs!.elements!.map((element) => (element as { x: number }).x);
  const saved = () => pages.engine.section('plan')!.blocks.find((block) => block.id === 'dddddddd')!.attrs!.elements!.map((element) => (element as { x: number }).x);
  return { ...pages, look, open, done, xs, saved };
}

describe('a drawing someone has open', () => {
  it('shows its shapes on the others’ pages as they move, waits for them, and is saved only by Done', async () => {
    const { karan, priya, passOn, look, open, done, xs, saved } = await withDrawing();
    open(priya);
    // Opened and not touched yet: it waits already, and nothing else is said.
    expect(passOn(priya, karan).map((message) => message.type)).toEqual(['typing']);
    expect(togetherIn(karan.editor.state).waiting).toMatchObject([{ block: 'dddddddd', name: 'Priya Shah' }]);
    expect(refusedNow(karan.editor.state, 'dddddddd')).toBe(true);
    expect(refusedNow(karan.editor.state, 'aaaaaaaa')).toBe(false);
    priya.sync.draw('dddddddd', look(box('k1', 60), box('k2', 200)));
    passOn(priya, karan);
    expect(xs(karan)).toEqual([60, 200]);
    // Neither page saves any of it: it isn't Karan's, and Priya hasn't pressed Done.
    await vi.advanceTimersByTimeAsync(6000);
    karan.type('Above', 'Over');
    await karan.sync.save();
    expect(saved()).toEqual([20, 200]);
    expect(priya.saves).toEqual([]);
    passOn(priya, karan);
    priya.wire(karan);
    expect(done(priya, box('k1', 90), box('k2', 200))).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(saved()).toEqual([90, 200]);
    expect(xs(karan)).toEqual([90, 200]);
    expect(karan.sync.liveShown().size).toBe(0);
    // It is his 3 seconds after she is done.
    expect(refusedNow(karan.editor.state, 'dddddddd')).toBe(true);
    await vi.advanceTimersByTimeAsync(WAIT_MS + 100);
    expect(refusedNow(karan.editor.state, 'dddddddd')).toBe(false);
  });

  it('goes on showing while she thinks, longer than words someone stopped typing', async () => {
    const { karan, priya, passOn, look, open, xs } = await withDrawing();
    open(priya);
    priya.sync.draw('dddddddd', look(box('k1', 60), box('k2', 200)));
    passOn(priya, karan);
    for (let second = 0; second < 2 * (LIVE_KEPT_MS / 1000); second++) {
      await vi.advanceTimersByTimeAsync(1000);
      priya.sync.typing(['dddddddd']);
      passOn(priya, karan);
    }
    expect(xs(karan)).toEqual([60, 200]);
    // Her page went without a word: her shapes go too.
    await vi.advanceTimersByTimeAsync(LIVE_KEPT_MS + 1500);
    expect(xs(karan)).toEqual([20, 200]);
  });

  it('is as it was for everyone when she cancels', async () => {
    const { karan, priya, passOn, look, open, xs, saved } = await withDrawing();
    open(priya);
    priya.sync.draw('dddddddd', look(box('k1', 60)));
    passOn(priya, karan);
    expect(xs(karan)).toEqual([60]);
    priya.sync.drawn('dddddddd');
    await vi.advanceTimersByTimeAsync(CARET_EVERY_MS);
    passOn(priya, karan);
    expect(xs(karan)).toEqual([20, 200]);
    expect(saved()).toEqual([20, 200]);
    expect(priya.saves).toEqual([]);
  });

  it('shows to someone who comes while she draws, and after a save of her other words', async () => {
    const { karan, priya, passOn, look, open, xs } = await withDrawing();
    useHere.setState({ entries: [here('pkaran', KARAN, 'other'), here('ppriya', PRIYA)] });
    priya.together.presence(useHere.getState().entries);
    open(priya);
    priya.sync.draw('dddddddd', look(box('k1', 60), box('k2', 200)));
    expect(priya.out.filter((message) => message.type === 'live')).toEqual([]);
    useHere.setState({ entries: [here('pkaran', KARAN), here('ppriya', PRIYA)] });
    priya.together.presence(useHere.getState().entries);
    passOn(priya, karan);
    expect(xs(karan)).toEqual([60, 200]);
    // Her save of words typed before says Quillipi's text again, without the shapes: they come right after.
    priya.type('Above', 'Over');
    await priya.sync.save();
    await vi.advanceTimersByTimeAsync(CARET_EVERY_MS);
    passOn(priya, karan);
    expect(karan.text('aaaaaaaa')).toBe('Over.');
    expect(xs(karan)).toEqual([60, 200]);
  });

  it('loses nobody’s when two had it open at once: neither is refused, and the first is kept for its person', async () => {
    const { engine, karan, priya, passOn, look, open, done, xs, saved } = await withDrawing();
    open(priya);
    open(karan);
    priya.sync.draw('dddddddd', look(box('k1', 60), box('k2', 200)));
    karan.sync.draw('dddddddd', look(box('k1', 20), box('k2', 260)));
    await vi.advanceTimersByTimeAsync(CARET_EVERY_MS);
    passOn(priya, karan);
    passOn(karan, priya);
    // Karan's page was behind other windows for a while, where its own word that he is drawing comes late.
    await vi.advanceTimersByTimeAsync(10_000);
    priya.sync.typing(['dddddddd']);
    passOn(priya, karan);
    // Each page shows its own person's drawing editor; nothing of the other's is put under it, and nothing waits.
    expect(xs(karan)).toEqual([20, 200]);
    expect(togetherIn(karan.editor.state).waiting).toEqual([]);
    expect(done(priya, box('k1', 60), box('k2', 200))).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    // Karan's page has Priya's version by now, and his Done isn't refused, nor written over hers without a word.
    expect(xs(karan)).toEqual([60, 200]);
    expect(done(karan, box('k1', 20), box('k2', 260))).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(saved()).toEqual([20, 260]);
    expect(engine.conflicts(PRIYA)).toMatchObject([{ block: 'dddddddd', how: 'replaced', by: { id: '9001' }, savedBy: { id: '583231' } }]);
  });
});

describe('pointers on a drawing', () => {
  it('go to the others with the shapes they move, at most every 150 ms, and say when they leave', async () => {
    const { karan, priya, passOn, look, open } = await withDrawing();
    open(priya);
    passOn(priya, karan);
    // Half a second of dragging, 60 moves a second.
    for (let move = 1; move <= 30; move++) {
      priya.sync.point({ block: 'dddddddd', at: { x: 100 + move, y: 40 } });
      priya.sync.draw('dddddddd', look(box('k1', 20 + move), box('k2', 200)));
      await vi.advanceTimersByTimeAsync(1000 / 60);
    }
    const dragged = passOn(priya, karan);
    // The first is the pointer's by itself, before any shape moved; then each carries both.
    expect(dragged.map((message) => [message.type, 'pointer' in message])).toEqual([
      ['pointer', false],
      ['live', true],
      ['live', true],
      ['live', true],
    ]);
    expect(usePointers.getState().pointers).toMatchObject([{ from: 'ppriya', name: 'Priya Shah', active: true, block: 'dddddddd' }]);
    // Only the pointer moves: it goes by itself.
    await vi.advanceTimersByTimeAsync(1000);
    passOn(priya, karan);
    priya.sync.point({ block: 'dddddddd', at: { x: 5, y: 6 } });
    expect(passOn(priya, karan)).toEqual([{ type: 'pointer', from: 'ppriya', section: 'plan', block: 'dddddddd', at: { x: 5, y: 6 } }]);
    expect(usePointers.getState().pointers).toMatchObject([{ at: { x: 5, y: 6 } }]);
    priya.sync.point({ block: 'dddddddd', at: null });
    await vi.advanceTimersByTimeAsync(CARET_EVERY_MS);
    passOn(priya, karan);
    expect(usePointers.getState().pointers).toEqual([]);
  });

  it('go from someone who may only view too, whose words never do; and to nobody when nobody is there', async () => {
    const { page, karan } = await withDrawing();
    const viewer = page(PRIYA, 'ppriya', true);
    viewer.sync.point({ block: 'dddddddd', at: { x: 5, y: 6 } });
    expect(viewer.out.map((message) => message.type)).toEqual(['pointer']);
    viewer.sync.edited();
    await vi.advanceTimersByTimeAsync(1000);
    expect(viewer.out).toHaveLength(1);
    useHere.setState({ entries: [here('pkaran', KARAN)] });
    karan.sync.point({ block: 'dddddddd', at: { x: 5, y: 6 } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(karan.out).toEqual([]);
  });

  it('go when their person leaves the section', async () => {
    const { karan } = await withDrawing();
    karan.together.receive({ type: 'pointer', from: 'ppriya', section: 'plan', block: 'dddddddd', at: { x: 1, y: 2 } });
    expect(usePointers.getState().pointers).toHaveLength(1);
    useHere.setState({ entries: [here('pkaran', KARAN), here('ppriya', PRIYA, 'other')] });
    karan.together.presence(useHere.getState().entries);
    expect(usePointers.getState().pointers).toEqual([]);
  });

  it('are in the drawing’s own units, at its edge when they are past it', () => {
    const rect = { left: 100, top: 50, width: 840, height: 526 } as DOMRect;
    expect(boardPoint({ clientX: 520, clientY: 313 }, rect, 1.6)).toEqual({ x: 210, y: 131.5 });
    expect(boardPoint({ clientX: 0, clientY: 5000 }, rect, 1.6)).toEqual({ x: 0, y: 263 });
  });
});

describe('shapes that glide', () => {
  it('are part of the way from where they were; new ones and arrows are there at once', () => {
    const arrow: CanvasElement = { id: 'k9', kind: 'arrow', from: 'k1', to: 'k2', label: '' };
    const from = [box('k1', 20), box('k2', 200), arrow];
    const to = [box('k1', 60, 'Renamed'), box('k3', 300), arrow];
    expect(between(from, to, 0.5)).toEqual([box('k1', 40, 'Renamed'), box('k3', 300), arrow]);
  });
});
