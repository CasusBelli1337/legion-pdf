/**
 * The guards every comment op runs: page and point validated against the real
 * document BEFORE anything is written, and the result proven off the SAVED
 * bytes AFTER — a note that did not land must never look like one that did.
 */

import { PDFDocument } from 'pdf-lib';
import type { CommentNote, PdfPoint } from '@shared/types';
import { loadPdf } from '../ops/pdf-io';
import type { PageBox } from './note-appearance';
import { noteEntries } from './note-entries';
import { toCommentNote } from './note-fields';
import { countOf } from '@shared/plural';

/** Slack for a click that lands on the page's very edge. */
const EDGE_TOLERANCE = 0.5;

export function assertNotePage(page: number, pageCount: number): void {
  if (!Number.isInteger(page) || page < 1 || page > pageCount) {
    throw new RangeError(
      `This document has pages 1 through ${pageCount}; there is no page ${page}.`
    );
  }
}

/** The text as typed; a note of nothing but spaces is refused, not saved blank. */
export function assertNoteText(text: string): string {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new RangeError('Type the comment first – an empty note was not saved.');
  }
  return text;
}

export function assertPointOnPage(at: PdfPoint, box: PageBox, page: number): void {
  const inside =
    Number.isFinite(at.x) &&
    Number.isFinite(at.y) &&
    at.x >= box.x - EDGE_TOLERANCE &&
    at.x <= box.x + box.width + EDGE_TOLERANCE &&
    at.y >= box.y - EDGE_TOLERANCE &&
    at.y <= box.y + box.height + EDGE_TOLERANCE;
  if (!inside) {
    throw new RangeError(`That spot is outside page ${page}, so the comment was not added.`);
  }
}

/** Every note in the document, read straight off the bytes. */
export async function listComments(bytes: Uint8Array): Promise<CommentNote[]> {
  return noteEntries(await loadPdf(bytes)).map(toCommentNote);
}

/** The bytes as a document with nothing rewritten on load. */
export function reopen(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
}

/**
 * Re-reads the saved output and refuses it unless the note count is exactly
 * what the op promised and `holds` accepts what is there. Throwing here means
 * the store never sees the bytes: the document stays as it was.
 */
export async function proveSaved(
  bytes: Uint8Array,
  expectedCount: number,
  holds: (notes: CommentNote[]) => boolean,
  what: string
): Promise<void> {
  const notes = noteEntries(await reopen(bytes)).map(toCommentNote);
  if (notes.length !== expectedCount) {
    throw new Error(
      `${what} did not come out right: the saved file has ${countOf(notes.length, 'comment')} where ` +
        `${countOf(expectedCount, 'was', 'were')} expected. Nothing was changed.`
    );
  }
  if (!holds(notes)) {
    throw new Error(`${what} could not be read back from the saved file. Nothing was changed.`);
  }
}
