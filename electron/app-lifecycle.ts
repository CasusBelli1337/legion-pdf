/**
 * How files reach a running app, and when it ends, on each system. Electron's `app` is handed in
 * so both halves are tested without starting it.
 *
 * Windows and Linux put a double-clicked file on a command line: the first launch reads its own,
 * and a later launch hands its line to the running app (`second-instance`). macOS starts no second
 * copy: Finder's "Open With", a double-click and a drop on the Dock icon all arrive as `open-file`,
 * one event per file, and for the launching file that is before the app is ready.
 */

import { isAbsolute } from 'node:path';
import type { App, Event as ElectronEvent } from 'electron';
import { isOpenablePath } from '@shared/convert-inputs';
import { launchIntentFromArgv, type LaunchIntent } from './services/open-files';

type LifecycleApp = Pick<App, 'on' | 'quit'>;

export interface FileArrivals {
  offer(launch: LaunchIntent): void;
  /** Brings the one window forward; does nothing while there is none. */
  focus(): void;
}

/** Call before `ready`: on a Mac the file that launched the app is announced earlier than that. */
export function receiveFiles(app: LifecycleApp, { offer, focus }: FileArrivals): void {
  app.on('second-instance', (_event, argv: string[], workingDirectory: string) => {
    offer(launchIntentFromArgv(argv, workingDirectory));
    focus();
  });
  app.on('open-file', (event: ElectronEvent, path: string) => {
    // Without this macOS goes on to look for another app to open the file with.
    event.preventDefault();
    if (isAbsolute(path) && isOpenablePath(path)) offer({ intent: 'open', paths: [path] });
    focus();
  });
}

/**
 * The app ends with its window, on a Mac too, where many apps stay in the Dock. WHY: closing the
 * window settles the unsaved work once (unsaved-guard.ts) and the documents stay in the main
 * process until it ends. A second window in the same run would sit over documents the attorney
 * believes closed, with the question about unsaved work already answered.
 */
export function endWithTheWindow(app: LifecycleApp, focus: () => void): void {
  app.on('window-all-closed', () => app.quit());
  // A click on the Dock icon while the window is minimized or behind another app.
  app.on('activate', () => focus());
}
