/**
 * Welding the lines of a selection back into prose: which line ends run on
 * with a space, which end a paragraph, which start a new turn of a transcript,
 * and which carry a word broken by a hyphen.
 */

import { centerY, median, rightOf } from './item-geometry';
import type { SelectedLine } from './smart-text';

/** A last line this far short of the right margin ended its paragraph. */
const SHORT_LINE_FRACTION = 0.25;

/** An indent this far past the column's usual left edge starts a paragraph. */
const INDENT_PT = 6;

/** More than this much extra leading starts a new paragraph. */
const PARAGRAPH_GAP_RATIO = 1.6;

interface ColumnMetrics {
  left: number;
  right: number;
}

function metricsFor(lines: readonly SelectedLine[]): Map<string, ColumnMetrics> {
  // One pass: a whole-document copy has thousands of lines and hundreds of columns.
  const groups = new Map<string, SelectedLine[]>();
  for (const line of lines) {
    const key = columnKey(line);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [line]);
    else group.push(line);
  }
  const metrics = new Map<string, ColumnMetrics>();
  for (const [key, group] of groups) {
    metrics.set(key, {
      left: median(group.map((line) => line.box.x)),
      right: Math.max(...group.map((line) => rightOf(line.box))),
    });
  }
  return metrics;
}

function columnKey(line: SelectedLine): string {
  return `${line.page}:${line.region ?? 'x'}:${line.column}`;
}

/** The usual step between lines, for the whole selection and for each side-by-side block of it. */
interface LineSteps {
  overall: number;
  byBlock: Map<string, number>;
}

/** The step down from the line above, when both are in one column; null otherwise. */
function stepAt(lines: readonly SelectedLine[], index: number): number | null {
  const previous = lines[index - 1];
  const line = lines[index];
  if (previous === undefined || line === undefined) return null;
  if (columnKey(previous) !== columnKey(line)) return null;
  const gap = centerY(previous.box) - centerY(line.box);
  return gap > 0 ? gap : null;
}

function stepsOf(lines: readonly SelectedLine[]): LineSteps {
  const all: number[] = [];
  const blocks = new Map<string, number[]>();
  lines.forEach((line, index) => {
    const gap = stepAt(lines, index);
    if (gap === null) return;
    all.push(gap);
    if (line.column !== 0)
      blocks.set(columnKey(line), [...(blocks.get(columnKey(line)) ?? []), gap]);
  });
  const byBlock = new Map<string, number>();
  for (const [key, gaps] of blocks) if (gaps.length > 1) byBlock.set(key, median(gaps));
  return { overall: all.length > 0 ? median(all) : Number.POSITIVE_INFINITY, byBlock };
}

/**
 * A caption block is set tighter than the page around it (its title runs at
 * half the pleading's line step), so its paragraphs are judged by its own step.
 */
function typicalGapFor(line: SelectedLine, steps: LineSteps): number {
  return steps.byBlock.get(columnKey(line)) ?? steps.overall;
}

type Seam = 'hyphen' | 'line' | 'paragraph' | 'space';

/** How one sentence ends: its stop, and any quote or bracket closed after it. */
const SENTENCE_END = /[.?!:]["”’')\]]*$/;

/**
 * Where a turn of a transcript starts: "Q." and "A.", and the speaker lines
 * between them ("THE WITNESS:", "MR. ARBUTHNOT:", "BY MS. FERREIRA:").
 */
const TURN_START =
  /^(?:[QA][.:]\s|[QA]\s{2,}\S|(?:THE [A-Z]+(?: [A-Z]+)?|(?:BY )?(?:MR|MS|MRS|DR)\. [A-Z][A-Za-z'’-]+):)/;

/**
 * A line that stops well short of the column's right edge ended its paragraph –
 * measured against the column's WIDTH, never its absolute right coordinate,
 * which is a page-margin number and says nothing about how full the line is.
 */
function isShort(line: SelectedLine, column: ColumnMetrics | undefined): boolean {
  if (column === undefined) return false;
  const width = column.right - column.left;
  return width > 0 && rightOf(line.box) < column.right - width * SHORT_LINE_FRACTION;
}

interface SeamContext {
  metrics: Map<string, ColumnMetrics>;
  typicalGap: number;
  /** The line before `previous`, when it sits in the same column. */
  earlier: SelectedLine | undefined;
}

/**
 * A first-line indent, judged two ways at once. Against the column's usual
 * left edge alone, every line of a block quote is "indented" and each became
 * its own paragraph; against the line above alone, the second line of every
 * hanging indent is. So the line has to be in from the column's edge AND
 * start somewhere other than the line above does (a centred heading above an
 * indented first line counts).
 */
function startsIndented(
  previous: SelectedLine,
  line: SelectedLine,
  column: ColumnMetrics | undefined
): boolean {
  if (column === undefined || line.box.x - column.left <= INDENT_PT) return false;
  if (columnKey(previous) !== columnKey(line)) return true;
  return Math.abs(line.box.x - previous.box.x) > INDENT_PT;
}

/** The line after a block quote: back out to the margin, after an indented run that ended a sentence. */
function leavesIndentedBlock(
  previous: SelectedLine,
  line: SelectedLine,
  context: SeamContext
): boolean {
  const { earlier } = context;
  if (earlier === undefined || previous.box.x - line.box.x <= INDENT_PT) return false;
  return Math.abs(earlier.box.x - previous.box.x) <= INDENT_PT && SENTENCE_END.test(previous.text);
}

/** Between two side-by-side blocks: a sentence may run on into the next column, a caption does not. */
function blockSeam(previous: SelectedLine, line: SelectedLine): Seam {
  return !SENTENCE_END.test(previous.text) && /^[a-z]/.test(line.text) ? 'space' : 'paragraph';
}

function isBlockBoundary(previous: SelectedLine, line: SelectedLine): boolean {
  return (
    previous.page === line.page &&
    previous.region === line.region &&
    previous.column !== line.column
  );
}

function startsParagraph(
  previous: SelectedLine,
  line: SelectedLine,
  context: SeamContext
): boolean {
  const { metrics } = context;
  if (startsIndented(previous, line, metrics.get(columnKey(line)))) return true;
  if (leavesIndentedBlock(previous, line, context)) return true;
  return (
    isShort(previous, metrics.get(columnKey(previous))) && /[.?!]["')\]]?$/.test(previous.text)
  );
}

/** "Date:", "Time:", "Dept.:", "Judge:" – the labelled lines under a caption's title. */
const LABELLED_LINE = /^[A-Z][A-Za-z. ]{1,18}:(?:\s|$)/;

/** Two lines of one flow: a paragraph break where the step is wide, otherwise `within`. */
function flowSeam(
  previous: SelectedLine,
  line: SelectedLine,
  context: SeamContext,
  within: 'line' | 'space'
): Seam {
  if (columnKey(previous) !== columnKey(line)) return within;
  const leading = centerY(previous.box) - centerY(line.box);
  return leading > context.typicalGap * PARAGRAPH_GAP_RATIO ? 'paragraph' : within;
}

function seamBetween(previous: SelectedLine, line: SelectedLine, context: SeamContext): Seam {
  if (/[A-Za-z]-$/.test(previous.text) && /^[a-z]/.test(line.text)) return 'hyphen';
  if (isBlockBoundary(previous, line)) return blockSeam(previous, line);
  if (TURN_START.test(line.text)) return 'line';
  if (line.column !== 0 && LABELLED_LINE.test(line.text)) {
    return flowSeam(previous, line, context, 'line');
  }
  if (startsParagraph(previous, line, context)) return 'paragraph';
  return flowSeam(previous, line, context, 'space');
}

const SEAM_TEXT: Record<Exclude<Seam, 'hyphen'>, string> = {
  line: '\n',
  paragraph: '\n\n',
  space: ' ',
};

export interface WeldedLines {
  text: string;
  /** How many line-end hyphens were taken out to put a broken word back together. */
  healedHyphens: number;
}

/** Ordered lines welded into flowing prose, with the count the copy check needs. */
export function weldLines(lines: readonly SelectedLine[]): WeldedLines {
  const metrics = metricsFor(lines);
  const steps = stepsOf(lines);
  const parts: string[] = [lines[0]?.text ?? ''];
  let healedHyphens = 0;
  for (let index = 1; index < lines.length; index += 1) {
    const previous = lines[index - 1];
    const line = lines[index];
    if (previous === undefined || line === undefined) continue;
    const before = lines[index - 2];
    const earlier =
      before !== undefined && columnKey(before) === columnKey(previous) ? before : undefined;
    const typicalGap = typicalGapFor(line, steps);
    const seam = seamBetween(previous, line, { metrics, typicalGap, earlier });
    if (seam === 'hyphen') {
      parts[parts.length - 1] = (parts.at(-1) ?? '').slice(0, -1);
      healedHyphens += 1;
      parts.push(line.text);
    } else parts.push(SEAM_TEXT[seam], line.text);
  }
  return { text: parts.join(''), healedHyphens };
}
