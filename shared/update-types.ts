/**
 * The app updater's contract, shared by the main-process service
 * (electron/services/updater/) and the renderer's footer badge
 * (src/features/update/). Re-exported from ./types as types only; the one
 * value, the releases page, is imported from here directly.
 */

import { SOURCE_CODE_URL } from './product';

/** A newer release than the one running, as the attorney is shown it. */
export interface UpdateRelease {
  /** "0.8.1", never with a leading "v". */
  version: string;
  /** The first few lines of the release notes as plain text; empty when there are none. */
  notes: string[];
}

/**
 * idle → checking → available → downloading(percent) → ready, with error
 * reachable from downloading and ready. Only a download or install that the
 * attorney started can end in `error`: a failed background check is silent and
 * goes back to where it started.
 */
export type UpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'available'; release: UpdateRelease }
  | { status: 'downloading'; release: UpdateRelease; percent: number }
  | { status: 'ready'; release: UpdateRelease }
  | { status: 'error'; release: UpdateRelease; message: string };

export type UpdateStatus = UpdateState['status'];

/**
 * What a check found. `inactive` means this copy does not update itself (a
 * development copy with no test feed); `failed` means the check could not
 * reach the release server, which is never shown as an error.
 */
export type UpdateCheckOutcome = 'up-to-date' | 'available' | 'failed' | 'inactive';

/**
 * What "Restart and install" did. `unsaved` names the documents whose edits
 * are not on disk: nothing restarts until they are saved.
 */
export type UpdateInstallOutcome =
  | { outcome: 'restarting' }
  | { outcome: 'unsaved'; fileNames: string[] }
  | { outcome: 'not-ready' }
  | { outcome: 'failed'; message: string };

/** Where every release lives; the fallback when an update cannot download. */
export const RELEASES_PAGE_URL = `${SOURCE_CODE_URL}/releases`;
