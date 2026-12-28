/**
 * The renderer's copy of the active document's comments, plus what is open on
 * the page: the note being read, the new note being typed (the draft), the
 * comment the panel just pointed at (flashed on the page), and the panel's
 * filter.
 *
 * The list is re-read whenever the session's bytes change — after an add, an
 * edit, a delete, an undo, a redo, or any other op — keyed on the bytes array
 * itself, so the panel and the page icons always show the file as it is now
 * and never a stale answer from bytes that have since been replaced.
 */

import { create } from 'zustand';
import type { CommentNote, PdfPoint, PdfRect } from '@shared/types';
import { describeFailure } from '@renderer/lib/describe-error';

export interface CommentDraft {
  docId: string;
  page: number;
  /** The note icon's corner, or the first selected line's top-left. */
  at: PdfPoint;
  /** Set when the note is on selected words: one box per line, and the words. */
  words?: { quads: PdfRect[]; quote: string };
}

/** A comment to draw attention to; `seq` makes a second click on the same row flash again. */
export interface CommentFlash {
  id: string;
  seq: number;
}

export interface CommentsState {
  /** The document `notes` belong to. */
  docId: string | null;
  /** The bytes `notes` were read from; null until the first answer lands. */
  source: Uint8Array | null;
  notes: CommentNote[];
  error: string | null;
  /** The bytes the most recent list request was for — the latest one wins. */
  requested: Uint8Array | null;
  openId: string | null;
  draft: CommentDraft | null;
  draftText: string;
  flash: CommentFlash | null;
  /** The panel's filter text, kept while the attorney moves around the document. */
  filter: string;
}

const EMPTY: CommentsState = {
  docId: null,
  source: null,
  notes: [],
  error: null,
  requested: null,
  openId: null,
  draft: null,
  draftText: '',
  flash: null,
  filter: '',
};

export const useCommentsStore = create<CommentsState>(() => EMPTY);

export type ListComments = (docId: string) => Promise<CommentNote[]>;

const liveList: ListComments = (docId) => window.librarius.comments.list(docId);

/** A different document: nothing from the last one may show on this one. */
function switchTo(docId: string): void {
  if (useCommentsStore.getState().docId === docId) return;
  useCommentsStore.setState({ ...EMPTY, docId });
}

/**
 * Brings the list up to date with `bytes`. Safe to call on every render path:
 * a second call for the same bytes is a no-op, and an answer for bytes that
 * have since been replaced is dropped.
 */
export async function syncComments(
  docId: string,
  bytes: Uint8Array,
  list: ListComments = liveList
): Promise<void> {
  switchTo(docId);
  if (useCommentsStore.getState().requested === bytes) return;
  useCommentsStore.setState({ requested: bytes });
  try {
    const notes = await list(docId);
    if (useCommentsStore.getState().requested !== bytes) return;
    useCommentsStore.setState((state) => ({
      source: bytes,
      notes,
      error: null,
      openId: notes.some((note) => note.id === state.openId) ? state.openId : null,
    }));
  } catch (error) {
    if (useCommentsStore.getState().requested !== bytes) return;
    useCommentsStore.setState({
      source: bytes,
      error: describeFailure('The comments could not be read:', error),
    });
  }
}

/** Forgets everything — no document is open. */
export function resetComments(): void {
  useCommentsStore.setState(EMPTY);
}

export function openNote(id: string | null): void {
  useCommentsStore.setState({ openId: id });
}

/** Starts (or moves) the new note. Text already typed comes along. */
export function startDraft(draft: CommentDraft): void {
  useCommentsStore.setState({ draft, openId: null });
}

/** Opens the note and flashes it on its page (the page itself is the caller's job). */
export function showNote(id: string): void {
  useCommentsStore.setState((state) => ({
    openId: id,
    draft: null,
    flash: { id, seq: (state.flash?.seq ?? 0) + 1 },
  }));
}

export function endFlash(seq: number): void {
  useCommentsStore.setState((state) => (state.flash?.seq === seq ? { flash: null } : {}));
}

export function setCommentFilter(filter: string): void {
  useCommentsStore.setState({ filter });
}

export function setDraftText(text: string): void {
  useCommentsStore.setState({ draftText: text });
}

export function cancelDraft(): void {
  useCommentsStore.setState({ draft: null, draftText: '' });
}

/** One shared empty list, so a selector that finds nothing returns the same value every time. */
const NO_NOTES: CommentNote[] = [];

/** The notes for `docId`, or none while they belong to another document. */
export function notesFor(state: CommentsState, docId: string | null): CommentNote[] {
  return docId !== null && state.docId === docId ? state.notes : NO_NOTES;
}
