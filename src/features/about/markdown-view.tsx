/** Draws `parseMarkdown`'s blocks with the app's own type and tokens. */

import { TYPE } from '@renderer/components/panel';
import type { ReactNode } from 'react';
import { parseInline, type MarkdownBlock } from './markdown-lite';

function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((piece, index): ReactNode => {
        if (piece.kind === 'bold') {
          return (
            <strong key={index} className="font-semibold text-text-primary">
              {piece.text}
            </strong>
          );
        }
        if (piece.kind === 'code') {
          return (
            <code key={index} className="font-mono text-xs break-all text-text-primary">
              {piece.text}
            </code>
          );
        }
        return piece.text;
      })}
    </>
  );
}

const HEADING_CLASS: Record<1 | 2 | 3, string> = {
  1: TYPE.display,
  2: `mt-3 ${TYPE.heading}`,
  3: `mt-1 ${TYPE.heading}`,
};

function Block({ block }: { block: MarkdownBlock }) {
  if (block.kind === 'heading') {
    // The pane's own title is the h2; the document's headings sit under it.
    const Tag = block.level === 1 ? 'h3' : 'h4';
    return (
      <Tag className={HEADING_CLASS[block.level]}>
        <Inline text={block.text} />
      </Tag>
    );
  }
  if (block.kind === 'paragraph') {
    return (
      <p className={TYPE.body}>
        <Inline text={block.text} />
      </p>
    );
  }
  return (
    <ul className={`flex flex-col gap-1 ${TYPE.body}`}>
      {block.items.map((item, index) => (
        <li key={index} className="flex gap-1.5" style={{ marginLeft: `${item.depth * 14}px` }}>
          <span aria-hidden className="text-text-muted">
            •
          </span>
          <span className="min-w-0">
            <Inline text={item.text} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function MarkdownView({ blocks }: { blocks: readonly MarkdownBlock[] }) {
  return (
    <div className="flex flex-col gap-3">
      {blocks.map((block, index) => (
        <Block key={index} block={block} />
      ))}
    </div>
  );
}
