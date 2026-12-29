/**
 * Leaving text nobody can see out of an export (red team round 3, R3-H2).
 *
 * Word and text exports read the page through pdf.js, which hands back every
 * piece of text, seen or not: a switched-off layer, invisible text, white on
 * white, text under a picture. Which glyphs nobody sees is decided once, by the
 * same rule Remove hidden information uses (core/ops/scrub-text-unseen.ts);
 * export-glyphs.ts lines text up with them. A scan's text-recognition
 * layer is never unseen: exporting it is the point.
 */

import type { LayoutTextRun, PageLayout, PdfRect } from '@shared/types';
import { spanTouches, type TextSpan } from '@shared/unseen-text';
import { pagesPhrase } from '@shared/page-phrase';
import { countOf } from '@shared/plural';
import { exportTextFilter, type ExportText } from './export-glyphs';

/** A layout run as a span; layouts are measured from the page's visible corner. */
function runSpan(run: LayoutTextRun, origin: { x: number; y: number }): TextSpan {
  return {
    x: run.x + origin.x,
    y: run.y + origin.y,
    width: run.width,
    size: run.sizePt,
    characters: run.text.length,
  };
}

/**
 * The layout without its unseen text, how many passages were left out, and how many runs it
 * kept that lie on glyphs the rule could not judge (`doubtful`, R4-H3).
 */
export function withoutUnseenRuns(
  layout: PageLayout,
  unseen: readonly PdfRect[],
  origin: { x: number; y: number },
  doubtful: readonly PdfRect[] = []
): { layout: PageLayout; leftOut: number; inDoubt: number } {
  const filter = exportTextFilter(unseen);
  let leftOut = 0;
  let inDoubt = 0;
  const runs: LayoutTextRun[] = [];
  for (const run of layout.runs) {
    const span = runSpan(run, origin);
    const kept = filter(run.text, span);
    leftOut += kept.leftOut;
    if (kept.leftOut > 0 && kept.text.trim() === '') continue;
    if (kept.text.trim() !== '' && spanTouches(span, doubtful)) inDoubt += 1;
    runs.push(kept.leftOut === 0 ? run : survivingRun(run, kept));
  }
  return { layout: { ...layout, runs }, leftOut, inDoubt };
}

function survivingRun(run: LayoutTextRun, { text, style }: ExportText): LayoutTextRun {
  if (style === undefined) return { ...run, text };
  return {
    ...run,
    text,
    colorHex: style.colorHex,
    hidden: style.renderMode === 3 || style.renderMode === 7,
  };
}

/** The receipt's sentence: "Left out 3 passages nobody can see on pages 2 and 5." */
export function leftOutNote(leftOut: ReadonlyMap<number, number>): string | null {
  const pages = [...leftOut.entries()].filter(([, count]) => count > 0).map(([page]) => page);
  if (pages.length === 0) return null;
  const total = pages.reduce((sum, page) => sum + (leftOut.get(page) ?? 0), 0);
  const sorted = pages.sort((a, b) => a - b);
  return `Left out ${countOf(total, 'passage')} nobody can see on ${pagesPhrase(sorted)}.`;
}

/**
 * Passages exported although the rule could not tell whether anyone can see
 * them (text partly under a shape, under larger letters, piled letters...).
 */
export function inDoubtNote(inDoubt: ReadonlyMap<number, number>): string | null {
  const pages = [...inDoubt.entries()].filter(([, count]) => count > 0).map(([page]) => page);
  if (pages.length === 0) return null;
  const sorted = pages.sort((a, b) => a - b);
  // No count: an export meets this text piece by piece (a pile of letters is dozens of pieces),
  // and a number of pieces is not a number of passages anyone could go and find.
  return (
    `Could not check some text on ${pagesPhrase(sorted)} for whether anyone can see it – it was ` +
    `exported as it is; look at ${sorted.length === 1 ? 'that page' : 'those pages'} before the file goes out.`
  );
}

/** Pages whose text could not be checked for what is hidden: kept as they are, and said. */
export function uncheckedNote(pages: readonly number[]): string | null {
  if (pages.length === 0) return null;
  return `Could not check ${pagesPhrase(pages)} for text nobody can see – ${pages.length === 1 ? 'its' : 'their'} text was exported as it is.`;
}
