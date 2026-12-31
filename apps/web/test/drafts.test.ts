/**
 * Unsaved words kept on the device (0.7.2): how a window's drafts are written, read back, taken
 * back from windows that are gone and left alone for windows still open, and what happens when the
 * device's storage is old, full, unreadable or turned off.
 */
import type { Block } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { Drafts, type Shelf, moveDrafts, unsavedWords } from '../src/editor/drafts';

const p = (id: string, text: string): Block => ({ id, type: 'p', text });
const DAY = 24 * 60 * 60 * 1000;

/** Local storage as a Map, counting writes, and full when told to be. */
function shelf() {
  const items = new Map<string, string>();
  const store = {
    items,
    writes: 0,
    full: false,
    get length() {
      return items.size;
    },
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem(key: string, value: string) {
      if (store.full) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      store.writes++;
      items.set(key, value);
    },
    removeItem: (key: string) => void items.delete(key),
  };
  return store;
}

/** One window's drafts at a time the test moves on, with the other windows it sees open. */
function windowOn(store: Shelf, id: string, open: string[] = [], clock = { now: Date.UTC(2026, 11, 8) }) {
  let asked = 0;
  const drafts = new Drafts(
    store,
    id,
    async () => {
      asked++;
      return new Set(open);
    },
    () => clock.now,
  );
  return { drafts, clock, asked: () => asked };
}

const base = [p('aaaaaaaa', 'Quillipi is rapid.'), p('bbbbbbbb', 'Two.'), p('cccccccc', 'Three.')];
const page = [p('aaaaaaaa', 'Quillipi is quick.'), p('bbbbbbbb', 'Two.'), p('nnnnnnnn', 'New, offline.')];

describe("a window's draft of a section", () => {
  it('reads back what was kept, and keeps of the confirmed text only the blocks the page changed', async () => {
    const store = shelf();
    const { drafts } = windowOn(store, 'w1');
    drafts.of('inklog', 'plan').keep({ base, blocks: page, pins: [base[0]!] });
    const stored = JSON.parse([...store.items.values()][0]!);
    expect(stored.draft.base).toEqual([base[0], base[2]]);
    expect(stored.draft.order).toEqual(['aaaaaaaa', 'bbbbbbbb', 'cccccccc']);
    const [found] = await drafts.toTakeBack('inklog', 'plan');
    expect(found).toMatchObject({ base, blocks: page, pins: [base[0]] });
  });

  it('writes again only when the words changed, and goes once Quillipi has them', () => {
    const store = shelf();
    const draft = windowOn(store, 'w1').drafts.of('inklog', 'plan');
    draft.keep({ base, blocks: page, pins: [] });
    draft.keep({ base, blocks: page, pins: [] });
    expect(store.writes).toBe(1);
    draft.keep({ base, blocks: [...page, p('mmmmmmmm', 'More.')], pins: [] });
    expect(store.writes).toBe(2);
    draft.drop();
    expect(store.items.size).toBe(0);
    // Kept again after it went, even with the same words.
    draft.keep({ base, blocks: page, pins: [] });
    expect(store.items.size).toBe(1);
  });

  it("keeps each window's apart, even for notebooks and sections whose IDs hold a colon", async () => {
    const store = shelf();
    windowOn(store, 'w1').drafts.of('a:b', 'c').keep({ base, blocks: page, pins: [] });
    windowOn(store, 'w2').drafts.of('a', 'b:c').keep({ base, blocks: page, pins: [] });
    expect(store.items.size).toBe(2);
    expect(await windowOn(store, 'w1').drafts.toTakeBack('a:b', 'c')).toHaveLength(1);
    expect(await windowOn(store, 'w3').drafts.toTakeBack('a', 'b')).toHaveLength(0);
  });
});

describe('taking drafts back', () => {
  it("takes this window's own and those of windows that are gone, oldest first, and leaves an open window's alone", async () => {
    const store = shelf();
    const clock = { now: Date.UTC(2026, 11, 8) };
    windowOn(store, 'gone', [], clock).drafts.of('inklog', 'plan').keep({ base, blocks: page, pins: [] });
    clock.now += 1000;
    windowOn(store, 'open', [], clock).drafts.of('inklog', 'plan').keep({ base, blocks: [p('aaaaaaaa', 'Open window.')], pins: [] });
    clock.now += 1000;
    windowOn(store, 'me', [], clock).drafts.of('inklog', 'plan').keep({ base, blocks: [p('aaaaaaaa', 'Mine.')], pins: [] });
    const me = windowOn(store, 'me', ['open', 'me'], clock);
    const found = await me.drafts.toTakeBack('inklog', 'plan');
    expect(found.map((draft) => draft.blocks[0]!.text)).toEqual(['Quillipi is quick.', 'Mine.']);
    // Taken back drafts go once this window keeps their words.
    me.drafts.forget(found.map((draft) => draft.key));
    expect(store.items.size).toBe(1);
  });

  it("doesn't ask which windows are open when only this window kept words", async () => {
    const store = shelf();
    const me = windowOn(store, 'me');
    me.drafts.of('inklog', 'plan').keep({ base, blocks: page, pins: [] });
    await me.drafts.toTakeBack('inklog', 'plan');
    expect(me.asked()).toBe(0);
  });

  it('lets drafts older than 30 days go, and one that can no longer be read, but leaves a newer format alone', async () => {
    const store = shelf();
    const clock = { now: Date.UTC(2026, 10, 1) };
    windowOn(store, 'old', [], clock).drafts.of('inklog', 'plan').keep({ base, blocks: page, pins: [] });
    store.items.set('inklog:draft:inklog:broken:w9', '{not json');
    store.items.set('inklog:draft:inklog:wrong:w9', JSON.stringify({ format: 1, at: clock.now, draft: { order: [], base: [], blocks: [{ id: 1 }], pins: [] } }));
    store.items.set('inklog:draft:inklog:plan:w8', JSON.stringify({ format: 2, at: clock.now }));
    clock.now += 31 * DAY;
    const me = windowOn(store, 'me', [], clock);
    expect(await me.drafts.toTakeBack('inklog', 'plan')).toEqual([]);
    me.drafts.tidy();
    expect(await me.drafts.toTakeBack('inklog', 'broken')).toEqual([]);
    expect(await me.drafts.toTakeBack('inklog', 'wrong')).toEqual([]);
    expect([...store.items.keys()]).toEqual(['inklog:draft:inklog:plan:w8']);
  });

  it('makes room with drafts too old to keep when storage is full, and otherwise leaves the words in the page', () => {
    const store = shelf();
    const clock = { now: Date.UTC(2026, 10, 1) };
    windowOn(store, 'old', [], clock).drafts.of('inklog', 'other').keep({ base, blocks: page, pins: [] });
    clock.now += 31 * DAY;
    const draft = windowOn(store, 'me', [], clock).drafts.of('inklog', 'plan');
    let freed = false;
    const setItem = store.setItem;
    store.setItem = (key, value) => {
      // Full until the old draft is gone.
      if (store.items.has('inklog:draft:inklog:other:old')) throw new DOMException('Full.', 'QuotaExceededError');
      freed = true;
      setItem(key, value);
    };
    draft.keep({ base, blocks: page, pins: [] });
    expect(freed).toBe(true);
    expect([...store.items.keys()]).toEqual(['inklog:draft:inklog:plan:me']);
    store.full = true;
    store.setItem = setItem;
    expect(() => draft.keep({ base, blocks: [p('aaaaaaaa', 'More.')], pins: [] })).not.toThrow();
  });

  it('does nothing, without failing, when the browser keeps no storage for the page', async () => {
    const off: Shelf = {
      get length(): number {
        throw new DOMException('Storage is off.', 'SecurityError');
      },
      key: () => null,
      getItem: () => {
        throw new DOMException('Storage is off.', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('Storage is off.', 'SecurityError');
      },
      removeItem: () => {
        throw new DOMException('Storage is off.', 'SecurityError');
      },
    };
    const { drafts } = windowOn(off, 'me');
    expect(() => drafts.of('inklog', 'plan').keep({ base, blocks: page, pins: [] })).not.toThrow();
    expect(() => drafts.of('inklog', 'plan').drop()).not.toThrow();
    expect(await drafts.toTakeBack('inklog', 'plan')).toEqual([]);
    expect(() => drafts.tidy()).not.toThrow();
  });
});

describe('a computer several people use (0.14.0)', () => {
  const KARAN = '583231';
  const PRIYA = '9001';

  it('gives words back only to whoever wrote them, and one person’s never write over another’s in the same window', async () => {
    const store = shelf();
    const { drafts } = windowOn(store, 'w1');
    drafts.of('acme/roadmap', 'plan', KARAN).keep({ base, blocks: [p('aaaaaaaa', 'Karan’s words.')], pins: [] });
    expect(await drafts.toTakeBack('acme/roadmap', 'plan', PRIYA)).toEqual([]);
    expect(unsavedWords(store, 'acme/roadmap', PRIYA)).toEqual([]);
    // Priya signs in after him, in the same window, and writes in the same section.
    drafts.of('acme/roadmap', 'plan', PRIYA).keep({ base, blocks: [p('aaaaaaaa', 'Priya’s words.')], pins: [] });
    const words = async (person?: string) => (await drafts.toTakeBack('acme/roadmap', 'plan', person)).map((draft) => draft.blocks[0]!.text);
    expect(await words(KARAN)).toEqual(['Karan’s words.']);
    expect(await words(PRIYA)).toEqual(['Priya’s words.']);
    expect(unsavedWords(store, 'acme/roadmap', KARAN)).toEqual([{ section: 'plan', text: 'Karan’s words.' }]);
    // They follow a notebook that moves, each still their own.
    moveDrafts(store, 'acme/roadmap', 'roadmap');
    expect((await drafts.toTakeBack('roadmap', 'plan', KARAN)).map((draft) => draft.blocks[0]!.text)).toEqual(['Karan’s words.']);
    // Once Quillipi has his, only hers are left.
    drafts.of('roadmap', 'plan', KARAN).drop();
    expect([...store.items.keys()]).toEqual([`inklog:draft:roadmap:plan:w1:${PRIYA}`]);
  });

  it('still gives back words kept before 0.14.0, which don’t say whose they are', async () => {
    const store = shelf();
    const { drafts } = windowOn(store, 'w1');
    drafts.of('inklog', 'plan').keep({ base, blocks: page, pins: [] });
    expect(await drafts.toTakeBack('inklog', 'plan', KARAN)).toHaveLength(1);
    expect(unsavedWords(store, 'inklog', KARAN)).toHaveLength(1);
  });
});

describe('words a notebook never got, when access ends (0.9.1)', () => {
  it('gives every window’s new and changed words in the notebook, section by section, as plain text', () => {
    const store = shelf();
    windowOn(store, 'w1').drafts.of('acme/roadmap', 'plan').keep({ base, blocks: page, pins: [] });
    windowOn(store, 'w2').drafts.of('acme/roadmap', 'plan').keep({ base, blocks: [...base, p('oooooooo', 'From the phone, **bold**.')], pins: [] });
    windowOn(store, 'w1').drafts.of('acme/roadmap', 'risks').keep({ base, blocks: base, pins: [] });
    windowOn(store, 'w1').drafts.of('acme/roadmap-2', 'plan').keep({ base, blocks: page, pins: [] });
    store.items.set('inklog:draft:acme%2Froadmap:broken:w9', '{not json');
    expect(unsavedWords(store, 'acme/roadmap')).toEqual([{ section: 'plan', text: 'Quillipi is quick.\n\nNew, offline.\n\nFrom the phone, bold.' }]);
    expect(unsavedWords(store, 'acme/elsewhere')).toEqual([]);
  });
});

describe('drafts of a moved notebook (0.9.1)', () => {
  it('go under its new address as the app follows it, the newer staying where a window kept both', async () => {
    let now = 1000;
    const store = shelf();
    const at = (time: number) => new Drafts(store, 'w1', async () => new Set(), () => time);
    at(now).of('acme/roadmap', 'plan').keep({ base, blocks: page, pins: [] });
    new Drafts(store, 'w2', async () => new Set(), () => now).of('acme/roadmap', 'risks').keep({ base, blocks: page, pins: [] });
    now = 500;
    at(now).of('roadmap', 'plan').keep({ base, blocks: base, pins: [] });
    store.items.set('inklog:draft:acme%2Froadmap:later:w1', JSON.stringify({ format: 2, at: 1 }));
    moveDrafts(store, 'acme/roadmap', 'roadmap');
    expect([...store.items.keys()].filter((key) => key.startsWith('inklog:draft:')).sort()).toEqual(['inklog:draft:acme%2Froadmap:later:w1', 'inklog:draft:roadmap:plan:w1', 'inklog:draft:roadmap:risks:w2']);
    expect((await at(2000).toTakeBack('roadmap', 'plan'))[0]?.blocks).toEqual(page);
    expect(unsavedWords(store, 'roadmap').map((found) => found.section)).toEqual(['plan', 'risks']);
  });
});
