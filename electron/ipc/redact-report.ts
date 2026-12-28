// #seam:ipc-contract
/**
 * Saving the redaction report. The attorney picks where (next to the redacted
 * file by default); the PDF is built and, unless it may name the terms, proved
 * free of them before a byte is written (core/redact/report-pdf.ts).
 */

import { dirname, join } from 'node:path';
import { app, dialog } from 'electron';
import type { SaveDialogOptions } from 'electron';
import type { RedactReportRequest, SaveResult } from '@shared/types';
import { buildRedactionReport } from '@core/redact';
import { maskTermTokens } from '@shared/mask-terms';
import { writeFileAtomic } from '../services/atomic-write';
import { confirmedSaveTarget } from '../services/native-dialogs';
import { pathGrants } from '../services/path-grants';
import { safeSuggestedName } from '../services/safe-file-names';
import type { IpcContext } from './context';

function suggestedPath(request: RedactReportRequest, context: IpcContext): string {
  const session = context.store.session(request.docId);
  const terms = request.receipt.terms.map((term) => term.text);
  const base = maskTermTokens(session.fileName.replace(/\.pdf$/i, ''), terms);
  const folder = session.filePath === null ? app.getPath('documents') : dirname(session.filePath);
  return join(folder, safeSuggestedName(`${base} – Redaction report.pdf`, 'pdf'));
}

export async function handleSaveReport(
  context: IpcContext,
  request: RedactReportRequest
): Promise<SaveResult | null> {
  const session = context.store.session(request.docId);
  const bytes = await buildRedactionReport({
    sourceFileName: request.sourceFileName,
    redactedFile: session.filePath ?? session.fileName,
    redactedSaved: session.filePath !== null,
    receipt: request.receipt,
    includeTerms: request.includeTerms,
    createdAt: new Date(),
  });
  const options: SaveDialogOptions = {
    title: 'Save the redaction report',
    defaultPath: suggestedPath(request, context),
    filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
  };
  const window = context.getWindow();
  const chosen = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options);
  if (chosen.canceled || chosen.filePath === undefined) return null;
  const filePath = confirmedSaveTarget(chosen.filePath, ['pdf']);
  const byteLength = await writeFileAtomic(filePath, bytes);
  pathGrants.noteWritten(filePath);
  return { filePath, byteLength, savedAt: new Date().toISOString() };
}
