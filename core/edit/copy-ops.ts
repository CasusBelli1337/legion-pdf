/**
 * The three moments the old words outside the page are dealt with: after
 * Edit text (a bookmark that said exactly the old heading follows it; the rest
 * is offered), after Cover and retype (everything is offered: the attorney is
 * removing words and decides where else they go), and when the attorney takes
 * an offer (`setWordCopies`, proved on the saved bytes).
 */

import type { PDFDocument } from 'pdf-lib';
import type { OpResult, SetWordCopiesRequest, WordCopies, WordCopy } from '@shared/types';
import { finish, loadPdf } from '../ops/pdf-io';
import { allHolders } from './copy-holders';
import { destinationNames } from './copy-destinations';
import { replacedPhrases } from './copy-phrases';
import { applyWordCopies, findWordCopies } from './word-copies';

/** Finds the copies of an edited paragraph's words and updates the ones that follow it. */
export function followEdit(
  document: PDFDocument,
  page: number,
  paragraph: { old: string; new: string }
): WordCopies {
  const phrases = replacedPhrases(paragraph.old, paragraph.new);
  const copies = findWordCopies(document, { page, paragraph, phrases });
  applyWordCopies(document, copies.updated);
  return copies;
}

/** Finds the copies of covered words; none is changed until the attorney says so. */
export function offerCovered(
  document: PDFDocument,
  page: number,
  words: readonly string[]
): WordCopies {
  return findWordCopies(document, { page, phrases: words.map((old) => ({ old, new: '' })) });
}

/** A change that did not land as asked. Raised instead of returning. */
export class CopyNotProvedError extends Error {
  override name = 'CopyNotProvedError';
}

type Change = Pick<WordCopy, 'kind' | 'id' | 'text' | 'proposed'>;

function landed(document: PDFDocument, change: Change): boolean {
  if (change.kind === 'destination') {
    const names = destinationNames(document);
    return names.has(change.proposed) && !names.has(change.text);
  }
  const holder = allHolders(document).find(
    (each) => each.kind === change.kind && each.id === change.id
  );
  return change.proposed === '' ? holder === undefined : holder?.text === change.proposed;
}

async function prove(bytes: Uint8Array, changes: readonly Change[]): Promise<void> {
  const reloaded = await loadPdf(bytes, 'document with updated bookmarks');
  const missed = changes.filter((change) => !landed(reloaded, change));
  if (missed.length === 0) return;
  throw new CopyNotProvedError(
    `${missed.length} of the ${changes.length} changes did not land in the saved file, so none was kept.`
  );
}

/** Changes the copies the attorney chose, each still saying what was offered, and proves it. */
export async function setWordCopies(
  bytes: Uint8Array,
  request: Pick<SetWordCopiesRequest, 'changes'>
): Promise<OpResult<{ changed: number }>> {
  if (request.changes.length === 0) throw new RangeError('There is nothing to change.');
  const document = await loadPdf(bytes);
  const pagesIn = document.getPageCount();
  const changed = applyWordCopies(document, request.changes);
  const result = await finish(
    document,
    pagesIn,
    pagesIn,
    { changed },
    'document with updated bookmarks'
  );
  await prove(result.bytes, request.changes);
  return result;
}
