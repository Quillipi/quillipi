/**
 * Blocks as they read in the page, drawn without an editor (since 0.13.0), for the review page: a
 * waiting commit can hold a hundred changes, and each would otherwise be an editor of its own. They use
 * the page's own styles (editor.css), so a heading, a list or a drawing looks as it will once it is in.
 */
import { type Block, DEFAULT_ASPECT, type Mark, type Run, canvasWords, parseInline, renderCanvasSvg } from '@inklog/core';
import { type CSSProperties, Fragment, type ReactNode } from 'react';
import { fileUrl } from '../api';
import { SCREEN_PALETTE } from '../editor/palette';
import { cn } from '../lib/cn';
import { opensSafely } from '../review';

/** Some text of a section, on its own: its blocks, one after another. `number` is the first one's number, when it is a numbered line. */
export function Blocks({ children, number = 1, className }: { children: ReactNode; number?: number; className?: string }) {
  return (
    <div className={cn('document review-text', className)}>
      <div className="ProseMirror" style={{ counterReset: `ordered ${number - 1}` }}>
        {children}
      </div>
    </div>
  );
}

/**
 * One block as the page draws it. `children` take the place of its words, such as the words with their
 * changes marked; without them it shows its own.
 */
export function BlockView({ block, children }: { block: Block; children?: ReactNode }) {
  const { type, attrs = {} } = block;
  const words = children ?? (block.text ? <Inline text={block.text} /> : <Nothing />);
  switch (type) {
    // A heading here is a quoted one, not the review page's own.
    case 'h1':
      return <h1 role="presentation">{words}</h1>;
    case 'h2':
      return <h2 role="presentation">{words}</h2>;
    case 'h3':
      return <h3 role="presentation">{words}</h3>;
    case 'li':
      return (
        <div className="item" data-type="bullet">
          {words}
        </div>
      );
    case 'ol':
      return (
        <div className="item" data-type="ordered">
          {words}
        </div>
      );
    case 'task':
      return (
        <div className="item" data-type="task" data-checked={String(Boolean(attrs.done))}>
          <input type="checkbox" checked={Boolean(attrs.done)} readOnly tabIndex={-1} aria-label={attrs.done ? 'Done' : 'Not done'} onClick={(event) => event.preventDefault()} />
          <div className="item-text">{words}</div>
        </div>
      );
    case 'quote':
      return <blockquote>{words}</blockquote>;
    case 'callout':
      return (
        <div data-type="callout" data-kind={attrs.kind} role="note">
          {words}
        </div>
      );
    case 'code':
      return (
        <pre>
          <code>{children ?? block.text}</code>
        </pre>
      );
    case 'hr':
      return <hr />;
    case 'table':
      return children ? (
        <table>
          <tbody>{children}</tbody>
        </table>
      ) : (
        <table>
          <tbody>
            {(attrs.rows ?? []).map((row, index) => (
              <Row key={index} head={index === 0}>
                {row.map((cell, column) => (
                  <Inline key={column} text={cell} />
                ))}
              </Row>
            ))}
          </tbody>
        </table>
      );
    case 'image':
      return (
        <Figure width={attrs.width} caption={block.text}>
          <img src={fileUrl(attrs.src ?? '')} alt={block.text} draggable={false} />
        </Figure>
      );
    case 'canvas':
      return (
        <Figure width={attrs.width} caption={block.text}>
          <div className="canvas-preview">
            {/* Core's own drawing of it, every label and colour escaped there, as in the page (FigureView.tsx). */}
            <div role="img" aria-label={`Drawing${block.text ? ` “${block.text}”` : ''}. ${canvasWords(attrs.elements ?? [])}`} dangerouslySetInnerHTML={{ __html: renderCanvasSvg(attrs.elements ?? [], { aspect: attrs.aspect ?? DEFAULT_ASPECT, palette: SCREEN_PALETTE, imageUrl: fileUrl }) }} />
          </div>
        </Figure>
      );
    default:
      return <p>{words}</p>;
  }
}

/** A table's row, its cells given in order. */
export function Row({ head, children }: { head: boolean; children: ReactNode[] }) {
  const Cell = head ? 'th' : 'td';
  return (
    <tr>
      {children.map((cell, index) => (
        <Cell key={index}>
          <p>{cell}</p>
        </Cell>
      ))}
    </tr>
  );
}

/** Pictures and drawings float in the page, with text around them; here each stands on its own line. */
function Figure({ width = 100, caption, children }: { width?: number; caption: string; children: ReactNode }) {
  return (
    <figure className="figure" style={{ width: `${width}%` }}>
      {children}
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

function Nothing() {
  return <span className="text-faint">An empty line</span>;
}

/** Inline Markdown as it looks: bold, italic, code and the rest. */
export function Inline({ text }: { text: string }) {
  return parseInline(text).map((run, index) => <Words key={index} run={run} />);
}

const MARKS: Record<Mark, (children: ReactNode) => ReactNode> = {
  bold: (children) => <strong>{children}</strong>,
  italic: (children) => <em>{children}</em>,
  strike: (children) => <s>{children}</s>,
  highlight: (children) => <mark>{children}</mark>,
  code: (children) => <code>{children}</code>,
};

/** Some words with one look. A link opens in its own tab, and only where a link may go; any other address shows as text. */
export function Words({ run, style }: { run: Run; style?: CSSProperties }) {
  const text = run.marks.reduceRight<ReactNode>((inner, mark) => MARKS[mark](inner), run.text);
  if (run.href && opensSafely(run.href)) {
    return (
      <a href={run.href} title={run.href} target="_blank" rel="noopener noreferrer" style={style}>
        {text}
      </a>
    );
  }
  return <Fragment>{text}</Fragment>;
}
