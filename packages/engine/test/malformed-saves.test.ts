/**
 * Saves made by hand rather than by an editor (0.14.0). One that Quillipi accepted and then couldn't
 * write or show stopped the notebook for everyone in it: no read, no save and no commit went through,
 * and the words others wrote since were gone when the room slept.
 */
import { type Block, type ServerMessage, serializeSection } from '@inklog/core';
import { describe, expect, it, vi } from 'vitest';
import { runTool } from '../src/agent.js';
import { EditorApi } from '../src/editor-api.js';
import { Engine } from '../src/engine.js';
import { MemoryStore } from '../src/memory-store.js';
import { initNotebook } from '../src/notebook.js';

const priya = { id: '7001', login: 'priya', name: 'Priya Nair', email: 'priya@example.com' };
const p = (id: string, text: string): Block => ({ id, type: 'p', text });

async function notebook() {
  const store = new MemoryStore();
  await initNotebook(store, { name: 'plan', person: { name: 'Karan', email: 'karan@example.com' } });
  const engine = await Engine.fromStore(store);
  const api = new EditorApi(engine);
  /** What Priya's browser gets back for a save of the first section with `added` after its title. */
  const save = (added: unknown[], more: Record<string, unknown> = {}): ServerMessage => {
    const { version, blocks } = engine.section('overview')!;
    return api.receive(JSON.stringify({ type: 'save', request: 1, section: 'overview', base: version, blocks: [...blocks, ...added], ...more }), 'page', priya, 'edit')!;
  };
  /** Everything anyone does in a notebook, which must work after whatever Priya's page sent. */
  const works = async () => {
    await engine.flush();
    expect(await runTool(engine, 'Claude', 'read', { path: ['overview'] })).toContain('overview');
    expect(await runTool(engine, 'Claude', 'map', {})).toContain('overview');
    await engine.commit('Everything', undefined, priya);
    expect((await Engine.fromStore(store)).section('overview')!.blocks).toEqual(engine.section('overview')!.blocks);
  };
  return { store, engine, api, save, works };
}

const MALFORMED: [string, unknown][] = [
  ['a table whose rows aren’t words', { id: 'aaaa1111', type: 'table', text: '', attrs: { rows: [[1, null], 'x'] } }],
  ['a table without rows of cells', { id: 'aaaa1111', type: 'table', text: '', attrs: { rows: 'x' } }],
  ['a drawing whose shapes aren’t a list', { id: 'aaaa1111', type: 'canvas', text: 'x', attrs: { elements: 'boom' } }],
  ['a drawing named as a way out of the notebook', { id: '../../x', type: 'canvas', text: 'x', attrs: { elements: [] } }],
  ['an image whose file isn’t a name', { id: 'aaaa1111', type: 'image', text: 'x', attrs: { src: { a: 1 } } }],
  ['an ID with another block inside', { id: 'aaaa1111\n\n# Injected ^bbbb2222', type: 'p', text: 'x' }],
  ['an ID of another shape', { id: 'a b', type: 'p', text: 'x' }],
  ['a type Quillipi doesn’t have', { id: 'aaaa1111', type: 'evil', text: 'x' }],
  ['a block that isn’t one', null],
];

describe('a save an editor would never send', () => {
  it.each(MALFORMED)('refuses %s, changes nothing, and everyone else goes on', async (_name, block) => {
    const { engine, save, works } = await notebook();
    const before = engine.section('overview');
    expect(save([block])).toEqual({ type: 'error', request: 1, error: 'That save was not a list of blocks.' });
    expect(save([], { from: [block] })).toEqual({ type: 'error', request: 1, error: 'That save’s starting versions were not a list of blocks.' });
    expect(engine.section('overview')).toEqual(before);
    await works();
  });

  it('refuses one larger than any page sends, before it is read', async () => {
    const { save, works } = await notebook();
    expect(save([p('aaaa1111', 'x'.repeat(5 * 1024 * 1024))])).toEqual({ type: 'error', request: 1, error: 'That section is too large to save; the limit is 5 MB.' });
    await works();
  });

  it('tidies what only looks untidy, and tells the page, so both have the same words', async () => {
    const { engine, save, works } = await notebook();
    const reply = save([p('aaaa1111', 'one\n\n# two'), { id: 'aaaa1112', type: 'canvas', text: 'Flow', attrs: { wrap: 'inline', width: 100, aspect: 1.6, elements: [null, { id: 'k1', kind: 'box', label: 'Start', x: 10, y: 10, w: 112, h: 44 }] } }]);
    const now = engine.section('overview')!;
    expect(reply).toEqual({ type: 'saved', request: 1, section: 'overview', version: now.version, blocks: now.blocks });
    expect(now.blocks.slice(-2)).toEqual([p('aaaa1111', 'one  # two'), { id: 'aaaa1112', type: 'canvas', text: 'Flow', attrs: { wrap: 'inline', width: 100, aspect: 1.6, elements: [{ id: 'k1', kind: 'box', label: 'Start', x: 10, y: 10, w: 112, h: 44 }] } }]);
    // An ordinary save still hears only that it is in.
    expect(save([p('aaaa1113', 'More.')])).toEqual({ type: 'saved', request: 1, section: 'overview', version: engine.section('overview')!.version });
    await engine.flush();
    expect(serializeSection({ blocks: now.blocks })).toContain('one  # two ^aaaa1111');
    await works();
  });
});

describe('an image that names something else than a picture here', () => {
  it('never stops a commit, and never brings another section’s words or Quillipi’s own files into it', async () => {
    const { store, engine, save } = await notebook();
    await engine.commit('Start', undefined, priya);
    // Karan writes in another section; his words aren't Priya's to commit.
    const pricing = await engine.createSection('Pricing', '', { kind: 'person', person: { id: '1', name: 'Karan', email: 'karan@example.com' } });
    await engine.flush();
    const sources = ['https://example.com/a.png', '../images/foo.png', '../../inklog.json', 'C:\\a.png', '/etc/a.png', 'inklog.json', `${pricing}.md`, 'canvas/zzzz9999.svg', 'data:image/png;base64,AAAA'];
    expect(save(sources.map((src, i) => ({ id: `aaaa111${i}`, type: 'image', text: 'x', attrs: { src, wrap: 'inline', width: 100 } })))).toMatchObject({ type: 'saved' });
    const keys = engine.pending(priya, true).filter((change) => change.section === 'overview').map((change) => `${change.section} ${change.key}`);
    const commit = await engine.commit('Pictures', keys, priya);
    expect(commit).toBeDefined();
    const files = await store.filesAt(commit!.oid);
    expect([...files.keys()].filter((file) => file.toLowerCase().includes('pricing') || file.startsWith('canvas/') || file.startsWith('assets/'))).toEqual([]);
    expect((await engine.commitDetails(commit!.oid)).sections.map((section) => section.id)).toEqual(['overview']);
  });
});

describe('a section that can’t be written', () => {
  it('doesn’t keep the others’ words from being saved, and is tried again', async () => {
    const { store, engine } = await notebook();
    const notes = await engine.createSection('Notes', '', { kind: 'person', person: priya });
    await engine.flush();
    const write = store.write.bind(store);
    const failing = vi.spyOn(store, 'write').mockImplementation(async (rel, content) => {
      if (rel.endsWith('overview.md')) throw new Error('The storage is busy.');
      return write(rel, content);
    });
    for (const [section, id] of [['overview', 'aaaa1111'], [notes, 'aaaa2222']] as const) {
      const { version, blocks } = engine.section(section)!;
      engine.save(section, version, [...blocks, p(id, `Words in ${section}`)], [], priya);
    }
    // Whoever's call it is hears that not everything is kept, and Notes is on disk.
    await expect(engine.flush()).rejects.toThrow('The storage is busy.');
    expect((await Engine.fromStore(store)).section(notes)!.blocks).toContainEqual(p('aaaa2222', `Words in ${notes}`));
    expect((await Engine.fromStore(store)).section('overview')!.blocks).not.toContainEqual(p('aaaa1111', 'Words in overview'));
    // Nothing changed since, and still the next call writes it.
    failing.mockRestore();
    await engine.flush();
    expect((await Engine.fromStore(store)).section('overview')!.blocks).toContainEqual(p('aaaa1111', 'Words in overview'));
  });
});
