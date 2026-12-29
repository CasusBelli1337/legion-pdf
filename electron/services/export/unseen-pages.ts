/**
 * Which glyphs of the document being exported nobody can see, read once per
 * export with the rule Remove hidden information uses (R3-H2). Layouts and
 * pdf.js text are then lined up with these boxes (core/export/unseen-text.ts).
 * A document that cannot be read for this at all is not exported (`readUnseen`).
 */

import type { PDFDocument } from 'pdf-lib';
import { shownFrame } from '@core/page-frame';
import {
  inDoubtNote,
  leftOutNote,
  uncheckedNote,
  withoutUnseenRuns,
} from '@core/export/unseen-text';
import { loadPdf } from '@core/ops/pdf-io';
import { bookOf } from '@core/ops/scrub-render-book';
import { unseenGlyphs } from '@core/ops/scrub-text-unseen';
import type { PageLayout, PdfPoint, PdfRect } from '@shared/types';
import type { UnseenPage } from '@shared/unseen-text';
import { asUnseenPage, unreadablePage } from './unseen-reader';

export interface UnseenPages {
  boxesOn(page: number): readonly PdfRect[];
  /** Glyphs the rule could not judge: exported, and named in the receipt. */
  doubtfulOn(page: number): readonly PdfRect[];
  /** The page's visible corner (crop box within media box): where layouts measure from. */
  originOf(page: number): { x: number; y: number };
  /** Pages that could not be checked; their text is exported as it is. */
  unchecked: number[];
}

const NONE: readonly PdfRect[] = [];

/** Every page's unseen glyphs; a document that cannot be read has every page unchecked. */
export async function unseenPagesOf(bytes: Uint8Array): Promise<UnseenPage[]> {
  try {
    // What a Remove hidden information look drew of these same bytes this session is used here too.
    const found = await unseenGlyphs(await loadPdf(bytes, 'document'), bookOf(bytes));
    return found.map(asUnseenPage);
  } catch {
    const count = await loadPdf(bytes)
      .then((document) => document.getPageCount())
      .catch(() => 0);
    return Array.from({ length: count }, (_value, index) => unreadablePage(index + 1));
  }
}

/**
 * Where a page's layout is measured from: the visible corner (crop box within
 * media box). Measured when a page is exported, so one page whose boxes make
 * no sense does not stop an export of the others.
 */
function cornerFinder(document: PDFDocument): (page: number) => PdfPoint {
  const pages = document.getPages();
  return (number) => {
    const page = pages[number - 1];
    // A corner that is only guessed puts the hidden words' places beside the words.
    if (page === undefined) throw new Error(HIDDEN_CHECK_FAILED);
    const { x, y } = shownFrame(page).crop;
    return { x, y };
  };
}

export const HIDDEN_CHECK_FAILED =
  'This document could not be checked for hidden words, so nothing was exported. ' +
  'Export it as pictures instead: they show only what the page shows.';

/**
 * What an export to Word or text needs to leave hidden words out. A single page that
 * cannot be judged is exported and named in the receipt; when the check cannot be made at
 * all the export stops. It used to go on: another reader could still read the words, and
 * hidden ones went out with no word about it.
 */
export async function readUnseen(bytes: Uint8Array): Promise<UnseenPages> {
  const checked = async () => {
    const document = await loadPdf(bytes, 'document');
    const glyphs = await unseenGlyphs(document, bookOf(bytes));
    return { found: glyphs.map(asUnseenPage), originOf: cornerFinder(document) };
  };
  const { found, originOf } = await checked().catch((cause: unknown) => {
    throw new Error(HIDDEN_CHECK_FAILED, { cause });
  });
  const boxes = new Map(found.map((page) => [page.page, page.boxes]));
  const doubts = new Map(found.map((page) => [page.page, page.doubtful]));
  return {
    boxesOn: (page) => boxes.get(page) ?? NONE,
    doubtfulOn: (page) => doubts.get(page) ?? NONE,
    originOf,
    unchecked: found.filter((page) => page.unreadable).map((page) => page.page),
  };
}

/** The layouts (in `pages` order) without the runs nobody can see, and the receipt's sentences. */
export function leaveOutUnseen(
  layouts: readonly PageLayout[],
  pages: readonly number[],
  unseen: UnseenPages
): { layouts: PageLayout[]; notes: string[] } {
  const passages = new Map<number, number>();
  const doubts = new Map<number, number>();
  const kept = layouts.map((layout, index) => {
    const page = pages[index] ?? index + 1;
    const origin = unseen.originOf(page);
    const result = withoutUnseenRuns(layout, unseen.boxesOn(page), origin, unseen.doubtfulOn(page));
    passages.set(page, result.leftOut);
    doubts.set(page, result.inDoubt);
    return result.layout;
  });
  const checked = new Set(pages);
  const notes = [
    leftOutNote(passages),
    inDoubtNote(doubts),
    uncheckedNote(unseen.unchecked.filter((page) => checked.has(page))),
  ].filter((note): note is string => note !== null);
  return { layouts: kept, notes };
}
