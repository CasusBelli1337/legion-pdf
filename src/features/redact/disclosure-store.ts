/**
 * What the destroy dialogs say about the rest of the file, and the one choice
 * they offer about it. Held outside the dialogs because three of them show it
 * (the panel's confirmation, the save gate, the exit gate) and because the
 * answer is read later, by the code that sends the redaction request.
 *
 * The check runs while the dialog is already on screen: the attorney sees
 * "Checking…" rather than a dialog that takes a second to appear.
 */

import { create } from 'zustand';
import type { RedactionBox } from '@shared/types';
import { disclosureLines, hasRemovableCarriers } from './disclosure-text';
import { verifyStringsOf } from './redaction-store';

export type DisclosureStatus = 'idle' | 'checking' | 'ready' | 'failed';

interface DisclosureState {
  status: DisclosureStatus;
  lines: string[];
  removable: boolean;
  /** Checked by default: quoting comments, links and attachments are removed. */
  removeQuoting: boolean;
  setRemoveQuoting(remove: boolean): void;
}

export const useDisclosureStore = create<DisclosureState>((set) => ({
  status: 'idle',
  lines: [],
  removable: false,
  removeQuoting: true,
  setRemoveQuoting: (removeQuoting) => set({ removeQuoting }),
}));

/** Every call supersedes the last; a slow answer for an older dialog is dropped. */
let generation = 0;

/**
 * Starts the check for one set of marks. Never throws: a check that cannot run
 * is shown as such, and the redaction itself still proves what it destroyed.
 */
export async function prepareDisclosure(
  docId: string,
  marks: readonly RedactionBox[]
): Promise<void> {
  generation += 1;
  const mine = generation;
  const strings = verifyStringsOf(marks);
  useDisclosureStore.setState({
    status: strings.length === 0 ? 'idle' : 'checking',
    lines: [],
    removable: false,
    removeQuoting: true,
  });
  if (strings.length === 0) return;
  try {
    const result = await window.librarius.redact.verify(docId, strings);
    if (mine !== generation) return;
    const carriers = result.carriers ?? [];
    useDisclosureStore.setState({
      status: 'ready',
      lines: disclosureLines(carriers),
      removable: hasRemovableCarriers(carriers),
    });
  } catch {
    if (mine === generation) useDisclosureStore.setState({ status: 'failed' });
  }
}

/** What the request sends: keep them only when the attorney unticked the box. */
export function keepQuotingComments(): boolean {
  return !useDisclosureStore.getState().removeQuoting;
}
