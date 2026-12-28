/**
 * A click on the highlighted words of a comment opens it, as in Acrobat, and
 * the pointer turns into a hand over them so the attorney can tell a comment
 * from a plain highlight. A drag that selects text is not a click on a comment
 * (the selection is not collapsed), and clicks inside a card or on a button
 * belong to that control.
 */

import { useEffect, useRef } from 'react';
import type { ViewerApi } from '@renderer/components/viewer';
import { armedMarkupTool } from '../markup/markup-tool';
import { notesFor, openNote, useCommentsStore } from './comments-store';
import { wordsCommentAt } from './note-hit';
import type { CommentNote } from '@shared/types';

const HOVER_ATTRIBUTE = 'data-comment-hover';
const CONTROLS = 'button, input, textarea, select, a, [role="dialog"], [role="menu"]';

function pageOf(target: Element): number | null {
  const raw = target.closest('[data-page]')?.getAttribute('data-page');
  const page = raw === null || raw === undefined ? Number.NaN : Number.parseInt(raw, 10);
  return Number.isInteger(page) ? page : null;
}

function commentUnder(api: ViewerApi, event: MouseEvent): CommentNote | null {
  const target = event.target;
  if (!(target instanceof Element) || target.closest(CONTROLS) !== null) return null;
  const page = pageOf(target);
  if (page === null) return null;
  const point = api.clientToPdf(page, { x: event.clientX, y: event.clientY });
  if (point === null) return null;
  return wordsCommentAt(notesFor(useCommentsStore.getState(), api.docId), page, point);
}

export function useCommentClicks(api: ViewerApi | null): void {
  const live = useRef(api);
  const open = api !== null;

  useEffect(() => {
    live.current = api;
  }, [api]);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    let frame = 0;
    const onClick = (event: MouseEvent): void => {
      const current = live.current;
      if (current === null || event.button !== 0 || armedMarkupTool() === 'comment') return;
      if (window.getSelection()?.isCollapsed === false) return;
      const hit = commentUnder(current, event);
      if (hit !== null) openNote(hit.id);
    };
    const onMove = (event: MouseEvent): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const current = live.current;
        const over =
          current !== null && event.buttons === 0 && commentUnder(current, event) !== null;
        root.toggleAttribute(HOVER_ATTRIBUTE, over);
      });
    };
    document.addEventListener('click', onClick);
    document.addEventListener('mousemove', onMove);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('click', onClick);
      document.removeEventListener('mousemove', onMove);
      root.removeAttribute(HOVER_ATTRIBUTE);
    };
  }, [open]);
}
