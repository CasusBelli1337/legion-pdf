/**
 * Every word the Export panel says, as pure functions so the copy is tested
 * rather than eyeballed. Plain English for an attorney: what was written, how
 * many, and where — never a path fragment or a format name on its own.
 */

import { EXPORT_FORMATS, exportFormatInfo } from '@shared/export-formats';
import { digits } from '@shared/plural';
import type { ExportFormat, ExportResult, ScanPictureMode } from '@shared/types';
import { describeError } from '@renderer/lib/describe-error';

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return count === 1 ? singular : pluralForm;
}

/** Windows and POSIX both, because the renderer has no path module. */
export function containingFolder(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut <= 0 ? path : path.slice(0, cut);
}

/** The folder a chosen place means: itself for page images, the file's own for the rest. */
export function folderOfOutput(format: ExportFormat, outputPath: string): string {
  return exportFormatInfo(format).output === 'folder' ? outputPath : containingFolder(outputPath);
}

/** Under "Choose where to save…" once this kind of export has been made before. */
export function lastFolderLine(folder: string): string {
  return `Opens in “${fileNameOf(folder) || folder}”, where the last one went.`;
}

export function fileNameOf(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut < 0 ? path : path.slice(cut + 1);
}

/** What the save dialog opens with: the document's name, the format's ending. */
export function suggestedName(fileName: string, format: ExportFormat): string {
  const stem = fileName.replace(/\.[^./\\]+$/, '');
  return `${stem || 'Export'}.${exportFormatInfo(format).extension}`;
}

/** The line that says where the export will go, once a place is chosen. */
export function destinationSummary(format: ExportFormat, outputPath: string): string {
  return exportFormatInfo(format).output === 'folder'
    ? `The pages go into ${outputPath}`
    : `Saves as ${outputPath}`;
}

/** "Wrote 65 PNG files to ..." / "Wrote Depo.tif (65 pages)". */
export function receiptText(result: ExportResult): string {
  const info = exportFormatInfo(result.format);
  const first = result.files[0] ?? '';
  if (info.output === 'folder') {
    const count = result.files.length;
    return `Wrote ${digits(count)} ${info.extension.toUpperCase()} ${plural(count, 'file')} to ${containingFolder(first)}`;
  }
  const pages = result.pagesExported;
  return `Wrote ${fileNameOf(first)} (${digits(pages)} ${plural(pages, 'page')})`;
}

/**
 * "Show in folder" names the first file written, and main shows it selected in
 * its folder. A file, not the folder: main only reveals what it saved itself.
 */
export function showInFolderTarget(result: ExportResult): string {
  return result.files[0] ?? '';
}

/**
 * Electron wraps a handler's rejection as "Error invoking remote method '...':
 * SomeError: <sentence>". The attorney reads the sentence and nothing else —
 * a leaked class name ("ExportCancelledError:") is plumbing, caught live on
 * 2026-09-15 when a stopped run showed it in the panel.
 */
export function plainExportError(error: unknown): string {
  const message = describeError(error);
  return notYetMessage(message) ?? message;
}

/**
 * A format that is declared but whose lane has not landed says so in the app's
 * own convention — "NotImplemented: export docx". The attorney gets a sentence
 * instead, with the format named the way the picker names it.
 */
function notYetMessage(message: string): string | null {
  const match = /^NotImplemented: export (\w+)$/.exec(message);
  if (match === null) return null;
  const format = match[1] as ExportFormat;
  const label = EXPORT_FORMATS.find((info) => info.format === format)?.label ?? format;
  return `${label} export is not ready yet. It arrives in a coming update – the other formats all work now.`;
}

/** The button always says exactly what it is about to do. */
export function exportButtonLabel(format: ExportFormat, pageCount: number): string {
  const info = exportFormatInfo(format);
  const pages = `${digits(pageCount)} ${plural(pageCount, 'page')}`;
  return info.output === 'folder'
    ? `Export ${pages} as images`
    : `Export ${pages} as ${info.label}`;
}

/* ── Word: what will happen, and what happened ───────────────────────────── */

/** Shown while the plan is being worked out, so the panel is never just still. */
export const PLAN_LOADING = 'Looking at the document…';

/** What becomes of a scanned page's picture, in the attorney's words. */
export const SCAN_PICTURE_OPTIONS: readonly { value: ScanPictureMode; label: string }[] = [
  { value: 'omit', label: 'Recognized text only' },
  { value: 'behind', label: 'Text with the scan behind it' },
  { value: 'appendix', label: 'Text, with the scans in an appendix' },
];

export const SCAN_PICTURE_HINTS: Record<ScanPictureMode, string> = {
  omit: 'The words become editable text and the picture of the page is left out.',
  behind:
    'The words sit on top of a picture of the original page, the way a searchable PDF does. Good for reading against the original; the picture cannot be edited.',
  appendix:
    'The words come first, then a picture of every scanned page after the last page of text.',
};

export const RECEIPT_KEPT_LABEL = 'Kept';
export const RECEIPT_DROPPED_LABEL = 'Left out';

/**
 * Notes the receipt does not already say. The Word export sorts its remarks
 * into kept and left out, and repeating a sentence under two headings reads
 * like two different problems.
 */
export function extraNotes(result: ExportResult): string[] {
  const receipt = result.receipt;
  if (receipt === undefined) return result.notes;
  const said = new Set([...receipt.kept, ...receipt.dropped]);
  return result.notes.filter((note) => !said.has(note));
}
