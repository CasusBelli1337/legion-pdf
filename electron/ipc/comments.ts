// #seam:ipc-contract
/**
 * LANE D (markup) — the `comments:*` channels, wired to core/comments over the
 * doc store's bytes. List and the summary export are read-only. Add, update
 * and remove swap the store's copy on success exactly as a stamp does: the
 * document turns dirty, the old bytes go on the undo stack, and the renderer
 * re-reads to re-render.
 *
 * `comments:add` carries both kinds of new comment: a sticky note placed at a
 * point, and a note on selected words (it has `quads`).
 */

import { IPC } from '@shared/ipc';
import type {
  AddCommentOptions,
  CommentChangeDetail,
  CommentNote,
  CommentSummaryOptions,
  CommentSummaryResult,
  OpResult,
  RemoveCommentOptions,
  UpdateCommentOptions,
} from '@shared/types';
import {
  addComment,
  addTextComment,
  buildCommentSummary,
  listComments,
  removeComment,
  updateComment,
} from '@core/comments';
import { writeFileAtomic } from '../services/atomic-write';
import { chooseSaveFile } from '../services/native-dialogs';
import { ADDS_ONLY } from '../services/page-ledger';
import { pathGrants } from '../services/path-grants';
import type { IpcContext } from './context';
import { handle } from './guard';
import { summaryFileName } from './comment-summary-name';

/** The tag a comment change carries in the history, so undo can say what it stepped over. */
export const COMMENT_TAG = 'comment';

type Change = OpResult<CommentChangeDetail>;

function add(bytes: Uint8Array, options: AddCommentOptions): Promise<Change> {
  return 'quads' in options ? addTextComment(bytes, options) : addComment(bytes, options);
}

/** Built and proven first, so a summary that cannot be made never asks where to go. */
async function exportSummary(
  { store, getWindow }: IpcContext,
  docId: string,
  options: CommentSummaryOptions
): Promise<CommentSummaryResult> {
  const session = store.session(docId);
  const built = await buildCommentSummary(store.bytes(docId), options, session.fileName);
  const path = await chooseSaveFile(getWindow(), {
    title: 'Save the comments summary',
    defaultPath: summaryFileName(session, options.format),
    typeName: options.format === 'docx' ? 'Word document' : 'PDF document',
    extension: options.format,
  });
  const result = { format: options.format, rows: built.rows, unprintable: built.unprintable };
  if (path === null) return { ...result, path: null, bytes: 0 };
  const bytes = await writeFileAtomic(path, built.bytes);
  pathGrants.noteWritten(path);
  return { ...result, path, bytes };
}

export function registerCommentHandlers(context: IpcContext): void {
  const { store } = context;
  const keep = async (docId: string, result: Change): Promise<Change> => {
    await store.setBytes(docId, result.bytes, COMMENT_TAG, undefined, undefined, ADDS_ONLY);
    return result;
  };

  handle(IPC.comments.list, (_event, docId: string): Promise<CommentNote[]> =>
    listComments(store.bytes(docId))
  );

  handle(
    IPC.comments.add,
    async (_event, docId: string, options: AddCommentOptions): Promise<Change> =>
      keep(docId, await add(store.bytes(docId), options))
  );

  handle(
    IPC.comments.update,
    async (_event, docId: string, options: UpdateCommentOptions): Promise<Change> =>
      keep(docId, await updateComment(store.bytes(docId), options))
  );

  handle(
    IPC.comments.remove,
    async (_event, docId: string, options: RemoveCommentOptions): Promise<Change> =>
      keep(docId, await removeComment(store.bytes(docId), options))
  );

  handle(
    IPC.comments.exportSummary,
    (_event, docId: string, options: CommentSummaryOptions): Promise<CommentSummaryResult> =>
      exportSummary(context, docId, options)
  );
}
