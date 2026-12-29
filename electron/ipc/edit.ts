// #seam:ipc-contract
/**
 * LANE N (text editing) — the `edit:*` channels, wired to core/edit over the
 * doc store's bytes. Inspect is read-only. Replace swaps the store's copy on
 * success, which marks the document dirty and puts the old bytes on the undo
 * stack — an edited paragraph is undone the way every other change is.
 */

import { IPC } from '@shared/ipc';
import type { PDFDocument } from 'pdf-lib';
import type {
  OpResult,
  PageTextBlocks,
  ReplaceTextDetail,
  ReplaceTextOptions,
  SetWordCopiesDetail,
  SetWordCopiesRequest,
  TextEditBlock,
  TextEditProbe,
} from '@shared/types';
import { inspectTextAt, listTextBlocks, replaceText, setWordCopies } from '@core/edit';
import { loadPdf } from '@core/ops';
import type { IpcContext } from './context';
import { handle } from './guard';

/** The tag an edit carries in the history, for a receipt that names the step. */
export const TEXT_EDIT_TAG = 'text-edit';

/** The tag a bookmark or tooltip fixed on its own step carries (a joined one keeps the edit's). */
export const COPIES_TAG = 'word-copies';

/**
 * The Edit tool asks about every page on screen, and then about the paragraph
 * that was clicked; parsing an 89-page memo afresh for each question is what
 * would make the outlines lag behind the scroll. Reading never changes the
 * document, so one parse serves every question about the same bytes, and the
 * entry dies with the bytes it was read from when an edit replaces them.
 */
const parsed = new WeakMap<Uint8Array, Promise<PDFDocument>>();

function documentFor(bytes: Uint8Array): Promise<PDFDocument> {
  const known = parsed.get(bytes);
  if (known !== undefined) return known;
  const loading = loadPdf(bytes);
  parsed.set(bytes, loading);
  loading.catch(() => parsed.delete(bytes));
  return loading;
}

export function registerEditHandlers({ store }: IpcContext): void {
  handle(
    IPC.edit.inspect,
    async (_event, docId: string, probe: TextEditProbe): Promise<TextEditBlock | null> => {
      return inspectTextAt(await documentFor(store.bytes(docId)), probe);
    }
  );

  handle(IPC.edit.blocks, async (_event, docId: string, page: number): Promise<PageTextBlocks> => {
    return listTextBlocks(await documentFor(store.bytes(docId)), page);
  });

  handle(
    IPC.edit.replaceText,
    async (
      _event,
      docId: string,
      options: ReplaceTextOptions
    ): Promise<OpResult<ReplaceTextDetail>> => {
      const result = await replaceText(store.bytes(docId), options);
      if (options.dryRun !== true) {
        const touched = [options.page];
        await store.setBytes(docId, result.bytes, TEXT_EDIT_TAG, undefined, undefined, touched);
      }
      return result;
    }
  );

  handle(
    IPC.edit.setCopies,
    async (
      _event,
      docId: string,
      request: SetWordCopiesRequest
    ): Promise<OpResult<SetWordCopiesDetail>> => {
      const result = await setWordCopies(store.bytes(docId), request);
      // Read before the swap: the same check the store makes when it decides to join.
      const joined =
        request.joinMark !== undefined && store.undoState(docId).undoMark === request.joinMark;
      await store.setBytes(docId, result.bytes, COPIES_TAG, request.joinMark);
      return { ...result, detail: { changed: result.detail?.changed ?? 0, joined } };
    }
  );
}
