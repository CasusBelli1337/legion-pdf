/**
 * Whether a document is to be shown as unsaved, in the tab and in the footer.
 * Typed form answers and placed signatures wait in the renderer, where the
 * dirty flag cannot see them; showing "Saved" over them was untrue, and closing
 * the tab asked about changes the screen said were not there. The close
 * question reads the same stores (unsavedWorkOf in ../exit-actions.ts).
 */

import type { DocumentSession } from '@shared/types';
import { usePendingFormEditCount } from '../../features/forms/form-store';
import { useLiveSignatureCount } from '../../features/signature/placement-store';

export function useIsUnsaved(session: Pick<DocumentSession, 'id' | 'dirty'> | null): boolean {
  const id = session?.id ?? null;
  const answers = usePendingFormEditCount(id);
  const signatures = useLiveSignatureCount(id);
  return session?.dirty === true || answers > 0 || signatures > 0;
}
