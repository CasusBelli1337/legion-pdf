/**
 * The conversation. The attorney's question is a short bubble on the right;
 * Centurion's answer has no box at all, because it is what the panel is for.
 * The confirm cards for anything it proposed to do stand where they happened.
 * Answers stream in, and one quiet line says what is going on until they are
 * done (UI golden rule 2).
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Notice, TYPE } from '@renderer/components/panel';
import { isCard } from './centurion-store';
import type { CenturionCard, CenturionEntry, CenturionThread } from './centurion-store';
import { Markdown } from './markdown';
import { ToolCard } from './tool-card';
import { QUICK_ACTIONS } from './tool-copy';

/** This close to the end counts as reading along, so new words keep scrolling into view. */
const NEAR_END_PX = 48;

/** Verbatim: an asterisk the attorney typed is one they meant. */
function Question({ children }: { children: string }) {
  return (
    <p className="max-w-3/4 self-end whitespace-pre-wrap break-words rounded-xl border border-armory-border bg-armory-interactive px-3 py-1.5 text-ui text-text-primary">
      <span className="sr-only">You asked: </span>
      {children}
    </p>
  );
}

function progressLabel(thread: CenturionThread): string {
  if (thread.entries.some((entry) => isCard(entry) && entry.status === 'pending')) {
    return 'Waiting for your answer above.';
  }
  if (thread.attempt > 1) return 'That answer was cut off. Asking again with more room…';
  return thread.status === 'streaming' ? 'Writing…' : 'Centurion is reading the document…';
}

function Working({ thread }: { thread: CenturionThread }) {
  return (
    <div className="flex items-center gap-2" role="status">
      <span data-working className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-brand-500" />
      <span className="text-xs text-text-muted">{progressLabel(thread)}</span>
    </div>
  );
}

function EmptyChat(props: { showExamples: boolean; onAsk(question: string): void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className={TYPE.body}>Ask anything about this document. Answers cite the page.</p>
      {props.showExamples && (
        <div className="flex flex-wrap gap-1.5">
          {QUICK_ACTIONS.map((action) => (
            <button
              key={action}
              type="button"
              onClick={() => props.onAsk(action)}
              className="rounded-full border border-armory-border-strong px-2.5 py-1 text-xs text-text-secondary transition-colors duration-150 hover:bg-armory-interactive hover:text-text-primary"
            >
              {action}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface MessageListProps {
  thread: CenturionThread;
  docId: string;
  /** Said before the first message: a scan Centurion cannot read. */
  lead: ReactNode;
  onAsk(question: string): void;
  onDecide(card: CenturionCard, approved: boolean): void;
}

/**
 * Keeps the end in view while the attorney is at the end, and leaves the list
 * alone once they have scrolled up to read. A new question always goes to the end.
 */
function useFollowEnd(thread: CenturionThread) {
  const list = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(true);
  const height = useRef(0);
  const lastEntry = thread.entries.at(-1);
  const askedId = lastEntry?.kind === 'turn' && lastEntry.role === 'user' ? lastEntry.id : null;

  useLayoutEffect(() => {
    if (askedId !== null) isFollowing.current = true;
  }, [askedId]);

  useLayoutEffect(() => {
    const element = list.current;
    if (element !== null && isFollowing.current) element.scrollTop = element.scrollHeight;
  }, [thread]);

  // A section opening above, or a long question below, takes room from the end:
  // why a key was refused must not slip out of view behind the form that fixes it.
  useEffect(() => {
    const element = list.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => {
      height.current = element.clientHeight;
      if (isFollowing.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function onScroll(): void {
    const element = list.current;
    // A scroll reported while the list is changing size is the change, not the
    // attorney: read as theirs, it would stop the list following.
    if (element === null || element.clientHeight !== height.current) return;
    const below = element.scrollHeight - element.scrollTop - element.clientHeight;
    isFollowing.current = below < NEAR_END_PX;
  }
  return { list, onScroll };
}

export function MessageList({ thread, docId, lead, onAsk, onDecide }: MessageListProps) {
  const { list, onScroll } = useFollowEnd(thread);
  const busy = thread.status !== 'idle';

  function drawn(entry: CenturionEntry): ReactNode {
    if (isCard(entry)) {
      const decide = (approved: boolean): void => onDecide(entry, approved);
      return <ToolCard key={entry.id} card={entry} docId={docId} onDecide={decide} />;
    }
    if (entry.role === 'user') return <Question key={entry.id}>{entry.content}</Question>;
    return <Markdown key={entry.id} text={entry.content} />;
  }

  return (
    <div
      ref={list}
      onScroll={onScroll}
      data-centurion-conversation
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-4 py-3"
    >
      {lead}
      {thread.entries.length === 0 && !busy && (
        <EmptyChat showExamples={thread.toolsEnabled} onAsk={onAsk} />
      )}
      {thread.entries.map(drawn)}
      {thread.historyNotice !== undefined && <Notice tone="note">{thread.historyNotice}</Notice>}
      {thread.streamingText !== '' && <Markdown text={thread.streamingText} streaming />}
      {busy && <Working thread={thread} />}
      {thread.error !== null && <Notice tone="error">{thread.error}</Notice>}
    </div>
  );
}
