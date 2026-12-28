/**
 * Every OS dialog this app raises, in one place. Save As is shared by the
 * `file:saveAs` handler and the unsaved-work guard, so "Save and close" on a
 * document that has never been written to disk asks for a location exactly the
 * way the File menu does — one dialog, one behaviour, one place to change it.
 */

import { dirname, join } from 'node:path';
import { dialog } from 'electron';
import type {
  BrowserWindow,
  MessageBoxOptions,
  OpenDialogOptions,
  SaveDialogOptions,
} from 'electron';
import { exportFormatInfo } from '@shared/export-formats';
import type { ExportFormat, SaveResult } from '@shared/types';
import type { ConfirmPrompt } from './close-guard';
import type { DocStore } from './doc-store';
import {
  IMAGE_EXTENSIONS,
  OPENABLE_EXTENSIONS,
  PRESENTATION_EXTENSIONS,
  SPREADSHEET_EXTENSIONS,
  TEXT_EXTENSIONS,
  WORD_EXTENSIONS,
} from '@shared/convert-inputs';
import { PRODUCT_NAME } from '@shared/product';
import { pathGrants } from './path-grants';
import { openingPath, rememberOutput } from './export/output-folder';
import { checkedSaveTarget, safeSuggestedName } from './safe-file-names';

const PDF_FILTER = [{ name: 'PDF documents', extensions: ['pdf'] }];

/** Windows dialogs want extensions without the dot; the shared lists carry it. */
function bare(extensions: readonly string[]): string[] {
  return extensions.map((extension) => extension.replace(/^\./, ''));
}

/**
 * Open accepts everything Legion PDF can turn into a PDF, not only PDFs — the
 * conversion happens inside `file:open`. "All supported files" is first so the
 * attorney sees their Word documents and scans without changing the filter, and
 * every group below it comes from shared/convert-inputs.ts, the one list.
 */
const OPEN_FILTERS = [
  { name: 'All supported files', extensions: bare(OPENABLE_EXTENSIONS) },
  ...PDF_FILTER,
  { name: 'Word documents', extensions: bare(WORD_EXTENSIONS) },
  { name: 'Images', extensions: bare(IMAGE_EXTENSIONS) },
  {
    name: 'Spreadsheets and presentations',
    extensions: bare([...SPREADSHEET_EXTENSIONS, ...PRESENTATION_EXTENSIONS]),
  },
  { name: 'Text and web pages', extensions: bare(TEXT_EXTENSIONS) },
];

/** The chosen absolute paths, or an empty array when the picker is cancelled. */
export async function openPdfDialog(window: BrowserWindow | null): Promise<string[]> {
  const options: OpenDialogOptions = {
    title: 'Open',
    filters: OPEN_FILTERS,
    properties: ['openFile', 'multiSelections'],
  };
  const result = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled) return [];
  for (const path of result.filePaths) pathGrants.grantSource(path);
  return result.filePaths;
}

/** The folder a batch of output files is written into. Null when cancelled. */
export async function chooseFolderDialog(
  window: BrowserWindow | null,
  title = 'Choose a folder for the finished files',
  opensIn?: string
): Promise<string | null> {
  const options: OpenDialogOptions = {
    title,
    buttonLabel: 'Use this folder',
    ...(opensIn === undefined || opensIn === '' ? {} : { defaultPath: opensIn }),
    properties: ['openDirectory', 'createDirectory'],
  };
  const result = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  const folder = result.canceled ? undefined : result.filePaths[0];
  if (folder === undefined) return null;
  pathGrants.grantFolder(folder);
  return folder;
}

/** Resolves null when the attorney cancels — a cancel is never a silent save. */
export async function saveAsWithDialog(
  store: DocStore,
  window: BrowserWindow | null,
  docId: string,
  suggestedName?: string
): Promise<SaveResult | null> {
  const options: SaveDialogOptions = {
    title: 'Save As',
    // A bare name only: the suggestion may come from the page (see `safeSuggestedName`).
    defaultPath: safeSuggestedName(suggestedName ?? store.session(docId).fileName, 'pdf'),
    filters: PDF_FILTER,
  };
  const result = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || result.filePath === undefined) return null;
  return store.saveTo(docId, confirmedSaveTarget(result.filePath, ['pdf']));
}

/**
 * What every save dialog's answer goes through before a byte is written: the
 * operation's extension is forced on, the name is checked, and the ledger
 * records that the attorney picked this file (`path-grants.ts`).
 */
export function confirmedSaveTarget(chosen: string, extensions: readonly string[]): string {
  const target = checkedSaveTarget(chosen, extensions);
  pathGrants.grantSaveFile(target);
  return target;
}

/**
 * Where an export goes. Per-page formats need a FOLDER (the app names the files
 * itself, one per page); single-file formats get a save dialog filtered to that
 * format's extension. Each kind opens in the folder it used last. Null whenever
 * the attorney backs out.
 */
export async function chooseExportOutput(
  window: BrowserWindow | null,
  format: ExportFormat,
  suggestedName: string
): Promise<string | null> {
  const chosen = await askExportOutput(window, format, suggestedName);
  if (chosen !== null) rememberOutput(format, chosen);
  return chosen;
}

async function askExportOutput(
  window: BrowserWindow | null,
  format: ExportFormat,
  suggestedName: string
): Promise<string | null> {
  const info = exportFormatInfo(format);
  if (info.output === 'folder') {
    return chooseFolderDialog(
      window,
      'Choose a folder for the exported pages',
      openingPath(format, '')
    );
  }
  const options: SaveDialogOptions = {
    title: `Export as ${info.label}`,
    defaultPath: openingPath(format, safeSuggestedName(suggestedName, info.extension)),
    filters: [{ name: info.label, extensions: [info.extension] }],
  };
  const result = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || result.filePath === undefined) return null;
  return confirmedSaveTarget(result.filePath, [info.extension]);
}

/** A save dialog for one file of one type (a comments summary, say). Null when cancelled. */
export async function chooseSaveFile(
  window: BrowserWindow | null,
  request: { title: string; defaultPath: string; typeName: string; extension: string }
): Promise<string | null> {
  const options: SaveDialogOptions = {
    title: request.title,
    // The folder is main's own choice (beside the document); the name is cleaned like any other.
    defaultPath: join(
      dirname(request.defaultPath),
      safeSuggestedName(request.defaultPath, request.extension)
    ),
    filters: [{ name: request.typeName, extensions: [request.extension] }],
  };
  const result = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || result.filePath === undefined) return null;
  return confirmedSaveTarget(result.filePath, [request.extension]);
}

/** Raises a ConfirmPrompt and answers with the index of the button pressed. */
export async function askConfirm(
  window: BrowserWindow | null,
  prompt: ConfirmPrompt
): Promise<number> {
  const result = window
    ? await dialog.showMessageBox(window, prompt)
    : await dialog.showMessageBox(prompt);
  return result.response;
}

export interface YesNoPrompt {
  title: string;
  message: string;
  detail: string;
  yes: string;
  no: string;
}

/**
 * A question only the attorney can answer, asked by main so the page cannot
 * answer for them. Enter and Escape both mean no: the safe answer is the default.
 */
export async function askYesNo(
  window: BrowserWindow | null,
  prompt: YesNoPrompt
): Promise<boolean> {
  const options: MessageBoxOptions = {
    type: 'question',
    title: prompt.title,
    message: prompt.message,
    detail: prompt.detail,
    buttons: [prompt.yes, prompt.no],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
  const result = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  return result.response === 0;
}

/** A save that failed on the way out. Loud, never a silent close. */
export function showSaveFailure(message: string): void {
  dialog.showErrorBox(
    'Could not save',
    `${message}\n\n${PRODUCT_NAME} has left the document open so nothing is lost.`
  );
}
