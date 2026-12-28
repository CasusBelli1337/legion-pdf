/**
 * How a failed action is told to the attorney: one plain sentence in the
 * footer, never a stack trace and never Electron's IPC plumbing.
 */

import { describeFailure } from '@renderer/lib/describe-error';
import { useAppStore } from './store';

/**
 * `prefix` ("Could not save:") goes in front of a failure in the app's own
 * words only; a plain-error table sentence names the file itself and stands
 * alone. `docId` scopes the message; omit it for the document in front, null
 * for the app.
 */
export function reportError(prefix: string, error: unknown, docId?: string | null): void {
  useAppStore.getState().setError(describeFailure(prefix, error), docId);
}
