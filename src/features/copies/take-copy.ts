/**
 * The strip's buttons: change one copy the way it was offered, through the
 * runner every document change uses (the page re-reads, the footer gets the
 * receipt), joined to the edit or cover that left it while that is still the
 * latest change – so one Undo takes back both.
 */

import type { WordCopy } from '@shared/types';
import { useLayoutStore } from '@renderer/app/shell/layout-store';
import { useAppStore } from '@renderer/app/store';
import { runDocumentOp } from '@renderer/features/stamps/use-stamp-runner';
import { useCopiesStore, type CopiesRecord } from './copies-store';
import { takenReceipt } from './copies-text';

export async function takeCopy(record: CopiesRecord, copy: WordCopy): Promise<void> {
  const { kind, id, text, proposed } = copy;
  const outcome = await runDocumentOp(record.docId, 'Changing the bookmark', async () => {
    const result = await window.librarius.edit.setCopies(record.docId, {
      changes: [{ kind, id, text, proposed }],
      ...(record.mark === undefined ? {} : { joinMark: record.mark }),
    });
    return takenReceipt(copy, result.detail?.joined === true);
  });
  if (outcome.ok) useCopiesStore.getState().settle(record.docId, copy);
}

export function leaveCopy(record: CopiesRecord, copy: WordCopy): void {
  useCopiesStore.getState().settle(record.docId, copy);
}

export function openBookmarks(): void {
  useLayoutStore.getState().openRailPanel('bookmarks');
}

/**
 * Called once an edit or a cover has landed: what it left, tied to the step it
 * made. A change that left nothing keeps an earlier offer up – those words are
 * still where they were; taking that offer is then a step of its own.
 */
export async function rememberCopies(
  docId: string,
  after: CopiesRecord['after'],
  items: readonly WordCopy[] | undefined
): Promise<void> {
  if (items === undefined || items.length === 0) return;
  const historySeq = useAppStore.getState().lastHistoryEvent?.seq ?? 0;
  const mark = (await window.librarius.file.undoState(docId)).undoMark;
  useCopiesStore.getState().remember({ docId, after, items: [...items], mark, historySeq });
}
