/**
 * The number PRINTED on the page – the only page number that belongs in a
 * record cite. The PDF's own index is wrong by every cover sheet, proof of
 * service and exhibit tab in the file.
 *
 * A wrong cite is worse than no cite, so a number is only TRUSTED when the
 * pages around it agree: page N here, N+1 on the next page, in the same margin.
 * Everything before that is gathering candidates, and the rules for a candidate
 * are about what it must NOT be:
 *   1. A line number. On pleading paper "28" sits at the foot of the page and
 *      looks exactly like a page number.
 *   2. Part of something longer. "(408)" in "(408) 555-0199" is an area code;
 *      "1200" in "1200 Main Street" is an address; the digits of a date, a
 *      case number, a Bates number or a firm's document id are theirs. A
 *      candidate is therefore read off the whole stretch of text it stands in,
 *      never off one word of it.
 * Transcripts print the number at the top right and pleadings at the foot, so
 * both margins are read.
 */

import { centerY, rightOf } from './item-geometry';
import type { PositionedItem } from './item-geometry';
import type { LineNumberColumn } from './line-columns';

/** The winner has to beat the runner-up by this much to stand alone. */
const DECISIVE_MARGIN = 3;

/** How many pages either side are asked whether the numbering runs on. */
export const NEIGHBOUR_REACH = 3;

export type NumberBand = 'top' | 'bottom';

/** A number in a margin that MAY be the page number. */
export interface PageNumberCandidate {
  value: number;
  band: NumberBand;
  /** The page calls it one: "Page 12", "12 of 40". */
  labelled: boolean;
  /** The item carrying the digits, so the classifier can mark it off. */
  itemIndices: number[];
  /** Lower is likelier. Only ranks candidates of one page against each other. */
  score: number;
}

export interface PrintedNumber {
  value: number | null;
  /** 'high' only when the numbering is confirmed; anything else is not cited. */
  confidence: 'high' | 'low';
  band: NumberBand | null;
  itemIndices: readonly number[];
}

const NONE: PrintedNumber = { value: null, confidence: 'low', band: null, itemIndices: [] };

/** No leading zero: page numbers are not padded, Bates numbers are. */
const DIGITS = '([1-9]\\d{0,3})';
/** A hyphen, an en dash or an em dash. */
const DASH = '\\-\\u2013\\u2014';
const WHOLE = new RegExp(
  `^(page\\s*)?[[(${DASH}\\s]*${DIGITS}[\\])${DASH}\\s]*(of\\s*\\d{1,4})?$`,
  'i'
);
const LABEL_AT_END = new RegExp(`(?:^|\\s)page\\s+${DIGITS}(?:\\s+of\\s+\\d{1,4})?$`, 'i');
/** "OPPOSITION TO MOTION TO STRIKE - 3": a dash that does not join two numbers. */
const DASH_AT_END = new RegExp(`[^\\d\\s]\\s+[${DASH}]\\s*${DIGITS}$`);

/**
 * The page number a WHOLE stretch of margin text is: a bare number, "Page 4",
 * "- 4 -", "[4]", "4 of 37". Anything wordier is not a page number.
 */
export function parsePrintedNumber(text: string): number | null {
  const digits = WHOLE.exec(text.trim())?.[2];
  return digits === undefined ? null : Number.parseInt(digits, 10);
}

export interface Reading {
  value: number;
  labelled: boolean;
  /** Extra doubt for a number that only ends a longer line. */
  penalty: number;
}

export function readStretch(text: string): Reading | null {
  const trimmed = text.trim();
  const whole = WHOLE.exec(trimmed);
  if (whole?.[2] !== undefined) {
    const labelled = whole[1] !== undefined || whole[3] !== undefined;
    return { value: Number.parseInt(whole[2], 10), labelled, penalty: 0 };
  }
  const label = LABEL_AT_END.exec(trimmed)?.[1];
  if (label !== undefined) return { value: Number.parseInt(label, 10), labelled: true, penalty: 1 };
  const dash = DASH_AT_END.exec(trimmed)?.[1];
  return dash === undefined
    ? null
    : { value: Number.parseInt(dash, 10), labelled: false, penalty: 3 };
}

function printedFrom(candidate: PageNumberCandidate, confidence: 'high' | 'low'): PrintedNumber {
  return {
    value: candidate.value,
    confidence,
    band: candidate.band,
    itemIndices: candidate.itemIndices,
  };
}

/**
 * The best number on one page with nothing else to go by. Believed only when
 * the page itself vouches for it: it is labelled a page number, or it is the
 * PDF's own count. Anything else waits for the neighbouring pages.
 */
export function printedNumberAlone(
  candidates: readonly PageNumberCandidate[],
  pdfIndex: number
): PrintedNumber {
  const [best, runnerUp] = candidates;
  if (best === undefined) return NONE;
  const decisive = runnerUp === undefined || runnerUp.score - best.score >= DECISIVE_MARGIN;
  const vouched = best.labelled || best.value === pdfIndex;
  return printedFrom(best, decisive && vouched ? 'high' : 'low');
}

/** True when another page prints the number this one's position predicts, in the same margin. */
function runsOn(
  candidate: PageNumberCandidate,
  page: number,
  nearby: ReadonlyMap<number, readonly PageNumberCandidate[]>
): boolean {
  for (const [other, theirs] of nearby) {
    if (other === page) continue;
    const expected = candidate.value + (other - page);
    if (theirs.some((each) => each.band === candidate.band && each.value === expected)) return true;
  }
  return false;
}

/**
 * The page's printed number once the pages around it have been read. `nearby`
 * holds this page and its neighbours within `NEIGHBOUR_REACH`. Consecutive
 * numbers are what make a number trusted – that is how volume 3 of a
 * transcript, printed 412 on PDF page 7, is believed – and a number no
 * neighbour continues is reported but never cited.
 */
export function settlePrintedNumber(
  page: number,
  nearby: ReadonlyMap<number, readonly PageNumberCandidate[]>
): PrintedNumber {
  const own = nearby.get(page) ?? [];
  if (nearby.size <= 1) return printedNumberAlone(own, page);
  const confirmed = own.find((candidate) => runsOn(candidate, page, nearby));
  if (confirmed !== undefined) return printedFrom(confirmed, 'high');
  const best = own[0];
  return best === undefined ? NONE : printedFrom(best, 'low');
}

/**
 * The mini-page number printed above one quadrant of a condensed sheet – the
 * number that belongs in the cite, since a condensed sheet has four of them and
 * the sheet itself has none. `items` must already be narrowed to the quadrant.
 */
export function findQuadrantNumber(
  items: readonly PositionedItem[],
  column: LineNumberColumn
): { value: number; itemIndex: number } | null {
  const top = Math.max(...column.entries.map((entry) => centerY(entry.box)));
  const band = column.entries[0]?.box.height ?? 10;
  const above = items.filter(
    (item) =>
      centerY(item.box) > top && centerY(item.box) < top + band * 4 && item.box.x >= column.xMin
  );
  for (const item of [...above].sort((a, b) => rightOf(b.box) - rightOf(a.box))) {
    const value = parsePrintedNumber(item.item.str);
    if (value !== null) return { value, itemIndex: item.itemIndex };
  }
  return null;
}
