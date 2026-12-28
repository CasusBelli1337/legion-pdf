/**
 * No edit leaves this app without the attorney being asked about it. Closing
 * the window and quitting both raise the same native three-way choice a dirty
 * tab does, and a cancelled Save As cancels the quit.
 *
 * Both events are guarded, not just `before-quit`: clicking the window's X
 * closes the window FIRST and only then quits, so a `before-quit`-only guard
 * would put the prompt up over an app whose window was already gone. The
 * decision itself is in services/close-guard, which is where it is tested.
 *
 * "Unsaved" includes what only the renderer holds – redaction marks, typed form
 * answers, live signatures – so the guard asks the renderer first, and saves
 * the renderer's documents through the renderer's own Save (services/exit-bridge).
 */

import { app, autoUpdater } from 'electron';
import type { BrowserWindow, Event as ElectronEvent } from 'electron';
import { resolveQuit } from './services/close-guard';
import type { OpenDocument, QuitGuardDeps } from './services/close-guard';
import { documentTurns } from './services/document-turns';
import { MainExitBridge } from './services/exit-bridge';
import { askConfirm, saveAsWithDialog, showSaveFailure } from './services/native-dialogs';
import type { DocStore } from './services/doc-store';

/**
 * Open documents whose BYTES are not on disk. The updater's own check
 * (electron/ipc/update.ts) uses this after the renderer has settled everything
 * only it can see; the quit guard merges it with what the renderer holds.
 */
export function unsavedDocuments(store: DocStore): OpenDocument[] {
  return store.list().filter((document) => document.dirty);
}

/** The questions that follow are on the page, so the window has to be in front. */
function bringForward(window: BrowserWindow | null): void {
  if (window === null) return;
  if (window.isMinimized()) window.restore();
  window.focus();
}

function guardDeps(store: DocStore, getWindow: () => BrowserWindow | null): QuitGuardDeps {
  const renderer = new MainExitBridge(getWindow);
  return {
    // A change still being made is unsaved work already.
    openDocuments: () =>
      store.list().map((document) => ({
        ...document,
        dirty: document.dirty || documentTurns.underway(document.id) !== null,
      })),
    rendererWork: () => renderer.inventory(),
    ask: (prompt) => askConfirm(getWindow(), prompt),
    saveInRenderer: (docId) => {
      bringForward(getWindow());
      return renderer.save(docId);
    },
    save: async (docId) => {
      await documentTurns.hold(docId, 'the save', () => store.save(docId));
    },
    saveAs: (docId) =>
      documentTurns.hold(
        docId,
        'the save',
        async () => (await saveAsWithDialog(store, getWindow(), docId)) !== null
      ),
  };
}

export function installUnsavedGuard(store: DocStore, getWindow: () => BrowserWindow | null): void {
  const deps = guardDeps(store, getWindow);
  /** Set once the attorney has answered; keeps the re-issued quit from re-asking. */
  let cleared = false;
  /** A quit or close already being asked about. A second X click must not ask twice. */
  let deciding = false;

  const decide = async (): Promise<boolean> => {
    deciding = true;
    try {
      cleared = await resolveQuit(deps);
    } catch (error) {
      // A save that failed is a reason to stay open, and to say so out loud.
      cleared = false;
      showSaveFailure(error instanceof Error ? error.message : String(error));
    } finally {
      deciding = false;
    }
    return cleared;
  };

  const guard = (event: ElectronEvent, leave: () => void): void => {
    if (cleared) return;
    event.preventDefault();
    if (deciding) return;
    void decide().then((allowed) => {
      if (allowed) leave();
    });
  };

  // "Restart and install": the renderer settled its own work and main checked
  // its bytes before the updater started the installer (ipc/update.ts). Asking
  // again here would re-raise questions the attorney has just answered.
  autoUpdater.on('before-quit-for-update', () => {
    cleared = true;
  });

  app.on('before-quit', (event) => guard(event, () => app.quit()));

  app.on('browser-window-created', (_event, window) => {
    window.on('close', (event) => guard(event, () => window.destroy()));
  });
}
