/**
 * The folders exports go to: the one each kind of export used last, so the next
 * dialog opens there (this run only, nothing is written down), and whether the
 * one just chosen is still there.
 */

import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { exportFormatInfo } from '@shared/export-formats';
import type { ExportFormat, ExportOptions } from '@shared/types';
import { withPlainFileErrors } from '../plain-file-error';

const lastFolders = new Map<ExportFormat, string>();

/** The folder an export writes into: the place chosen, or the one its file sits in. */
function folderOf(format: ExportFormat, outputPath: string): string {
  return exportFormatInfo(format).output === 'folder' ? outputPath : dirname(outputPath);
}

export function rememberOutput(format: ExportFormat, outputPath: string): void {
  lastFolders.set(format, folderOf(format, outputPath));
}

/** Where the dialog opens: the last folder this kind of export used, while it exists. */
export function openingPath(format: ExportFormat, fileName: string): string {
  const folder = lastFolders.get(format);
  if (folder === undefined || !existsSync(folder)) return fileName;
  return exportFormatInfo(format).output === 'folder' ? folder : join(folder, fileName);
}

/**
 * Asked before any work starts. A folder that has gone since it was chosen (a
 * drive unplugged, a share dropped) is said at once, not after a long export
 * and not by quietly making a new folder in its place.
 */
export async function requireOutputFolder({ format, outputPath }: ExportOptions): Promise<void> {
  await withPlainFileErrors({ filePath: outputPath, action: 'export' }, async () => {
    const folder = folderOf(format, outputPath);
    if (!(await stat(folder)).isDirectory()) {
      throw Object.assign(new Error(`ENOTDIR: ${folder}`), { code: 'ENOTDIR' });
    }
  });
}
