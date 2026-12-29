/**
 * A comment on selected words: the words are highlighted by a /Highlight
 * annotation whose /Contents is the attorney's note, with a /Popup to read it
 * in – what Acrobat itself makes for "Add note to text", so Acrobat, Preview
 * and pdf.js all list it as a comment on highlighted text.
 *
 * The highlight carries Print (4): it is ink on the words, exactly as a
 * highlight made with the Highlight tool prints. The note does not print; it
 * lives in the popup, which is closed and carries the same no-print flags as a
 * sticky note's.
 *
 * The appearance (/AP /N) paints each line's box in MULTIPLY, so black text
 * stays black under the yellow; a reader that redraws from /C and /QuadPoints
 * gets the same picture.
 */

import { shownFrame } from '@core/page-frame';
import { PDFHexString, PDFName, PDFString } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFPage, PDFRef } from 'pdf-lib';
import type { AddTextCommentOptions, CommentChangeDetail, OpResult, PdfRect } from '@shared/types';
import { finish, loadPdf } from '../ops/pdf-io';
import { NOTE_FLAGS, uniqueName } from './add-comment';
import { appearanceDictionary, popupRect } from './note-appearance';
import type { RectArray } from './note-appearance';
import { assertNotePage, assertNoteText, assertPointOnPage, proveSaved } from './note-checks';
import { noteEntries, noteIdOf } from './note-entries';
import { QUOTE_KEY } from './note-fields';
import { highlightAppearance } from './text-comment-appearance';

/** Print (4): the highlight prints like ink; the note in its popup does not. */
export const HIGHLIGHT_FLAGS = 4;
/**
 * The Highlight tool's yellow at its 50% strength, as a solid colour: the same
 * colour on paper whichever way the words were highlighted.
 */
export const HIGHLIGHT_COLOR: readonly [number, number, number] = [1, 0.96, 0.62];

/** [llx lly urx ury] around every line box. */
function unionRect(quads: readonly PdfRect[]): RectArray {
  const left = Math.min(...quads.map((quad) => quad.x));
  const bottom = Math.min(...quads.map((quad) => quad.y));
  const right = Math.max(...quads.map((quad) => quad.x + quad.width));
  const top = Math.max(...quads.map((quad) => quad.y + quad.height));
  return [left, bottom, right, top];
}

/** Acrobat's corner order, which every reader follows: top-left, top-right, bottom-left, bottom-right. */
export function quadPoints(quads: readonly PdfRect[]): number[] {
  return quads.flatMap(({ x, y, width, height }) => [
    x,
    y + height,
    x + width,
    y + height,
    x,
    y,
    x + width,
    y,
  ]);
}

function assertQuads(quads: readonly PdfRect[], page: PDFPage, pageNumber: number): void {
  if (quads.length === 0) {
    throw new RangeError('Select the words the comment is about – nothing was selected.');
  }
  const box = shownFrame(page).crop;
  for (const quad of quads) {
    if (!(quad.width > 0 && quad.height > 0)) {
      throw new RangeError(
        'Part of the selection has no width or height, so the comment was not added.'
      );
    }
    assertPointOnPage({ x: quad.x + quad.width / 2, y: quad.y + quad.height / 2 }, box, pageNumber);
  }
}

interface Written {
  text: string;
  quote: string;
  author: string;
  now: Date;
}

function popupFor(context: PDFContext, page: PDFPage, rect: RectArray, parent: PDFRef): PDFRef {
  const [, , right, top] = rect;
  const corner: RectArray = [right - 20, top - 20, right, top];
  const popup = context.obj({
    Type: 'Annot',
    Subtype: 'Popup',
    Rect: popupRect(shownFrame(page).crop, corner),
    F: NOTE_FLAGS,
    Open: false,
    Parent: parent,
    P: page.ref,
  });
  return context.register(popup);
}

function writeHighlight(
  document: PDFDocument,
  page: PDFPage,
  quads: readonly PdfRect[],
  fields: Written
): PDFRef {
  const { context } = document;
  const rect = unionRect(quads);
  const stamp = PDFString.fromDate(fields.now);
  const note = context.obj({
    Type: 'Annot',
    Subtype: 'Highlight',
    Rect: rect,
    QuadPoints: quadPoints(quads),
    F: HIGHLIGHT_FLAGS,
    C: [...HIGHLIGHT_COLOR],
    P: page.ref,
  });
  note.set(PDFName.of('Contents'), PDFHexString.fromText(fields.text));
  note.set(PDFName.of('NM'), uniqueName());
  note.set(PDFName.of('Subj'), PDFHexString.fromText('Highlight'));
  if (fields.author !== '') note.set(PDFName.of('T'), PDFHexString.fromText(fields.author));
  note.set(PDFName.of('M'), stamp);
  note.set(PDFName.of('CreationDate'), stamp);
  if (fields.quote !== '') note.set(PDFName.of(QUOTE_KEY), PDFHexString.fromText(fields.quote));
  const appearance = highlightAppearance(context, rect, quads, HIGHLIGHT_COLOR);
  note.set(PDFName.of('AP'), appearanceDictionary(context, appearance));
  const noteRef = context.register(note);

  const popupRef = popupFor(context, page, rect, noteRef);
  note.set(PDFName.of('Popup'), popupRef);
  page.node.addAnnot(noteRef);
  page.node.addAnnot(popupRef);
  return noteRef;
}

export async function addTextComment(
  bytes: Uint8Array,
  options: AddTextCommentOptions,
  now: Date = new Date()
): Promise<OpResult<CommentChangeDetail>> {
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  assertNotePage(options.page, pagesIn);
  const text = assertNoteText(options.text);
  const page = document.getPage(options.page - 1);
  assertQuads(options.quads, page, options.page);

  const notesBefore = noteEntries(document).length;
  const fields = { text, quote: options.quote.trim(), author: options.author.trim(), now };
  const id = noteIdOf(writeHighlight(document, page, options.quads, fields));
  const detail = { id, page: options.page, notesBefore, notesAfter: notesBefore + 1 };
  const result = await finish(document, pagesIn, pagesIn, detail, 'document with the new comment');

  await proveSaved(
    result.bytes,
    notesBefore + 1,
    (notes) =>
      notes.some(
        (note) =>
          note.id === id &&
          note.kind === 'text-markup' &&
          note.text === text &&
          note.boxes.length === options.quads.length &&
          (note.quote ?? '') === fields.quote
      ),
    'The new comment'
  );
  return result;
}
