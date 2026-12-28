// #seam:ipc-contract
/**
 * update:* handlers — the self-updater (electron/services/updater/). The
 * `update:state` push carries every state change to the footer's badge.
 *
 * Never over unsaved work: the renderer settles everything only it can see –
 * redaction marks, typed answers, live signatures – before it asks to install
 * (src/features/update), and the install re-checks the byte store with the quit
 * guard's own unsavedDocuments(). The quit the installer then starts is let
 * through without asking again (unsaved-guard.ts, `before-quit-for-update`).
 */

import { app } from 'electron';
import { IPC } from '@shared/ipc';
import { createAppUpdater } from '../services/updater';
import { unsavedDocuments } from '../unsaved-guard';
import type { IpcContext } from './context';
import { handle } from './guard';

export function registerUpdateHandlers({ store, getWindow }: IpcContext): void {
  const updater = createAppUpdater({
    isPackaged: app.isPackaged,
    version: app.getVersion(),
    userDataDir: app.getPath('userData'),
    emit: (state) => getWindow()?.webContents.send(IPC.update.state, state),
    unsavedDocuments: () => unsavedDocuments(store).map((document) => document.fileName),
  });

  handle(IPC.update.getState, () => updater.getState());
  handle(IPC.update.check, () => updater.check());
  handle(IPC.update.download, () => updater.download());
  handle(IPC.update.install, () => updater.install());

  updater.start();
}
