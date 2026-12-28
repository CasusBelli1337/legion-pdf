/**
 * `file:open` as the attorney meets it: the doc store opens the file, and
 * anything that goes wrong comes back as one plain sentence about that file
 * (`shared/plain-errors.ts`) – the pdf-lib parse, the Chromium load of a
 * converted page, all of it.
 */

import type { OpenFileOptions, OpenedDocument } from '@shared/types';
import type { DocStore } from './doc-store';
import { PlainFileError, toPlainFileError } from './plain-file-error';

export async function openFilePlainly(
  store: Pick<DocStore, 'openFile' | 'forgetRecent'>,
  filePath: string,
  options?: OpenFileOptions
): Promise<OpenedDocument> {
  try {
    return await store.openFile(filePath, options);
  } catch (error) {
    // Everything after the read is the PDF being parsed, where a stray TypeError means a malformed file.
    const plain = toPlainFileError(error, { filePath, action: 'open', parsing: true });
    // Only a file that is really gone leaves the recent list; one that is busy or locked stays.
    if (plain instanceof PlainFileError && plain.kind === 'notFound') store.forgetRecent(filePath);
    throw plain;
  }
}
