/**
 * Drawing every page onto the print sheet. A page too large to draw
 * (lib/page-guard.ts) is left out rather than failing the whole print: the
 * rest of the document prints, and the footer says once which pages are
 * missing and why (`sheetNotice`).
 */

import { countOf } from '@shared/plural';
import { pagesLeftOutMessage } from '@shared/size-limits';
import { PageTooLargeError } from '../../lib/page-guard';
import { mixedSizeNotice } from './print-layout';
import type { PrintPageSize } from './print-layout';

export interface DrawnPage {
  url: string;
  /** The page box in points, /Rotate applied – what the paper must match. */
  size: PrintPageSize;
}

export interface DrawnSheet {
  /** One per printed page, in document order. */
  urls: string[];
  sizes: PrintPageSize[];
  /** Pages too large to draw, which the sheet goes without. */
  leftOut: number[];
}

export interface SheetSteps {
  draw(page: number): Promise<DrawnPage>;
  /** Before each page: the progress readout. */
  before(page: number): void;
  /** After each page: the sheet so far. May throw to stop. */
  after(sheet: DrawnSheet): void;
}

async function drawOrLeaveOut(steps: SheetSteps, page: number): Promise<DrawnPage | null> {
  try {
    return await steps.draw(page);
  } catch (error) {
    if (error instanceof PageTooLargeError) return null;
    throw error;
  }
}

/** Every page of a `total`-page document drawn, or left out and named; nothing lost unsaid. */
export async function drawSheet(total: number, steps: SheetSteps): Promise<DrawnSheet> {
  const sheet: DrawnSheet = { urls: [], sizes: [], leftOut: [] };
  for (let page = 1; page <= total; page += 1) {
    steps.before(page);
    const drawn = await drawOrLeaveOut(steps, page);
    if (drawn === null) sheet.leftOut.push(page);
    else {
      sheet.urls.push(drawn.url);
      sheet.sizes.push(drawn.size);
    }
    steps.after(sheet);
  }
  if (sheet.urls.length + sheet.leftOut.length !== total) {
    throw new Error(
      `Only ${sheet.urls.length} of ${countOf(total, 'page')} could be prepared for printing.`
    );
  }
  // Nothing at all to print: the reason is the answer, not an empty dialog.
  if (sheet.urls.length === 0 && sheet.leftOut.length > 0) {
    throw new Error(pagesLeftOutMessage(sheet.leftOut) ?? 'That document has no pages to print.');
  }
  return sheet;
}

/** The footer's one note once the sheet is ready: pages left out first, then mixed sizes. */
export function sheetNotice(sheet: Pick<DrawnSheet, 'sizes' | 'leftOut'>): string | null {
  const notes = [pagesLeftOutMessage(sheet.leftOut), mixedSizeNotice(sheet.sizes)];
  const said = notes.filter((note): note is string => note !== null);
  return said.length === 0 ? null : said.join(' ');
}
