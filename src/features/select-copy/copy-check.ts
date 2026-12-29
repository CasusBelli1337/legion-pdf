/**
 * Proof that a copy is whole before it reaches the clipboard.
 *
 * A copy that holds part of what was selected looks exactly like one that
 * holds all of it, until the quote is in a brief with a page missing. So the
 * text is counted against the source two ways: every page the selection spans
 * was read, and every letter of body text selected on those pages is in what
 * is about to be pasted. Anything else is refused.
 */

import { copiedSlices } from './copied-slices';
import type { PageSelection } from './smart-text';

/** The copy does not hold everything that was selected. Nothing was put on the clipboard. */
export class PartialCopyError extends Error {
  constructor(detail: string) {
    super(`Only part of the selection could be read, so nothing was copied. ${detail}`);
    this.name = 'PartialCopyError';
  }
}

/** Words nobody can see may be among these. Nothing was put on the clipboard. */
export class UncheckedCopyError extends Error {
  constructor(pages: readonly number[]) {
    const many = pages.length > 1;
    super(
      `Nothing was copied. ${many ? 'Pages' : 'Page'} ${pages.join(', ')} could not be checked for ` +
        'text nobody can see, which would have been copied along with the rest.'
    );
    this.name = 'UncheckedCopyError';
  }
}

/** Every way text reaches the clipboard passes here. */
export function refuseUnchecked(pages: readonly number[]): void {
  if (pages.length > 0) throw new UncheckedCopyError(pages);
}

export interface CopyCount {
  /** Pages the selection spans, first and last included. */
  pages: number;
  firstPage: number;
  lastPage: number;
  lines: number;
  /** Pages in the span with no words to copy: pictures, or scans that were never read. */
  pagesWithoutText: number[];
}

function lettersIn(text: string): number {
  return text.replace(/\s+/g, '').length;
}

/** Every non-blank character of the text the selection copies, straight from the page items. */
export function selectedLetters(pages: readonly PageSelection[]): number {
  let total = 0;
  for (const selection of pages) {
    for (const slice of copiedSlices(selection)) {
      const text = selection.page.positioned[slice.itemIndex]?.item.str ?? '';
      total += lettersIn(text.slice(slice.from, slice.to));
    }
  }
  return total;
}

export interface CopiedLines {
  text: string;
  lines: number;
  /** Line-end hyphens taken out when a broken word was put back together. */
  healedHyphens: number;
  /** Lines of body text on each page that was read, keyed by page. */
  linesByPage: ReadonlyMap<number, number>;
}

function missingPages(pages: readonly PageSelection[], expected: readonly number[]): number[] {
  const read = new Set(pages.map((each) => each.page.classification.page));
  return expected.filter((page) => !read.has(page));
}

/**
 * Throws `PartialCopyError` unless the text holds the whole selection.
 * `expected` is every page the selection spans.
 */
export function verifyCopy(
  pages: readonly PageSelection[],
  expected: readonly number[],
  copied: CopiedLines
): CopyCount {
  const missing = missingPages(pages, expected);
  if (missing.length > 0 || pages.length !== expected.length) {
    throw new PartialCopyError(`Page ${missing[0] ?? '?'} of the selection could not be read.`);
  }
  const source = selectedLetters(pages);
  const landed = lettersIn(copied.text) + copied.healedHyphens;
  if (source !== landed) {
    throw new PartialCopyError(
      `The selection holds ${source} characters and the copy holds ${landed}.`
    );
  }
  const first = expected[0] ?? 0;
  return {
    pages: expected.length,
    firstPage: first,
    lastPage: expected.at(-1) ?? first,
    lines: copied.lines,
    pagesWithoutText: expected.filter((page) => (copied.linesByPage.get(page) ?? 0) === 0),
  };
}
