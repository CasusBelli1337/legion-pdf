/**
 * One function per Organize Pages action. Each calls the typed bridge and
 * returns the sentence the panel shows afterwards, so every button reports what
 * actually happened ("Deleted 2 pages. 10 left.") instead of going quiet.
 */

import { countOf, digits } from '@shared/plural';
import type { MergeSource } from '@shared/types';
import { useAppStore } from '../../app/store';
import { renamedFieldsSentence } from '../combine/combine-messages';
import { requireWrittenAnswers, writeTypedAnswers } from '../forms/save-filling';
import { clearedToLeave } from '../redact/leave-guard';
import { refuseMarkedSources } from '../redact/marked-sources';
import { LONG_JOBS, clearedForLongJob, pageCountOf } from './long-job';
import { openNewDocuments } from './new-documents';
import { flattenReceipt } from './production-receipts';

/** The page op did not run: the document carries redaction marks that are not applied. */
const NOT_LEFT = 'Nothing was changed.';

/** The op's own sentences (a page that could not be read exactly) after the receipt. */
function withNotes(sentence: string, notes: readonly string[]): string {
  return notes.length === 0 ? sentence : `${sentence} ${notes.join(' ')}`;
}

export async function rotatePages(
  docId: string,
  pages: number[],
  direction: 'clockwise' | 'counter-clockwise'
): Promise<string> {
  const degrees = direction === 'clockwise' ? 90 : 270;
  await window.librarius.ops.rotate(docId, { pages, degrees });
  return `Turned ${countOf(pages.length, 'page')} ${direction}.`;
}

export async function deletePages(docId: string, pages: number[]): Promise<string> {
  await writeTypedAnswers(docId);
  const result = await window.librarius.ops.delete(docId, { pages });
  return withNotes(
    `Deleted ${countOf(pages.length, 'page')}. ${digits(result.pagesOut)} left.`,
    result.detail.notes
  );
}

export async function extractPages(
  docId: string,
  pages: number[],
  removeFromSource: boolean
): Promise<string> {
  // Read before the new tab takes the foreground: the receipt lands there and
  // must name the document the pages came FROM.
  if (!(await clearedToLeave(docId, 'extract'))) return NOT_LEFT;
  await writeTypedAnswers(docId);
  const source = useAppStore.getState().sessions.find((item) => item.id === docId)?.fileName;
  const result = await window.librarius.ops.extract(docId, { pages, removeFromSource });
  await openNewDocuments([result.detail.docId], docId);
  const tail = removeFromSource ? ` They were deleted from ${source ?? 'the original'}.` : '';
  return withNotes(
    `Pulled ${countOf(result.pagesOut, 'page')} into a new tab.${tail}`,
    result.detail.notes
  );
}

export async function insertBlankPage(docId: string, atPage: number): Promise<string> {
  const result = await window.librarius.ops.insertBlank(docId, { atPage, count: 1 });
  return `Added a blank page at page ${atPage}. The document now has ${countOf(result.pagesOut, 'page')}.`;
}

export async function insertPagesFromFile(
  docId: string,
  atPage: number,
  sourceFilePath: string
): Promise<string> {
  refuseMarkedSources([{ filePath: sourceFilePath }], 'insert its pages');
  const result = await window.librarius.ops.insertFrom(docId, { atPage, sourceFilePath });
  const added = result.pagesOut - result.pagesIn;
  const inserted = `Inserted ${countOf(added, 'page')} at page ${atPage}.`;
  const sentence = [inserted, renamedFieldsSentence(result.detail.fieldsRenamed)]
    .filter(Boolean)
    .join(' ');
  return withNotes(sentence, result.detail.notes);
}

export async function reorderPages(docId: string, order: number[]): Promise<string> {
  await window.librarius.ops.reorder(docId, { order });
  return 'Pages rearranged.';
}

export async function splitDocument(docId: string, ranges: string[]): Promise<string> {
  if (!(await clearedToLeave(docId, 'split'))) return NOT_LEFT;
  await writeTypedAnswers(docId);
  const result = await window.librarius.ops.split(docId, { ranges });
  await openNewDocuments(result.detail.partDocIds, docId);
  const parts = result.detail.partDocIds.length;
  return withNotes(
    `Split into ${countOf(parts, 'document')}, each in its own tab.`,
    result.detail.notes
  );
}

export async function combineDocuments(sources: MergeSource[]): Promise<string> {
  refuseMarkedSources(sources, 'combine');
  for (const { docId } of sources) {
    if (docId !== undefined) await writeTypedAnswers(docId);
  }
  for (const { docId } of sources) {
    if (docId !== undefined) requireWrittenAnswers(docId);
  }
  refuseMarkedSources(sources, 'combine');
  const result = await window.librarius.ops.merge({ sources, preserveBookmarks: true });
  await openNewDocuments([result.detail.docId]);
  const made = `Combined ${countOf(sources.length, 'file')} into one ${digits(result.pagesOut)}-page document in a new tab.`;
  const sentence = [made, renamedFieldsSentence(result.detail.fieldsRenamed)]
    .filter(Boolean)
    .join(' ');
  return withNotes(sentence, result.detail.notes);
}

/**
 * Flatten through the caller's runner (the footer's runDocumentOp, or the
 * Organize panel's own), so the busy line and the receipt land where the caller
 * shows them. It goes over every page, so a long document says so first.
 */
export async function flattenDocumentWith(
  docId: string,
  run: (work: () => Promise<string>) => unknown
): Promise<void> {
  if (!(await clearedForLongJob(docId, pageCountOf(docId), LONG_JOBS.flatten))) return;
  await run(async () => {
    await writeTypedAnswers(docId);
    return flattenReceipt((await window.librarius.ops.flatten(docId, {})).detail);
  });
}
