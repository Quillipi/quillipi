/**
 * Full-screen editor for a drawing. Changes stay local until Done, so a whole editing session
 * is one step in the document's undo history. The others in the section see its shapes move as they
 * do here meanwhile, and everyone's pointers on it (since 0.12.1).
 *
 * All of it works without a pointer too (since 0.14.0): a shape's button adds one when it is pressed
 * with a key; Tab goes from shape to shape, each a button of its own laid over the drawing, by its
 * words; the arrow keys move it, and with Shift they resize it; Enter renames it, or with the Arrow
 * tool joins it to another; Delete removes it.
 */
import {
  BOARD_WIDTH,
  type BoardPoint,
  type CanvasElement,
  type FramedElement,
  SHAPE_SIZE,
  type ShapeKind,
  applyCanvasOps,
  boardHeight,
  elementWords,
  isFramed,
  nextElementId,
  renderCanvasSvg,
} from '@inklog/core';
import { Dialog } from 'radix-ui';
import { useEffect, useId, useRef, useState } from 'react';
import { say } from '../aloud';
import { api, fileUrl } from '../api';
import { useWayBack } from '../lib/way-back';
import { Pointers, boardPoint } from './Pointers';
import { SCREEN_PALETTE } from './palette';
import type { DrawingLook } from './sync';

type Tool = 'select' | ShapeKind | 'arrow';

const TOOLS: { tool: Tool; label: string; hint: string }[] = [
  { tool: 'select', label: 'Select', hint: 'Drag to move. Double-click to rename. Delete removes the selection.' },
  { tool: 'box', label: 'Box', hint: 'Click the board to add a box.' },
  { tool: 'ellipse', label: 'Ellipse', hint: 'Click the board to add an ellipse.' },
  { tool: 'diamond', label: 'Decision', hint: 'Click the board to add a decision.' },
  { tool: 'text', label: 'Text', hint: 'Click the board to add text.' },
  { tool: 'arrow', label: 'Arrow', hint: 'Click a shape, then the shape the arrow points to.' },
];

/** What the keys do on the shape they are on. */
const KEY_HINT = 'Arrow keys move it, and with Shift they resize it. Enter renames it. Delete removes it.';
const KEY_ARROW_HINT = 'Enter starts the arrow at this shape, and Enter on another ends it there.';
/** How far one press of an arrow key goes, on a board 420 wide. */
const KEY_STEP = 10;

interface Drag {
  id: string;
  resize: boolean;
  from: { x: number; y: number };
  frame: FramedElement;
}

interface CanvasEditorProps {
  /** The drawing's block. */
  block: string;
  title: string;
  elements: CanvasElement[];
  aspect: number;
  /** How the drawing looks here, as it opens and with each change (since 0.12.1). */
  onChange(look: DrawingLook): void;
  /** Where the person's pointer is on it, or none once it has left. */
  onPoint(at: BoardPoint | null): void;
  /** Done: what the drawing is now. */
  onSave(look: DrawingLook): void;
  onClose(): void;
  /** The editor has closed, however it did, and after what Done put on the page. */
  onClosed(): void;
}

export function CanvasEditor({ block, title, elements: initial, aspect: initialAspect, onChange, onPoint, onSave, onClose, onClosed }: CanvasEditorProps) {
  const [elements, setElements] = useState(initial);
  const [aspect, setAspect] = useState(initialAspect);
  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<string>();
  const [renaming, setRenaming] = useState<string>();
  const [arrowFrom, setArrowFrom] = useState<string>();
  /** The keyboard is on a shape, so the hint says what its keys do. */
  const [byKeys, setByKeys] = useState(false);
  const board = useRef<HTMLDivElement>(null);
  /** The shape that gets the keyboard once a label is written, or its neighbour is removed. */
  const goesOnAt = useRef<string>(undefined);
  const hintId = useId();
  const goBack = useWayBack();
  const drag = useRef<Drag | undefined>(undefined);
  const imagePicker = useRef<HTMLInputElement>(null);
  const height = boardHeight(aspect);
  const look: DrawingLook = { elements, aspect: Math.round(aspect * 100) / 100 };

  useEffect(() => {
    onChange(look);
  }, [elements, aspect]);
  useEffect(
    () => () => {
      onPoint(null);
      onClosed();
    },
    [],
  );

  const toBoard = (event: { clientX: number; clientY: number }) => {
    const rect = board.current!.getBoundingClientRect();
    const scale = BOARD_WIDTH / rect.width;
    return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale };
  };
  const change = (id: string, values: Partial<FramedElement> | { label: string }) =>
    setElements((list) => list.map((element) => (element.id === id ? ({ ...element, ...values } as CanvasElement) : element)));
  const add = (element: CanvasElement) => {
    setElements((list) => [...list, element]);
    setSelected(element.id);
  };

  /** The arrow tool on a shape: the first is where the arrow starts, the next where it points. */
  const join = (element: FramedElement) => {
    if (!arrowFrom) {
      setArrowFrom(element.id);
      say(`The arrow starts at ${elementWords(element, elements)}.`);
    } else if (arrowFrom !== element.id) {
      const arrow: CanvasElement = { id: nextElementId(elements), kind: 'arrow', from: arrowFrom, to: element.id, label: '' };
      add(arrow);
      setArrowFrom(undefined);
      say(`${elementWords(arrow, elements)}.`);
    }
  };

  /** A shape added with a key goes where there is room for it, as one an AI adds does, and its label is written next. */
  const addByKey = (kind: ShapeKind) => {
    const { elements: next, aspect: taller } = applyCanvasOps(elements, aspect, { add: [{ kind, label: '' }] });
    const added = next[next.length - 1]!;
    setElements(next);
    setAspect(taller);
    setSelected(added.id);
    rename(added.id);
  };

  const elementKeys = (event: React.KeyboardEvent, element: CanvasElement) => {
    const [dx, dy] = { ArrowLeft: [-KEY_STEP, 0], ArrowRight: [KEY_STEP, 0], ArrowUp: [0, -KEY_STEP], ArrowDown: [0, KEY_STEP] }[event.key] ?? [];
    if (dx === undefined || dy === undefined || !isFramed(element)) return;
    event.preventDefault();
    change(element.id, event.shiftKey ? resized(element, dx, dy, height) : moved(element, dx, dy, height));
  };

  /** The keyboard goes to a shape's own button. */
  const goTo = (id: string) => document.querySelector<HTMLElement>(`[data-key-el="${CSS.escape(id)}"]`)?.focus();
  const rename = (id: string) => {
    goesOnAt.current = id;
    setRenaming(id);
  };
  useEffect(() => {
    if (renaming || !goesOnAt.current) return;
    goTo(goesOnAt.current);
    goesOnAt.current = undefined;
  }, [renaming, elements]);

  const pointerDown = (event: React.PointerEvent) => {
    if (renaming) return;
    // The board handles every click itself. Without this, the browser would finish the click by
    // moving focus to the board, closing the label box a new shape has just opened.
    event.preventDefault();
    const target = event.target as Element;
    const handle = target.closest('[data-handle]')?.getAttribute('data-handle');
    const hit = target.closest('[data-el]')?.getAttribute('data-el');
    const point = toBoard(event);
    const element = elements.find((candidate) => candidate.id === (handle ?? hit));

    if (element && tool === 'arrow') {
      if (isFramed(element)) join(element);
      return;
    }
    if (element) {
      setSelected(element.id);
      // So the arrow keys go on where the pointer left it (since 0.14.0).
      goTo(element.id);
      if (isFramed(element)) {
        drag.current = { id: element.id, resize: Boolean(handle), from: point, frame: element };
        board.current?.setPointerCapture(event.pointerId);
      }
      return;
    }
    if (tool !== 'select' && tool !== 'arrow') {
      const size = SHAPE_SIZE[tool];
      const id = nextElementId(elements);
      add({ id, kind: tool, label: '', x: clamp(point.x - size.w / 2, 0, BOARD_WIDTH - size.w), y: clamp(point.y - size.h / 2, 0, height - size.h), ...size });
      rename(id);
      setTool('select');
      return;
    }
    setSelected(undefined);
    setArrowFrom(undefined);
  };

  const pointerMove = (event: React.PointerEvent) => {
    onPoint(boardPoint(event, board.current!.getBoundingClientRect(), aspect));
    const current = drag.current;
    if (!current) return;
    const point = toBoard(event);
    const dx = point.x - current.from.x;
    const dy = point.y - current.from.y;
    change(current.id, current.resize ? resized(current.frame, dx, dy, height) : moved(current.frame, dx, dy, height));
  };

  const pointerUp = (event: React.PointerEvent) => {
    drag.current = undefined;
    // A finger that has lifted points nowhere.
    if (event.pointerType === 'touch') onPoint(null);
  };

  const doubleClick = (event: React.MouseEvent) => {
    // By its place: the board took the pointer to drag with, so the event names the board, not the shape (until 0.14.0 nothing opened).
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-el]')?.getAttribute('data-el');
    if (hit) rename(hit);
  };

  const addImage = async (file: File | undefined) => {
    if (!file) return;
    const { src } = await api.uploadImage(file);
    add({ id: nextElementId(elements), kind: 'image', src, label: file.name.replace(/\.[^.]+$/, ''), x: BOARD_WIDTH / 2 - 70, y: Math.max(0, height / 2 - 50), w: 140, h: 100 });
  };

  // Registered again after every render, so the handler always sees the current selection.
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const at = elements.findIndex((element) => element.id === selected);
      const gone = elements[at];
      if (renaming || !gone || (event.key !== 'Delete' && event.key !== 'Backspace')) return;
      event.preventDefault();
      // The arrows to and from a shape go with it.
      const rest = elements.filter((element) => element !== gone && !(element.kind === 'arrow' && (element.from === gone.id || element.to === gone.id)));
      setElements(rest);
      setSelected(undefined);
      if (document.activeElement?.matches('[data-key-el]')) goesOnAt.current = rest[Math.min(at, rest.length - 1)]?.id;
      say(`${elementWords(gone, elements)} is removed.`);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  /** Escape lets go of what is chosen first, and closes the editor once nothing is; in a label's box it is the box's own. */
  const escape = (event: KeyboardEvent) => {
    if (!renaming && !arrowFrom && !selected) return;
    event.preventDefault();
    if (renaming) return;
    setArrowFrom(undefined);
    setSelected(undefined);
  };

  const renamed = elements.find((element) => element.id === renaming);
  const hint = byKeys ? (tool === 'arrow' ? KEY_ARROW_HINT : KEY_HINT) : arrowFrom ? 'Now click the shape the arrow points to.' : TOOLS.find((entry) => entry.tool === tool)!.hint;
  const svg = renderCanvasSvg(elements, { aspect, palette: SCREEN_PALETTE, selected: new Set([selected, arrowFrom].filter(Boolean) as string[]), editing: renaming, imageUrl: fileUrl });

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop">
          <Dialog.Content
            className="canvas-editor"
            aria-describedby={undefined}
            onEscapeKeyDown={escape}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              goBack();
            }}
          >
            <Dialog.Title className="sr-only">{`Edit drawing${title ? `: ${title}` : ''}`}</Dialog.Title>
            <div className="canvas-toolbar" role="toolbar" aria-label="Drawing tools">
              {TOOLS.map((entry) => (
                // Pressed with a key, there is no place on the board to add a shape at, so it is added at once.
                <button key={entry.tool} type="button" aria-pressed={tool === entry.tool} onClick={(event) => (event.detail === 0 && entry.tool !== 'select' && entry.tool !== 'arrow' ? addByKey(entry.tool) : setTool(entry.tool))}>
                  {entry.label}
                </button>
              ))}
              <button type="button" onClick={() => imagePicker.current?.click()}>
                Image
              </button>
              <input ref={imagePicker} type="file" accept="image/*" hidden onChange={(event) => void addImage(event.target.files?.[0])} />
              <span className="spacer" />
              <button type="button" onClick={() => setAspect(BOARD_WIDTH / Math.min(1200, height + 80))}>
                Taller
              </button>
              <button type="button" onClick={() => setAspect(BOARD_WIDTH / Math.max(120, height - 80))}>
                Shorter
              </button>
              <button type="button" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="primary" onClick={() => onSave(look)}>
                Done
              </button>
            </div>
            <div className="canvas-stage" role="group" aria-label="The board" style={{ aspectRatio: `${BOARD_WIDTH} / ${height}` }}>
              <div
                ref={board}
                className={`canvas-board tool-${tool}`}
                aria-hidden="true"
                onPointerDown={pointerDown}
                onPointerMove={pointerMove}
                onPointerLeave={() => onPoint(null)}
                onPointerUp={pointerUp}
                onDoubleClick={doubleClick}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
              <Pointers block={block} aspect={aspect} />
              {elements.map((element) => (
                <button
                  key={element.id}
                  type="button"
                  className="canvas-key"
                  data-key-el={element.id}
                  style={placeOf(element, elements, height)}
                  aria-label={elementWords(element, elements)}
                  aria-describedby={hintId}
                  onFocus={(event) => {
                    setSelected(element.id);
                    setByKeys(event.currentTarget.matches(':focus-visible'));
                  }}
                  onBlur={() => setByKeys(false)}
                  onKeyDown={(event) => elementKeys(event, element)}
                  onClick={() => {
                    if (tool !== 'arrow') rename(element.id);
                    else if (isFramed(element)) join(element);
                  }}
                />
              ))}
              {renamed && <LabelInput element={renamed} place={placeOf(renamed, elements, height)} onDone={(label) => (change(renamed.id, { label }), setRenaming(undefined))} />}
            </div>
            <p className="muted canvas-hint" id={hintId}>
              {hint}
            </p>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A shape moved by so much, kept on the board. */
function moved({ x, y, w, h }: FramedElement, dx: number, dy: number, height: number): { x: number; y: number } {
  return { x: clamp(x + dx, 0, BOARD_WIDTH - w), y: clamp(y + dy, 0, height - h) };
}

/** A shape made so much wider and taller, kept on the board. */
function resized({ x, y, w, h }: FramedElement, dx: number, dy: number, height: number): { w: number; h: number } {
  return { w: clamp(w + dx, 24, BOARD_WIDTH - x), h: clamp(h + dy, 16, height - y) };
}

/** Where an element is on the board, in shares of it, so nothing needs measuring: a shape's frame, or the middle of an arrow. */
function placeOf(element: CanvasElement, elements: readonly CanvasElement[], height: number): React.CSSProperties {
  let frame: { x: number; y: number; w: number; h: number };
  if (isFramed(element)) frame = element;
  else {
    const ends = [element.from, element.to].map((id) => elements.find((candidate) => candidate.id === id)).filter((end): end is FramedElement => !!end && isFramed(end));
    const x = ends.reduce((sum, end) => sum + end.x + end.w / 2, 0) / Math.max(1, ends.length);
    const y = ends.reduce((sum, end) => sum + end.y + end.h / 2, 0) / Math.max(1, ends.length);
    frame = { x: x - 60, y: y - 14, w: 120, h: 28 };
  }
  const percent = (value: number, of: number) => `${(value / of) * 100}%`;
  return { left: percent(frame.x, BOARD_WIDTH), top: percent(frame.y, height), width: percent(frame.w, BOARD_WIDTH), height: percent(frame.h, height) };
}

/** A text box over the element being renamed. */
function LabelInput({ element, place, onDone }: { element: CanvasElement; place: React.CSSProperties; onDone(label: string): void }) {
  const [label, setLabel] = useState(element.label);
  return (
    <input
      className="label-input"
      autoFocus
      value={label}
      aria-label="Label"
      style={place}
      onChange={(event) => setLabel(event.target.value)}
      onBlur={() => onDone(label)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        // The shape has the keyboard next, and this same press would open its label again.
        event.preventDefault();
        onDone(event.key === 'Enter' ? label : element.label);
      }}
    />
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(Math.max(value, min), Math.max(min, max)));
}
