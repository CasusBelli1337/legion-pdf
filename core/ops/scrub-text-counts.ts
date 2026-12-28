/**
 * The three choices "text nobody can see" is offered as, the verdict each one
 * removes, and how a page's verdicts are counted for them. Shared by the scan
 * (scrub-text.ts) and the removal (scrub-text-clean.ts) so that a removal
 * reports exactly what the scan offered.
 */

import type { RenderBook } from './scrub-render-book';
import type { RenderRun } from './scrub-render-port';
import type { RenderScope } from './scrub-render-test';
import { runsWith, type PageVerdicts, type Verdict } from './scrub-text-classify';

export interface HiddenTextChoice {
  hiddenText: boolean;
  outsidePage: boolean;
  ocrText: boolean;
}

export type HiddenTextCounts = Record<keyof HiddenTextChoice, number>;

/** Each choice and the glyph verdict it removes. */
export const CHOICES: readonly (readonly [keyof HiddenTextChoice, Verdict])[] = [
  ['hiddenText', 'hidden'],
  ['outsidePage', 'outside'],
  ['ocrText', 'ocr'],
];

export const NOTHING: HiddenTextCounts = { hiddenText: 0, outsidePage: 0, ocrText: 0 };

/**
 * How the pages are double-checked by drawing them. `book` holds what drawing
 * found, and is read by everything that judges a page; `run` is given when
 * pages can be drawn now (the app has a window, a test has a canvas).
 */
export interface HiddenCheck {
  book: RenderBook;
  run?: RenderRun;
  scope?: RenderScope;
}

/** Of a page's hidden text, the shows that are hidden by faintness alone (scrub-render-verdicts.ts). */
export function faintOf(verdicts: PageVerdicts): number {
  return verdicts.faintRuns ?? 0;
}

export function countsOf(verdicts: PageVerdicts): HiddenTextCounts {
  return {
    hiddenText: runsWith(verdicts, 'hidden') + verdicts.unseenPaints.length,
    outsidePage: runsWith(verdicts, 'outside') + verdicts.outsidePaints.length,
    ocrText: runsWith(verdicts, 'ocr'),
  };
}
