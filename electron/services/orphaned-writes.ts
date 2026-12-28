/**
 * Start-up clean-up of temp files a save left behind when the app was killed
 * or the power went mid-write (`write-journal.ts` says which ones).
 *
 * Deliberately narrow. A file is removed only when ALL of these hold: its path
 * is in the journal this app wrote, its name is exactly the shape this app
 * generates, and it is an ordinary file (not a folder, not a link someone put
 * in its place). Nothing is ever found by scanning a folder, so a file the
 * attorney or another program made can never be taken for one of ours.
 */

import { lstat, unlink } from 'node:fs/promises';
import { isOurTempPath, type WriteJournal } from './write-journal';

/** `unreachable` is a drive or share that did not answer, so the file may still be there. */
export type OrphanState = 'file' | 'gone' | 'notOurs' | 'unreachable';

export interface OrphanDeps {
  stateOf(path: string): Promise<OrphanState>;
  remove(path: string): Promise<void>;
}

const GONE_CODES: readonly string[] = ['ENOENT', 'ENOTDIR'];

async function stateOnDisk(path: string): Promise<OrphanState> {
  try {
    // lstat, so a link put where our temp file was is never followed.
    return (await lstat(path)).isFile() ? 'file' : 'notOurs';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    return GONE_CODES.includes(code) ? 'gone' : 'unreachable';
  }
}

const NODE_DEPS: OrphanDeps = { stateOf: stateOnDisk, remove: (path) => unlink(path) };

/** Removes the journalled leftovers of an earlier run; returns how many went. */
export async function cleanOrphanedWrites(
  journal: Pick<WriteJournal, 'staleEntries' | 'settleStale'>,
  deps: OrphanDeps = NODE_DEPS
): Promise<number> {
  const kept: string[] = [];
  let removed = 0;
  for (const path of await journal.staleEntries()) {
    if (!isOurTempPath(path)) continue;
    const state = await deps.stateOf(path);
    // A drive that is not connected right now: try again at the next start.
    if (state === 'unreachable') kept.push(path);
    if (state !== 'file') continue;
    try {
      await deps.remove(path);
      removed += 1;
    } catch {
      kept.push(path);
    }
  }
  await journal.settleStale(kept);
  return removed;
}
