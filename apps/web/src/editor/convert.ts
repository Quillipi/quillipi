/**
 * Converting between Quillipi blocks and TipTap documents. One top-level node is one block,
 * so the conversion is direct; inline formatting goes through core's inline Markdown.
 */
import { type Block, type Mark, type Run, newId, parseInline, sameBlocks, serializeInline } from '@inklog/core';
import type { Editor, JSONContent } from '@tiptap/core';
import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

const MARKS: readonly Mark[] = ['bold', 'italic', 'strike', 'highlight', 'code'];
/** Transactions carrying this meta come from elsewhere, so they are not saved back. */
export const FROM_ELSEWHERE = 'inklog:fromElsewhere';

export function blocksToDoc(blocks: readonly Block[]): JSONContent {
  // The document schema needs at least one block.
  const content = blocks.length ? blocks.map(blockToNode) : [blockToNode({ id: newId(), type: 'p', text: '' })];
  return { type: 'doc', content };
}

export function blockToNode(block: Block): JSONContent {
  const id = block.id;
  const attrs = block.attrs ?? {};
  const text = inlineContent(block.text);
  switch (block.type) {
    case 'p':
      return { type: 'paragraph', attrs: { id }, content: text };
    case 'h1':
    case 'h2':
    case 'h3':
      return { type: 'heading', attrs: { id, level: Number(block.type[1]) }, content: text };
    case 'li':
      return { type: 'bulletItem', attrs: { id }, content: text };
    case 'ol':
      return { type: 'orderedItem', attrs: { id }, content: text };
    case 'task':
      return { type: 'taskItem', attrs: { id, checked: Boolean(attrs.done) }, content: text };
    case 'quote':
      return { type: 'quote', attrs: { id }, content: text };
    case 'callout':
      return { type: 'callout', attrs: { id, kind: attrs.kind ?? null }, content: text };
    case 'code':
      return { type: 'codeBlock', attrs: { id, language: attrs.language ?? null }, content: block.text ? [{ type: 'text', text: block.text }] : [] };
    case 'hr':
      return { type: 'horizontalRule', attrs: { id } };
    case 'table':
      return {
        type: 'table',
        attrs: { id },
        content: (attrs.rows ?? [['']]).map((row, index) => ({
          type: 'tableRow',
          content: row.map((cell) => ({ type: index === 0 ? 'tableHeader' : 'tableCell', content: [{ type: 'paragraph', content: inlineContent(cell) }] })),
        })),
      };
    case 'image':
      return { type: 'image', attrs: { id, src: attrs.src ?? '', caption: block.text, wrap: attrs.wrap ?? 'inline', width: attrs.width ?? 100 } };
    case 'canvas':
      return { type: 'canvas', attrs: { id, title: block.text, wrap: attrs.wrap ?? 'inline', width: attrs.width ?? 100, aspect: attrs.aspect, elements: attrs.elements ?? [] } };
  }
}

function inlineContent(markdown: string): JSONContent[] {
  return parseInline(markdown).map((run) => {
    const marks = [...run.marks.map((type) => ({ type })), ...(run.href ? [{ type: 'link', attrs: { href: run.href } }] : [])];
    return marks.length ? { type: 'text', text: run.text, marks } : { type: 'text', text: run.text };
  });
}

/**
 * The block each node was read as. A node never changes, an edit makes a new one, so each paragraph
 * is read once however often the page is (since 0.14.0): with 20 people typing in one section, reading
 * all of it again for every word that came in kept the page busy most of the time. No code changes a
 * block in place, so everyone who asks for it gets the same one.
 */
const blockOf = new WeakMap<PMNode, Block>();

export function docToBlocks(doc: PMNode): Block[] {
  const blocks: Block[] = [];
  doc.forEach((node) => {
    const block = blockOf.get(node) ?? nodeToBlock(node);
    blockOf.set(node, block);
    blocks.push(block);
  });
  return blocks;
}

function nodeToBlock(node: PMNode): Block {
  const id: string = node.attrs.id ?? '';
  const a = node.attrs;
  switch (node.type.name) {
    case 'heading':
      return { id, type: `h${Math.min(3, a.level)}` as 'h1', text: inlineMarkdown(node) };
    case 'bulletItem':
      return { id, type: 'li', text: inlineMarkdown(node) };
    case 'orderedItem':
      return { id, type: 'ol', text: inlineMarkdown(node) };
    case 'taskItem':
      return { id, type: 'task', text: inlineMarkdown(node), attrs: { done: Boolean(a.checked) } };
    case 'quote':
      return { id, type: 'quote', text: inlineMarkdown(node) };
    case 'callout':
      return a.kind ? { id, type: 'callout', text: inlineMarkdown(node), attrs: { kind: a.kind } } : { id, type: 'callout', text: inlineMarkdown(node) };
    case 'codeBlock':
      return a.language ? { id, type: 'code', text: node.textContent, attrs: { language: a.language } } : { id, type: 'code', text: node.textContent };
    case 'horizontalRule':
      return { id, type: 'hr', text: '' };
    case 'table': {
      const rows: string[][] = [];
      node.forEach((row) => {
        const cells: string[] = [];
        row.forEach((cell) => cells.push(cell.firstChild ? inlineMarkdown(cell.firstChild).trim() : ''));
        rows.push(cells);
      });
      return { id, type: 'table', text: '', attrs: { rows } };
    }
    case 'image':
      return { id, type: 'image', text: a.caption ?? '', attrs: { src: a.src, wrap: a.wrap, width: a.width } };
    case 'canvas':
      return { id, type: 'canvas', text: a.title ?? '', attrs: { wrap: a.wrap, width: a.width, aspect: a.aspect, elements: a.elements } };
    default: // paragraph, the only other top-level node in the schema
      return { id, type: 'p', text: inlineMarkdown(node) };
  }
}

function inlineMarkdown(node: PMNode): string {
  const runs: Run[] = [];
  node.forEach((child) => {
    if (!child.isText) return;
    const marks = child.marks.map((mark) => mark.type.name).filter((name): name is Mark => (MARKS as readonly string[]).includes(name));
    const href = child.marks.find((mark) => mark.type.name === 'link')?.attrs.href;
    runs.push(href ? { text: child.text!, marks, href } : { text: child.text!, marks });
  });
  return serializeInline(runs);
}

/**
 * Lets the editor hear where the person's cursor is before anything from elsewhere goes on the page
 * (since 0.12.1). A click or an arrow key moves the cursor at once, but the browser tells the editor
 * a few milliseconds later, and a change that came in between put it back where it was, as if nobody
 * had clicked.
 */
export function heedCursor(): void {
  if (typeof document !== 'undefined') document.dispatchEvent(new Event('selectionchange'));
}

/**
 * Makes the editor show `target`, replacing only the part that differs, down to the words inside a
 * block (since 0.7.1), so the cursor stays put even when another's words merge into the paragraph
 * the person is typing in. `fromElsewhere` changes stay out of the person's undo history.
 */
export function showBlocks(editor: Editor, target: readonly Block[], { fromElsewhere }: { fromElsewhere: boolean }): void {
  if (fromElsewhere) heedCursor();
  const doc = editor.state.doc;
  const shown = docToBlocks(doc);
  if (sameBlocks(shown, target)) return;
  // A block that is on the page already keeps its node, so only what is new is made (since 0.14.0).
  const nodes = new Map(shown.map((block, at) => [block, doc.child(at)]));
  const next = target.length ? doc.copy(Fragment.from(target.map((block) => nodes.get(block) ?? editor.schema.nodeFromJSON(blockToNode(block))))) : editor.schema.nodeFromJSON(blocksToDoc(target));
  const start = doc.content.findDiffStart(next.content);
  if (start === null) return;
  let { a: endDoc, b: endNext } = doc.content.findDiffEnd(next.content)!;
  // Where the same text repeats, the common end can reach back past the common start.
  const overlap = start - Math.min(endDoc, endNext);
  if (overlap > 0) {
    endDoc += overlap;
    endNext += overlap;
  }
  const transaction = editor.state.tr.replace(start, endDoc, next.slice(start, endNext));
  if (fromElsewhere) transaction.setMeta('addToHistory', false).setMeta(FROM_ELSEWHERE, true);
  editor.view.dispatch(transaction);
}

/**
 * The blocks a transaction changed, by ID, as they were before it and are after it: the blocks the
 * person is typing in, which Quillipi is told about so AIs leave them alone (since 0.7.1).
 */
export function touchedBlocks(transaction: Transaction): string[] {
  const ids = new Set<string>();
  const collect = (doc: PMNode, a: number, b: number) => {
    const size = doc.content.size;
    doc.nodesBetween(Math.max(0, Math.min(a, b, size)), Math.min(size, Math.max(a, b)), (node) => {
      if (typeof node.attrs.id === 'string' && node.attrs.id) ids.add(node.attrs.id);
      return false; // blocks are the top-level nodes
    });
  };
  const { mapping } = transaction;
  mapping.maps.forEach((map, index) => {
    const after = mapping.slice(index + 1);
    const before = mapping.slice(0, index).invert();
    map.forEach((oldStart, oldEnd, newStart, newEnd) => {
      collect(transaction.doc, after.map(newStart, -1), after.map(newEnd, 1));
      collect(transaction.before, before.map(oldStart, -1), before.map(oldEnd, 1));
    });
  });
  return [...ids];
}
