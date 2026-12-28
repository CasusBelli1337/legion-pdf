/**
 * "What on this page can be edited?" — every paragraph `findBlock` would open,
 * found in one reading of the page, so the Edit tool can outline them all
 * before the attorney clicks anything.
 *
 * The paragraphs come from the same line grouping and the same paragraph walk a
 * click uses, and each one carries the point that opens it: an outline is a
 * promise that clicking inside it edits THAT paragraph, so the promise is kept
 * by construction rather than by two pieces of code agreeing.
 *
 * What a click would refuse is simply not here: invisible recognised text over
 * a scan never forms a line, and text inside a form XObject is not among the
 * page's own glyphs. A page with nothing to outline says which of those it is.
 */

import type { PDFDocument } from 'pdf-lib';
import type { PageTextBlocks, TextBlockOutline } from '@shared/types';
import { decoderFor, readPageText, type PageText } from './inspect-text';
import { inkBoundsOf } from './ink-bounds';
import { lineNumbersOf } from './line-numbers';
import { paragraphAround } from './paragraphs';
import { fromFrame, groupLines, type PlacedGlyph, type TextLine } from './text-lines';

/** Pages set text in one direction, or two on a sideways exhibit; more is noise. */
const MAX_DIRECTIONS = 4;
const ANGLE_STEP = 0.02;

function isVisible(glyph: PlacedGlyph): boolean {
  return glyph.renderMode !== 3 && glyph.renderMode !== 7 && glyph.size > 0;
}

/** The directions text runs in on this page, most glyphs first. */
function directionsOf(glyphs: readonly PlacedGlyph[]): number[] {
  const counts = new Map<number, { angle: number; count: number }>();
  for (const glyph of glyphs) {
    const key = Math.round(glyph.angle / ANGLE_STEP);
    const entry = counts.get(key) ?? { angle: glyph.angle, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_DIRECTIONS)
    .map((entry) => entry.angle);
}

/** A point on the line a click there is certain to resolve to. */
function anchorOf(line: TextLine, angle: number): TextBlockOutline['anchor'] {
  const reach = Math.min(line.size * 0.3, (line.end - line.start) / 2);
  return fromFrame({ along: line.start + reach, across: line.baseline + line.size * 0.3 }, angle);
}

/** The paragraphs of text running one way, top to bottom, each line used once. */
function blocksAlong(lines: readonly TextLine[], angle: number): TextBlockOutline[] {
  const taken = new Set<number>();
  const blocks: TextBlockOutline[] = [];
  // Nobody edits a pleading's line numbers, and twenty-eight dashed boxes down the margin
  // would bury the paragraphs that can be edited. A click on one still opens it.
  const numbering = lineNumbersOf(lines);
  lines.forEach((seed, index) => {
    if (taken.has(index)) return;
    const members = paragraphAround(lines, index);
    for (const member of members) taken.add(member);
    if (members.every((member) => numbering.has(lines[member] ?? seed))) return;
    blocks.push({
      rect: inkBoundsOf(members.flatMap((member) => lines[member] ?? [])),
      anchor: anchorOf(seed, angle),
      angle: (angle * 180) / Math.PI,
    });
  });
  return blocks;
}

function whyNothing(pageText: PageText): PageTextBlocks['uneditable'] {
  if (pageText.glyphs.some((glyph) => !isVisible(glyph))) return 'scan';
  if (pageText.scan.nested.length > 0) return 'graphic';
  return 'blank';
}

/** Every editable paragraph on a page that has already been read. */
export function listBlocks(pageText: PageText): PageTextBlocks {
  const visible = pageText.glyphs.filter(isVisible);
  const decode = decoderFor(pageText.codecs);
  const blocks = directionsOf(visible).flatMap((angle) =>
    blocksAlong(groupLines(visible, angle, decode), angle)
  );
  return {
    page: pageText.pageNumber,
    blocks,
    uneditable: blocks.length > 0 ? 'none' : whyNothing(pageText),
  };
}

export async function listTextBlocks(
  document: PDFDocument,
  pageNumber: number
): Promise<PageTextBlocks> {
  const pageCount = document.getPageCount();
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pageCount) {
    throw new RangeError(
      `This document has pages 1 through ${pageCount}; there is no page ${pageNumber}.`
    );
  }
  return listBlocks(await readPageText(document, pageNumber));
}
