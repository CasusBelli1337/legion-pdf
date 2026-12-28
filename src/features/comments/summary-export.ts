/**
 * Exporting the comments summary from the panel: the request, the busy line
 * while it is built, and the receipt the attorney reads afterwards – where the
 * file went and how many comments it holds, said plainly. Written over
 * injected dependencies so the receipts are unit tested.
 *
 * The document itself is not touched, so this does not go through the op
 * runner that swaps bytes and marks the document changed.
 */

import type { CommentSummaryFormat, CommentSummaryResult } from '@shared/types';
import { whenSettled } from '@renderer/app/document-work';
import { useAppStore } from '../../app/store';
import { describeError } from '@renderer/lib/describe-error';
import { commentCount } from './note-format';

export interface SummaryRequest {
  docId: string;
  format: CommentSummaryFormat;
  filter: string;
  /** What the panel shows; the file is refused unless it holds exactly these. */
  rows: number;
}

export type SummaryOutcome =
  | { kind: 'saved'; path: string; receipt: string }
  | { kind: 'cancelled' }
  | { kind: 'failed'; message: string };

export interface SummaryDeps {
  exportSummary(docId: string, request: SummaryRequest): Promise<CommentSummaryResult>;
  setBusy(message: string | null): void;
  setNotice(message: string, docId: string): void;
  setError(message: string, docId: string): void;
}

const FORMAT_NAME: Record<CommentSummaryFormat, string> = { docx: 'Word', pdf: 'PDF' };

export function summaryReceipt(result: CommentSummaryResult & { path: string }): string {
  const what = `${FORMAT_NAME[result.format]} summary of ${commentCount(result.rows)}`;
  const saved = `Saved the ${what} to ${result.path}.`;
  if (result.unprintable === 0) return saved;
  const characters = result.unprintable === 1 ? '1 character' : `${result.unprintable} characters`;
  return (
    `${saved} ${characters} the PDF's font cannot show (such as Chinese or Greek letters) ` +
    'were printed as "?"; the Word summary keeps them.'
  );
}

export async function exportCommentSummary(
  request: SummaryRequest,
  deps: SummaryDeps = liveSummaryDeps()
): Promise<SummaryOutcome> {
  deps.setBusy(`Making the ${FORMAT_NAME[request.format]} summary`);
  try {
    const result = await deps.exportSummary(request.docId, request);
    if (result.path === null) return { kind: 'cancelled' };
    const receipt = summaryReceipt({ ...result, path: result.path });
    deps.setNotice(receipt, request.docId);
    return { kind: 'saved', path: result.path, receipt };
  } catch (caught) {
    const message = describeError(caught);
    deps.setError(message, request.docId);
    return { kind: 'failed', message };
  } finally {
    deps.setBusy(null);
  }
}

export function liveSummaryDeps(): SummaryDeps {
  const app = () => useAppStore.getState();
  return {
    exportSummary: async (docId, request) => {
      await whenSettled(docId, 'making the summary');
      return window.librarius.comments.exportSummary(docId, {
        format: request.format,
        filter: request.filter,
        expectedRows: request.rows,
      });
    },
    setBusy: (message) => app().setBusy(message),
    setNotice: (message, docId) => app().setNotice(message, docId),
    setError: (message, docId) => app().setError(message, docId),
  };
}
