/**
 * What a clerk types over a filed page. The court's e-filing stamp block is
 * found by the viewer (efiling-stamp.ts). Around it, and elsewhere on the
 * page, a clerk's office adds more in its own software and its own face: the
 * last line of a notice under the stamp, a hearing date and time written over
 * the caption's blanks. They are not on the page's lines — they sit a few
 * points above or below the line they annotate, across its words — and read
 * as text they pulled the lines around them out of place (a paragraph under a
 * stamped "8:30 am" came out single-spaced, the caption a line low).
 *
 * They are told by two things together: a face the document's own text does
 * not use, and a place that is no line's — beside the stamp, or between two
 * lines of the document's text that it overlaps. Such runs are stamps: left
 * out, and the receipt says how many.
 */

import type { LayoutTextRun, PageLayout } from '@shared/types';
import { median } from './paragraphs';
import { wordFontFor } from './styles';

/** A face holding under this share of the document's body letters is not the document's own. */
const FOREIGN_SHARE = 0.03;
/** Closer than this, points, to a line's baseline is ON that line. */
const ON_LINE = 2;
/** Further than this share of the page's pitch from every line is a line of its own. */
const BETWEEN = 0.75;
/** A run this close under or beside a stamp (× its size) continues the stamp. */
const BESIDE_STAMP = 1.6;

function faceOf(run: LayoutTextRun, layout: PageLayout): string {
  const font = layout.fonts[run.fontKey];
  return font === undefined ? '' : wordFontFor(font);
}

/** The Word faces that hold the document's body text, each with its share of the letters. */
function faceShares(layouts: readonly PageLayout[]): Map<string, number> {
  const counts = new Map<string, number>();
  let total = 0;
  for (const layout of layouts) {
    for (const run of layout.runs) {
      if (run.role !== 'body') continue;
      const letters = run.text.trim().length;
      counts.set(faceOf(run, layout), (counts.get(faceOf(run, layout)) ?? 0) + letters);
      total += letters;
    }
  }
  return new Map([...counts].map(([face, count]) => [face, total === 0 ? 0 : count / total]));
}

function overlapsAcross(a: LayoutTextRun, b: LayoutTextRun): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width;
}

/** The page's usual distance between baselines of its own text. */
function pitchOf(own: readonly LayoutTextRun[]): number {
  const baselines = [...new Set(own.map((run) => Math.round(run.y * 2) / 2))].sort((a, b) => b - a);
  const gaps = baselines.slice(1).map((y, index) => (baselines[index] ?? y) - y);
  return median(gaps.filter((gap) => gap > 6 && gap < 40));
}

/** Drawn across a line of the document's text without being on it. */
function sitsBetweenLines(
  run: LayoutTextRun,
  own: readonly LayoutTextRun[],
  pitch: number
): boolean {
  if (pitch <= 0) return false;
  const across = own.filter((other) => overlapsAcross(run, other));
  const nearest = Math.min(...across.map((other) => Math.abs(other.y - run.y)));
  return nearest > ON_LINE && nearest < BETWEEN * pitch;
}

function continuesStamp(run: LayoutTextRun, stamps: readonly LayoutTextRun[]): boolean {
  return stamps.some(
    (stamp) =>
      Math.abs(stamp.x - run.x) <= 2 &&
      stamp.y > run.y &&
      stamp.y - run.y <= BESIDE_STAMP * Math.max(run.sizePt, stamp.sizePt)
  );
}

function withoutOverlays(layout: PageLayout, shares: ReadonlyMap<string, number>): PageLayout {
  const foreign = (run: LayoutTextRun): boolean =>
    run.role === 'body' &&
    run.hidden !== true &&
    run.text.trim().length > 0 &&
    (shares.get(faceOf(run, layout)) ?? 0) < FOREIGN_SHARE;
  if (!layout.runs.some(foreign)) return layout;
  const own = layout.runs.filter(
    (run) => run.role === 'body' && run.text.trim().length > 0 && !foreign(run)
  );
  const stamps = layout.runs.filter((run) => run.role === 'stamp');
  const pitch = pitchOf(own);
  const overlays = new Set(
    layout.runs.filter(
      (run) => foreign(run) && (continuesStamp(run, stamps) || sitsBetweenLines(run, own, pitch))
    )
  );
  if (overlays.size === 0) return layout;
  return {
    ...layout,
    runs: layout.runs.map((run) => (overlays.has(run) ? { ...run, role: 'stamp' as const } : run)),
  };
}

/** What a court's filing banner says, however its system words the rest. */
const FILING_BANNER = /electronically\s+(?:filed|received)|\be-?filed\b/i;
/** The banner runs along the top edge of the paper: within this share of its height. */
const BANNER_BAND = 0.1;

/**
 * The one-line banner some courts print across the top edge of a filed page
 * ("Electronically FILED by Superior Court of California, County of …, on …,
 * Reviewed By: …, Envelope: …"). The viewer's stamp reader looks for the
 * block in the corner; this line is body text to it, above line 1, and it
 * pushed the caption page down. Every run on its baseline is the stamp.
 */
function withoutBanner(layout: PageLayout): PageLayout {
  const top = layout.size.height * (1 - BANNER_BAND);
  const rows = new Map<number, LayoutTextRun[]>();
  for (const run of layout.runs) {
    if (run.role !== 'body' && run.role !== 'header') continue;
    if (run.y < top) continue;
    const key = Math.round(run.y);
    rows.set(key, [...(rows.get(key) ?? []), run]);
  }
  const banner = new Set(
    [...rows.values()]
      .filter((row) => FILING_BANNER.test(row.map((run) => run.text).join(' ')))
      .flat()
  );
  if (banner.size === 0) return layout;
  return {
    ...layout,
    runs: layout.runs.map((run) => (banner.has(run) ? { ...run, role: 'stamp' as const } : run)),
  };
}

/** A page is a scan when its recognised letters outnumber its visible ones this many times. */
const SCAN_SHARE = 3;
/** Visible text this close to the top or bottom edge of a scan (share of its height) was added to it. */
const LABEL_BAND = 0.1;

/**
 * Visible text at the edge of a scanned page. The page itself is a picture
 * with a recognised layer under it; type laid over its margin afterwards is a
 * court's stamp, a case number, a label — not the page's text, and read as
 * such it pushed the page down and made the document look typed.
 */
function withoutScanLabels(layout: PageLayout): PageLayout {
  const letters = (hidden: boolean): number =>
    layout.runs
      .filter((run) => (run.hidden === true) === hidden)
      .reduce((sum, run) => sum + run.text.trim().length, 0);
  if (letters(true) < SCAN_SHARE * Math.max(1, letters(false))) return layout;
  const { height } = layout.size;
  const atEdge = (run: LayoutTextRun): boolean =>
    run.y > height * (1 - LABEL_BAND) || run.y < height * LABEL_BAND;
  const label = (run: LayoutTextRun): boolean =>
    run.hidden !== true && (run.role === 'body' || run.role === 'header') && atEdge(run);
  if (!layout.runs.some(label)) return layout;
  return {
    ...layout,
    runs: layout.runs.map((run) => (label(run) ? { ...run, role: 'stamp' as const } : run)),
  };
}

export interface WithoutOverlays {
  layouts: PageLayout[];
  /** How many runs were marked. */
  marked: number;
}

export const overlaysNote = (count: number): string =>
  `${count} ${count === 1 ? 'entry' : 'entries'} a clerk typed over the filed pages (a hearing date or time, a notice under the filing stamp) ${count === 1 ? 'was' : 'were'} left out with the stamp.`;

/**
 * The pages with a clerk's overlays marked as the stamps they are. Only in a
 * document that carries a court's filing stamp: without one, text in another
 * face over a blank is as likely the signer's own (an e-signed date and name),
 * and that is the document's.
 */
export function withOverlaysOut(source: readonly PageLayout[]): WithoutOverlays {
  const stamps = (pages: readonly PageLayout[]): number =>
    pages.reduce((sum, page) => sum + page.runs.filter((run) => run.role === 'stamp').length, 0);
  const layouts = source.map(withoutBanner).map(withoutScanLabels);
  const stamped = stamps(layouts) > 0;
  if (!stamped) return { layouts, marked: 0 };
  const shares = faceShares(layouts);
  const out = layouts.map((layout) => withoutOverlays(layout, shares));
  return { layouts: out, marked: stamps(out) - stamps(layouts) };
}
