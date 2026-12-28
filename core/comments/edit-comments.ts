/**
 * Changing and deleting comments, by id.
 *
 * An edit replaces /Contents and bumps /M, and drops any /RC (rich text): Acrobat
 * shows /RC in preference to /Contents, so leaving an old one behind would
 * show the attorney's previous wording in Acrobat after he changed it here.
 * A text box is refused: its words are drawn from the note, so changing the
 * note alone would leave other readers showing the old words.
 *
 * A delete takes the comment's /Popup with it, and everything that answers it
 * through /IRT – replies, replies to those, and the members of its group – with
 * theirs: a reply to nothing is clutter Acrobat shows as an orphan. Both prove
 * the saved count before reporting success.
 */

import { PDFDict, PDFHexString, PDFName, PDFRef, PDFString } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import type {
  CommentChangeDetail,
  OpResult,
  RemoveCommentOptions,
  UpdateCommentOptions,
} from '@shared/types';
import { finish, loadPdf } from '../ops/pdf-io';
import { assertNoteText, proveSaved } from './note-checks';
import { findNote, noteEntries } from './note-entries';
import type { NoteEntry } from './note-entries';

export async function updateComment(
  bytes: Uint8Array,
  options: UpdateCommentOptions,
  now: Date = new Date()
): Promise<OpResult<CommentChangeDetail>> {
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  const text = assertNoteText(options.text);
  const entry = findNote(document, options.id);
  if (entry.subtype === 'FreeText') {
    throw new RangeError(
      'This comment is a text box drawn on the page, so its words cannot be changed here. ' +
        'Nothing was changed.'
    );
  }
  const count = noteEntries(document).length;

  entry.dict.set(PDFName.of('Contents'), PDFHexString.fromText(text));
  entry.dict.set(PDFName.of('M'), PDFString.fromDate(now));
  entry.dict.delete(PDFName.of('RC'));

  const detail = { id: entry.id, page: entry.page, notesBefore: count, notesAfter: count };
  const result = await finish(
    document,
    pagesIn,
    pagesIn,
    detail,
    'document with the edited comment'
  );
  await proveSaved(
    result.bytes,
    count,
    (notes) => notes.some((note) => note.id === entry.id && note.text === text),
    'The edited comment'
  );
  return result;
}

function popupOf(dict: PDFDict): PDFRef | null {
  const popup = dict.get(PDFName.of('Popup'));
  return popup instanceof PDFRef ? popup : null;
}

interface Doomed {
  refs: Set<PDFRef>;
  /** Listed comments going (the target plus its replies) – popups and group members are not. */
  notes: number;
}

/** Every annotation stored by reference, on every page. */
function referencedAnnotations(document: PDFDocument): Array<{ ref: PDFRef; dict: PDFDict }> {
  return document.getPages().flatMap((page) => {
    const annots = page.node.Annots();
    if (annots === undefined) return [];
    return annots.asArray().flatMap((raw) => {
      const dict = raw instanceof PDFRef ? document.context.lookup(raw) : undefined;
      return raw instanceof PDFRef && dict instanceof PDFDict ? [{ ref: raw, dict }] : [];
    });
  });
}

/** The comment itself, everything that answers it at any depth, and all their popups. */
function refsToRemove(document: PDFDocument, target: NoteEntry): Doomed {
  const listed = new Set(noteEntries(document).map((entry) => entry.ref));
  const doomed: Doomed = { refs: new Set<PDFRef>(), notes: 1 };
  const take = (ref: PDFRef | null, dict: PDFDict): void => {
    if (ref !== null) doomed.refs.add(ref);
    const popup = popupOf(dict);
    if (popup !== null) doomed.refs.add(popup);
  };
  take(target.ref, target.dict);
  if (target.ref === null) return doomed;
  const annotations = referencedAnnotations(document);
  const parents = [target.ref];
  for (let parent = parents.pop(); parent !== undefined; parent = parents.pop()) {
    for (const { ref, dict } of annotations) {
      if (doomed.refs.has(ref) || dict.get(PDFName.of('IRT')) !== parent) continue;
      take(ref, dict);
      if (listed.has(ref)) doomed.notes += 1;
      parents.push(ref);
    }
  }
  return doomed;
}

/** Takes the doomed annotations (and an inline target) off every page. */
function strip(document: PDFDocument, doomed: Set<PDFRef>, target: NoteEntry): void {
  for (const page of document.getPages()) {
    const annots = page.node.Annots();
    if (annots === undefined) continue;
    for (let index = annots.size() - 1; index >= 0; index -= 1) {
      const raw = annots.get(index);
      const inlineTarget =
        target.ref === null && annots.lookupMaybe(index, PDFDict) === target.dict;
      if ((raw instanceof PDFRef && doomed.has(raw)) || inlineTarget) annots.remove(index);
    }
    if (annots.size() === 0) page.node.delete(PDFName.of('Annots'));
  }
  for (const ref of doomed) document.context.delete(ref);
}

export async function removeComment(
  bytes: Uint8Array,
  options: RemoveCommentOptions
): Promise<OpResult<CommentChangeDetail>> {
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  const target = findNote(document, options.id);
  const notesBefore = noteEntries(document).length;

  const doomed = refsToRemove(document, target);
  strip(document, doomed.refs, target);
  // Counted independently of the removal: what SHOULD be left, proven below
  // against what the saved file actually holds.
  const notesAfter = notesBefore - doomed.notes;

  const detail = { id: target.id, page: target.page, notesBefore, notesAfter };
  const result = await finish(document, pagesIn, pagesIn, detail, 'document without the comment');
  await proveSaved(
    result.bytes,
    notesAfter,
    (notes) => target.ref === null || notes.every((note) => note.id !== target.id),
    'Deleting the comment'
  );
  return result;
}
