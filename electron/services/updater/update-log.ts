/**
 * The updater's log: `<userData>/logs/updates.log`, one line per event, kept
 * under half a megabyte (the previous half moves to updates.old.log). This is
 * where a failed check goes instead of the attorney's screen, and the first
 * place to look when a colleague says the update never showed up.
 */

import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { UpdateLog } from './engine';

const LIMIT_BYTES = 512 * 1024;

function rotateIfLarge(path: string): void {
  try {
    if (statSync(path).size > LIMIT_BYTES) renameSync(path, path.replace(/\.log$/, '.old.log'));
  } catch {
    // No log yet: nothing to rotate.
  }
}

export function fileUpdateLog(userDataDir: string): UpdateLog {
  const folder = join(userDataDir, 'logs');
  const path = join(folder, 'updates.log');
  const write = (level: string, message: string): void => {
    try {
      mkdirSync(folder, { recursive: true });
      rotateIfLarge(path);
      appendFileSync(path, `${new Date().toISOString()} ${level} ${message}\n`);
    } catch (error) {
      // A log that cannot be written must never break the app; say so once on stderr.
      console.warn(`[updater] ${level} ${message} (log not written: ${String(error)})`);
    }
  };
  return {
    info: (message) => write('info', message),
    warn: (message) => write('warn', message),
    error: (message) => write('error', message),
  };
}
