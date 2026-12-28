/**
 * Ctrl+C over the document gives the same paragraph the selection menu's Copy
 * gives (F-3). Before this, the accelerator was Chromium's native `role: 'copy'`
 * and it copied the raw text layer — one line break per printed line, hyphens
 * left broken — so the feature an attorney actually wanted was reachable only by
 * right-clicking, which most of them never will.
 *
 * HOW IT INTERCEPTS, and why it does not preventDefault: the native copy is
 * allowed to run and put the raw text on the clipboard, and the flowing text
 * replaces it a moment later. That ordering IS the fallback — if the engine is
 * absent, slow, or throws, the attorney keeps exactly the Ctrl+C they have
 * always had instead of an empty clipboard. Nothing here can produce a broken
 * copy; the worst case is the old behaviour.
 *
 * A selection outside the page run — the find bar, the Centurion chat, a panel
 * — is left entirely alone: `isViewerSelection` is checked before anything else
 * happens.
 *
 * THE ONE CASE WHERE THE NATIVE COPY IS STOPPED: a selection that runs past the
 * pages on screen. Only the pages near the window are in the DOM, so the
 * browser's copy of a Select All in a 500-page file is three pages – a partial
 * clipboard that looks whole. Then the text is read from the file for the
 * whole selection, counted against it, and written only if it is all there
 * (./copy-plan decides which case this is).
 */

import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { PDFDocumentProxy } from '../../lib/pdfjs';
import { useAppStore } from '../../app/store';
import type { DocumentRange } from '../../lib/document-range';
import { copyFailure, copyPlan, copyProgress, copyReceipt } from './copy-plan';
import { keepLiveSelectionInDocument } from './document-selection';
import { loadCopier, type Copier, type SmartText } from './page-classification';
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

/**
 * Replaces what the native copy just put on the clipboard with the flowing
 * text. False means the clipboard was left as the browser wrote it — which is
 * the correct outcome for an unreadable selection or a failing engine.
 */
export async function upgradeCopiedText(
  smartText: SmartText,
  selection: unknown,
  writeText: (text: string) => Promise<void>
): Promise<boolean> {
  try {
    const text = await smartText(selection);
    if (text.trim().length === 0) return false;
    await writeText(text);
    return true;
  } catch (error) {
    console.error('Copy kept the plain text layer: the selection could not be read.', error);
    return false;
  }
}

function writeToClipboard(text: string): Promise<void> {
  return navigator.clipboard.writeText(text);
}

/**
 * Reads the whole held selection from the file and puts it on the clipboard –
 * or says why not. The footer counts the pages while it reads and gives the
 * count when it is done; a copy that cannot be proved whole writes nothing.
 */
export async function copyFromFile(
  copyText: Copier['copyText'],
  range: DocumentRange,
  docId: string,
  writeText: (text: string) => Promise<void>
): Promise<boolean> {
  const store = useAppStore.getState();
  let said = false;
  try {
    const copied = await copyText(range, ({ page, of }) => {
      const line = copyProgress(page, of);
      if (line === null) return;
      said = true;
      store.setBusy(line);
    });
    if (copied === null) {
      store.setNotice('Nothing was copied: the selection holds no text.', docId);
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
    if (said) store.setBusy(null);
  }
}

function planFor(event: ClipboardEvent, container: HTMLElement, held: DocumentRange | null) {
  const selection = globalThis.getSelection();
  const inPages = isViewerSelection(selection, container);
  return copyPlan({
    held,
    onScreen: domRangeOf(selection, container),
    inPages,
    elsewhere: selection !== null && !selection.isCollapsed && !inPages,
    fromTextBox: isEditable(event.target),
  });
}

export function useSmartCopy(
  pdfDocument: PDFDocumentProxy | null,
  docId: string | null,
  scrollRef: RefObject<HTMLElement | null>
): void {
  const copier = useRef<Copier | null>(null);

  useEffect(() => {
    copier.current = null;
    if (pdfDocument === null || docId === null) return;
    let cancelled = false;
    void loadCopier(pdfDocument, docId).then((loaded) => {
      if (!cancelled) copier.current = loaded;
    });
    return () => {
      cancelled = true;
    };
  }, [pdfDocument, docId]);

  useEffect(() => {
    const onCopy = (event: ClipboardEvent): void => {
      const container = scrollRef.current;
      const run = copier.current;
      if (container === null || run === null || docId === null) return;
      // A copy that arrives before the selection change was handled must not take the panels along.
      keepLiveSelectionInDocument(container);
      const held = documentSelection(docId);
      const plan = planFor(event, container, held);
      if (plan === 'leave') return;
      if (plan === 'read-file' && held !== null) {
        event.preventDefault();
        void copyFromFile(run.copyText, held, docId, writeToClipboard);
        return;
      }
      // The held selection knows a drag was kept to one caption block; the browser's range does not.
      void upgradeCopiedText(run.smartText, held ?? globalThis.getSelection(), writeToClipboard);
    };
    globalThis.document.addEventListener('copy', onCopy);
    return () => globalThis.document.removeEventListener('copy', onCopy);
  }, [scrollRef, docId]);
}
