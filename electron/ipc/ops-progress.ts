/**
 * Page-level progress for every `ops:*` handler. It sits in its own module so
 * ops.ts and ops-assembly.ts share it without importing each other.
 */

import { IPC } from '@shared/ipc';
import { pagesThenWriting } from '@shared/progress';
import type { ProgressReporter } from '@core/ops';
import type { IpcContext } from './context';

/**
 * A combine is building a document that has no id yet, hence `docId: null`.
 * After the last page the panel reads "Writing the file…", not a full bar.
 */
export function reporter(
  context: IpcContext,
  docId: string | null,
  phase: string
): ProgressReporter {
  return pagesThenWriting((event) => context.emitProgress(IPC.ops.progress, event), docId, phase);
}
