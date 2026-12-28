/**
 * One page's body as a sequence of paragraphs — text and pictures in reading
 * order, each carrying the space that separated it from the one above. The
 * vertical arithmetic here is what keeps a page in Word the same height as the
 * page in the PDF: every paragraph's line box is exact, Word puts the baseline
 * 80% of the way down that box (BASELINE_SHARE), and the gaps between boxes
 * become space-before.
 *
 * A two-column page is two flows, each settled from the top of the body; the
 * second opens with a column break so Word starts it in its own column.
 *
 * On pleading paper the gaps become EMPTY PARAGRAPHS on the pitch, so a blank
 * numbered line is a line the attorney can click into, as it is in the
 * templates the filing came from.
 *
 * Two paragraphs' line boxes must never overlap: the space between them is
 * space-before, which cannot go negative, so an overlap would push the lower
 * paragraph down the page. A lone line's box is shrunk to fit above the
 * paragraph below it; a multi-line paragraph keeps its pitch and the one
 * above it gives way instead.
 */

import type { LayoutFont, LayoutTextRun, PageLayout, ScanPictureMode } from '@shared/types';
import { planImages } from './images';
import { pageWidthScale } from './font-widths';
import { linesOf } from './lines';
import { BASELINE_SHARE } from './model';
import { resolveOverlaps } from './overlaps';
import { boxOf, lastBaseline } from './page-boxes';
import type { PageBox } from './page-boxes';
import type { BodyFrame, Paragraph, TextParagraph } from './model';
import type { SectionGeometry } from './page-setup';
import { columnRunsOf } from './page-setup';
import { asNumberedBlanks, markUnnumbered, numberedBlanks } from './numbered-lines';
import { paragraphsOf } from './paragraphs';
import { fitRecognizedLines } from './recognized-fit';
import { withoutStrayNumbers } from './recognized-pages';
import { LINE_NUMBERS_NOTE, NUMBERED_LINES_NOTE, PLEADING_NOTE, type Pleading } from './pleading';
import { ruledTablesOf } from './tables';

export interface PageOptions {
  scanPictures: ScanPictureMode;
}

export type { PageBox } from './page-boxes';

type Fonts = Readonly<Record<string, LayoutFont>>;

export interface PageBuild {
  /** One flow per column, each in reading order; `spaceBeforePt` is settled by `settlePage`. */
  columns: Paragraph[][];
  notes: string[];
  pleading: Pleading | null;
  /** Where the page's content boxes begin and end — what sets the section's margins. */
  box: PageBox;
  /** The page's fonts: what tells whether a paragraph can be set on multiple spacing. */
  fonts?: Readonly<Record<string, LayoutFont>>;
}

/**
 * A transcript: numbered lines set in a monospaced face. Court reporters'
 * software writes every line as its own paragraph, and attorneys cite
 * testimony by page and line, so the lines are kept exactly as they were
 * rather than flowed into paragraphs Word would re-wrap.
 */
export function isTranscript(layout: PageLayout): boolean {
  const weights = new Map<boolean, number>();
  for (const run of layout.runs) {
    if (run.role !== 'body') continue;
    const font = layout.fonts[run.fontKey];
    const mono = font?.family === 'monospace' || /courier|mono/i.test(font?.name ?? '');
    weights.set(mono, (weights.get(mono) ?? 0) + run.text.length);
  }
  return (weights.get(true) ?? 0) > (weights.get(false) ?? 0);
}

/**
 * Recognised text — an OCR layer under a scan. Its words are set in a face the
 * scan never used, so nothing about their widths says where the scan's lines
 * broke; every line stays its own paragraph, placed where the scan had it,
 * rather than flowed and re-wrapped by Word onto a different page.
 */
export function isRecognized(runs: readonly LayoutTextRun[]): boolean {
  let hidden = 0;
  let total = 0;
  for (const run of runs) {
    total += run.text.length;
    if (run.hidden === true) hidden += run.text.length;
  }
  return total > 0 && hidden > 0.5 * total;
}

/** The page's content box: its paragraphs', widened to the numbered column on pleading paper. */
function pageBox(paragraphs: readonly Paragraph[], pleading: Pleading | null): PageBox {
  const boxes = paragraphs.map(boxOf);
  if (pleading?.grid === true) {
    boxes.push({
      top: pleading.firstBaseline + BASELINE_SHARE * pleading.pitchPt,
      bottom: pleading.lastBaseline - (1 - BASELINE_SHARE) * pleading.pitchPt,
    });
  }
  if (boxes.length === 0) return { top: 0, bottom: 0 };
  const top = Math.max(...boxes.map((box) => box.top));
  const opener = paragraphs.find((paragraph) => boxOf(paragraph).top >= top - 0.01);
  return {
    top,
    bottom: Math.min(...boxes.map((box) => box.bottom)),
    opensAlone: opener === undefined || (opener.kind === 'text' && opener.lines.length <= 1),
  };
}
function byPosition(a: Paragraph, b: Paragraph): number {
  return b.top - a.top;
}

/** The frame each column's paragraphs are measured against. */
function columnFrames(geometry: SectionGeometry, columns: readonly LayoutTextRun[][]): BodyFrame[] {
  const { frame } = geometry;
  if (geometry.columns.count !== 2 || columns.length !== 2) return [frame];
  const [first = 0, second = 0] = geometry.columns.widths;
  const textRight = (runs: readonly LayoutTextRun[]) =>
    Math.max(...runs.map((run) => run.x + run.width));
  return [
    { left: frame.left, right: frame.left + first, textRight: textRight(columns[0] ?? []) },
    {
      left: geometry.columns.secondLeft,
      right: geometry.columns.secondLeft + second,
      textRight: textRight(columns[1] ?? []),
    },
  ];
}

/** One column's flow: its text paragraphs and the pictures that sit in it, by position. */
function columnFlow(
  layout: PageLayout,
  runs: LayoutTextRun[],
  frame: BodyFrame,
  pleading: Pleading | null,
  notes: string[],
  options: PageOptions
): Paragraph[] {
  const recognized = isRecognized(runs);
  const read = linesOf(withoutStrayNumbers(runs, pleading), layout.rules);
  const lines = recognized ? fitRecognizedLines(read, frame) : read;
  const ruled = ruledTablesOf(lines, layout.rules, frame);
  const widthScale = pageWidthScale(layout);
  const text = paragraphsOf(
    lines.filter((line) => !ruled.consumed.has(line)),
    {
      frame,
      ...(pleading?.grid === true ? { leadingPt: pleading.pitchPt } : {}),
      linePerParagraph: recognized || (pleading !== null && isTranscript(layout)),
      fullWidth: recognized,
      ...(widthScale === null ? {} : { widthScale }),
      fonts: layout.fonts,
    }
  );
  const images = layout.images.filter((image) => {
    const centre = image.rect.x + image.rect.width / 2;
    return centre >= frame.left - 1 && centre <= frame.right + 1;
  });
  const plan = planImages({ ...layout, images }, frame, {
    hasText: runs.length > 0,
    hasHiddenText: runs.some((run) => run.hidden === true),
    scanPictures: options.scanPictures,
  });
  notes.push(...plan.notes);
  const follows = pleading !== null && !pleading.grid;
  if (pleading !== null) markUnnumbered(text, layout);
  const blanks = follows ? numberedBlanks(layout, pleading) : [];
  return [...text, ...blanks, ...ruled.tables, ...plan.paragraphs].sort(byPosition);
}

/** The page's paragraphs in reading order, per column, with the box they occupy. */
export function pageParagraphs(
  layout: PageLayout,
  geometry: SectionGeometry,
  options: PageOptions = { scanPictures: 'omit' }
): PageBuild {
  const { pleading } = geometry;
  const columns = columnRunsOf(layout);
  const frames = columnFrames(geometry, columns);
  const notes: string[] = [];
  const flows = columns.map((runs, index) =>
    columnFlow(layout, runs, frames[index] ?? geometry.frame, pleading, notes, options)
  );
  if (pleading !== null) notes.push(pleading.grid ? PLEADING_NOTE : NUMBERED_LINES_NOTE);
  else if (layout.runs.some((run) => run.role === 'line-number')) notes.push(LINE_NUMBERS_NOTE);
  return {
    columns: flows,
    notes,
    pleading,
    box: pageBox(flows.flat(), pleading),
    fonts: layout.fonts,
  };
}

/**
 * A page is not all on one pitch: an attorney block runs on twelve points
 * above a double-spaced brief. A lone line handed the page's median pitch gets
 * a line box taller than the gap it sat in; it keeps the pitch it actually
 * followed instead, never tighter than its own type.
 */
function ownPitch(paragraph: TextParagraph, previousBaseline: number | null): number {
  const line = paragraph.lines[0];
  if (line === undefined || paragraph.lines.length > 1 || previousBaseline === null) {
    return paragraph.leadingPt;
  }
  const gap = previousBaseline - line.baseline;
  if (gap <= 0 || gap >= paragraph.leadingPt) return paragraph.leadingPt;
  return Math.max(gap, line.sizePt);
}

function keepOwnPitches(paragraphs: Paragraph[]): void {
  let previousBaseline: number | null = null;
  for (const paragraph of paragraphs) {
    if (paragraph.kind !== 'text') {
      previousBaseline = null;
      continue;
    }
    paragraph.leadingPt = ownPitch(paragraph, previousBaseline);
    previousBaseline = lastBaseline(paragraph);
  }
}

function settleColumn(paragraphs: Paragraph[], topOfBody: number, fonts?: Fonts): void {
  keepOwnPitches(paragraphs);
  resolveOverlaps(paragraphs, topOfBody, fonts);
  let previousBottom = topOfBody;
  for (const paragraph of paragraphs) {
    const box = boxOf(paragraph);
    paragraph.spaceBeforePt = Math.max(0, previousBottom - box.top);
    previousBottom = box.bottom;
  }
}

/**
 * Space-before for each paragraph from the gap above it, each column starting
 * at the top of the body; on pleading paper, as numbered blank lines instead.
 * Returns the page's paragraphs in one flow, column two opening with a break.
 */
export function settlePage(build: PageBuild, topOfBody: number): Paragraph[] {
  return build.columns.flatMap((column, index) => {
    // Pleading paper is typed on an exact pitch: nothing on its grid is set on multiple spacing.
    settleColumn(column, topOfBody, build.pleading?.grid === true ? undefined : build.fonts);
    const settled =
      build.pleading?.grid === true ? asNumberedBlanks(column, build.pleading.pitchPt) : column;
    const first = settled[0];
    if (index > 0 && first !== undefined) first.columnBreakBefore = true;
    return settled;
  });
}

/** True when any paragraph on the page was set as tab-stop columns. */
export function hasTabColumns(paragraphs: readonly Paragraph[]): boolean {
  return paragraphs.some((paragraph) => paragraph.kind === 'text' && paragraph.tabStops.length > 0);
}
