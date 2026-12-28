/**
 * Every document action the shell can trigger, in one place. Written as plain
 * functions against the store rather than hooks so menu handlers, keyboard
 * shortcuts, and buttons all share exactly one implementation.
 */

import type { CloseChoice, DocumentSession } from '@shared/types';
import { isPdfPath } from '@shared/convert-inputs';
import { finishPrint, forgetTabView, preparePrint } from '../components/viewer';
// Work that lives in the renderer and is not in the file yet — typed form
// answers, placed signatures, redaction marks — is settled by the save gates
// before any write.
import { commitFormValuesFor } from '../features/forms/save-filling';
import { adoptOpened } from '../features/convert/adopt-opened';
import { clearedToCarry } from '../features/leave/carry-gate';
import { clearedToLeave } from '../features/redact/leave-guard';
import { whenSettled } from './document-work';
import { hasUnsavedWork, saveForExit, unsavedWorkOf } from './exit-actions';
import { openingLine, setOpening } from './opening';
import { reportError } from './report-error';
import { readyToSave } from './save-gates';
import { useAppStore } from './store';

/** Guards against the menu accelerator and the Ctrl+O key handler both firing. */
let dialogIsOpen = false;

export async function openDialog(): Promise<void> {
  if (dialogIsOpen) return;
  dialogIsOpen = true;
  try {
    const paths = await window.librarius.file.openDialog();
    if (paths.length > 0) await openPaths(paths);
  } catch (error) {
    reportError('Could not open the file picker:', error, null);
  } finally {
    dialogIsOpen = false;
  }
}

/**
 * Windows paths: case does not distinguish two files, and either slash reaches
 * the same one. Comparing the raw strings would open `C:\Matters\Dep.pdf` a
 * second time because Explorer sent it as `C:/Matters/dep.pdf`.
 */
function samePath(left: string, right: string): boolean {
  const flatten = (path: string): string => path.replace(/\\/g, '/').toLowerCase();
  return flatten(left) === flatten(right);
}

export interface OpenDecision {
  /** Paths that still have to be read off disk, in the order they were given. */
  toOpen: string[];
  /** The tab to bring forward when everything asked for is already open. */
  focusId: string | null;
}

/**
 * Which of these files are already open. A second tab on the same file is two
 * tabs with the SAME NAME and two independent copies of the bytes: an edit
 * lands in one of them, the other still shows the old page, and neither tab
 * says which is which. So a path already open is brought forward rather than
 * opened again — the behaviour every editor with tabs has.
 */
export function decideOpen(
  paths: readonly string[],
  open: ReadonlyArray<Pick<DocumentSession, 'id' | 'filePath'>>
): OpenDecision {
  const existing = (path: string): string | null =>
    open.find((item) => item.filePath !== null && samePath(item.filePath, path))?.id ?? null;
  const toOpen = paths.filter((path) => existing(path) === null);
  // The LAST path asked for is the one the attorney expects to be looking at.
  const alreadyOpen = paths.map(existing).filter((id): id is string => id !== null);
  return { toOpen, focusId: alreadyOpen.at(-1) ?? null };
}

/**
 * False when a path could not be opened — the recent list uses that to react.
 *
 * Not every path is a PDF: a Word document, a scan or a spreadsheet is
 * converted inside `file:open` and comes back as an unsaved PDF tab. That can
 * take a few seconds while Word does the work, so the busy line names the file
 * being converted rather than counting files.
 */
export async function openPaths(paths: string[]): Promise<boolean> {
  const store = useAppStore.getState();
  store.setError(null);
  const { toOpen, focusId } = decideOpen(paths, store.sessions);
  try {
    for (const [index, path] of toOpen.entries()) {
      const name = path.split(/[\\/]/).pop() ?? path;
      setOpening(name);
      store.setBusy(
        isPdfPath(path) ? openingLine(name, index + 1, toOpen.length) : `Converting ${name} to PDF`
      );
      adoptOpened(path, await window.librarius.file.open(path));
    }
    // Nothing new to read: say so, rather than looking like the click did nothing.
    if (toOpen.length === 0 && focusId !== null) {
      store.setActive(focusId);
      store.setNotice('That PDF is already open.', focusId);
    }
    return true;
  } catch (error) {
    // The file that would not open is not a tab, so this belongs to no document.
    reportError('Could not open that file:', error, null);
    return false;
  } finally {
    setOpening(null);
    store.setBusy(null);
  }
}

function activeId(): string | null {
  return useAppStore.getState().activeId;
}

function sessionOf(docId: string): DocumentSession | undefined {
  return useAppStore.getState().sessions.find((item) => item.id === docId);
}

/**
 * File > Create PDF from File... — the Open dialog, which accepts every file
 * type Legion PDF can turn into a PDF. The conversion happens inside
 * `file:open` (convert lane), so a chosen .docx arrives as an unsaved PDF tab.
 */
export async function createPdfFromFiles(): Promise<void> {
  await openDialog();
}

/** File > Combine Files... opens the Combine Files tool in the dock. */
export function combineFiles(): void {
  useAppStore.getState().setActiveTool('combine');
}

/** File > Export As... opens the Export tool for the document in front. */
export function exportActive(): void {
  if (activeId() === null) return;
  useAppStore.getState().setActiveTool('export');
}

/** Documents whose Save or Close has been asked for and has not ended: a second click is the same one. */
const asked = new Set<string>();

async function onceAtATime(docId: string | null, act: (docId: string) => Promise<void>) {
  if (docId === null || asked.has(docId)) return;
  asked.add(docId);
  try {
    await act(docId);
  } finally {
    asked.delete(docId);
  }
}

export function saveActive(): Promise<void> {
  // A combined, extracted, or converted document has no file yet: Save IS Save As.
  return onceAtATime(activeId(), (docId) =>
    sessionOf(docId)?.filePath === null ? saveAs(docId) : saveInPlace(docId)
  );
}

export function saveActiveAs(): Promise<void> {
  return onceAtATime(activeId(), saveAs);
}

async function saveInPlace(docId: string): Promise<void> {
  if (!(await readyToSave(docId))) return;
  const store = useAppStore.getState();
  store.setBusy('Saving');
  try {
    await window.librarius.file.save(docId);
    store.replaceSession(await window.librarius.file.read(docId));
    store.setError(null);
  } catch (error) {
    reportError('Could not save:', error);
  } finally {
    store.setBusy(null);
  }
}

async function saveAs(docId: string): Promise<void> {
  if (!(await readyToSave(docId))) return;
  const store = useAppStore.getState();
  store.setBusy('Saving a copy');
  try {
    const result = await window.librarius.file.saveAs(docId);
    if (result !== null) store.replaceSession(await window.librarius.file.read(docId));
    store.setError(null);
  } catch (error) {
    reportError('Could not save a copy:', error);
  } finally {
    store.setBusy(null);
  }
}

/**
 * Guards the toolbar button, the File menu, and the Ctrl+P accelerator against
 * each other. A second print while one is preparing would bump the sheet's
 * generation and abort BOTH runs, so the attorney would get an error instead of
 * a print dialog.
 */
let printIsRunning = false;

export async function printActive(): Promise<void> {
  const docId = activeId();
  if (docId === null || printIsRunning) return;
  printIsRunning = true;
  try {
    if (!(await clearedToLeave(docId, 'print'))) return;
    // Typed form answers live in the renderer; the print sheet renders from
    // the bytes. Committing first is what makes the paper match the screen.
    if (!(await commitFormValuesFor(docId))) return;
    if (!(await clearedToCarry(docId, 'print'))) return;
    // Chromium prints the DOM, and the viewer only holds the pages on screen,
    // so every page is rendered into a hidden print sheet first.
    await preparePrint(docId);
    await window.librarius.app.print(docId);
  } catch (error) {
    reportError('Could not print:', error);
  } finally {
    // Always: a half-built sheet holds a blob URL per page until it is dropped.
    finishPrint();
    printIsRunning = false;
  }
}

/** Closes a tab without asking: the caller has already settled its unsaved work. */
export async function releaseSession(docId: string): Promise<void> {
  try {
    await window.librarius.file.close(docId);
  } catch (error) {
    reportError('Could not close that document:', error);
  } finally {
    forgetTabView(docId);
    useAppStore.getState().closeSession(docId);
  }
}

/** Marks change the question ("3 redaction marks … have not been applied"); nothing else does. */
function askToClose(session: DocumentSession): Promise<CloseChoice> {
  const work = unsavedWorkOf(session);
  if (work.pendingMarks === 0) return window.librarius.app.confirmClose(session.fileName);
  return window.librarius.app.confirmClose(session.fileName, work);
}

async function clearedToClose(session: DocumentSession): Promise<boolean> {
  let choice: CloseChoice;
  try {
    choice = await askToClose(session);
  } catch (error) {
    // A prompt that could not be raised is never taken as permission to discard.
    reportError('Could not ask about the unsaved changes:', error);
    return false;
  }
  if (choice === 'cancel') return false;
  if (choice === 'discard') return true;
  return saveForExit(session.id, 'close');
}

/**
 * F-4: a tab with unsaved work never disappears on a mis-click. The choice is
 * raised natively by the main process, and cancelling the Save As dialog that
 * "Save and close" opens cancels the close with it.
 */
export function closeDocument(docId: string): Promise<void> {
  return onceAtATime(docId, closeWhenSettled);
}

async function closeWhenSettled(docId: string): Promise<void> {
  await whenSettled(docId, 'closing');
  // Read after the wait: the change that has just finished is unsaved work.
  const session = sessionOf(docId);
  if (session === undefined) return;
  if (hasUnsavedWork(session) && !(await clearedToClose(session))) return;
  await releaseSession(docId);
}
