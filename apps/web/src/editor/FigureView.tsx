/**
 * Images and drawings in the page. They float left or right so text wraps around them. On a drawing
 * (since 0.12.1) others' pointers show, and yours goes to them; and while someone else has it open its
 * shapes move as they do there, and it waits for you.
 */
import { type CanvasElement, DEFAULT_ASPECT, canvasWords, renderCanvasSvg } from '@inklog/core';
import { NodeViewWrapper, type NodeViewProps, useEditorState } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { fileUrl } from '../api';
import { CanvasEditor } from './CanvasEditor';
import { Pointers, boardPoint, useGliding } from './Pointers';
import { SCREEN_PALETTE } from './palette';
import { refusedNow, togetherIn } from './presence';
import { type DrawingLook, syncOf } from './sync';

const PLACEMENTS = [
  { wrap: 'left', label: 'Left' },
  { wrap: 'inline', label: 'Full line' },
  { wrap: 'right', label: 'Right' },
] as const;

/** An image has no shapes; one array for all, so a drawing with none looks the same each time it is drawn. */
const NOTHING: CanvasElement[] = [];

export function FigureView({ node, editor, selected, updateAttributes, deleteNode }: NodeViewProps) {
  const isCanvas = node.type.name === 'canvas';
  const { wrap, width } = node.attrs as { wrap: string; width: number };
  const caption: string = isCanvas ? node.attrs.title : node.attrs.caption;
  const [resizingTo, setResizingTo] = useState<number>();
  const [editing, setEditing] = useState(false);
  const figure = useRef<HTMLElement>(null);
  const editable = editor.isEditable;
  const id: string = node.attrs.id;
  const aspect: number = node.attrs.aspect ?? DEFAULT_ASPECT;
  // Someone else has it open: the page outlines it in their colour (presence.ts), and it isn't yours to change now.
  const waits = useEditorState({ editor, selector: ({ editor: now }) => togetherIn(now.state).waiting.some((entry) => entry.block === id) });
  const elements = useGliding((node.attrs.elements ?? NOTHING) as CanvasElement[], waits);
  const edit = () => !refusedNow(editor.state, id) && setEditing(true);

  // While the drawing editor is open, the drawing is being worked on, so AIs leave it alone and it
  // waits for the others. Said every second; the section's sync passes it on to Quillipi every two.
  useEffect(() => {
    if (!editing) return;
    const busy = () => syncOf(editor)?.typing([id]);
    busy();
    const timer = setInterval(busy, 1000);
    return () => clearInterval(timer);
  }, [editing, editor, id]);

  // Your pointer over the drawing in the page, for the others here. A finger only scrolls past it.
  const point = (event: React.PointerEvent) => event.pointerType !== 'touch' && syncOf(editor)?.point({ block: id, at: boardPoint(event, event.currentTarget.getBoundingClientRect(), aspect) });
  const pointAway = () => syncOf(editor)?.point({ block: id, at: null });

  /** The arrow keys on the handle, for someone without a pointer (since 0.14.0): wider to the right and up. */
  const resizeByKey = (event: React.KeyboardEvent) => {
    const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[event.key];
    if (!step) return;
    event.preventDefault();
    updateAttributes({ width: Math.min(100, Math.max(20, width + step)) });
  };

  const startResize = (event: React.PointerEvent) => {
    event.preventDefault();
    const page = figure.current?.parentElement;
    if (!page) return;
    const pageWidth = page.getBoundingClientRect().width;
    const startX = event.clientX;
    // A figure on the right grows to the left, so the handle sits on its left side.
    const direction = wrap === 'right' ? -1 : 1;
    let next = width;
    const move = (moved: PointerEvent) => {
      next = Math.round(Math.min(100, Math.max(20, width + (direction * (moved.clientX - startX) * 100) / pageWidth)));
      setResizingTo(next);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      setResizingTo(undefined);
      if (next !== width) updateAttributes({ width: next });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };

  return (
    <NodeViewWrapper as="figure" ref={figure} className={`figure wrap-${wrap}${selected ? ' is-selected' : ''}`} style={{ width: `${resizingTo ?? width}%` }} data-block-id={node.attrs.id}>
      {isCanvas ? (
        <div className="canvas-preview">
          <div
            role="img"
            aria-label={`Drawing${caption ? ` “${caption}”` : ''}. ${canvasWords((node.attrs.elements ?? NOTHING) as CanvasElement[])}`}
            onDoubleClick={() => editable && edit()}
            onPointerMove={point}
            onPointerLeave={pointAway}
            dangerouslySetInnerHTML={{ __html: renderCanvasSvg(elements, { aspect, palette: SCREEN_PALETTE, imageUrl: fileUrl }) }}
          />
          <Pointers block={id} aspect={aspect} />
        </div>
      ) : (
        <img src={fileUrl(node.attrs.src)} alt={caption} draggable={false} />
      )}
      <figcaption>
        {editable ? (
          <input
            value={caption}
            placeholder={isCanvas ? 'Add a title' : 'Add a caption'}
            aria-label={isCanvas ? 'Drawing title' : 'Image caption'}
            onChange={(event) => updateAttributes({ [isCanvas ? 'title' : 'caption']: event.target.value })}
          />
        ) : (
          caption
        )}
      </figcaption>
      {editable && selected && !waits && (
        <div className="figure-tools" contentEditable={false}>
          <button type="button" className="grip" data-drag-handle="" aria-label="Drag to move" title="Drag to move">
            ⠿
          </button>
          {PLACEMENTS.map((placement) => (
            <button key={placement.wrap} type="button" aria-pressed={wrap === placement.wrap} onClick={() => updateAttributes({ wrap: placement.wrap })}>
              {placement.label}
            </button>
          ))}
          {isCanvas && (
            <button type="button" onClick={edit}>
              Edit drawing
            </button>
          )}
          <button type="button" onClick={deleteNode}>
            Delete
          </button>
        </div>
      )}
      {editable && !waits && (
        <button
          type="button"
          className={`resize-handle${wrap === 'right' ? ' on-left' : ''}`}
          onPointerDown={startResize}
          onKeyDown={resizeByKey}
          // One Tab stop more only on the figure you are at.
          {...(selected ? { role: 'slider', 'aria-label': 'Width', 'aria-valuemin': 20, 'aria-valuemax': 100, 'aria-valuenow': width, 'aria-valuetext': `${width}% of the page` } : { tabIndex: -1, 'aria-hidden': true })}
        />
      )}
      {editing && (
        <CanvasEditor
          block={id}
          title={caption}
          elements={node.attrs.elements}
          aspect={aspect}
          onChange={(look) => syncOf(editor)?.draw(id, look)}
          onPoint={(at) => syncOf(editor)?.point({ block: id, at })}
          onSave={(look: DrawingLook) => {
            updateAttributes({ ...look });
            setEditing(false);
          }}
          onClose={() => setEditing(false)}
          onClosed={() => syncOf(editor)?.drawn(id)}
        />
      )}
    </NodeViewWrapper>
  );
}
