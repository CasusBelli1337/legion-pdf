/**
 * The old words outside the page's drawn text, after Edit text or Cover and
 * retype: a bookmark that still says the heading, a destination named after it,
 * a link's or a field's tooltip that quotes it (copy-holders.ts lists where).
 *
 * The rule is the one the attorney can trust: a bookmark that said EXACTLY the
 * old heading follows the heading's edit, and the receipt says so. Anything
 * else is never changed silently – it is named in the receipt and offered
 * ("Update it", "Remove from the bookmark"), and changed only by
 * `setWordCopies` when the attorney asks.
 */

import { PDFHexString, PDFName } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import { isWordChar } from '@shared/text-fold';
import type { WordCopies, WordCopy, WordCopyKind } from '@shared/types';
import { allHolders, holdersOnPage, type Holder } from './copy-holders';
import { destinationNames, freeName, renameDestination } from './copy-destinations';
import { holdsPhrase, replacePhrase, sameWords, tidy } from './copy-match';
import type { ReplacedPhrase } from './copy-phrases';

/** A title longer than this is not a heading's bookmark; it is not followed by itself. */
const LONGEST_TITLE = 300;

/** What an edit or a cover did to one page's words. */
export interface CopyQuestion {
  page: number;
  /** The paragraph as it was and as it is now – Edit text only. */
  paragraph?: { old: string; new: string };
  /** The words taken away, each with what replaced it ('' when nothing did). */
  phrases: readonly ReplacedPhrase[];
}

/** A copy's words changed or cut out, or null when it holds none of them. */
function changedText(holder: Holder, question: CopyQuestion): string | null {
  if (question.paragraph !== undefined && sameWords(holder.text, question.paragraph.old)) {
    return tidy(question.paragraph.new);
  }
  let text = holder.text;
  for (const phrase of question.phrases) {
    if (holdsPhrase(text, phrase.old)) text = replacePhrase(text, phrase.old, phrase.new);
  }
  return text === holder.text ? null : text;
}

const hasWords = (text: string): boolean => [...text].some((char) => isWordChar(char));

/** What the copy would say, made fit for where it is written. */
function fitted(kind: WordCopyKind, text: string, page: number, names: Set<string>): string {
  if (kind === 'bookmark') return hasWords(text) ? text : `Page ${page}`;
  if (kind !== 'destination') return text;
  const name = freeName(hasWords(text) ? text : `page-${page}`, names);
  names.add(name);
  return name;
}

/** Follows the heading by itself: a bookmark that said exactly the old paragraph. */
function followsHeading(holder: Holder, question: CopyQuestion, proposed: string): boolean {
  const { paragraph } = question;
  return (
    holder.kind === 'bookmark' &&
    paragraph !== undefined &&
    sameWords(holder.text, paragraph.old) &&
    hasWords(proposed) &&
    proposed.length <= LONGEST_TITLE
  );
}

/** Which copies on the page still hold the words, split into those that follow and those offered. */
export function findWordCopies(document: PDFDocument, question: CopyQuestion): WordCopies {
  const names = destinationNames(document);
  const copies: WordCopies = { updated: [], left: [] };
  for (const holder of holdersOnPage(document, question.page)) {
    const changed = changedText(holder, question);
    if (changed === null) continue;
    const proposed = fitted(holder.kind, changed, question.page, names);
    const copy: WordCopy = { kind: holder.kind, id: holder.id, text: holder.text, proposed };
    if (followsHeading(holder, question, proposed)) copies.updated.push(copy);
    else copies.left.push(copy);
  }
  return copies;
}

/** The copy changed since it was offered, or is gone: nothing is changed. */
export class StaleCopyError extends Error {
  override name = 'StaleCopyError';
}

function setText(holder: Holder, text: string): void {
  if (holder.dict === undefined || holder.key === undefined) return;
  if (text === '') holder.dict.delete(PDFName.of(holder.key));
  else holder.dict.set(PDFName.of(holder.key), PDFHexString.fromText(text));
}

const STALE =
  'That bookmark or tooltip has changed since it was offered, so nothing was changed. ' +
  'Look at it in the Bookmarks panel.';

/** Writes each change, after checking the copy still says what was offered. */
export function applyWordCopies(
  document: PDFDocument,
  changes: ReadonlyArray<Pick<WordCopy, 'kind' | 'id' | 'text' | 'proposed'>>
): number {
  const holders = allHolders(document);
  const targets = changes.map((change) => {
    const holder = holders.find((each) => each.kind === change.kind && each.id === change.id);
    if (holder === undefined || holder.text !== change.text) throw new StaleCopyError(STALE);
    return { holder, text: change.proposed };
  });
  for (const { holder, text } of targets) {
    if (holder.kind === 'destination') renameDestination(document, holder.text, text);
    else setText(holder, text);
  }
  return targets.length;
}
