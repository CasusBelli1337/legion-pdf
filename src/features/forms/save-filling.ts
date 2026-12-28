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
import { useAppStore } from '@renderer/app/store';
import { describeError } from '@renderer/lib/describe-error';
import { editsFor, useFormStore } from './form-store';

/**
 * Writes one document's typed answers into its bytes and throws when they will
 * not go. Called straight, inside the work of a change that takes fields or
 * pages away or copies them out (Flatten, Delete, Extract, Split, Combine): an
 * answer still waiting then has no field left to be written into, and used to
 * be lost from the page and to stop every later save.
 */
export async function writeTypedAnswers(docId: string): Promise<void> {
  const answers = Object.entries(editsFor(docId));
  if (answers.length === 0) return;
  const values = answers.map(([name, value]) => ({ name, value }));
  await window.librarius.ops.fillForm(docId, { values });
  useFormStore.getState().clearDocument(docId);
  useAppStore.getState().replaceSession(await window.librarius.file.read(docId));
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
      return writeTypedAnswers(docId);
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
