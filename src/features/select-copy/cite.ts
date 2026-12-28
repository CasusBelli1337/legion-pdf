/**
 * The record cite an attorney would otherwise type by hand: "(5:10-15)".
 *
 * Both halves come off the PAGE. The page is the number printed on it – a
 * transcript's page 5 is the file's page 7 once the cover and the index are
 * counted – and the lines are the margin numbers that vertically bound the
 * first and last lines of what was selected.
 *
 * When a page carries no line numbers the cite degrades to "(12)" rather than
 * inventing lines. When the printed number of either end is not CONFIRMED (see
 * printed-page.ts) nothing is guessed: the cite counts the PDF's own pages and
 * says so in the words that get pasted, "(PDF page 7, lines 10-15)". A wrong
 * cite in a brief is worse than one that plainly needs finishing.
 */

import type { CiteRange } from './contract';
import { withCitePrefix } from './cite-prefix';
import { lineNumberFor } from './line-columns';
import type { ClassifiedPage } from './page-classifier';
import { pageNumberForRegion } from './region-plan';
import { linesForPage } from './smart-text';
import type { PageSelection, SelectedLine } from './smart-text';

export type CiteConfidence = 'high' | 'low';

export interface SelectionCite {
  cite: CiteRange | null;
  /** 'low' when the cite counts PDF pages because no printed number was confirmed. */
  confidence: CiteConfidence;
}

interface CiteAnchor {
  /** The confirmed printed number, or null when there is none to trust. */
  printed: number | null;
  pdfPage: number;
  line: number | null;
}

function confirmedNumber(page: ClassifiedPage, line: SelectedLine): number | null {
  const { printedPageNumber, printedNumberConfidence } = page.classification;
  const sheet = printedNumberConfidence === 'high' ? printedPageNumber : null;
  return pageNumberForRegion(page.plan, line.region, sheet);
}

function anchorFor(page: ClassifiedPage, line: SelectedLine): CiteAnchor {
  return {
    printed: confirmedNumber(page, line),
    pdfPage: page.classification.page,
    line: lineNumberFor(line.box, page.columns, line.region),
  };
}

type BareRange = Omit<CiteRange, 'formatted' | 'basis'>;

function side(page: number, line: number | null): string {
  return line === null ? `${page}` : `${page}:${line}`;
}

function bareCite(range: BareRange): string {
  if (range.startPage !== range.endPage) {
    return `(${side(range.startPage, range.startLine)}-${side(range.endPage, range.endLine)})`;
  }
  const lines = [range.startLine, range.endLine].filter((line): line is number => line !== null);
  if (lines.length === 0) return `(${range.startPage})`;
  const low = Math.min(...lines);
  const high = Math.max(...lines);
  return low === high ? `(${range.startPage}:${low})` : `(${range.startPage}:${low}-${high})`;
}

function pdfSide(page: number, line: number | null): string {
  return line === null ? `page ${page}` : `page ${page}, line ${line}`;
}

/** "(PDF page 7, lines 10-15)": the file's own page count, named as such. */
function pdfPageCite(range: BareRange): string {
  const { startPage, startLine, endPage, endLine } = range;
  if (startPage !== endPage) {
    if (startLine === null && endLine === null) return `(PDF pages ${startPage}-${endPage})`;
    return `(PDF ${pdfSide(startPage, startLine)} to ${pdfSide(endPage, endLine)})`;
  }
  const lines = [startLine, endLine].filter((line): line is number => line !== null);
  if (lines.length === 0) return `(PDF page ${startPage})`;
  const low = Math.min(...lines);
  const high = Math.max(...lines);
  const span = low === high ? `line ${low}` : `lines ${low}-${high}`;
  return `(PDF page ${startPage}, ${span})`;
}

/**
 * "(5:10-15)", "(5:10-6:2)", "(12)" – the shapes a brief actually uses, with
 * the document's own source label in front when one is set:
 * "(Hollis Decl. 5:10-15)". `CiteRange.formatted` carries the FINAL string,
 * prefix included, so nothing downstream has to reassemble it.
 */
export function formatCite(
  range: BareRange,
  prefix = '',
  basis: CiteRange['basis'] = 'printed'
): string {
  return withCitePrefix(basis === 'printed' ? bareCite(range) : pdfPageCite(range), prefix);
}

function rangeFrom(start: CiteAnchor, end: CiteAnchor, prefix: string): CiteRange {
  const printed = start.printed !== null && end.printed !== null;
  const bare: BareRange = {
    startPage: start.printed !== null && printed ? start.printed : start.pdfPage,
    startLine: start.line,
    endPage: end.printed !== null && printed ? end.printed : end.pdfPage,
    endLine: end.line,
  };
  const basis = printed ? 'printed' : 'pdf-page';
  return { ...bare, basis, formatted: formatCite(bare, prefix, basis) };
}

function top(line: SelectedLine): number {
  return line.box.y + line.box.height;
}

/**
 * The first and last cited lines of one page: the highest line of the first
 * mini-page read and the lowest of the last. Not the first and last lines
 * READ – a caption's title is read after its parties and ends a line above
 * them, and the cite has to span both blocks.
 */
function anchorsForPage(selection: PageSelection): CiteAnchor[] {
  const lines = linesForPage(selection);
  const opening = lines.filter((line) => line.region === lines[0]?.region);
  const closing = lines.filter((line) => line.region === lines.at(-1)?.region);
  const first = opening.reduce<SelectedLine | undefined>(
    (best, line) => (best === undefined || top(line) > top(best) ? line : best),
    undefined
  );
  const last = closing.reduce<SelectedLine | undefined>(
    (best, line) => (best === undefined || line.box.y < best.box.y ? line : best),
    undefined
  );
  if (first === undefined || last === undefined) return [];
  return [anchorFor(selection.page, first), anchorFor(selection.page, last)];
}

/**
 * The cite for a whole selection. Reading order decides which end is the start,
 * so a drag made upward or backwards still cites forwards. Both ends are cited
 * on ONE basis: a printed number at one end and a PDF count at the other would
 * read as a range it is not.
 */
export function citeForSelection(pages: readonly PageSelection[], prefix = ''): SelectionCite {
  const ordered = [...pages].sort(
    (a, b) => a.page.classification.page - b.page.classification.page
  );
  const anchors = ordered.flatMap(anchorsForPage);
  const start = anchors[0];
  const end = anchors.at(-1);
  if (start === undefined || end === undefined) return { cite: null, confidence: 'low' };
  const cite = rangeFrom(start, end, prefix);
  return { cite, confidence: cite.basis === 'printed' ? 'high' : 'low' };
}
