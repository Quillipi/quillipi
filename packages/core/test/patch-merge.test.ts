/**
 * Agents' edits based on an older version of a block (M4, 0.7.0): merged with what changed since,
 * counted as done when the change is already there, placed sensibly when their block was deleted,
 * and refused only when both changed the same words, with who changed what.
 */
import { describe, expect, it } from 'vitest';
import { type Block, blockHash } from '../src/blocks.js';
import { applyCanvasOps } from '../src/canvas.js';
import { type PatchPast, applyPatch } from '../src/patch.js';

const intro: Block = { id: 'pintro01', type: 'p', text: 'Quillipi is fast and cheap for small teams.' };
const heading: Block = { id: 'phead001', type: 'h1', text: 'Plan' };
const task: Block = { id: 'ptask001', type: 'task', text: 'Ship the matcher', attrs: { done: false } };

/** A past that keeps the given earlier versions, all changed by ChatGPT just now, and the given deletions. */
function pastOf(versions: Block[], deleted: Record<string, string | null> = {}, added: string[] = []): PatchPast {
  return {
    version: (id, hash) => versions.find((block) => block.id === id && blockHash(block) === hash),
    changedSince: (id, hash) => (versions.some((block) => block.id === id && blockHash(block) === hash) || hash === 'expired' ? { names: ['ChatGPT'], when: 'just now' } : undefined),
    deleted: (id) => (id in deleted ? { names: ['ChatGPT'], when: 'just now', after: deleted[id]! } : undefined),
    addedByOther: (id) => (added.includes(id) ? { names: ['ChatGPT'], when: 'just now' } : undefined),
    addedWith: () => [],
  };
}

describe('an edit based on an older version', () => {
  it('merges with a change to other words, says so, and shows the block now', () => {
    const now: Block = { ...intro, text: 'Quillipi is fast and cheap for small teams and agencies.' };
    const result = applyPatch([heading, now], [{ op: 'replace', id: intro.id, base: blockHash(intro), find: 'fast', with: 'quick' }], new Set(), pastOf([intro]));
    expect(result.ok).toBe(true);
    expect(result.blocks[1].text).toBe('Quillipi is quick and cheap for small teams and agencies.');
    expect(result.ops[0].merged).toBe(true);
    expect(result.lines).toEqual([
      `✓ edited ^${intro.id}, merged with the change by ChatGPT (just now)`,
      `  now: ^${intro.id} p @${blockHash(result.blocks[1])} Quillipi is quick and cheap for small teams and agencies.`,
    ]);
  });

  it('refuses a change to the same words with who changed what and the text now, and applies nothing', () => {
    const now: Block = { ...intro, text: 'Quillipi is rapid and cheap for small teams.' };
    const result = applyPatch(
      [heading, now],
      [
        { op: 'insert', after: heading.id, text: 'Fine.' },
        { op: 'replace', id: intro.id, base: blockHash(intro), text: 'Quillipi is quick and cheap for small teams.' },
      ],
      new Set(),
      pastOf([intro]),
    );
    expect(result.ok).toBe(false);
    expect(result.blocks).toEqual([heading, now]);
    expect(result.ops[1]).toEqual({
      ok: false,
      clashed: true,
      lines: [`✗ ^${intro.id}: ChatGPT changed the same words just now: "fast" → "rapid"`, `  now: ^${intro.id} p @${blockHash(now)} Quillipi is rapid and cheap for small teams.`],
    });
  });

  it('counts the same change as done', () => {
    const now: Block = { ...intro, text: 'Quillipi is quick and cheap for small teams.' };
    const result = applyPatch([now], [{ op: 'replace', id: intro.id, base: blockHash(intro), text: now.text }], new Set(), pastOf([intro]));
    expect(result.ok).toBe(true);
    expect(result.touched).toEqual([]);
    expect(result.lines).toEqual([`✓ ^${intro.id} already says that: ChatGPT made the same change just now`]);
  });

  it('applies a find/with to the text now when its words are there, even when the version it read isn’t kept', () => {
    const now: Block = { ...intro, text: 'Quillipi is fast and affordable for small teams.' };
    const result = applyPatch([now], [{ op: 'replace', id: intro.id, base: 'expired', find: 'small teams', with: 'solo founders' }], new Set(), pastOf([]));
    expect(result.ok).toBe(true);
    expect(result.blocks[0].text).toBe('Quillipi is fast and affordable for solo founders.');
    expect(result.lines[0]).toBe(`✓ edited ^${intro.id}, found your words in the text now`);
    // Without its words there, and without the version it read, it is refused as before, saying who changed it since.
    const refused = applyPatch([now], [{ op: 'replace', id: intro.id, base: 'expired', text: 'Something else.' }], new Set(), pastOf([]));
    expect(refused.lines[0]).toBe(`✗ ^${intro.id} changed since you read it, by ChatGPT just now, and the version you read isn't kept any more: redo your edit on the text now`);
    // A version the log never had is named as such.
    const unknown = applyPatch([now], [{ op: 'replace', id: intro.id, base: 'abcdef', text: 'Something else.' }], new Set(), pastOf([]));
    expect(unknown.lines[0]).toBe(`✗ ^${intro.id} isn't at @abcdef in any version Quillipi keeps: redo your edit on the text now`);
  });

  it('ticks a task whose text changed, and keeps both', () => {
    const now: Block = { ...task, text: 'Ship the sound matcher' };
    const result = applyPatch([now], [{ op: 'replace', id: task.id, base: blockHash(task), done: true }], new Set(), pastOf([task]));
    expect(result.blocks[0]).toEqual({ ...task, text: 'Ship the sound matcher', attrs: { done: true } });
  });

  it('merges two ops of one call on one block, both based on what the agent read, and refuses two on the same words', () => {
    const both = applyPatch(
      [intro],
      [
        { op: 'replace', id: intro.id, base: blockHash(intro), find: 'fast', with: 'quick' },
        { op: 'replace', id: intro.id, base: blockHash(intro), find: 'small teams', with: 'solo founders' },
      ],
      new Set(),
    );
    expect(both.blocks[0].text).toBe('Quillipi is quick and cheap for solo founders.');
    expect(both.lines[1]).toBe(`✓ edited ^${intro.id}, merged with your other op on it in this call`);
    const same = applyPatch(
      [intro],
      [
        { op: 'replace', id: intro.id, base: blockHash(intro), find: 'fast', with: 'quick' },
        { op: 'replace', id: intro.id, base: blockHash(intro), find: 'fast', with: 'rapid' },
      ],
      new Set(),
    );
    expect(same.ok).toBe(false);
    expect(same.ops[1].lines).toEqual([`✗ ^${intro.id}: two ops in this call change the same words; put them in one op`]);
  });
});

describe('deleted blocks', () => {
  it('counts deleting a block someone already deleted as done', () => {
    const result = applyPatch([heading], [{ op: 'delete', id: intro.id, base: blockHash(intro) }], new Set(), pastOf([], { [intro.id]: heading.id }));
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual([`✓ ^${intro.id} was already deleted, by ChatGPT just now`]);
  });

  it('refuses to delete a block that changed since, saying what changed and how to delete it anyway', () => {
    const now: Block = { ...intro, text: 'Quillipi is quick and cheap for small teams.' };
    const result = applyPatch([now], [{ op: 'delete', id: intro.id, base: blockHash(intro) }], new Set(), pastOf([intro]));
    expect(result.lines[0]).toBe(`✗ ^${intro.id} changed since you read it: ChatGPT changed it ("fast" → "quick") just now. If it should still go, delete it with base @${blockHash(now)}.`);
  });

  it('says who deleted a block an edit names, and where to put the text back', () => {
    const result = applyPatch([heading, task], [{ op: 'replace', id: intro.id, base: blockHash(intro), text: 'x' }], new Set(), pastOf([], { [intro.id]: heading.id }));
    expect(result.lines).toEqual([`✗ ^${intro.id} was deleted by ChatGPT just now. To keep your text, insert it as a new block after ^${heading.id}.`]);
  });

  it('inserts after the nearest earlier block still here when the one named was deleted', () => {
    const past = pastOf([], { [intro.id]: 'pgone001', pgone001: heading.id });
    const result = applyPatch([heading, task], [{ op: 'insert', after: intro.id, text: 'New line.' }], new Set(), past);
    expect(result.ok).toBe(true);
    expect(result.blocks.map((block) => block.text)).toEqual(['Plan', 'New line.', 'Ship the matcher']);
    expect(result.lines[1]).toBe(`  ^${intro.id} was deleted by ChatGPT just now, so it went after ^${heading.id}`);
    // A block the same call deleted keeps its place for later ops, without a note.
    const own = applyPatch([heading, intro, task], [{ op: 'delete', id: intro.id, base: blockHash(intro) }, { op: 'insert', after: intro.id, text: 'Instead.' }], new Set());
    expect(own.blocks.map((block) => block.text)).toEqual(['Plan', 'Instead.', 'Ship the matcher']);
    expect(own.lines).toEqual([`✓ deleted ^${intro.id}`, expect.stringMatching(/^✓ inserted \^\w+ \(p\)$/)]);
  });

  it('names another AI’s new block that now comes right after an insert', () => {
    const theirs: Block = { id: 'ptheirs1', type: 'li', text: 'Their item' };
    const result = applyPatch([heading, theirs], [{ op: 'insert', after: heading.id, type: 'li', text: 'Mine' }], new Set(), pastOf([], {}, [theirs.id]));
    expect(result.lines[1]).toBe(`  ^${theirs.id} comes right after it, added by ChatGPT just now`);
  });
});

describe('a drawing changed since', () => {
  const drawn = applyCanvasOps([], 1.6, { add: [{ label: 'Upload' }, { label: 'Match' }] });
  const canvas: Block = { id: 'canvas01', type: 'canvas', text: 'Flow', attrs: { wrap: 'inline', width: 100, aspect: drawn.aspect, elements: drawn.elements } };

  it('adds shapes to the drawing now, beside someone else’s', () => {
    const theirs = applyCanvasOps(drawn.elements, drawn.aspect, { add: [{ label: 'Review' }] });
    const now: Block = { ...canvas, attrs: { ...canvas.attrs, elements: theirs.elements, aspect: theirs.aspect } };
    const result = applyPatch([now], [{ op: 'canvas', id: canvas.id, base: blockHash(canvas), add: [{ label: 'Publish' }], link: [{ from: 'Match', to: 'Publish' }] }], new Set(), pastOf([canvas]));
    expect(result.ok).toBe(true);
    expect(result.blocks[0].attrs?.elements?.map((element) => element.label)).toEqual(['Upload', 'Match', 'Review', 'Publish', '']);
    expect(result.lines[0]).toBe(`✓ canvas ^${canvas.id}, merged with the change by ChatGPT (just now)`);
  });

  it('refuses to rename a shape someone else renamed, and counts the same name as done', () => {
    const renamed = drawn.elements.map((element) => (element.id === 'k1' ? { ...element, label: 'Import' } : element));
    const now: Block = { ...canvas, attrs: { ...canvas.attrs, elements: renamed } };
    const clash = applyPatch([now], [{ op: 'canvas', id: canvas.id, base: blockHash(canvas), relabel: [{ id: 'k1', label: 'Upload a meme' }] }], new Set(), pastOf([canvas]));
    expect(clash.ok).toBe(false);
    expect(clash.lines[0]).toBe(`✗ ^${canvas.id}: ChatGPT changed k1 in the drawing just now: renamed "Upload" to "Import"`);
    const same = applyPatch([now], [{ op: 'canvas', id: canvas.id, base: blockHash(canvas), relabel: [{ id: 'k1', label: 'Import' }] }], new Set(), pastOf([canvas]));
    expect(same.ok).toBe(true);
    expect(same.blocks[0].attrs?.elements).toEqual(renamed);
    expect(same.lines).toEqual([`✓ ^${canvas.id} already says that: ChatGPT made the same change just now`]);
  });
});
