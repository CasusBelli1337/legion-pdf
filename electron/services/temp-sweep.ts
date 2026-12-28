/**
 * Leftover working folders from a run that never finished.
 *
 * Text recognition and the converters write into working folders in the temp
 * folder (owned-temp.ts) and remove them when they end. A crash or a power cut
 * skips that, and the pictures of a confidential document would sit there
 * indefinitely. So at start-up a folder is removed only when ALL hold:
 *   - its name is exactly one this app makes (a known prefix and mkdtemp's
 *     six characters) – "legion-pdf-exports-for-client" is not;
 *   - it is a real folder, not a link to somewhere else;
 *   - it holds the owner file written when it was made;
 *   - the process that made it is not running (a second copy of the app is
 *     left alone), or it is this very process id from an earlier start.
 * Nothing else in the temp folder is touched.
 */

import { lstat, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { OWNER_FILE, isOwnedName, readOwner, thisProcess, type Owner } from './owned-temp';

export interface SweepDeps {
  list(root: string): Promise<string[]>;
  /** True only for a real directory (a symbolic link is not one). */
  isRealFolder(path: string): Promise<boolean>;
  ownerFile(path: string): Promise<string | null>;
  running(pid: number): boolean;
  remove(path: string): Promise<void>;
}

/** Signal 0 sends nothing: it only asks whether the process exists. */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists, it is just not ours to signal.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const NODE_DEPS: SweepDeps = {
  list: (root) => readdir(root).catch(() => []),
  isRealFolder: async (path) => (await lstat(path).catch(() => null))?.isDirectory() === true,
  ownerFile: (path) => readFile(join(path, OWNER_FILE), 'utf8').catch(() => null),
  running: isRunning,
  remove: (path) => rm(path, { recursive: true, force: true }),
};

function ownerGone(owner: Owner, self: Owner, deps: SweepDeps): boolean {
  if (owner.pid === self.pid) return owner.startedAt !== self.startedAt;
  return !deps.running(owner.pid);
}

async function isStale(path: string, self: Owner, deps: SweepDeps): Promise<boolean> {
  if (!(await deps.isRealFolder(path))) return false;
  const text = await deps.ownerFile(path);
  const owner = text === null ? null : readOwner(text);
  return owner !== null && ownerGone(owner, self, deps);
}

/** Removes this app's stale working folders under each root; returns how many went. */
export async function sweepStaleTempFolders(
  roots: readonly string[],
  deps: SweepDeps = NODE_DEPS,
  self: Owner = thisProcess()
): Promise<number> {
  let removed = 0;
  for (const root of new Set(roots)) {
    for (const name of await deps.list(root)) {
      if (!isOwnedName(name)) continue;
      const path = join(root, name);
      if (!(await isStale(path, self, deps))) continue;
      await deps.remove(path);
      removed += 1;
    }
  }
  return removed;
}
