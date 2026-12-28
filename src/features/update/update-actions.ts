/**
 * What the badge, the popover and Help › Check for Updates do. Plain functions
 * against the stores, like the shell's document actions.
 *
 * Unsaved work is checked HERE first, with the renderer's full view of it
 * (dirty bytes plus typed form answers, live signatures and redaction marks,
 * which main cannot see), and then again by main against its byte store. Main
 * starts the installer only when both agree there is nothing to lose.
 */

import type { UpdateCheckOutcome } from '@shared/types';
import { RELEASES_PAGE_URL } from '@shared/update-types';
import { hasUnsavedWork, saveAllForExit } from '@renderer/app/exit-actions';
import { useAppStore } from '@renderer/app/store';
import { CHECKING_NOTICE, menuCheckNotice } from './update-copy';
import { useUpdateStore } from './update-store';

/** What the popover shows after "Restart and install". */
export type InstallView =
  | { kind: 'none' }
  | { kind: 'restarting' }
  | { kind: 'unsaved'; fileNames: string[] }
  | { kind: 'failed'; message: string };

export async function checkForUpdatesFromMenu(): Promise<void> {
  useAppStore.getState().setNotice(CHECKING_NOTICE, null);
  let outcome: UpdateCheckOutcome;
  try {
    outcome = await window.librarius.update.check();
  } catch {
    outcome = 'failed';
  }
  // About the app, not a document: it stays put across a tab switch.
  useAppStore
    .getState()
    .setNotice(menuCheckNotice(outcome, useUpdateStore.getState().update), null);
}

/** "Update now" / "Try again". Progress and failure arrive as state pushes. */
export function startDownload(): void {
  void window.librarius.update.download().catch(() => undefined);
}

/** File names of open documents with any work not yet on disk. */
export function unsavedFileNames(): string[] {
  return useAppStore
    .getState()
    .sessions.filter(hasUnsavedWork)
    .map((session) => session.fileName);
}

export async function restartAndInstall(): Promise<InstallView> {
  const unsaved = unsavedFileNames();
  if (unsaved.length > 0) return { kind: 'unsaved', fileNames: unsaved };
  return install();
}

/** Main re-checks its byte store before it starts the installer. */
async function install(): Promise<InstallView> {
  try {
    const result = await window.librarius.update.install();
    if (result.outcome === 'restarting') return { kind: 'restarting' };
    if (result.outcome === 'unsaved') return { kind: 'unsaved', fileNames: result.fileNames };
    if (result.outcome === 'failed') return { kind: 'failed', message: result.message };
    return { kind: 'none' };
  } catch {
    return { kind: 'failed', message: 'Legion PDF could not start the update. Try again.' };
  }
}

/**
 * "Save all and restart": each unsaved document goes through the app's own
 * Save – its gates, its Save As for a never-saved file – the one carrying
 * redaction marks first, exactly as a quit does (src/app/exit-actions.ts).
 *
 * The first that does not land – a cancelled Save As or question, a failed
 * write, or redactions applied to a copy (the source then stays open, as the
 * redaction question promised) – stops the restart, and the popover names what
 * is still unsaved. Once all of them land, nothing is re-checked here: "Restart
 * without them" gives the marks up, and the attorney has answered for them.
 */
export async function saveAllThenRestart(): Promise<InstallView> {
  if (await saveAllForExit()) return install();
  const unsaved = unsavedFileNames();
  return unsaved.length > 0 ? { kind: 'unsaved', fileNames: unsaved } : { kind: 'none' };
}

export function openReleasesPage(): void {
  void window.librarius.app.openExternal(RELEASES_PAGE_URL).catch(() => undefined);
}
