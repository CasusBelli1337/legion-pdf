/**
 * Faces with no name. "Microsoft Print to PDF" (and a few other printer
 * drivers) embed every font as "CIDFont+F1", "CIDFont+F2"…: nothing says the
 * first is Times New Roman and the second its bold. Passed to Word as a name,
 * Word substitutes its default face, wider than the page's, and every line
 * wraps a word early (a 9-page motion came out as 13, with no bold in it).
 *
 * The letters still say what the face is: each run's width on the page is
 * measured against the standard faces' advance widths (standard-widths.ts). A nameless font takes the name
 * of the face its runs match to within a per cent; one that matches none
 * keeps its name, and styles.ts falls back on its family.
 */

import type { LayoutFont, LayoutTextRun, PageLayout } from '@shared/types';
import { median } from './paragraphs';
import { widthInFace } from './standard-widths';
import { DRIVER_NAME, stripSubsetPrefix } from './styles';

interface Face {
  /** pdf-lib's standard font, for the widths. */
  metrics: string;
  /** What the font is called from here on: a name styles.ts and font-widths.ts already read. */
  font: LayoutFont;
}

function face(metrics: string, name: string, family: string, style = ''): Face {
  const font = { name, family, bold: style.includes('b'), italic: style.includes('i') };
  return { metrics, font };
}

/** Courier's weights and slants share one set of widths; only the regular can be told. */
const FACES: readonly Face[] = [
  face('Times-Roman', 'TimesNewRomanPSMT', 'serif'),
  face('Times-Bold', 'TimesNewRomanPS-BoldMT', 'serif', 'b'),
  face('Times-Italic', 'TimesNewRomanPS-ItalicMT', 'serif', 'i'),
  face('Times-BoldItalic', 'TimesNewRomanPS-BoldItalicMT', 'serif', 'bi'),
  face('Helvetica', 'ArialMT', 'sans-serif'),
  face('Helvetica-Bold', 'Arial-BoldMT', 'sans-serif', 'b'),
  face('Courier', 'CourierNewPSMT', 'monospace'),
];

export function isNameless(name: string): boolean {
  const bare = stripSubsetPrefix(name).trim();
  return bare === '' || DRIVER_NAME.test(bare);
}

/** Runs shorter than this say too little about their face. */
const MIN_CHARS = 6;
/** Fewer runs than this and the font keeps its name. */
const MIN_RUNS = 3;
/** No more than this many runs are weighed per font. */
const MAX_RUNS = 240;
/** A face fits when its widths are within this share of the page's, run for run. */
const FIT = 0.012;

/** How far the face's widths are from the runs', as a share: the median over the runs. */
function misfit(candidate: Face, runs: readonly LayoutTextRun[]): number {
  const errors = runs.flatMap((run) => {
    const width = widthInFace(candidate.metrics, run.text, run.sizePt);
    return width === null || width <= 0 ? [] : [Math.abs(run.width / width - 1)];
  });
  return errors.length < MIN_RUNS ? Number.POSITIVE_INFINITY : median(errors);
}

/** The face the runs were set in, or null when none of the standard ones fits. */
export function faceOfRuns(runs: readonly LayoutTextRun[]): LayoutFont | null {
  const scored = FACES.map((candidate) => ({ candidate, error: misfit(candidate, runs) })).sort(
    (a, b) => a.error - b.error
  );
  const best = scored[0];
  return best !== undefined && best.error <= FIT ? best.candidate.font : null;
}

function measurable(run: LayoutTextRun): boolean {
  return run.hidden !== true && run.width > 0 && run.text.trim().length >= MIN_CHARS;
}

/** Up to MAX_RUNS measurable runs of each nameless font, by font key. */
function samplesOf(layouts: readonly PageLayout[]): Map<string, LayoutTextRun[]> {
  const samples = new Map<string, LayoutTextRun[]>();
  for (const layout of layouts) {
    for (const run of layout.runs.filter(measurable)) {
      if (!isNameless(layout.fonts[run.fontKey]?.name ?? 'named')) continue;
      const held = samples.get(run.fontKey) ?? [];
      if (held.length < MAX_RUNS) samples.set(run.fontKey, [...held, run]);
    }
  }
  return samples;
}

/** The pages with every nameless font that could be told given its face's name. */
export function withNamedFaces(layouts: readonly PageLayout[]): PageLayout[] {
  const named = new Map<string, LayoutFont>();
  for (const [key, runs] of samplesOf(layouts)) {
    const found = faceOfRuns(runs);
    if (found !== null) named.set(key, found);
  }
  if (named.size === 0) return [...layouts];
  const rename = ([key, font]: [string, LayoutFont]): [string, LayoutFont] => {
    const found = isNameless(font.name) ? named.get(key) : undefined;
    return [key, found === undefined ? font : { ...font, ...found }];
  };
  return layouts.map((layout) => ({
    ...layout,
    fonts: Object.fromEntries(Object.entries(layout.fonts).map(rename)),
  }));
}
