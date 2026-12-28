/**
 * Redaction never edits a document in place — it builds a new one. The main
 * process adopts that document into the store and returns its id in the
 * receipt (`RedactVerifyResult.docId`), so opening the tab is a plain read by
 * id: nothing here has to agree with the main process about a phase string.
 */

import type { RedactionBox } from '@shared/types';
import { startTabViewAt } from '@renderer/components/viewer/tab-view-state';
import { openNewDocuments } from '../organize/new-documents';
import { firstRedactionIn, offsetShowing } from './first-redaction';

/**
 * Open the redacted document in its own tab, make it the active one, and start
 * it at the first black box: the report beside it says what was destroyed, and
 * page 1 may show none of it. It opens at the zoom the original was at.
 */
export async function openRedactedDocument(
  docId: string,
  bytes: Uint8Array,
  boxes: readonly RedactionBox[],
  sourceId: string
): Promise<void> {
  const first = firstRedactionIn(boxes);
  if (first !== null) {
    startTabViewAt(docId, { page: first.page, offset: await offsetShowing(bytes, first) });
  }
  await openNewDocuments([docId], sourceId);
}

/**
 * Throw away a redacted document the renderer refused to accept. It was adopted
 * into the store before the last verification gate ran, so a failure has to
 * take it back out rather than leave an unverified document reachable.
 */
export async function discardRedactedDocument(docId: string): Promise<void> {
  await window.librarius.file.close(docId).catch(() => undefined);
}
