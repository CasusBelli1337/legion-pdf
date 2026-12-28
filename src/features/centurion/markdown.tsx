/**
 * Centurion's answer, written in Markdown, read as prose. One renderer and one
 * set of typographic decisions. `react-markdown` builds React elements and
 * leaves raw HTML as words, so an answer that quotes a tag out of a document
 * shows the tag.
 */

import { memo } from 'react';
import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Components, Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { LINK_INLINE, TYPE } from '@renderer/components/panel';
import { tipProps } from '@renderer/app/shortcuts';
import { openInBrowser } from './centurion-setup-actions';
import { linkAddress } from './markdown-link';
import { closeOpenMarks } from './markdown-stream';

/** Every level a model reaches for means "a section of this answer", so there is one. */
function Heading({ children }: { children?: ReactNode }) {
  return <h3 className={`mt-1 break-words first:mt-0 ${TYPE.heading}`}>{children}</h3>;
}

function AnswerLink({ href, children }: { href?: string; children?: ReactNode }) {
  const address = linkAddress(href);
  if (address === null) return <>{children}</>;
  return (
    <a
      href={address}
      // The words are the model's, so the tooltip says where the link really goes.
      {...tipProps(address)}
      onClick={(event) => {
        event.preventDefault();
        openInBrowser(address);
      }}
      className={LINK_INLINE}
    >
      {children}
    </a>
  );
}

function TaskMark({ checked }: { checked?: boolean }) {
  return (
    <span className="mr-1">
      <span aria-hidden>{checked === true ? '☑' : '☐'}</span>
      <span className="sr-only">{checked === true ? 'Done:' : 'Not done:'}</span>
    </span>
  );
}

const LIST = 'flex flex-col gap-1 pl-5 marker:text-text-muted';

const COMPONENTS: Components = {
  // A single newline the model wrote stays a line break. Only on the leaf that
  // carries words: on an li it would draw the whitespace around a loose item.
  p: ({ children }) => <p className="whitespace-pre-line break-words">{children}</p>,
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  ul: ({ children }) => <ul className={`list-disc ${LIST}`}>{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className={`list-decimal ${LIST}`}>
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="break-words [&>*+*]:mt-1">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  blockquote: ({ children }) => (
    <blockquote className="flex flex-col gap-2 border-l-2 border-armory-border-strong pl-3 text-text-secondary">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="border-armory-border" />,
  a: ({ href, children }) => <AnswerLink href={href}>{children}</AnswerLink>,
  input: ({ checked }) => <TaskMark checked={checked} />,
  // Never fetched: the address is the model's choice, and asking for it would
  // tell that server something about the attorney's document.
  img: ({ alt }) => (
    <span className="italic text-text-muted">
      {alt === undefined || alt === '' ? '(image)' : alt}
    </span>
  ),
  code: ({ children }) => (
    <code className="rounded-sm border border-armory-border bg-armory-elevated px-1 font-mono text-xs">
      {children}
    </code>
  ),
  pre: ({ children }) => (
    <pre className="overflow-x-auto rounded-md border border-armory-border bg-armory-elevated p-2 [&_code]:border-0 [&_code]:p-0">
      {children}
    </pre>
  ),
  // The box scrolls, not the panel.
  table: ({ children }) => (
    <div className="w-full overflow-x-auto">
      <table className="w-full border-collapse border-b border-armory-border">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-t border-armory-border py-1.5 pr-3 text-left align-bottom font-medium text-text-secondary last:pr-0">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-t border-armory-border py-1.5 pr-3 align-top last:pr-0">{children}</td>
  ),
};

// One tilde is "about" in a legal answer ("~5 to ~10 days"), never a strike-through.
const PLUGINS: Options['remarkPlugins'] = [[remarkGfm, { singleTilde: false }]];

interface MarkdownProps {
  text: string;
  /** Still arriving: half-typed marks are closed so they never flash. */
  streaming?: boolean;
}

/** Memoised: while one answer streams, the finished ones above it are not drawn again. */
export const Markdown = memo(function Markdown({ text, streaming = false }: MarkdownProps) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-2.5 text-ui leading-relaxed text-text-primary">
      <ReactMarkdown remarkPlugins={PLUGINS} components={COMPONENTS}>
        {(streaming ? closeOpenMarks(text) : text).trimEnd()}
      </ReactMarkdown>
    </div>
  );
});
