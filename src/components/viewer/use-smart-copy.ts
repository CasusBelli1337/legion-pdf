/**
 * Ctrl+C over the document gives the same paragraph the selection menu's Copy
 * gives (F-3): Chromium's native `role: 'copy'` put the raw text layer on the
 * clipboard, one line break per printed line, hyphens left broken.
 *
 * THE NATIVE COPY IS STOPPED for every selection in the pages, and nothing takes
 * its place when ours fails. The text layer holds words nobody can see (white on
 * white, outside the crop), and only the pages near the window: letting it run
 * "as a fallback" pasted exactly those words whenever the check for them failed.
 * So a copy that cannot be read whole and checked puts nothing on the clipboard,
 * and says why.
 *
 * A selection outside the page run (the find bar, the Centurion chat, a panel)
 * is left entirely alone (./copy-plan).
 */

import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { PDFDocumentProxy } from '../../lib/pdfjs';
import { useAppStore } from '../../app/store';
import type { DocumentRange } from '../../lib/document-range';
import { copyFailure, copyPlan, copyProgress, copyReceipt } from './copy-plan';
import { keepLiveSelectionInDocument } from './document-selection';
import { loadCopier, type Copier } from './page-classification';
import { domRangeOf, isEditable } from './selection-dom';
import { documentSelection } from './selection-model';

/** The part of a DOM `Selection` this decision needs. */
export interface SelectionLike {
  readonly isCollapsed: boolean;
  readonly anchorNode: unknown;
  readonly focusNode: unknown;
}

/** The part of the scroll container this decision needs. */
export interface ContainerLike {
  contains(node: unknown): boolean;
}

/**
 * True only when BOTH ends of the selection sit inside the viewer's page run.
 * Both ends, because a selection that starts in the document and ends in a
 * panel is not a document selection and must not be rewritten.
 */
export function isViewerSelection(
  selection: SelectionLike | null,
  container: ContainerLike | null
): boolean {
  if (selection === null || container === null || selection.isCollapsed) return false;
  const { anchorNode, focusNode } = selection;
  if (anchorNode === null || focusNode === null) return false;
  return container.contains(anchorNode) && container.contains(focusNode);
}

function writeToClipboard(text: string): Promise<void> {
  return navigator.clipboard.writeText(text);
}

/** A copy this short needs no line in the footer while it is made. */
const SOON_MS = 400;

export interface CopyRequest {
  copier: Promise<Copier | null>;
  range: DocumentRange;
  docId: string;
  writeText(text: string): Promise<void>;
  /** False once a later copy was asked for: that one's text belongs on the clipboard. */
  isLatest(): boolean;
}

const NO_TEXT = 'Nothing was copied: the selection holds no text.';
const NO_COPIER = 'The text of this document could not be read.';

/**
 * Reads the whole selection from the file and puts it on the clipboard – or says
 * why not. The footer counts the pages while it reads and gives the count when it
 * is done; a copy that cannot be proved whole, or checked, writes nothing.
 */
export async function copyFromFile(request: CopyRequest): Promise<boolean> {
  const { copier, range, docId, writeText, isLatest } = request;
  const store = useAppStore.getState();
  let said = false;
  const say = (line: string): void => {
    said = true;
    store.setBusy(line);
  };
  const soon = setTimeout(() => say('Copying'), SOON_MS);
  try {
    const lane = await copier;
    if (lane === null) throw new Error(NO_COPIER);
    const copied = await lane.copyText(range, ({ page, of }) => {
      const line = copyProgress(page, of);
      if (line !== null) say(line);
    });
    if (!isLatest()) return false;
    if (copied === null) {
      store.setNotice(NO_TEXT, docId);
      return false;
    }
    await writeText(copied.text);
    store.setNotice(copyReceipt(copied), docId);
    return true;
  } catch (error) {
    console.error('The selection could not be copied.', error);
    store.setError(copyFailure(error), docId);
    return false;
  } finally {
    clearTimeout(soon);
    if (said) store.setBusy(null);
  }
}

function planFor(event: ClipboardEvent, container: HTMLElement, held: DocumentRange | null) {
  const selection = globalThis.getSelection();
  const inPages = isViewerSelection(selection, container);
  return copyPlan({
    held,
    inPages,
    elsewhere: selection !== null && !selection.isCollapsed && !inPages,
    fromTextBox: isEditable(event.target),
  });
}

/**
 * `isWorking` is false for the reference pane beside the viewer. The held selection
 * is the working viewer's; there the browser's own says what is selected.
 */
export function useSmartCopy(
  pdfDocument: PDFDocumentProxy | null,
  docId: string | null,
  scrollRef: RefObject<HTMLElement | null>,
  isWorking = true
): void {
  const copier = useRef<Promise<Copier | null>>(Promise.resolve(null));
  const asked = useRef(0);

  useEffect(() => {
    copier.current =
      pdfDocument === null || docId === null
        ? Promise.resolve(null)
        : loadCopier(pdfDocument, docId);
  }, [pdfDocument, docId]);

  useEffect(() => {
    const onCopy = (event: ClipboardEvent): void => {
      const container = scrollRef.current;
      if (container === null || docId === null) return;
      // A copy that arrives before the selection change was handled must not take the panels along.
      if (isWorking) keepLiveSelectionInDocument(container);
      const held = isWorking ? documentSelection(docId) : null;
      if (planFor(event, container, held) === 'leave') return;
      event.preventDefault();
      const range = held ?? domRangeOf(globalThis.getSelection(), container);
      if (range === null) {
        useAppStore.getState().setNotice(NO_TEXT, docId);
        return;
      }
      asked.current += 1;
      const mine = asked.current;
      const isLatest = (): boolean => asked.current === mine;
      const request = { range, docId, writeText: writeToClipboard, isLatest };
      void copyFromFile({ copier: copier.current, ...request });
    };
    globalThis.document.addEventListener('copy', onCopy);
    return () => globalThis.document.removeEventListener('copy', onCopy);
  }, [scrollRef, docId, isWorking]);
}
