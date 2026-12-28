/**
 * Gathering the numbers in a page's top and bottom margins that MAY be its
 * page number. What makes one trusted is in printed-page.ts; this file is the
 * geometry: which text is in a margin at all, and where one stretch of margin
 * text ends and the next begins.
 */

import type { PageSize, PdfRect } from '@shared/types';
import { centerX, centerY, rightOf } from './item-geometry';
import type { PositionedItem } from './item-geometry';
import { MAX_LINE_NUMBER, inColumnBand, lineSpacingOf } from './line-columns';
import type { LineNumberColumn } from './line-columns';
import { readStretch } from './printed-page';
import type { NumberBand, PageNumberCandidate, Reading } from './printed-page';

/** How far in from the top or bottom edge a printed page number is looked for. */
const EDGE_BAND = 0.12;

/** Within this band the candidate is unmistakably page furniture. */
const DEEP_BAND = 0.06;

/** A blank wider than this many type sizes separates two stretches of text. */
const STRETCH_GAP = 2;

/** Baselines within this share of the type size are one line of a margin. */
const BASELINE_SLACK = 0.3;

/**
 * Margin text by baseline, each line left to right. Stricter than the body's
 * line grouping: a page number sits a few points off the footer title beside
 * it, and reading the two as one line would lose the number.
 */
function marginLines(items: readonly PositionedItem[]): PositionedItem[][] {
  const lines: PositionedItem[][] = [];
  for (const item of [...items].sort((a, b) => b.box.y - a.box.y)) {
    const slack = BASELINE_SLACK * Math.max(item.box.height, 1);
    const line = lines.find((group) => Math.abs((group[0]?.box.y ?? 0) - item.box.y) <= slack);
    if (line === undefined) lines.push([item]);
    else line.push(item);
  }
  return lines.map((line) => line.sort((a, b) => a.box.x - b.box.x));
}

/** One line of a margin cut where the blanks are wide: each piece is read whole. */
function stretchesOf(line: readonly PositionedItem[]): PositionedItem[][] {
  const stretches: PositionedItem[][] = [];
  let previous: PositionedItem | undefined;
  for (const item of line) {
    const gap = previous === undefined ? 0 : item.box.x - rightOf(previous.box);
    const current = stretches.at(-1);
    if (current === undefined || gap > STRETCH_GAP * Math.max(item.box.height, 1)) {
      stretches.push([item]);
    } else current.push(item);
    previous = item;
  }
  return stretches;
}

function textOf(stretch: readonly PositionedItem[]): string {
  return stretch.map((item) => item.item.str.trim()).join(' ');
}

/** Above line 1 or below the last numbered line: where a margin really is. */
function clearOfColumns(
  y: number,
  band: NumberBand,
  columns: readonly LineNumberColumn[]
): boolean {
  return columns
    .filter((column) => column.quadrant === null && column.entries.length > 0)
    .every((column) => {
      const centres = column.entries.map((entry) => centerY(entry.box));
      const slack = lineSpacingOf(column) * 0.4;
      return band === 'top' ? y > Math.max(...centres) + slack : y < Math.min(...centres) - slack;
    });
}

function bandOf(
  item: PositionedItem,
  size: PageSize,
  columns: readonly LineNumberColumn[]
): NumberBand | null {
  const y = centerY(item.box);
  let band: NumberBand | null = null;
  if (y > size.height * (1 - EDGE_BAND)) band = 'top';
  else if (y < size.height * EDGE_BAND) band = 'bottom';
  if (band === null || !clearOfColumns(y, band, columns)) return null;
  return band;
}

/**
 * Lower is better: distance from the PDF index dominates, then centring, then
 * depth in the margin. A small number a long way from the index is the
 * signature of a stray line number and is pushed to the back.
 */
function scoreOf(reading: Reading, box: PdfRect, size: PageSize, pdfIndex: number): number {
  const distance = Math.abs(reading.value - pdfIndex);
  const offCentre = Math.abs(centerX(box) - size.width / 2) > size.width * 0.15 ? 4 : 0;
  const looksLikeLine = reading.value <= MAX_LINE_NUMBER && distance > 10 ? 8 : 0;
  const edge = Math.min(box.y, size.height - box.y);
  const shallow = edge < size.height * DEEP_BAND ? 0 : 2;
  const said = reading.labelled ? -3 : 0;
  return distance + offCentre + looksLikeLine + shallow + said + reading.penalty;
}

/**
 * A number that continues a line-number column – same x, and a value the
 * column already uses – is that column's last line, not the page number.
 */
function continuesAColumn(
  value: number,
  box: PdfRect,
  columns: readonly LineNumberColumn[]
): boolean {
  return columns.some(
    (column) =>
      Math.abs(centerX(box) - (column.xMin + column.xMax) / 2) < 20 &&
      column.entries.some((entry) => entry.value === value)
  );
}

interface Margin {
  band: NumberBand;
  items: PositionedItem[];
}

function marginsOf(
  items: readonly PositionedItem[],
  size: PageSize,
  columns: readonly LineNumberColumn[]
): Margin[] {
  const margins: Margin[] = [
    { band: 'top', items: [] },
    { band: 'bottom', items: [] },
  ];
  for (const item of items) {
    if (item.item.str.trim() === '') continue;
    const band = bandOf(item, size, columns);
    margins.find((margin) => margin.band === band)?.items.push(item);
  }
  return margins;
}

function candidateOf(
  stretch: readonly PositionedItem[],
  band: NumberBand,
  page: { size: PageSize; pdfIndex: number; columns: readonly LineNumberColumn[] }
): PageNumberCandidate | null {
  const reading = readStretch(textOf(stretch));
  if (reading === null) return null;
  const holders = stretch.filter((item) => item.item.str.includes(String(reading.value)));
  const carrier = reading.penalty === 0 ? holders[0] : holders.at(-1);
  if (carrier === undefined) return null;
  if (inColumnBand(carrier.box, page.columns)) return null;
  if (continuesAColumn(reading.value, carrier.box, page.columns)) return null;
  return {
    value: reading.value,
    band,
    labelled: reading.labelled,
    // A number that only ends a longer line is left in that line.
    itemIndices: reading.penalty === 0 ? [carrier.itemIndex] : [],
    score: scoreOf(reading, carrier.box, page.size, page.pdfIndex),
  };
}

/** Every number in the top and bottom margins that may be the page number, likeliest first. */
export function pageNumberCandidates(
  items: readonly PositionedItem[],
  size: PageSize,
  pdfIndex: number,
  columns: readonly LineNumberColumn[]
): PageNumberCandidate[] {
  const candidates: PageNumberCandidate[] = [];
  for (const margin of marginsOf(items, size, columns)) {
    for (const stretch of marginLines(margin.items).flatMap(stretchesOf)) {
      const candidate = candidateOf(stretch, margin.band, { size, pdfIndex, columns });
      if (candidate !== null) candidates.push(candidate);
    }
  }
  return candidates.sort((a, b) => a.score - b.score);
}
