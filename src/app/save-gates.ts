// #seam:marks-ask-first
/**
 * Everything that has to be settled BEFORE a document is written to disk.
 *
 * Three lanes hold work that lives in the renderer and is not in the file
 * yet — typed form answers, placed signatures, and redaction marks — and the
 * last two each have a point of no return the attorney must agree to. Every
 * save path runs the same gates in the same order through this one function,
 * so a new save entry point cannot accidentally skip one (that is exactly how
 * a "signed" file ships unsigned, or a marked file ships unredacted).
 *
 * Order matters: signatures first. Flattening a signature changes the bytes the
 * redaction would then destroy from, so asking about redaction first could
 * redact a document that is about to gain a signature.
 *
 * Returning false means DO NOT SAVE — the attorney backed out, a step failed,
 * or (in the redaction case) the redacted copy has already been saved in this
 * save's place and writing the source on top of it would be a lie.
 */

// Imported from the modules rather than the feature barrels so a save never
// pulls a tool panel's React tree in behind it.
import { commitFormValuesFor } from '../features/forms/save-filling';
import { flattenSignaturesFor } from '../features/signature/save-flattening';
import type { Departure } from '../features/redact/exit-messages';
import { hasPendingMarks, pendingMarkCount } from '../features/redact/redaction-store';
import { signedSaveGate } from '../features/signed/signed-gate';
import { commitOpenParagraph } from '../features/stamps/panel-request';
import { describeError } from '@renderer/lib/describe-error';
import { whenSettled } from './document-work';
import { useAppStore } from './store';

const MARKS_CLEARED_BY_ANSWERS =
  'Nothing was saved. Your form answers were written into the document, and redaction marks over ' +
  'them were removed. Mark the answers again, or save again to keep the document as it is.';

/** A gate that cannot be asked is never taken as permission to save. */
export async function redactionGate(
  docId: string,
  leaving: Departure | null = null
): Promise<boolean> {
  if (!hasPendingMarks(docId)) return true;
  try {
    // Loaded only when there is something to ask about: the gate reaches pdfjs
    // and React DOM, and the ordinary save — which every document takes — must
    // not drag either one in behind it.
    const gate = await import('../features/redact/save-redaction-gate');
    return await gate.redactionGateFor(docId, leaving);
  } catch (error) {
    useAppStore
      .getState()
      .setError(
        `Could not ask about this document's redaction marks, so nothing was saved. ${describeError(error)}`
      );
    return false;
  }
}

/**
 * What every save awaits before it writes: any change still being made is
 * whole, the gates are passed, and nothing began while they were being asked.
 * `leaving` says the tab or the program closes next, which some questions must mention.
 */
export async function readyToSave(
  docId: string,
  leaving: Departure | null = null
): Promise<boolean> {
  await whenSettled(docId, 'saving');
  if (!(await runSaveGates(docId, leaving))) return false;
  await whenSettled(docId, 'saving');
  return true;
}

export async function runSaveGates(
  docId: string,
  leaving: Departure | null = null
): Promise<boolean> {
  // Form answers first: they are non-destructive and never raise a dialog,
  // and the flatten/redact steps that follow work on the committed bytes.
  // A paragraph still open in the editor is typed work too; a refused edit holds the save.
  if (!(await commitOpenParagraph())) return false;
  const drawn = pendingMarkCount(docId);
  if (!(await commitFormValuesFor(docId))) return false;
  // Writing an answer clears a mark drawn over it. With the mark gone the question
  // about marks would not be asked, and the file would be saved unredacted.
  if (pendingMarkCount(docId) < drawn) {
    useAppStore.getState().setError(MARKS_CLEARED_BY_ANSWERS, docId);
    return false;
  }
  if (!(await flattenSignaturesFor(docId))) return false;
  // After the steps above: they are what can take a digital signature out at save time.
  if (!(await signedSaveGate(docId))) return false;
  return redactionGate(docId, leaving);
}
