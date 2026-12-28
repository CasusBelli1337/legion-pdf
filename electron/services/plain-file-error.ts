/**
 * The main process's side of the plain-error table (`shared/plain-errors.ts`):
 * where a file door catches Node's error – code and path still attached – and
 * hands the renderer one sentence instead.
 */

import { plainFailure, plainSentence, type PlainFailure } from '@shared/plain-error-text';
import type { FileContext, PlainErrorKind } from '@shared/plain-errors';

/**
 * A failure already worded for the attorney. Its name is plain "Error" on
 * purpose: every renderer path strips a leading "Error: " from what the IPC
 * bridge delivers, so the sentence arrives with nothing in front of it.
 */
export class PlainFileError extends Error {
  readonly kind: PlainErrorKind;

  constructor(failure: PlainFailure, options?: { cause?: unknown }) {
    super(failure.sentence, options);
    this.name = 'Error';
    this.kind = failure.kind;
  }
}

/** A door's own check (an empty file, a file that is not a PDF), worded from the table. */
export function plainFileError(kind: PlainErrorKind, context: FileContext): PlainFileError {
  return new PlainFileError({ kind, sentence: plainSentence(kind, context) });
}

function technical(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/**
 * The plain version of a file failure, or the failure itself when the table
 * has no row for it (it is already the app's own wording). The technical
 * message is kept in the log, where a support request can still find it.
 */
export function toPlainFileError(error: unknown, context: FileContext): unknown {
  if (error instanceof PlainFileError) return error;
  const failure = plainFailure(error, context);
  if (failure === null) return error;
  console.warn(`[file] ${context.action ?? 'open'} failed (${failure.kind}): ${technical(error)}`);
  return new PlainFileError(failure, { cause: error });
}

/** Runs one file door, so whatever goes wrong inside it leaves in plain English. */
export async function withPlainFileErrors<T>(
  context: FileContext,
  work: () => Promise<T>
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toPlainFileError(error, context);
  }
}

/** pdf-lib ships outside the bundle, so its frames keep their node_modules path. */
const PDF_LIB_FRAME = /[\\/]node_modules[\\/]pdf-lib[\\/]/;

/** True when the error was raised by pdf-lib's own code, not by ours calling it. */
function threwInsidePdfLib(error: Error): boolean {
  const firstFrame = (error.stack ?? '').split('\n').find((line) => /^\s+at /.test(line));
  return firstFrame !== undefined && PDF_LIB_FRAME.test(firstFrame);
}

/**
 * The plain version of a failure in a tool working on an OPEN document. On top
 * of the table, a TypeError or RangeError raised inside pdf-lib itself is a
 * part of the file that is not what a PDF must hold ("Contents.push is not a
 * function"): the document parsed, so only a tool that reaches that part meets
 * it. The same error raised by this app's own code stays as it is, a bug to see.
 */
export function toPlainToolError(error: unknown, context: FileContext = {}): unknown {
  const plain = toPlainFileError(error, context);
  if (plain !== error) return plain;
  const engineFault = error instanceof TypeError || error instanceof RangeError;
  if (!engineFault || !threwInsidePdfLib(error)) return error;
  console.warn(`[file] tool failed (damagedInside): ${technical(error)}`);
  return new PlainFileError(
    { kind: 'damagedInside', sentence: plainSentence('damagedInside', context) },
    { cause: error }
  );
}
