/**
 * After an update installs, its ~350 MB installer would sit in the updater's
 * cache (%LOCALAPPDATA%\<name>-updater\pending) until the NEXT update cleaned
 * it out. Right before "Restart and install", the engine notes which version
 * it is installing and where the installer is; on the next start, if that
 * version is now the one running, the installer's folder is removed.
 *
 * Deletion is guarded twice over: only a folder named "pending" inside a
 * folder whose name ends in "-updater" is ever removed, and only when the
 * note says the update it held is the one now running. A failed install keeps
 * the installer, so trying again does not download it again.
 *
 * On Windows the first start comes while the installer is still running: it
 * starts the new version (--force-run) and only then exits, and Windows will
 * not delete a program that is running (EPERM, seen on the VM 2026-12-15). So
 * a folder still in use keeps its note and is tried again a little later, and
 * at the next start if need be.
 */

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { UpdateLog } from './engine';
import { displayVersion } from './version';

export interface InstallNote {
  version: string;
  pendingDir: string;
}

export const INSTALL_NOTE_FILE = 'update-installing.json';

export function installNotePath(userDataDir: string): string {
  return join(userDataDir, INSTALL_NOTE_FILE);
}

export function writeInstallNote(path: string, note: InstallNote): void {
  writeFileSync(path, JSON.stringify(note), 'utf8');
}

/** electron-updater's own download folder, and nothing else. */
export function isUpdaterPendingDir(dir: string): boolean {
  return basename(dir) === 'pending' && basename(dirname(dir)).endsWith('-updater');
}

function readNote(path: string): InstallNote | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { version, pendingDir } = parsed as Record<string, unknown>;
    return typeof version === 'string' && typeof pendingDir === 'string'
      ? { version, pendingDir }
      : null;
  } catch {
    return null;
  }
}

export type CleanupResult = 'none' | 'cleared' | 'kept' | 'busy';

/** Windows' answers for a file that a running program still holds. */
const IN_USE = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY']);

function inUse(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code !== undefined && IN_USE.has(code);
}

/** Never throws: a cache it cannot clear is logged and left. */
export function clearInstalledUpdate(
  notePath: string,
  runningVersion: string,
  log: UpdateLog
): CleanupResult {
  if (!existsSync(notePath)) return 'none';
  const note = readNote(notePath);
  try {
    const installed =
      note !== null && displayVersion(note.version) === displayVersion(runningVersion);
    if (note === null || !installed || !isUpdaterPendingDir(note.pendingDir)) {
      rmSync(notePath, { force: true });
      log.info(`Kept the downloaded installer (running ${runningVersion}).`);
      return 'kept';
    }
    rmSync(note.pendingDir, { recursive: true, force: true });
    rmSync(notePath, { force: true });
    log.info(`Removed the installer for ${note.version} from ${note.pendingDir}.`);
    return 'cleared';
  } catch (error) {
    if (inUse(error)) {
      log.info(`The installer for ${note?.version ?? '?'} is still in use; trying again later.`);
      return 'busy';
    }
    log.warn(`Could not clear the downloaded installer: ${String(error)}`);
    return 'kept';
  }
}

/** When, after start-up, a folder still in use is tried again. */
export const RETRY_AFTER_MS: readonly number[] = [5_000, 20_000, 60_000, 180_000];

type Schedule = (run: () => void, ms: number) => void;

/** At start-up, then again while the installer still holds its folder (see above). */
export function clearInstalledUpdateSoon(
  notePath: string,
  runningVersion: string,
  log: UpdateLog,
  schedule: Schedule,
  delays: readonly number[] = RETRY_AFTER_MS
): CleanupResult {
  const retry = (left: readonly number[]): void => {
    const [wait, ...rest] = left;
    if (wait === undefined) return;
    schedule(() => {
      if (clearInstalledUpdate(notePath, runningVersion, log) === 'busy') retry(rest);
    }, wait);
  };
  const first = clearInstalledUpdate(notePath, runningVersion, log);
  if (first === 'busy') retry(delays);
  return first;
}
