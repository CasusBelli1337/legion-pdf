/**
 * Which runs of text on a page are a WATERMARK: a word like CONFIDENTIAL laid
 * across the page, over what the page says.
 *
 * Being turned or being large proves nothing – a sideways exhibit is turned
 * and a heading is large. What no real text does is run ACROSS lines of other
 * text, because then neither could be read. So a run is a watermark only when
 * it is turned against the page's lines or far larger than they are, and
 *
 *   - the same words stand at the same place on other pages too, and on one of
 *     them lie over at least two lines of its text (a short page may leave
 *     nothing underneath), or are both large and set on a diagonal; or
 *   - it is large, on a diagonal AND over several lines of this very page,
 *     which on a one-page letter is all the evidence there can be.
 *
 * pdf.js reports no colour with its text, so paleness is not asked about; type
 * lying over type says the same thing.
 *
 * Pure geometry on pdf.js items, kept in lib/layout so that the copy lane and
 * the exports can read one answer.
 */

import type { PageSize } from '@shared/types';

/** The slice of a pdf.js text item this needs. */
export interface WatermarkItem {
  str: string;
  transform: readonly number[];
  width: number;
}

export interface WatermarkPage {
  /** 1-based, so a page is never compared with itself. */
  page: number;
  items: readonly WatermarkItem[];
  size: PageSize;
}

/** This many times the page's ordinary type size is "far larger". */
const MUCH_LARGER = 2.5;
/** Turned by more than this against the page's own lines, in degrees. Scans lean by one or two. */
const TURNED_DEGREES = 5;
/** This far from level and from square is a diagonal, in degrees. */
const DIAGONAL_DEGREES = 10;
/** Lines a repeated run must lie over, and an unrepeated one. */
const LINES_CROSSED = 2;
const LINES_CROSSED_ALONE = 3;
/** Other pages that must show it; every other page when there are fewer. */
const OTHER_PAGES = 2;
/** How far its middle may drift from page to page, as a share of the page. */
const SAME_PLACE = 0.03;
/** The band of a run its letters fill, as shares of the type size above the baseline. */
const INK = { from: 0.05, to: 0.65 };

interface Point {
  x: number;
  y: number;
}

/** A run as it is drawn: a turned rectangle, by its corners. */
interface Run {
  index: number;
  text: string;
  letters: number;
  size: number;
  /** Degrees counter-clockwise from level, 0 to 360. */
  angle: number;
  corners: Point[];
  middle: Point;
}

function matrixOf(item: WatermarkItem): [number, number, number, number, number, number] {
  const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = item.transform;
  return [a, b, c, d, x, y];
}

function runOf(item: WatermarkItem, index: number): Run | null {
  const text = item.str.replace(/\s+/g, ' ').trim();
  const [a, b, c, d, x, y] = matrixOf(item);
  const along = Math.hypot(a, b);
  const size = Math.hypot(c, d);
  if (text === '' || along === 0 || size === 0 || item.width <= 0) return null;
  const right = { x: (a / along) * item.width, y: (b / along) * item.width };
  const at = (share: number, up: number): Point => ({
    x: x + right.x * share + c * up,
    y: y + right.y * share + d * up,
  });
  const corners = [at(0, INK.from), at(1, INK.from), at(1, INK.to), at(0, INK.to)];
  const angle = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const middle = at(0.5, (INK.from + INK.to) / 2);
  return { index, text, letters: text.length, size, angle, corners, middle };
}

function turnBetween(left: number, right: number): number {
  const apart = Math.abs(left - right) % 360;
  return Math.min(apart, 360 - apart);
}

/** The value most of the page's letters share, so a heading or a stamp does not decide it. */
function commonest(runs: readonly Run[], valueOf: (run: Run) => number): number {
  const letters = new Map<number, number>();
  for (const run of runs) {
    const value = Math.round(valueOf(run));
    letters.set(value, (letters.get(value) ?? 0) + run.letters);
  }
  return [...letters].reduce((best, entry) => (entry[1] > best[1] ? entry : best), [0, 0])[0];
}

/** Two convex shapes overlap unless a line along one of their sides keeps them apart. */
function overlap(left: readonly Point[], right: readonly Point[]): boolean {
  const keepsApart = (shape: readonly Point[]): boolean =>
    shape.some((point, index) => {
      const next = shape[(index + 1) % shape.length] ?? point;
      const normal = { x: point.y - next.y, y: next.x - point.x };
      const reach = (corners: readonly Point[]): number[] =>
        corners.map((corner) => corner.x * normal.x + corner.y * normal.y);
      const [first, second] = [reach(left), reach(right)];
      return Math.max(...first) <= Math.min(...second) || Math.max(...second) <= Math.min(...first);
    });
  return !keepsApart(left) && !keepsApart(right);
}

/** A page's runs, sorted into its own ordinary text and what stands out from it. */
interface ReadPage {
  page: number;
  size: PageSize;
  bodyAngle: number;
  bodySize: number;
  body: Run[];
  standouts: Run[];
}

function read({ page, items, size }: WatermarkPage): ReadPage {
  const runs = items.flatMap((item, index) => runOf(item, index) ?? []);
  const bodyAngle = commonest(runs, (run) => run.angle);
  const bodySize = commonest(runs, (run) => run.size);
  const facts = { page, size, bodyAngle, bodySize };
  const standsOut = (run: Run): boolean =>
    turnOf(run, facts) > TURNED_DEGREES || isLarge(run, facts);
  const body = runs.filter((run) => !standsOut(run));
  return { ...facts, body, standouts: runs.filter(standsOut) };
}

function turnOf(run: Run, { bodyAngle }: Pick<ReadPage, 'bodyAngle'>): number {
  return turnBetween(run.angle, bodyAngle);
}

function isLarge(run: Run, { bodySize }: Pick<ReadPage, 'bodySize'>): boolean {
  return run.size >= bodySize * MUCH_LARGER;
}

/** Neither along the lines nor square to them, as nothing but a stamp or a watermark is set. */
function isDiagonal(run: Run, page: ReadPage): boolean {
  const offSquare = turnOf(run, page) % 90;
  return offSquare > DIAGONAL_DEGREES && offSquare < 90 - DIAGONAL_DEGREES;
}

/** How many separate lines of the page's own text a run lies over. */
function linesUnder(run: Run, { body, bodyAngle, bodySize }: ReadPage): number {
  const radians = (bodyAngle * Math.PI) / 180;
  const lines = new Set<number>();
  for (const other of body) {
    if (!overlap(run.corners, other.corners)) continue;
    const height = other.middle.y * Math.cos(radians) - other.middle.x * Math.sin(radians);
    lines.add(Math.round(height / bodySize));
  }
  return lines.size;
}

function isSameMark(run: Run, size: PageSize, other: Run, otherSize: PageSize): boolean {
  return (
    run.text === other.text &&
    turnBetween(run.angle, other.angle) < 1 &&
    Math.abs(run.middle.x / size.width - other.middle.x / otherSize.width) < SAME_PLACE &&
    Math.abs(run.middle.y / size.height - other.middle.y / otherSize.height) < SAME_PLACE
  );
}

/** The most lines the same run lies over on any page that has it, or null when too few do. */
function linesWhereRepeated(run: Run, page: ReadPage, others: readonly ReadPage[]): number | null {
  const showing = others.flatMap((other) => {
    const same = other.standouts.find((each) => isSameMark(run, page.size, each, other.size));
    return same === undefined ? [] : linesUnder(same, other);
  });
  const enough = showing.length > 0 && showing.length >= Math.min(OTHER_PAGES, others.length);
  return enough ? Math.max(linesUnder(run, page), ...showing) : null;
}

function isWatermark(run: Run, page: ReadPage, others: readonly ReadPage[]): boolean {
  const acrossThePage = isDiagonal(run, page) && isLarge(run, page);
  if (acrossThePage && linesUnder(run, page) >= LINES_CROSSED_ALONE) return true;
  const lines = linesWhereRepeated(run, page, others);
  return lines !== null && (acrossThePage || lines >= LINES_CROSSED);
}

/**
 * The item indices of a page's watermark, empty on nearly every page. `others`
 * are pages of the same document to compare with, in any order.
 */
export function watermarkItems(page: WatermarkPage, others: readonly WatermarkPage[]): Set<number> {
  const own = read(page);
  if (own.standouts.length === 0) return new Set();
  const compared = others.filter((other) => other.page !== page.page).map(read);
  const found = own.standouts.filter((run) => isWatermark(run, own, compared));
  return new Set(found.map((run) => run.index));
}
