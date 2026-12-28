/**
 * Which of Word's two ways of justifying a line the document was set with.
 *
 * Word 2013 and later, in their own mode, justify the way WordPerfect did:
 * a line may also have its spaces SQUEEZED to take one more word. Documents
 * made in the older modes — which is most firms' pleading templates, carried
 * from one Word to the next for twenty years — only ever stretch. Rebuilt in
 * the new mode, such a brief has a word climb onto the line above wherever a
 * squeeze makes room (a 12-page trial brief: on a third of its lines), each
 * paragraph comes out a line short, and the pages after it ride up.
 *
 * The page says which it was. A run's width against Word's own setting of the
 * same letters is 1 where the line was left natural (every paragraph's last
 * line), over 1 where it was stretched, under 1 where it was squeezed. A
 * document that stretches and never squeezes is rebuilt in the older mode
 * (compatibility mode 14: Word shows "Compatibility Mode" in the title bar and
 * lays the text out as Word 2010 did); every other document is left in the
 * current one.
 */

import type { LayoutTextRun, PageLayout } from '@shared/types';
import { standardFaceOf, widthInFace } from './standard-widths';

export type CompatibilityMode = 14 | 15;

/** A run needs this many letters and spaces to say anything about its line. */
const MIN_CHARS = 30;
const MIN_SPACES = 4;
/** Fewer runs than this and nothing is concluded. */
const MIN_RUNS = 40;
/** Ratios are gathered to this step to find the natural one. */
const STEP = 0.002;
/** A run this far over the natural ratio was stretched; this far under, squeezed. */
const STRETCHED = 0.01;
const SQUEEZED = 0.006;
/**
 * A document that squeezes does it on more than this share of its long runs.
 * A handful under the natural ratio are measuring noise: a run that ends in
 * two spaces, a character the standard face sets a hair wider.
 */
const SQUEEZED_SHARE = 0.03;
/** A justified document stretches at least this share of its long runs. */
const JUSTIFIED_SHARE = 0.25;

/** Word's own width for the run's text, or null when it cannot be told. */
function naturalWidth(run: LayoutTextRun, layout: PageLayout): number | null {
  const font = layout.fonts[run.fontKey];
  const face = font === undefined ? null : standardFaceOf(font);
  return face === null ? null : widthInFace(face, run.text, run.sizePt);
}

/**
 * The run's width over Word's own. Spaces that end the run are weighed on
 * both sides (cut off in proportion, a stretched pair of them read as a
 * squeeze of the words before).
 */
function ratioOf(run: LayoutTextRun, layout: PageLayout): number | null {
  if (run.role !== 'body' || run.hidden === true || run.width <= 0) return null;
  const text = run.text.trim();
  if (text.length < MIN_CHARS || text.split(' ').length <= MIN_SPACES) return null;
  const natural = naturalWidth(run, layout);
  return natural === null || natural <= 0 ? null : run.width / natural;
}

/** The ratio most runs share: the document's natural, unjustified setting. */
function naturalRatio(ratios: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const ratio of ratios) {
    const bin = Math.round(ratio / STEP);
    counts.set(bin, (counts.get(bin) ?? 0) + 1);
  }
  const [bin = 0] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  return bin * STEP;
}

/** 14 for a document whose justified lines are only ever stretched; 15 otherwise. */
export function compatibilityModeOf(layouts: readonly PageLayout[]): CompatibilityMode {
  const ratios = layouts.flatMap((layout) =>
    layout.runs.flatMap((run) => ratioOf(run, layout) ?? [])
  );
  if (ratios.length < MIN_RUNS) return 15;
  const natural = naturalRatio(ratios);
  const stretched = ratios.filter((ratio) => ratio > natural + STRETCHED).length;
  const squeezed = ratios.filter((ratio) => ratio < natural - SQUEEZED).length;
  if (stretched < JUSTIFIED_SHARE * ratios.length) return 15;
  return squeezed > Math.max(2, SQUEEZED_SHARE * ratios.length) ? 15 : 14;
}
