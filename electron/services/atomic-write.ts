/**
 * One write, used by every path that puts bytes on disk: Save, Save As, the
 * exports and the bulk OCR run.
 *
 * Atomic on purpose. A half-written PDF over the attorney's exhibit is
 * unrecoverable, so the bytes land in a temp file in the SAME directory (rename
 * is only atomic within a filesystem) and are renamed over the target once they
 * are all there. A failure removes the temp file and leaves the target as it
 * was; an empty result is refused rather than written. The temp file is
 * flushed to the disk before the rename (a power cut must not leave the new
 * name on an empty file), and its path is journalled while it exists so a
 * killed save can be cleaned up at the next start (`orphaned-writes.ts`).
 *
 * It is also the plain-error door for every write (`shared/plain-errors.ts`): a
 * read-only folder, a file open in Acrobat, a full disk or a dropped network
 * drive comes back as one sentence naming the file, not "EPERM: rename …".
 */

import { basename, dirname, join } from 'node:path';
import { open, rename, unlink } from 'node:fs/promises';
import type { FileAction } from '@shared/plain-errors';
import { pathGrants } from './path-grants';
import { toPlainFileError } from './plain-file-error';
import { activeWriteJournal, newTempName } from './write-journal';

/**
 * Every byte on the disk before the rename, or a power cut can leave the new
 * name pointing at a file whose contents never arrived. `wx`: the temp name is
 * random, so a file already there was put there by someone else.
 */
async function writeDurably(path: string, bytes: Uint8Array): Promise<void> {
  const handle = await open(path, 'wx');
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Makes the rename itself survive a power cut. Best effort: Windows cannot
 * open a folder to flush it (NTFS journals the rename by itself), and a
 * network share may refuse; the file is already whole either way.
 */
async function flushFolder(folder: string): Promise<void> {
  if (process.platform === 'win32') return;
  try {
    const handle = await open(folder, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // Nothing to do, and the save has succeeded.
  }
}

/** True when the temp file is gone (removed now, or never made). */
async function removeTemp(path: string): Promise<boolean> {
  try {
    await unlink(path);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

/** Bytes written. Throws — never writes an empty or partial file. */
export async function writeFileAtomic(
  filePath: string,
  bytes: Uint8Array,
  action: Exclude<FileAction, 'open'> = 'save'
): Promise<number> {
  if (filePath.trim().length === 0) {
    throw new Error('Cannot save: no file name was given.');
  }
  if (bytes.byteLength === 0) {
    throw new Error(`Refusing to write an empty document to ${basename(filePath)}.`);
  }
  // The last check before the disk: a place nobody chose, or a type the OS would run, stops here.
  pathGrants.assertMayWrite(filePath);
  const folder = dirname(filePath);
  const temporaryPath = join(folder, newTempName());
  const journal = activeWriteJournal();
  // Listed before it exists, so a kill at any later point leaves a record of it.
  await journal?.add(temporaryPath);
  try {
    await writeDurably(temporaryPath, bytes);
    await rename(temporaryPath, filePath);
    pathGrants.noteSavedContent(filePath, bytes);
    await flushFolder(folder);
    await journal?.remove(temporaryPath);
  } catch (error) {
    // Struck from the journal only once it is really gone; otherwise the next start removes it.
    if (await removeTemp(temporaryPath)) await journal?.remove(temporaryPath);
    throw toPlainFileError(error, { filePath, action });
  }
  return bytes.byteLength;
}
