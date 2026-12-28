// #seam:ipc-contract
/**
 * app:* handlers — print, reveal a path in the OS, version readout.
 * The `app:menu` channel is a push, emitted from electron/menu.ts.
 */

import { existsSync } from 'node:fs';
import { lstat, stat } from 'node:fs/promises';
import { app, shell } from 'electron';
import { IPC } from '@shared/ipc';
import type { UnsavedWork } from '@shared/exit-work';
import type { AppVersionInfo, CloseChoice } from '@shared/types';
import { noticesPathFor } from '../services/about-files';
import { choiceOf, closePrompt } from '../services/close-guard';
import { externalWebUrl } from '../services/external-link';
import { leaveGate } from '../services/leave-gate';
import { askConfirm } from '../services/native-dialogs';
import { printOutcome } from '../services/print-outcome';
import { NotGrantedError, pathGrants } from '../services/path-grants';
import { assertShowable, shellActionFor } from '../services/shell-targets';
import type { TargetFacts } from '../services/shell-targets';
import type { IpcContext } from './context';
import { handle, listen } from './guard';

/** The licence notices the app ships; granted so the About foot may open them. */
function openableNotices(): string | null {
  const path = noticesPathFor({
    packaged: app.isPackaged,
    platform: process.platform,
    execPath: process.execPath,
    appPath: app.getAppPath(),
    exists: existsSync,
  });
  if (path !== null) pathGrants.grantShipped(path);
  return path;
}

/**
 * What is at a granted path now. The door repeats the ledger's own question
 * first, so a handler wired past the guard still cannot reach a path nobody
 * was given for opening.
 */
async function factsOf(target: string): Promise<TargetFacts | null> {
  if (!pathGrants.kindsOf(target).includes('open')) throw new NotGrantedError();
  const itself = await lstat(target).catch(() => null);
  if (itself === null) return null;
  const followed = await stat(target).catch(() => null);
  return {
    file: followed?.isFile() === true,
    folder: followed?.isDirectory() === true,
    link: itself.isSymbolicLink(),
  };
}

/** Shown or opened as `shell-targets.ts` decides; nothing else is ever done with a path. */
async function openGranted(target: string): Promise<void> {
  if (shellActionFor(target, await factsOf(target)) === 'show') {
    shell.showItemInFolder(target);
    return;
  }
  const failure = await shell.openPath(target);
  if (failure !== '') throw new Error(failure);
}

/** Selected in its folder: the file manager runs nothing, and a file that has gone is said so. */
async function showGranted(target: string): Promise<void> {
  assertShowable(target, await factsOf(target));
  shell.showItemInFolder(target);
}

export function registerAppHandlers({ getWindow, store }: IpcContext): void {
  handle(IPC.app.print, async (_event, docId): Promise<void> => {
    const window = getWindow();
    if (window === null) return;
    // What prints is the window, so this cannot stop a taken-over page; it stops
    // a print started without the question about the document's comments.
    if (store.has(docId)) await leaveGate.answered(docId, 'print', store.bytes(docId));
    await new Promise<void>((resolve, reject) => {
      window.webContents.print({ silent: false }, (success, failureReason) => {
        // Backing out of the print dialog is a normal outcome, not an error, and
        // Chromium reports it through the failure arguments (F-5).
        if (printOutcome(success, failureReason) === 'failed') reject(new Error(failureReason));
        else resolve();
      });
    });
  });

  // window.close() from the page skips the window's 'close' event and with it
  // the unsaved-work question; the renderer sends it here instead, and
  // BrowserWindow.close() raises 'close' like the X does (unsaved-guard.ts).
  listen(IPC.app.closeWindow, () => getWindow()?.close());

  // `target` arrives as a path the ledger already holds for opening (the guard
  // swapped its token): a file this app saved after a dialog, or a folder the
  // attorney picked. The type is checked again here, at the last step.
  handle(IPC.app.openPath, (_event, target) => openGranted(target));

  handle(IPC.app.showInFolder, (_event, target) => showGranted(target));

  handle(IPC.app.openExternal, async (_event, target): Promise<void> => {
    const url = externalWebUrl(target);
    if (url === null) throw new Error('Only a web address starting with https:// can be opened.');
    await shell.openExternal(url);
  });

  // Native and main-side on purpose: window.confirm blocks the renderer thread,
  // so the viewer would freeze behind the prompt (F-4).
  handle(
    IPC.app.confirmClose,
    async (_event, fileName: string, work?: UnsavedWork): Promise<CloseChoice> =>
      choiceOf(await askConfirm(getWindow(), closePrompt(fileName, work)))
  );

  handle(IPC.app.version, (): AppVersionInfo => ({
    app: app.getVersion(),
    electron: process.versions.electron ?? 'unknown',
    chrome: process.versions.chrome ?? 'unknown',
    node: process.versions.node,
    noticesPath: openableNotices(),
  }));
}
