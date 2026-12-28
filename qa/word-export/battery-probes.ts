/// <reference types="node" />
/**
 * Both editing probes over one exported .docx: a sentence typed into a
 * paragraph, and a sentence deleted from it, each rendered in Word again and
 * read against the first rendering (battery-edit.ts).
 */

import { copyFile, writeFile } from 'node:fs/promises';
import { probeOf, withProbeSentence, withoutProbeSentence } from './battery-edit';
import type { EditProbe } from './battery-edit';
import { wordsOf } from './bbox';
import { renderCached } from './render-cache';

export interface Probes {
  edit: EditProbe | null;
  cut: EditProbe | null;
}

/** Both probes: a sentence typed in, and a sentence deleted, each rendered again. */
export async function editProbes(docx: Uint8Array, out: string, cache: string): Promise<Probes> {
  if (process.env.WORD_BATTERY_EDIT === '0') return { edit: null, cut: null };
  const before = await wordsOf(`${out}.word.pdf`);
  const typed = await withProbeSentence(docx);
  if (typed === null) return { edit: null, cut: null };
  await writeFile(`${out}.edited.docx`, typed);
  await copyFile(await renderCached(`${out}.edited.docx`, cache), `${out}.edited.pdf`);
  const edit = probeOf(before, await wordsOf(`${out}.edited.pdf`));
  const deleted = await withoutProbeSentence(docx);
  if (deleted === null || edit.page === null) return { edit, cut: null };
  await writeFile(`${out}.cut.docx`, deleted);
  await copyFile(await renderCached(`${out}.cut.docx`, cache), `${out}.cut.pdf`);
  return { edit, cut: probeOf(before, await wordsOf(`${out}.cut.pdf`), edit.page) };
}
