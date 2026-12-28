/**
 * Which of the files being combined or inserted is the one that will not read.
 *
 * The core op only knows that SOME PDF did not parse. This reads each file
 * taken from disk again – only after a failure, so a combine that works pays
 * nothing for it – and names the culprit in the plain-error table's words.
 */

import { countPages } from '@core/pdf-meta';
import { plainFailure } from '@shared/plain-error-text';
import { toPlainFileError } from './plain-file-error';

export interface DiskSource {
  filePath: string;
  bytes: Uint8Array;
}

export async function explainSourceFailure(
  error: unknown,
  sources: readonly DiskSource[]
): Promise<unknown> {
  if (sources.length === 0 || plainFailure(error, { parsing: true }) === null) return error;
  for (const source of sources) {
    try {
      await countPages(source.bytes);
    } catch (sourceError) {
      return toPlainFileError(sourceError, {
        filePath: source.filePath,
        action: 'open',
        parsing: true,
      });
    }
  }
  return error;
}
