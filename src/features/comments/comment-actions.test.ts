import { describe, expect, it } from 'vitest';
import type {
  AddCommentOptions,
  CommentChangeDetail,
  OpResult,
  RemoveCommentOptions,
  UpdateCommentOptions,
} from '@shared/types';
import {
  addCommentAt,
  addedReceipt,
  deleteComment,
  deletedReceipt,
  editComment,
  editedReceipt,
} from './comment-actions';
import type { CommentDeps } from './comment-actions';

function result(detail: Partial<CommentChangeDetail>): OpResult<CommentChangeDetail> {
  return {
    bytes: new Uint8Array([1]),
    pagesIn: 3,
    pagesOut: 3,
    detail: { id: '12-0', page: 2, notesBefore: 1, notesAfter: 1, ...detail },
  };
}

function recorder(detail: Partial<CommentChangeDetail> = {}) {
  const sent: Array<[string, string, unknown]> = [];
  const ops: Array<{ docId: string; label: string; receipt: string }> = [];
  const deps: CommentDeps = {
    bridge: {
      add: (docId: string, options: AddCommentOptions) => {
        sent.push(['add', docId, options]);
        return Promise.resolve(result({ page: options.page, ...detail }));
      },
      update: (docId: string, options: UpdateCommentOptions) => {
        sent.push(['update', docId, options]);
        return Promise.resolve(result(detail));
      },
      remove: (docId: string, options: RemoveCommentOptions) => {
        sent.push(['remove', docId, options]);
        return Promise.resolve(result(detail));
      },
    },
    // Stands in for runDocumentOp: runs the work, keeps the receipt.
    runOp: async (docId, label, work) => {
      const receipt = await work();
      ops.push({ docId, label, receipt });
      return { ok: true, receipt };
    },
  };
  return { deps, sent, ops };
}

describe('comment receipts', () => {
  it('say what happened and what to do next, in plain English', () => {
    expect(addedReceipt(3)).toBe('Comment added on page 3. Save the document to keep it.');
    expect(editedReceipt(3)).toBe('Comment on page 3 updated. Save the document to keep it.');
    expect(deletedReceipt(3, 0)).toBe('Comment on page 3 deleted. Undo (Ctrl+Z) brings it back.');
    expect(deletedReceipt(3, 1)).toMatch(/^Comment and 1 reply on page 3 deleted/);
    expect(deletedReceipt(3, 2)).toMatch(/^Comment and 2 replies on page 3 deleted/);
  });

  it('use no em dashes', () => {
    for (const text of [addedReceipt(1), editedReceipt(1), deletedReceipt(1, 2)]) {
      expect(text).not.toContain('—');
    }
  });
});

describe('comment actions', () => {
  it('adds through the completion path with the page, point, text and author', async () => {
    const { deps, sent, ops } = recorder();
    const comment = { page: 2, at: { x: 50, y: 60 }, text: 'Hearsay?', author: 'Attorney' };
    const outcome = await addCommentAt('doc-1', comment, deps);

    expect(outcome.ok).toBe(true);
    expect(sent).toEqual([['add', 'doc-1', comment]]);
    expect(ops).toEqual([
      { docId: 'doc-1', label: 'Adding the comment', receipt: addedReceipt(2) },
    ]);
  });

  it('edits by id', async () => {
    const { deps, sent, ops } = recorder();
    await editComment('doc-1', { id: '12-0' }, 'New wording', deps);

    expect(sent).toEqual([['update', 'doc-1', { id: '12-0', text: 'New wording' }]]);
    expect(ops[0]?.receipt).toBe(editedReceipt(2));
  });

  it('deletes by id and counts replies that went with it off the saved counts', async () => {
    const { deps, sent, ops } = recorder({ notesBefore: 4, notesAfter: 1 });
    await deleteComment('doc-1', { id: '12-0' }, deps);

    expect(sent).toEqual([['remove', 'doc-1', { id: '12-0' }]]);
    expect(ops[0]?.receipt).toBe(deletedReceipt(2, 2));
  });

  it('hands a failure back as the outcome rather than throwing', async () => {
    const { deps } = recorder();
    deps.runOp = async (_docId, _label, work) => {
      try {
        return { ok: true, receipt: await work() };
      } catch (error) {
        return { ok: false, message: (error as Error).message, takenBack: false };
      }
    };
    deps.bridge.remove = () => Promise.reject(new Error('That comment is no longer here.'));
    expect(await deleteComment('doc-1', { id: '1-0' }, deps)).toEqual({
      ok: false,
      message: 'That comment is no longer here.',
      takenBack: false,
    });
  });
});
