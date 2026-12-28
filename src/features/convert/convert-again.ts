/**
 * "Convert again" from the conversion notice: the same page, this time with
 * the files beside it that the attorney ticked. The names sent are exactly the
 * ones the first conversion reported; main loads a file only if it really sits
 * directly in the page's folder under that name.
 *
 * The first conversion's tab is closed when nothing was done to it, so the
 * attorney is not left with two tabs of the same name; one that was changed
 * stays open, and the footer says so.
 */

import { countOf } from '@shared/plural';
import { releaseSession } from '@renderer/app/document-actions';
import { rendererWorkOf } from '@renderer/app/exit-actions';
import { reportError } from '@renderer/app/report-error';
import { useAppStore } from '@renderer/app/store';
import { adoptOpened } from './adopt-opened';
import { useConversionStore } from './conversion-store';

const KEPT_OPEN = 'The first conversion is still open because it was changed.';

/** True when the tab holds nothing but the conversion itself. */
async function isUntouched(docId: string): Promise<boolean> {
  const work = rendererWorkOf(docId);
  if (work.edits || work.pendingMarks > 0) return false;
  const history = await window.librarius.file.undoState(docId);
  return !history.canUndo && !history.canRedo;
}

export async function convertAgainWithLocalFiles(docId: string): Promise<void> {
  const record = useConversionStore.getState().byDoc[docId];
  if (record === undefined || record.localFiles.offered.length === 0) return;
  const store = useAppStore.getState();
  const names = record.localFiles.offered;
  store.setError(null);
  store.setBusy(
    `Converting ${record.sourceName} to PDF with ${countOf(names.length, 'local file')}`
  );
  try {
    const opened = await window.librarius.file.open(record.sourcePath, {
      includeLocalFiles: names,
    });
    const untouched = await isUntouched(docId);
    adoptOpened(record.sourcePath, opened, untouched ? undefined : KEPT_OPEN);
    if (untouched) await releaseSession(docId);
  } catch (error) {
    reportError('Could not convert that page again:', error, docId);
  } finally {
    store.setBusy(null);
  }
}
