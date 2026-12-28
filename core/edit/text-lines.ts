/**
 * From placed glyphs to the lines of a page.
 *
 * The walker says where every glyph is; this decides which glyphs make a line
 * and where one piece of text on a baseline ends and the next begins (a
 * pleading's line numbers, a table's cells). paragraphs.ts then decides which
 * lines make a paragraph.
 *
 * Everything is measured in the text's OWN frame ("along" the baseline and
 * "across" it), so a paragraph on a sideways scan is the same arithmetic as an
 * upright one. Pure: no PDF objects, only numbers, so the rules are unit tested
 * on synthetic glyphs.
 */

import type { PdfPoint } from '@shared/types';
import { cutLineNumbers } from './line-numbers';
import type { ScanResult, ShownGlyph } from './text-runs';

export interface PlacedGlyph extends ShownGlyph {
  /** Index of the show operation in the scan, and of the glyph within it. */
  show: number;
  item: number;
  index: number;
  fontName: string;
  /**
   * The size the glyph is DRAWN at, in user-space points: the `Tf` operand
   * times whatever the text matrix and the page transform do to it. `advance`
   * is in the same units. The operand alone is not a size — see `drawnScale`.
   */
  size: number;
  fillColor: string;
  renderMode: number;
  /** Text direction in radians (0 = left to right, upright). */
  angle: number;
  /**
   * The paragraph-level structure element the glyph is filed under (a paragraph,
   * table cell, list item — see structure.ts); null when the file is not tagged.
   */
  tag: number | null;
}

/** A glyph's baseline start, in the text frame. */
export interface FramePoint {
  along: number;
  across: number;
}

export interface TextLine {
  glyphs: PlacedGlyph[];
  /** What each glyph shows, glyph for glyph (unknown is U+FFFD). */
  chars: string[];
  /** Baseline position across the text direction. */
  baseline: number;
  /** Start and end of the INK along the text direction: trailing spaces are not counted. */
  start: number;
  end: number;
  /** The size most of the line's ink is set in — a stray superscript or space does not vote. */
  size: number;
  fontName: string;
  text: string;
  /** Width of the first word along the baseline — the paragraph-break test needs it. */
  firstWordWidth: number;
  /** The structure elements of the first and last ink on the line; null when untagged. */
  tagFirst: number | null;
  tagLast: number | null;
}

/** Gap between glyphs that reads as a word space, as a share of the size. */
export const WORD_GAP = 0.18;
/** How far off a baseline a glyph may sit and still be on that line. */
const LINE_TOLERANCE = 0.35;
/**
 * A gap this many sizes wide along one baseline is a gutter, not a space: the
 * margin between a pleading's line numbers and its text, or between two
 * columns. Each side becomes its own line.
 */
const COLUMN_GAP = 1.6;
/** A tagged file changing paragraph across a gap this many sizes wide has changed cell. */
const TAGGED_GAP = 0.6;
/** The clear space, in sizes, a cell keeps from the one before it even when it is full. */
const COLUMN_CLEARANCE = 0.1;
/** How closely two starts must agree to be the same column, in points. */
const COLUMN_SNAP = 1;

export function angleOf(matrix: readonly number[]): number {
  return Math.atan2(matrix[1] ?? 0, matrix[0] ?? 1);
}

/**
 * How far a show's matrix stretches one unit of text space, along the baseline
 * and across it. Word's own PDF export writes `/F1 12 Tf` under a unit matrix,
 * so the operand IS the size — but Acrobat PDFMaker writes `/TT0 1 Tf` and puts
 * the 12 in `Tm`, and printer drivers ("Microsoft Print to PDF") write `/F1 100
 * Tf` under a `0.12 … cm`. Reading the operand as points made the first kind a
 * 1pt paragraph and the second a 100pt one, and the editor opened at that size.
 */
export function drawnScale(matrix: readonly number[]): { along: number; across: number } {
  return {
    along: Math.hypot(matrix[0] ?? 1, matrix[1] ?? 0),
    across: Math.hypot(matrix[2] ?? 0, matrix[3] ?? 1),
  };
}

/** A size is reported to the hundredth of a point; the matrix arithmetic leaves dust. */
function tidy(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Every glyph a scan placed, flattened with the state it was drawn under. Sizes
 * and advances leave here in USER SPACE, the units every position already is in;
 * the scan's own `ShowOperation` keeps text-space numbers for rewriting `TJ`.
 */
export function placedGlyphs(
  scan: ScanResult,
  tags: ReadonlyMap<number, number> = new Map()
): PlacedGlyph[] {
  const glyphs: PlacedGlyph[] = [];
  scan.shows.forEach((show, showIndex) => {
    const angle = angleOf(show.matrix);
    const scale = drawnScale(show.matrix);
    show.items.forEach((item, itemIndex) => {
      if (item.kind !== 'glyphs') return;
      item.glyphs.forEach((glyph, index) => {
        glyphs.push({
          ...glyph,
          advance: glyph.advance * scale.along,
          show: showIndex,
          item: itemIndex,
          index,
          fontName: show.fontName,
          size: tidy(Math.abs(show.size) * scale.across),
          fillColor: show.fillColor,
          renderMode: show.renderMode,
          angle,
          tag: show.mcid === null ? null : (tags.get(show.mcid) ?? null),
        });
      });
    });
  });
  return glyphs;
}

/** User space → the frame of text running at `angle`. */
export function toFrame(point: PdfPoint, angle: number): FramePoint {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { along: point.x * cos + point.y * sin, across: -point.x * sin + point.y * cos };
}

/** The frame → user space. */
export function fromFrame(point: FramePoint, angle: number): PdfPoint {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: point.along * cos - point.across * sin, y: point.along * sin + point.across * cos };
}

function sameAngle(first: number, second: number): boolean {
  return Math.abs(Math.atan2(Math.sin(first - second), Math.cos(first - second))) < 0.02;
}

type Decode = (glyph: PlacedGlyph) => string;

/** The line's text with word gaps as spaces, and how wide its first word is. */
function readLine(
  glyphs: readonly PlacedGlyph[],
  chars: readonly string[],
  angle: number
): { text: string; firstWordWidth: number } {
  let text = '';
  let penEnd: number | null = null;
  let firstWordEnd: number | null = null;
  glyphs.forEach((glyph, index) => {
    const start = toFrame(glyph.origin, angle).along;
    const character = chars[index] ?? '';
    const breaks = penEnd !== null && (start - penEnd > WORD_GAP * glyph.size || character === ' ');
    if (breaks) {
      if (firstWordEnd === null && text.trim() !== '') firstWordEnd = penEnd;
      if (!text.endsWith(' ') && character !== ' ') text += ' ';
    }
    text += character;
    penEnd = start + glyph.advance;
  });
  const first = glyphs.find((_glyph, index) => (chars[index] ?? '').trim() !== '') ?? glyphs[0];
  const lineStart = first === undefined ? 0 : toFrame(first.origin, angle).along;
  return {
    text: text.replace(/\s+/g, ' ').trim(),
    firstWordWidth: (firstWordEnd ?? penEnd ?? lineStart) - lineStart,
  };
}

interface Row {
  glyphs: PlacedGlyph[];
  baseline: number;
  size: number;
}

/** Visible glyphs running at `angle`, gathered by baseline, top to bottom. */
function rowsOf(glyphs: readonly PlacedGlyph[], angle: number): Row[] {
  const placed = glyphs
    .filter(
      (glyph) =>
        glyph.renderMode !== 3 &&
        glyph.renderMode !== 7 &&
        sameAngle(glyph.angle, angle) &&
        glyph.size > 0
    )
    .map((glyph) => ({ glyph, at: toFrame(glyph.origin, angle) }));
  placed.sort(
    (first, second) => second.at.across - first.at.across || first.at.along - second.at.along
  );
  const rows: Row[] = [];
  for (const { glyph, at } of placed) {
    const row = rows.find(
      (candidate) =>
        Math.abs(candidate.baseline - at.across) <=
        LINE_TOLERANCE * Math.max(candidate.size, glyph.size)
    );
    if (row === undefined) rows.push({ glyphs: [glyph], baseline: at.across, size: glyph.size });
    else row.glyphs.push(glyph);
  }
  for (const row of rows) {
    row.glyphs.sort((a, b) => toFrame(a.origin, angle).along - toFrame(b.origin, angle).along);
  }
  return rows;
}

/**
 * Lines of text running at `angle`, top to bottom. A glyph joins a line when it
 * sits on that line's baseline; invisible (mode 3) and clipping (mode 7) text is
 * not a line anyone can see, so it is left out.
 */
export function groupLines(
  glyphs: readonly PlacedGlyph[],
  angle: number,
  decode: Decode
): TextLine[] {
  const blank = new Set(glyphs.filter((glyph) => decode(glyph).trim() === ''));
  const rows = rowsOf(glyphs, angle).map((row) => ({
    baseline: row.baseline,
    segments: cut(row.glyphs, angle, blank, isGutter),
  }));
  // Where text begins after a gutter: the starts of cells, never the left margin.
  const starts = rows.flatMap((row) =>
    row.segments.slice(1).map((segment) => frameOf(segment[0], angle))
  );
  const startsColumn: Cuts = (previous, glyph, gap, start) =>
    (previous.tag === null || previous.tag !== glyph.tag) &&
    gap > COLUMN_CLEARANCE * glyph.size &&
    hasColumnAt(starts, { along: start, across: toFrame(glyph.origin, angle).across }, glyph.size);
  const along = (glyph: PlacedGlyph): number => toFrame(glyph.origin, angle).along;
  const pieces = cutLineNumbers(
    rows.map((row) => row.segments),
    { along, decode, wordGap: WORD_GAP }
  );
  return rows.flatMap((row, index) =>
    (pieces[index] ?? [])
      .flatMap((segment) => cut(segment, angle, blank, startsColumn))
      .map((segment) => lineOf(segment, row.baseline, angle, decode))
      .filter((line) => line.text !== '')
  );
}

/** `gap` is the clear space since the last ink; `start` is where `glyph` begins. */
type Cuts = (previous: PlacedGlyph, glyph: PlacedGlyph, gap: number, start: number) => boolean;

/** Whether the gap before `glyph` separates two pieces of text that only share a baseline. */
const isGutter: Cuts = (previous, glyph, gap) => {
  if (previous.tag !== null && glyph.tag !== null) {
    // The writer's own word: one element is one paragraph (a tab inside it is still inside it).
    return previous.tag !== glyph.tag && gap > TAGGED_GAP * glyph.size;
  }
  return gap > COLUMN_GAP * glyph.size;
};

/**
 * One run of glyphs along a baseline, cut wherever `cuts` says two pieces meet.
 * Gaps are measured from ink to ink: a writer's trailing space (Word ends every
 * table cell with one) is not text that closes the gap to the next cell.
 */
function cut(
  ordered: readonly PlacedGlyph[],
  angle: number,
  blank: ReadonlySet<PlacedGlyph>,
  cuts: Cuts
): PlacedGlyph[][] {
  const segments: PlacedGlyph[][] = [];
  let current: PlacedGlyph[] = [];
  // Ink to ink; before the first ink, from the spaces Word leaves in an empty table cell,
  // which belong to that cell and not to the text a column further on.
  let last: { glyph: PlacedGlyph; end: number } | null = null;
  let inked = false;
  for (const glyph of ordered) {
    const start = toFrame(glyph.origin, angle).along;
    const isBlank = blank.has(glyph);
    if (isBlank && inked) {
      current.push(glyph);
      continue;
    }
    if (last !== null && current.length > 0 && cuts(last.glyph, glyph, start - last.end, start)) {
      segments.push(current);
      current = [];
    }
    current.push(glyph);
    last = { glyph, end: start + glyph.advance };
    inked ||= !isBlank;
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

function frameOf(glyph: PlacedGlyph | undefined, angle: number): FramePoint {
  return glyph === undefined ? { along: NaN, across: NaN } : toFrame(glyph.origin, angle);
}

/** How many sizes above or below a line another row may be and still be the same table. */
const COLUMN_REACH = 3.2;

/**
 * Whether a column starts at `at`: some piece of text on a row close above or
 * below begins at the same place. A table's cells line up under each other; the
 * words of a paragraph do not. A narrower gap is then still a column break when
 * the text after it begins exactly there — a printer driver sets a table cell
 * 1.2 sizes from its neighbour, closer than any rule about gap width alone can
 * safely call a gutter. The rows must be close: a memo's "RE:" and the text
 * after its tab are one line, even when a list far down the page happens to be
 * indented to the same stop.
 */
function hasColumnAt(starts: readonly FramePoint[], at: FramePoint, size: number): boolean {
  return starts.some((start) => {
    const apart = Math.abs(start.across - at.across);
    return (
      Math.abs(start.along - at.along) <= COLUMN_SNAP &&
      apart > 0.35 * size &&
      apart <= COLUMN_REACH * size
    );
  });
}

/** The most common value, ties to the first seen. */
export function commonest<T>(values: readonly T[]): T | undefined {
  const counts = new Map<T, number>();
  let best: T | undefined;
  for (const value of values) {
    const count = (counts.get(value) ?? 0) + 1;
    counts.set(value, count);
    if (best === undefined || count > (counts.get(best) ?? 0)) best = value;
  }
  return best;
}

/** Where a line's ink starts and ends, and the structure elements at each end. */
function extentOf(ink: readonly PlacedGlyph[], all: readonly PlacedGlyph[], angle: number) {
  const first = ink[0] ?? all[0];
  const last = ink.at(-1) ?? all.at(-1);
  const end = last === undefined ? 0 : toFrame(last.origin, angle).along + last.advance;
  return {
    start: first === undefined ? 0 : toFrame(first.origin, angle).along,
    end,
    tagFirst: first?.tag ?? null,
    tagLast: last?.tag ?? null,
  };
}

function lineOf(ordered: PlacedGlyph[], baseline: number, angle: number, decode: Decode): TextLine {
  const chars = ordered.map(decode);
  const ink = ordered.filter((_glyph, index) => (chars[index] ?? '').trim() !== '');
  // The row was gathered within a tolerance, and a pleading's line numbers rarely sit exactly
  // on the baseline of the text beside them: the line's baseline is where ITS ink stands.
  const own = commonest(ink.map((glyph) => Math.round(toFrame(glyph.origin, angle).across * 100)));
  const voters = ink.length > 0 ? ink : ordered;
  return {
    glyphs: ordered,
    chars,
    baseline: own === undefined ? baseline : own / 100,
    ...extentOf(ink, ordered, angle),
    size: commonest(voters.map((glyph) => glyph.size)) ?? 0,
    fontName: commonest(voters.map((glyph) => glyph.fontName)) ?? '',
    ...readLine(ordered, chars, angle),
  };
}

/** The line the point is on (or nearest to, within a line's height), else -1. */
export function lineAt(lines: readonly TextLine[], at: FramePoint): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  lines.forEach((line, index) => {
    const above = line.baseline + line.size * 0.9;
    const below = line.baseline - line.size * 0.3;
    const vertical =
      at.across > above ? at.across - above : at.across < below ? below - at.across : 0;
    const horizontal =
      at.along < line.start ? line.start - at.along : at.along > line.end ? at.along - line.end : 0;
    const distance = Math.hypot(vertical, horizontal * 0.25);
    if (vertical <= line.size && horizontal <= line.size * 2 && distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}
