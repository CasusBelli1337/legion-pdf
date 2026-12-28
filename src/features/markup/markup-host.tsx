/**
 * The quick markup tools' one always-mounted piece. It renders nothing of its
 * own; while a document is open it:
 *
 * - keeps the comments list in step with the document's bytes,
 * - registers the page overlay that draws note icons and cards, and catches
 *   the click that places a new note while Comment is armed,
 * - opens a comment when its highlighted words are clicked,
 * - runs highlight mode while Highlight is armed,
 * - sets the page cursor for whichever tool is armed (./markup-cursors.css),
 * - and steps back one layer on Esc.
 *
 * Mounted once inside <ViewerApiProvider> (src/app/App.tsx).
 */

import { useEffect } from 'react';
import { useViewerApi } from '@renderer/components/viewer';
import { useMarkOverlay } from '../stamps/use-mark-overlay';
import { NOTE_OVERLAY_ID, renderNoteLayer } from '../comments/note-overlay';
import { useCommentClicks } from '../comments/use-comment-clicks';
import { useCommentSync } from '../comments/use-comment-sync';
import { stepBackOnEscape } from './escape';
import { useHighlightMode } from './highlight-mode';
import { disarmMarkupTool, useMarkupTool } from './markup-tool';
import type { MarkupToolState } from './markup-tool';
import './markup-cursors.css';
import { isShortcut } from '@renderer/lib/keys';

/** `<html data-markup-tool>` drives the page cursor; gone whenever nothing is armed. */
function useToolCursor(armed: MarkupToolState, documentOpen: boolean): void {
  useEffect(() => {
    if (!documentOpen || armed === 'off') return;
    const root = document.documentElement;
    root.dataset['markupTool'] = armed;
    return () => {
      delete root.dataset['markupTool'];
    };
  }, [armed, documentOpen]);
}

function useEscapeKey(documentOpen: boolean): void {
  useEffect(() => {
    if (!documentOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isShortcut(event, 'Escape') && stepBackOnEscape()) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [documentOpen]);
}

/** A tool armed over a document that has gone means nothing; put it away. */
function useDisarmWhenClosed(documentOpen: boolean): void {
  useEffect(() => {
    if (!documentOpen) disarmMarkupTool();
  }, [documentOpen]);
}

function HighlightMode() {
  useHighlightMode();
  return null;
}

export function MarkupHost() {
  const api = useViewerApi();
  const documentOpen = api !== null;
  const armed = useMarkupTool((state) => state.armed);

  useCommentSync();
  useMarkOverlay(api, NOTE_OVERLAY_ID, renderNoteLayer);
  useCommentClicks(api);
  useToolCursor(armed, documentOpen);
  useEscapeKey(documentOpen);
  useDisarmWhenClosed(documentOpen);

  return documentOpen && armed === 'highlight' ? <HighlightMode /> : null;
}
