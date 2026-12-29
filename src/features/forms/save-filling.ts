/**
 * The moment typed form answers become part of the file: saving (or printing).
 *
 * Unlike signature flattening this is not a point of no return — a committed
 * field is still a field, editable tomorrow — so no confirmation is raised.
 * The commit is all-or-nothing in core (every value lands or the op throws),
 * and a failure stops the save: writing the file WITHOUT the answers the
 * attorney can see on screen is exactly the silent loss this app refuses.
 */

import { countOf } from '@shared/plural';
import { whileChanging } from '@renderer/app/document-work';
import { getSessionBytes, useAppStore } from '@renderer/app/store';
import { describeError } from '@renderer/lib/describe-error';
import { editsFor, hasPendingFormEdits, useFormStore } from './form-store';
import type { FieldEdits } from './form-store';

const writing = new Map<string, FieldEdits>();
/** What the last finished write put into each document, and the bytes it made. */
const lastWrites = new Map<string, { bytes: Uint8Array | undefined; written: FieldEdits }>();

/**
 * The answers a save has just put into the file. None once anything else has changed the
 * document, and none while another write is under way: then the same value typed again is
 * a correction, and dropping it left the answer the attorney had taken back in the file.
 */
export function answersJustWritten(docId: string): FieldEdits {
  const last = lastWrites.get(docId);
  if (last === undefined || writing.has(docId)) return {};
  return last.bytes === getSessionBytes(docId) ? last.written : {};
}

/** A value from the old bytes can be a new answer while those bytes are being replaced. */
export function answersBeingWritten(docId: string): FieldEdits | undefined {
  return writing.get(docId);
}

export function requireWrittenAnswers(docId: string): void {
  if (hasPendingFormEdits(docId)) {
    throw new Error('You changed a form answer while it was being written. Try the action again.');
  }
}

/**
 * Writes one document's typed answers into its bytes and throws when they will
 * not go. Called straight, inside the work of a change that takes fields or
 * pages away or copies them out (Flatten, Delete, Extract, Split, Combine): an
 * answer still waiting then has no field left to be written into, and used to
 * be lost from the page and to stop every later save.
 *
 * Save can finish with the answers it already wrote and leave new ones pending.
 */
export async function writeTypedAnswers(docId: string, keepNewer = false): Promise<void> {
  if (writing.has(docId)) throw new Error('Form answers are already being written. Try again.');
  const written = editsFor(docId);
  const values = Object.entries(written).map(([name, value]) => ({ name, value }));
  if (values.length === 0) return;
  writing.set(docId, written);
  try {
    await window.librarius.ops.fillForm(docId, { values });
    const session = await window.librarius.file.read(docId);
    useAppStore.getState().replaceSession(session);
    lastWrites.set(docId, { bytes: getSessionBytes(docId), written });
    useFormStore.getState().clearWritten(docId, written);
  } finally {
    writing.delete(docId);
  }
  if (!keepNewer) requireWrittenAnswers(docId);
}

/** True when the save may proceed; false stopped it. `outcome` ends the sentence when it did. */
export async function commitFormValuesFor(
  docId: string,
  outcome = 'nothing was saved'
): Promise<boolean> {
  const count = Object.keys(editsFor(docId)).length;
  if (count === 0) return true;

  const store = useAppStore.getState();
  const label = `Writing ${countOf(count, 'form answer')} into the document`;
  try {
    await whileChanging(docId, label, () => {
      store.setBusy(label);
      return writeTypedAnswers(docId, true);
    });
    return true;
  } catch (error) {
    store.setError(
      `The form answers could not be written into the document, so ${outcome}. ${describeError(error)}`
    );
    return false;
  } finally {
    store.setBusy(null);
  }
}
