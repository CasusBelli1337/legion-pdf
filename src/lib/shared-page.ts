/**
 * Rules for drawing from a pdf.js document that somebody else is also using.
 */

import type { AnnotationStorage } from 'pdfjs-dist/types/src/display/annotation_storage';

interface CleanablePage {
  cleanup(): boolean;
}

const readers = new WeakMap<object, number>();

/**
 * Runs `work` as one of the page's readers. `cleanup()` empties the page's
 * decoded pictures, and pdf.js only knows about draws in progress: a layout
 * reader still collecting those pictures would lose them.
 */
export async function readingPage<T>(page: object, work: () => Promise<T>): Promise<T> {
  readers.set(page, (readers.get(page) ?? 0) + 1);
  try {
    return await work();
  } finally {
    readers.set(page, (readers.get(page) ?? 1) - 1);
  }
}

/** Frees what pdf.js keeps for a drawn page, unless another reader still needs it. */
export function cleanUpPage(page: CleanablePage & object): void {
  if ((readers.get(page) ?? 0) === 0) page.cleanup();
}

type Storage = Pick<AnnotationStorage, 'remove' | 'setValue'> & Iterable<[string, unknown]>;

/**
 * Starts a draw that sees ONLY "these notes are hidden" in the document's
 * annotation storage, then puts the storage back. The viewer keeps typed form
 * answers there, which must not reach the picture, and a note left marked
 * hidden would go missing elsewhere. pdf.js reads the storage before `start`
 * returns, so nothing else can run in between.
 */
export function startWithNotesHidden<T>(
  storage: Storage,
  noteIds: readonly string[],
  start: () => T
): T {
  const before = [...storage];
  for (const [id] of before) storage.remove(id);
  for (const id of noteIds) storage.setValue(id, { noView: true });
  try {
    return start();
  } finally {
    for (const id of noteIds) storage.remove(id);
    for (const [id, value] of before) storage.setValue(id, value as object);
  }
}
