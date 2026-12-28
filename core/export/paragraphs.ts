/**
 * From lines to paragraphs: where one ends, how the next is set. Nothing in a
 * PDF says "paragraph" — there are only lines at positions — so this reads the
 * signals a typesetter leaves: a blank line, a first-line indent, a last line
 * that stops short, a change of size, a switch between centred and flush text.
 *
 * Alignment and indents are measured against the BODY FRAME (the section's
 * margins), so a paragraph indented half an inch in the PDF is indented half an
 * inch in Word rather than sitting at a margin Word chose.
 */

import { EDGE, alignmentOf, isCentered } from './alignment';
import { flowsFromMarker, opensWithMarker } from './list-marker';
import { lineText } from './lines';
import { firstWordWidth, naturalCeiling, wrapCeiling } from './wrap-ceiling';
import type { LayoutFont } from '@shared/types';
import type { Alignment, BodyFrame, Line, TextParagraph } from './model';
import { tabStopsOf } from './tables';

/**
 * Openings that always start a paragraph, whatever the geometry says: a
 * transcript's question and answer, a speaker, a list item, the row of slashes
 * a pleading fills an unused line with. Config over code —
 * a new convention is a new alternative here.
 */
const BLOCK_OPENERS =
  /^(Q[.:]|A[.:]|THE (COURT|WITNESS|REPORTER|CLERK)\b|(MR|MS|MRS|DR)\.\s|BY (MR|MS|MRS|DR)\.|\(\w{1,3}\)\s|\d{1,3}[.)]\s|[•▪‣◦●]\s|[-–—]\s|\/{2,}\s*$)/;

/** True when the line opens the way a new block of text opens. */
export function startsBlock(line: Line): boolean {
  return BLOCK_OPENERS.test(lineText(line).trimStart());
}

/** A gap this many leadings tall is a blank line, hence a new paragraph. */
const BLANK_LINE = 1.6;
/** A line ending this far (× body width) before the right edge was a last line. */
const SHORT_LINE = 0.25;
/** A shift deeper than this between one line's start and the next is never a flow. */
const DEEP_INDENT = 60;
/**
 * Room past a paragraph's widest line before it wraps, points. Word's Times
 * New Roman is a hair wider than the PDF's Times here and there; without this
 * a line that filled the block exactly wraps its last word.
 */
const WRAP_SLACK = 6;

export interface ParagraphOptions {
  frame: BodyFrame;
  /**
   * The pitch a ONE-line paragraph is given (a pleading's line pitch): a lone
   * line says nothing about its own leading, and on numbered paper its box
   * should be one numbered line. Multi-line paragraphs keep their measured
   * pitch — a single-spaced block quote inside a double-spaced brief stays
   * single-spaced.
   */
  leadingPt?: number;
  /** Every line its own paragraph (a transcript), whatever the geometry says. */
  linePerParagraph?: boolean;
  /**
   * Paragraphs may run to the margin (recognised text): its words are set in a
   * face the scan never used, so their natural widths say nothing about where
   * the scan's lines ended, and a line held to its own width would wrap.
   */
  fullWidth?: boolean;
  /** The page's fonts: what lets a justified line's natural width be told (wrap-ceiling.ts). */
  fonts?: Readonly<Record<string, LayoutFont>>;
  /**
   * How much wider Word sets the page's text than the PDF did (font-widths.ts),
   * when that could be measured: paragraphs are then exactly as wide as Word
   * needs, with no slack for a word to climb into.
   */
  widthScale?: number;
}

export { alignmentOf, isCentered } from './alignment';

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
}

/** The typical baseline-to-baseline distance; 1.2 × size when there is one line. */
export function medianLeading(lines: readonly Line[]): number {
  const gaps: number[] = [];
  for (let index = 1; index < lines.length; index += 1) {
    const previous = lines[index - 1];
    const current = lines[index];
    if (previous === undefined || current === undefined) continue;
    const gap = previous.baseline - current.baseline;
    if (gap > 0 && gap <= 3 * Math.max(previous.sizePt, current.sizePt)) gaps.push(gap);
  }
  const fallback = 1.2 * (lines[0]?.sizePt ?? 12);
  return gaps.length === 0 ? fallback : median(gaps);
}

/** Set in columns. A list marker and its tab are not columns: the paragraph after them flows. */
function isTabular(line: Line): boolean {
  return line.cells.length > 1 && !opensWithMarker(line);
}

interface Neighbours {
  previous: Line;
  current: Line;
  next: Line | undefined;
}

/** The face nearly all of a line is set in, or null when it mixes faces. */
function soleFont(line: Line): string | null {
  const weight = new Map<string, number>();
  let total = 0;
  for (const run of line.cells.flatMap((cell) => cell.runs)) {
    const count = run.text.trim().length;
    weight.set(run.fontKey, (weight.get(run.fontKey) ?? 0) + count);
    total += count;
  }
  const top = [...weight.entries()].sort((a, b) => b[1] - a[1])[0];
  return top !== undefined && top[1] >= 0.95 * total ? top[0] : null;
}

/** A line wholly in one face followed by a line wholly in another: a heading met its text. */
function changesFace({ previous, current }: Neighbours): boolean {
  const before = soleFont(previous);
  const after = soleFont(current);
  return before !== null && after !== null && before !== after;
}

/**
 * Within a paragraph consecutive baselines are one pitch apart. A line whose
 * gap above differs from the regular gap below it (the next two lines agree)
 * begins something new — a heading with its own space sits above it.
 */
function irregularGapAbove(
  { previous, current, next }: Neighbours,
  after: Line | undefined
): boolean {
  if (next === undefined || after === undefined) return false;
  const above = previous.baseline - current.baseline;
  const below = current.baseline - next.baseline;
  const following = next.baseline - after.baseline;
  if (Math.abs(below - following) > 0.05 * below) return false;
  return Math.abs(above - below) > 0.05 * Math.max(above, below);
}

/** An indented line that the NEXT line does not follow at the same x is a first line. */
function startsIndented({ previous, current, next }: Neighbours): boolean {
  const size = Math.max(previous.sizePt, current.sizePt);
  if (current.x <= previous.x + 1.5 * size) return false;
  return next === undefined || next.x < current.x - 1.5 * size;
}

/**
 * A line that stopped short was a paragraph's last line when the next line
 * starts at the same left edge (a new paragraph) or well to the right of it
 * (an indented block, a positioned line). A continuation line would start at
 * the paragraph's left edge, and a short line has no continuation.
 */
function endedShort(previous: Line, current: Line, frame: BodyFrame): boolean {
  const width = frame.textRight - frame.left;
  if (previous.right >= frame.textRight - SHORT_LINE * width) return false;
  const size = Math.max(previous.sizePt, current.sizePt);
  return current.x <= previous.x + 0.5 * size || current.x > previous.x + 1.5 * size;
}

/** One line starts far to the right of the other: positioned or indented, never a flow. */
function deeplyShifted({ previous, current }: Neighbours): boolean {
  return Math.abs(previous.x - current.x) > DEEP_INDENT;
}

function breaksBefore(
  lines: Neighbours,
  after: Line | undefined,
  leading: number,
  frame: BodyFrame
): boolean {
  const { previous, current } = lines;
  // A tagged PDF says where its paragraphs are; the geometry is only asked when it does not.
  if (previous.blockId !== null && current.blockId !== null) {
    return previous.blockId !== current.blockId;
  }
  return looksSeparate(lines, leading) || setApart(lines, after, frame);
}

/** The lines cannot be one paragraph: a blank line between, a size change, a column. */
function looksSeparate({ previous, current }: Neighbours, leading: number): boolean {
  const gap = previous.baseline - current.baseline;
  const step = Math.max(leading, 1.1 * previous.sizePt);
  if (gap < 0 || gap > BLANK_LINE * step) return true;
  if (Math.abs(current.sizePt - previous.sizePt) > 1) return true;
  return isTabular(previous) || isTabular(current);
}

/**
 * An indented first line that ran to the measure and wrapped onto a flush
 * line: a paragraph, however evenly the indent and the ragged end happen to
 * sit ("I declare under penalty of perjury…" came out a centred heading over
 * a paragraph of its own). A heading stops where it likes; this line stopped
 * where the next word no longer fitted.
 */
function wrappedOnto(previous: Line, current: Line, frame: BodyFrame): boolean {
  const flush = Math.abs(current.x - frame.left) <= EDGE * current.sizePt;
  const indented = previous.x - frame.left <= DEEP_INDENT;
  const room = frame.textRight - previous.right;
  return flush && indented && room < 0.25 * current.sizePt + firstWordWidth(current);
}

/** The typesetter's signals that a new paragraph begins with `current`. */
function setApart(lines: Neighbours, after: Line | undefined, frame: BodyFrame): boolean {
  const { previous, current } = lines;
  // A centred line above a flush one is a heading — unless they share a left
  // edge, when the "centred" line is the first line of an indented block.
  const shifted = Math.abs(previous.x - current.x) > 0.5 * current.sizePt;
  const centredApart = shifted && isCentered(previous, frame) !== isCentered(current, frame);
  if (centredApart && !wrappedOnto(previous, current, frame)) return true;
  if (startsBlock(current) || deeplyShifted(lines) || changesFace(lines)) return true;
  if (irregularGapAbove(lines, after)) return true;
  return startsIndented(lines) || endedShort(previous, current, frame);
}

/** A gap this much over the block's tightest is space between paragraphs, not a line's pitch. */
const UNEVEN_GAP = 1.25;

/**
 * A tagged block is one paragraph only while its lines keep one pitch. Some
 * producers tag a whole numbered list as one block ("1." to "7." of a proof of
 * service, each a line or two with space between); set as one paragraph on
 * the median pitch, every item lands off its line. Where a gap is plainly
 * wider than the block's tightest, the block is cut there.
 */
function splitUneven(group: Line[]): Line[][] {
  if (group.length < 3 || group.some((line) => line.blockId === null)) return [group];
  const gaps = group.slice(1).map((line, index) => (group[index]?.baseline ?? 0) - line.baseline);
  const tightest = Math.min(...gaps.filter((gap) => gap > 0));
  if (!Number.isFinite(tightest) || Math.max(...gaps) <= UNEVEN_GAP * tightest) return [group];
  const parts: Line[][] = [[]];
  group.forEach((line, index) => {
    if (index > 0 && (gaps[index - 1] ?? 0) > UNEVEN_GAP * tightest) parts.push([]);
    parts.at(-1)?.push(line);
  });
  return parts;
}

function splitParagraphs(lines: readonly Line[], leading: number, frame: BodyFrame): Line[][] {
  const groups: Line[][] = [];
  lines.forEach((current, index) => {
    const previous = lines[index - 1];
    const group = groups.at(-1);
    if (previous === undefined || group === undefined) {
      groups.push([current]);
      return;
    }
    const neighbours = { previous, current, next: lines[index + 1] };
    if (breaksBefore(neighbours, lines[index + 2], leading, frame)) {
      groups.push([current]);
    } else group.push(current);
  });
  return groups.flatMap(splitUneven);
}

interface Indents {
  left: number;
  right: number;
  first: number;
}

function indentsOf(
  lines: readonly Line[],
  frame: BodyFrame,
  alignment: Alignment,
  fullWidth = false,
  widthScale?: number
): Indents {
  const first = lines[0];
  if (first === undefined || alignment === 'center') return { left: 0, right: 0, first: 0 };
  if (fullWidth) {
    const left = Math.min(...lines.map((line) => line.x)) - frame.left;
    const widest = Math.max(...lines.map((line) => line.right));
    return { left, right: Math.min(0, frame.right - widest - 1), first: 0 };
  }
  const rest = lines.slice(1);
  const paragraphLeft = rest.length === 0 ? first.x : Math.min(...rest.map((line) => line.x));
  const widest = Math.max(...lines.map((line) => line.right));
  const firstLine = first.x - paragraphLeft;
  // The paragraph is as wide as its widest line plus a hair for Word's metrics,
  // but never wide enough for a word that began a line in the PDF to fit on
  // the line above it in Word — that would move every break after it.
  // Six points, or 1.2% of the width: a court's Aspose-set order comes out a
  // hair narrower than Word's Times, and one per cent over a full line is what
  // it takes to keep the last word from dropping.
  // A justified line was stretched to the measure: its natural width is
  // shorter by an unknown amount, so any slack past the measure can pull the
  // next line's first word up — and the stretch already absorbs a hair of
  // metric difference.
  const slack =
    alignment === 'justify' ? 0 : Math.max(WRAP_SLACK, 0.012 * (widest - paragraphLeft));
  // At least a point past the widest line whatever the ceiling says: a line
  // held to its exact width wraps its last word (a superscript, a period) when
  // Word's metrics differ by a hair, and an orphan word is the worse failure.
  const guessed = Math.max(widest + 1, Math.min(widest + slack, wrapCeiling(lines) - 0.5));
  // Where Word's widths for the page's face are known there is nothing to
  // guess: every line is that much wider in Word, and so is the paragraph.
  const origin = Math.min(first.x, paragraphLeft);
  const blockRight =
    widthScale === undefined ? guessed : origin + widthScale * (widest - origin) + 1;
  // Negative when the line reaches past the margin (a running head at the paper's
  // edge, a caption cell): Word lets a paragraph hang into the margin, and the
  // alternative is a word per line.
  // A left indent may be negative too: a firm's slug in the left margin of the
  // foot sits outside the frame, and held to the margin its narrow column
  // would have no width at all and wrap letter by letter.
  return {
    left: alignment === 'right' ? 0 : paragraphLeft - frame.left,
    right: frame.right - blockRight,
    first: Math.abs(firstLine) < 2 ? 0 : firstLine,
  };
}

/**
 * A single line has no break to protect: held to its own width it can only
 * lose its last word when Word sets it a hair wider (a list of names, one a
 * line, came out with every third name on two lines and the page a page
 * long). Nor have lines set in columns, which end in line breaks of their
 * own. Both keep the whole measure unless the right edge is what places them.
 */
/** Room, points, given past the end of a free line that already reaches beyond the right margin. */
const PAST_MARGIN_SLACK = 6;

function rightIndentOf(
  group: readonly Line[],
  alignment: Alignment,
  measured: number,
  held: boolean
): number {
  const free = (group.length === 1 || held) && alignment !== 'right';
  if (!free) return measured;
  // A line that itself reaches past the margin has no measure beyond it to borrow:
  // it is given a little, or Word's hair-wider setting of it wraps its last word.
  return measured < 0 ? measured - PAST_MARGIN_SLACK : 0;
}

/** A justified paragraph may be this close, points, to taking the next line's first word. */
const JUSTIFIED_MARGIN = 0.3;

/**
 * A justified paragraph's right indent, held under its real wrap ceiling
 * where the face's widths are known (wrap-ceiling.ts), and never narrower
 * than its own lines.
 */
function justifiedRight(
  group: readonly Line[],
  alignment: Alignment,
  measured: number,
  options: ParagraphOptions
): number {
  if (alignment !== 'justify' || options.fonts === undefined) return measured;
  const ceiling = naturalCeiling(group, options.fonts, options.widthScale ?? 1);
  if (!Number.isFinite(ceiling)) return measured;
  const widest = Math.max(...group.map((line) => line.right));
  const right = Math.max(
    widest,
    Math.min(options.frame.right - measured, ceiling - JUSTIFIED_MARGIN)
  );
  return options.frame.right - right;
}

function alignmentFor(group: Line[], options: ParagraphOptions): Alignment {
  // Cells set with tab stops, and recognised lines placed by where the scan
  // had them, are set by their first cell's indent, never by their outer edges.
  if (group.some(isTabular) || options.fullWidth === true) return 'left';
  const alignment = alignmentOf(group, options.frame);
  // A numbered paragraph is flush left or justified; its marker makes it nothing else.
  if (opensWithMarker(group[0])) return alignment === 'justify' ? 'justify' : 'left';
  return alignment;
}

function describe(group: Line[], leading: number, options: ParagraphOptions): TextParagraph {
  const alignment = alignmentFor(group, options);
  const indents = indentsOf(group, options.frame, alignment, options.fullWidth, options.widthScale);
  const own = group.length >= 2 ? medianLeading(group) : (options.leadingPt ?? leading);
  const columns = group.some((line) => line.cells.length > 1);
  const flows = options.fullWidth !== true && !group.some(isTabular) && flowsFromMarker(group);
  return {
    kind: 'text',
    lines: group,
    alignment,
    leadingPt: own,
    indentLeftPt: indents.left,
    indentRightPt: rightIndentOf(
      group,
      alignment,
      justifiedRight(group, alignment, indents.right, options),
      columns && !flows
    ),
    firstLinePt: indents.first,
    spaceBeforePt: 0,
    tabStops: columns ? tabStopsOf(group, options.frame) : [],
    top: group[0]?.baseline ?? 0,
    ...(flows ? { markerTab: true } : {}),
    ...scaleOf(options),
  };
}

function scaleOf(options: Pick<ParagraphOptions, 'widthScale'>): { widthScale?: number } {
  return options.widthScale === undefined ? {} : { widthScale: options.widthScale };
}

/**
 * Two halves of a paragraph the page cut, as the one paragraph they were
 * (page-flow.ts). Its alignment and edges are read again off ALL its lines:
 * three lines at the foot of a page can end alike by chance and read as
 * justified, and held to their own narrower measure — or let out to the
 * other half's — a word moves to the line above or below and every line
 * after it with it.
 */
export function rejoined(
  upper: TextParagraph,
  lower: TextParagraph,
  frame: BodyFrame,
  fonts?: Readonly<Record<string, LayoutFont>>
): TextParagraph {
  const lines = [...upper.lines, ...lower.lines];
  const options = { frame, ...scaleOf(upper), ...(fonts === undefined ? {} : { fonts }) };
  const alignment = alignmentFor(lines, options);
  const indents = indentsOf(lines, frame, alignment, false, upper.widthScale);
  return {
    ...upper,
    lines,
    alignment,
    indentLeftPt: indents.left,
    indentRightPt: justifiedRight(lines, alignment, indents.right, options),
    firstLinePt: indents.first,
  };
}

/**
 * The lines, already in reading order (linesOf), as paragraphs. `spaceBeforePt`
 * is settled later against the page.
 */
export function paragraphsOf(lines: readonly Line[], options: ParagraphOptions): TextParagraph[] {
  const leading = options.leadingPt ?? medianLeading(lines);
  const groups =
    options.linePerParagraph === true
      ? lines.map((line) => [line])
      : splitParagraphs(lines, leading, options.frame);
  return groups.map((group) => describe(group, leading, options));
}
