/**
 * Adding a sticky note: a /Text annotation with its text (/Contents), author
 * (/T), dates (/M, /CreationDate), an icon (/AP and /Name) and the /Popup
 * window Acrobat opens it in — the two annotations go onto the page together.
 *
 * The flags are NoZoom + NoRotate (the icon stays the same size and upright,
 * like every reader's note) WITHOUT Print: an attorney's notes to himself must
 * not come out on the copy that gets filed or served.
 */

import { shownFrame } from '@core/page-frame';
import { randomUUID } from 'node:crypto';
import { PDFHexString, PDFName, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFPage, PDFRef } from 'pdf-lib';
import type { AddNoteOptions, CommentChangeDetail, OpResult } from '@shared/types';
import { finish, loadPdf } from '../ops/pdf-io';
import {
  NOTE_COLOR,
  NOTE_ICON_NAME,
  appearanceDictionary,
  iconRect,
  popupRect,
  registerNoteAppearance,
} from './note-appearance';
import { assertNotePage, assertNoteText, assertPointOnPage, proveSaved } from './note-checks';
import { noteEntries, noteIdOf } from './note-entries';

/** NoZoom (8) + NoRotate (16); Print (4) deliberately left off. */
export const NOTE_FLAGS = 24;

/** /NM: the name readers use to tell one comment from another across saves. */
export function uniqueName(): PDFHexString {
  return PDFHexString.fromText(randomUUID());
}

interface NoteFields {
  text: string;
  author: string;
  now: Date;
}

function writeNote(
  document: PDFDocument,
  page: PDFPage,
  at: AddNoteOptions['at'],
  fields: NoteFields
): PDFRef {
  const { context } = document;
  const box = shownFrame(page).crop;
  const rect = iconRect(box, at);
  const stamp = PDFString.fromDate(fields.now);
  const note = context.obj({
    Type: 'Annot',
    Subtype: 'Text',
    Rect: rect,
    F: NOTE_FLAGS,
    Name: NOTE_ICON_NAME,
    C: [...NOTE_COLOR],
    Open: false,
    P: page.ref,
  });
  note.set(PDFName.of('Contents'), PDFHexString.fromText(fields.text));
  note.set(PDFName.of('NM'), uniqueName());
  note.set(PDFName.of('Subj'), PDFHexString.fromText('Comment'));
  if (fields.author !== '') note.set(PDFName.of('T'), PDFHexString.fromText(fields.author));
  note.set(PDFName.of('M'), stamp);
  note.set(PDFName.of('CreationDate'), stamp);
  note.set(PDFName.of('AP'), appearanceDictionary(context, registerNoteAppearance(context)));
  const noteRef = context.register(note);

  const popup = context.obj({
    Type: 'Annot',
    Subtype: 'Popup',
    Rect: popupRect(box, rect),
    F: NOTE_FLAGS,
    Open: false,
    Parent: noteRef,
    P: page.ref,
  });
  const popupRef = context.register(popup);
  note.set(PDFName.of('Popup'), popupRef);

  page.node.addAnnot(noteRef);
  page.node.addAnnot(popupRef);
  return noteRef;
}

export async function addComment(
  bytes: Uint8Array,
  options: AddNoteOptions,
  now: Date = new Date()
): Promise<OpResult<CommentChangeDetail>> {
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  assertNotePage(options.page, pagesIn);
  const text = assertNoteText(options.text);
  const page = document.getPage(options.page - 1);
  assertPointOnPage(options.at, shownFrame(page).crop, options.page);

  const notesBefore = noteEntries(document).length;
  const author = options.author.trim();
  const id = noteIdOf(writeNote(document, page, options.at, { text, author, now }));
  const detail = { id, page: options.page, notesBefore, notesAfter: notesBefore + 1 };
  const result = await finish(document, pagesIn, pagesIn, detail, 'document with the new comment');

  await proveSaved(
    result.bytes,
    notesBefore + 1,
    (notes) =>
      notes.some((note) => note.id === id && note.page === options.page && note.text === text),
    'The new comment'
  );
  return result;
}
