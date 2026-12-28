/**
 * Comments: the shapes the `comments:*` channels carry.
 *
 * A comment is a real PDF annotation, so a note made here is a note in Acrobat
 * too: a sticky note is a /Text annotation, a comment on selected words is a
 * /Highlight annotation carrying the note. Comments made in other readers are
 * listed as well (highlights, underlines, text boxes, shapes, replies).
 *
 * A comment's `id` is the annotation's object number and generation ("12-0"),
 * which survives every save and re-open of the same bytes; an op that rebuilds
 * the file (merge, reorder) may renumber it, which is why the UI re-lists after
 * every change rather than holding ids across one.
 */

import type { PdfPoint, PdfRect } from './types';

/**
 * How a comment sits on the page: a note icon, words marked up in place
 * (highlight, underline, strikeout, squiggly), or anything else a reader can
 * attach a note to (a text box, a shape, a stamp).
 */
export type CommentKind = 'note' | 'text-markup' | 'other';

export interface CommentNote {
  /** Stable id: "<object number>-<generation>", e.g. "12-0". */
  id: string;
  /** 1-based page the comment sits on. */
  page: number;
  /** Top-left corner of the comment (the note icon, or the marked words), in PDF user space. */
  at: PdfPoint;
  kind: CommentKind;
  /** The PDF annotation type, e.g. "Text", "Highlight", "FreeText". */
  subtype: string;
  /** Where it is on the page: one box per marked line, or the annotation's rect. */
  boxes: PdfRect[];
  /** The note. Falls back to the plain text of a rich-text (/RC) note. */
  text: string;
  /** The words the comment is about, when it was made on selected text here. */
  quote: string | null;
  /** Who wrote it (/T). Empty when the file does not say. */
  author: string;
  /** Last change (/M), ISO 8601; null when absent or unreadable. */
  modified: string | null;
  /** When it was made (/CreationDate), ISO 8601; null when absent. */
  created: string | null;
  /** The comment this one answers (/IRT), for replies made in Acrobat. */
  replyTo: string | null;
  /** False where changing the note would not change what readers show (a text box). */
  editable: boolean;
}

/** A sticky note placed by clicking a spot on the page. */
export interface AddNoteOptions {
  page: number;
  /** Where the note icon's top-left corner goes, in PDF user space. */
  at: PdfPoint;
  text: string;
  author: string;
}

/** A note tied to selected words: the words are highlighted and carry the note. */
export interface AddTextCommentOptions {
  page: number;
  /** One box per selected line, in PDF user space. */
  quads: PdfRect[];
  /** The selected words, kept for the panel and the summary. */
  quote: string;
  text: string;
  author: string;
}

/** One channel adds both; `quads` is what makes it a comment on words. */
export type AddCommentOptions = AddNoteOptions | AddTextCommentOptions;

export interface UpdateCommentOptions {
  id: string;
  text: string;
}

export interface RemoveCommentOptions {
  id: string;
}

/** The receipt every comment change returns, counted off the SAVED bytes. */
export interface CommentChangeDetail {
  id: string;
  page: number;
  notesBefore: number;
  notesAfter: number;
}

export type CommentSummaryFormat = 'docx' | 'pdf';

export interface CommentSummaryOptions {
  format: CommentSummaryFormat;
  /** The panel's filter text; '' for every comment. */
  filter: string;
  /** How many comments the panel is showing; the file must hold exactly these. */
  expectedRows: number;
}

/** What a summary export did. `path` is null when the attorney cancelled the dialog. */
export interface CommentSummaryResult {
  path: string | null;
  format: CommentSummaryFormat;
  /** Comment rows written, proven by reading the file back. */
  rows: number;
  bytes: number;
  /** Characters the PDF's built-in font could not print, written as "?". Always 0 for Word. */
  unprintable: number;
}
