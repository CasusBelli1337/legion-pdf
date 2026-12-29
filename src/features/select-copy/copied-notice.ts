/**
 * After a copy: the footer says what is on the clipboard, and the menu goes.
 * Ctrl+C used to leave the menu standing over the words, with nothing anywhere
 * to say the copy had happened.
 */

import { useEffect, useRef } from 'react';
import { useAppStore } from '../../app/store';
import { copyReceipt } from '../../components/viewer/copy-plan';
import { isEditable } from '../../components/viewer/selection-dom';
import type { SelectionPayload } from './selection-payload';

type Copied = Pick<SelectionPayload, 'docId' | 'count' | 'cite'>;

/** "Copied page 2: 4 lines." – and, when it went along, "The cite (Chen Decl. 3:3-5) is with it." */
export function copiedLine(payload: Copied, withCite: boolean): string {
  const line = copyReceipt(payload.count);
  return withCite && payload.cite !== null
    ? `${line} The cite ${payload.cite.formatted} is with it.`
    : line;
}

export function sayCopied(payload: Copied, withCite = false): void {
  useAppStore.getState().setNotice(copiedLine(payload, withCite), payload.docId);
}

/**
 * Ctrl+C with the menu up closes it; the viewer's own copy says what it did, or that it
 * did nothing. A copy out of the source-label box is that box's own.
 */
export function useCopyShortcut(onClose: (() => void) | undefined): void {
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    const onCopy = (event: ClipboardEvent): void => {
      if (isEditable(event.target)) return;
      latest.current?.();
    };
    // After the viewer's own copy handler: closing hands the browser's selection back.
    globalThis.document.addEventListener('copy', onCopy);
    return () => globalThis.document.removeEventListener('copy', onCopy);
  }, []);
}
