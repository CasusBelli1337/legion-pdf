/**
 * When a change to a document's text has really reached the screen.
 *
 * New bytes in the store are not a new page yet: pdf.js has to load them, Find
 * has to be handed the new document, and each page in view has to be drawn
 * again with its text over it. Until then a search answers from the old text.
 * "Recognition complete" was shown in that gap, and a search made right after it
 * said "No matches". A receipt that promises text waits for `textOnScreen`.
 */

import type { PDFDocumentProxy } from '../../lib/pdfjs';
import { acquireDocument, releaseDocument } from './pdf-document-cache';

interface Arrival {
  searchable: boolean;
  /** Pages of this version now being drawn, their text not there yet. */
  drawing: number;
  /** At least one page has been drawn, or has failed and said so in its place. */
  drawn: boolean;
}

const arrivals = new WeakMap<PDFDocumentProxy, Arrival>();
const listeners = new Set<() => void>();

function arrivalOf(document: PDFDocumentProxy): Arrival {
  const arrival = arrivals.get(document) ?? { searchable: false, drawing: 0, drawn: false };
  arrivals.set(document, arrival);
  return arrival;
}

function announce(): void {
  for (const listener of [...listeners]) listener();
}

/** Find now answers from this version. */
export function noteSearchable(document: PDFDocumentProxy): void {
  arrivalOf(document).searchable = true;
  announce();
}

/** A page of this version is being drawn; call the answer once its text is on it, or never will be. */
export function noteDrawing(document: PDFDocumentProxy): () => void {
  const arrival = arrivalOf(document);
  arrival.drawing += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    arrival.drawing -= 1;
    arrival.drawn = true;
    announce();
  };
}

function hasArrived({ searchable, drawing, drawn }: Arrival): boolean {
  return searchable && drawn && drawing === 0;
}

/** Nothing waits longer than this for a page that will not draw. */
export const MAX_WAIT_MS = 30_000;

/**
 * Resolves once these bytes can be searched and their text selected on the
 * pages in view. Ends early when `signal` says nobody is looking at them (the
 * attorney is on another tab), and never rejects: a version that will not load
 * says so in the viewer itself.
 */
export async function textOnScreen(bytes: Uint8Array, signal: AbortSignal): Promise<void> {
  try {
    const document = await acquireDocument(bytes);
    const arrival = arrivalOf(document);
    const over = AbortSignal.any([signal, AbortSignal.timeout(MAX_WAIT_MS)]);
    await new Promise<void>((resolve) => {
      const look = (): void => {
        if (!hasArrived(arrival) && !over.aborted) return;
        listeners.delete(look);
        resolve();
      };
      listeners.add(look);
      over.addEventListener('abort', look, { once: true });
      look();
    });
  } catch {
    // The viewer shows why the document could not be read.
  } finally {
    releaseDocument(bytes);
  }
}
