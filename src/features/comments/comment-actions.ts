/**
 * What the comment controls do, written over injected dependencies so the
 * receipts and the call shapes are unit tested rather than eyeballed.
 *
 * Every change goes through `runDocumentOp` — the completion path every stamp
 * shares — so the new bytes are re-read into the session (the page re-renders
 * and the list re-reads itself), the dirty flag is set, Undo covers it, and the
 * footer carries a plain-English receipt or the reason it did not land.
 */

import { keyLabel } from '@shared/platform';
import { countOf } from '@shared/plural';
import type { CommentsBridge } from '@shared/bridge';
import type { CommentNote, PdfPoint, PdfRect } from '@shared/types';
import { runDocumentOp } from '../stamps/use-stamp-runner';
import type { OpOutcome } from '../stamps/use-stamp-runner';

export interface CommentDeps {
  bridge: Pick<CommentsBridge, 'add' | 'update' | 'remove'>;
  runOp(docId: string, label: string, work: () => Promise<string>): Promise<OpOutcome>;
}

export function liveCommentDeps(): CommentDeps {
  return { bridge: window.librarius.comments, runOp: runDocumentOp };
}

export function addedReceipt(page: number): string {
  return `Comment added on page ${page}. Save the document to keep it.`;
}

export function editedReceipt(page: number): string {
  return `Comment on page ${page} updated. Save the document to keep it.`;
}

/** Replies made in Acrobat go with the note they answer; the receipt says so. */
export function deletedReceipt(page: number, replies: number): string {
  const what = replies === 0 ? 'Comment' : `Comment and ${countOf(replies, 'reply', 'replies')}`;
  return `${what} on page ${page} deleted. Undo (${keyLabel('Ctrl+Z')}) brings it back.`;
}

export interface NewComment {
  page: number;
  at: PdfPoint;
  text: string;
  author: string;
}

export async function addCommentAt(
  docId: string,
  comment: NewComment,
  deps: CommentDeps = liveCommentDeps()
): Promise<OpOutcome> {
  return deps.runOp(docId, 'Adding the comment', async () => {
    const result = await deps.bridge.add(docId, comment);
    return addedReceipt(result.detail.page);
  });
}

export interface NewWordsComment {
  page: number;
  quads: PdfRect[];
  quote: string;
  text: string;
  author: string;
}

export async function addWordsCommentAt(
  docId: string,
  comment: NewWordsComment,
  deps: CommentDeps = liveCommentDeps()
): Promise<OpOutcome> {
  return deps.runOp(docId, 'Adding the comment', async () => {
    const result = await deps.bridge.add(docId, comment);
    return addedReceipt(result.detail.page);
  });
}

export async function editComment(
  docId: string,
  note: Pick<CommentNote, 'id'>,
  text: string,
  deps: CommentDeps = liveCommentDeps()
): Promise<OpOutcome> {
  return deps.runOp(docId, 'Saving the comment', async () => {
    const result = await deps.bridge.update(docId, { id: note.id, text });
    return editedReceipt(result.detail.page);
  });
}

export async function deleteComment(
  docId: string,
  note: Pick<CommentNote, 'id'>,
  deps: CommentDeps = liveCommentDeps()
): Promise<OpOutcome> {
  return deps.runOp(docId, 'Deleting the comment', async () => {
    const { detail } = await deps.bridge.remove(docId, { id: note.id });
    const replies = Math.max(0, detail.notesBefore - detail.notesAfter - 1);
    return deletedReceipt(detail.page, replies);
  });
}
