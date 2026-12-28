/**
 * Where the save dialog first offers to put a comments summary: beside the PDF,
 * named after it ("Ashford Lease – Comments.docx"), so the client's copy is
 * found next to the document it summarizes. An unsaved document has no folder;
 * the dialog then opens wherever it last was.
 */

import { dirname, join } from 'node:path';
import type { CommentSummaryFormat } from '@shared/types';

export function summaryFileName(
  session: { filePath: string | null; fileName: string },
  format: CommentSummaryFormat
): string {
  const base = session.fileName.replace(/\.pdf$/i, '').trim() || 'Document';
  const name = `${base} – Comments.${format}`;
  return session.filePath === null ? name : join(dirname(session.filePath), name);
}
