/**
 * The widest a paragraph may be before Word could pull a line's first word up
 * onto the line above it.
 *
 * A line carries its runs' text and its two edges, not a width per word, so
 * the first word's width is its share of the line — weighed letter by letter
 * (font-widths.ts), not counted: by the count "parties’" was a tenth too
 * wide, the ceiling sat five points too high, and the word fitted on the end
 * of the line above with a third of a point to spare.
 */

import type { LayoutFont } from '@shared/types';
import { relativeWidth } from './font-widths';
import { standardFaceOf, widthInFace } from './standard-widths';
import type { Line } from './model';

const SPACE = ' ';
/**
 * A word's share of its line is right to about one part in twenty (the face
 * is not Times, the line's spaces are stretched): the ceiling keeps that much
 * of the word in hand, or a two-letter word slips under it by a hair.
 */
const SHARE_ERROR = 0.06;

/** Points per unit of relative width on this line's first cell, or 0 when it has no text. */
function pointsPerUnit(line: Line): number {
  const cell = line.cells[0];
  if (cell === undefined) return 0;
  const units = relativeWidth(cell.runs.map((run) => run.text).join(''));
  const right = line.cells[1]?.x ?? line.right;
  return units === 0 ? 0 : (right - cell.x) / units;
}

/** How wide the line's first word is, points. */
export function firstWordWidth(line: Line): number {
  const text = line.cells[0]?.runs[0]?.text ?? '';
  const word = text.trimStart().split(/\s/)[0] ?? '';
  return relativeWidth(word) * pointsPerUnit(line);
}

/**
 * Just short of the tightest fit: for each line, its right edge plus a space
 * plus the first word of the line under it. The space is the face's own where
 * the line says (a quarter em at least — a justified line's are stretched).
 */
export function wrapCeiling(lines: readonly Line[]): number {
  let ceiling = Number.POSITIVE_INFINITY;
  lines.slice(1).forEach((line, index) => {
    const above = lines[index];
    if (above === undefined) return;
    const space = Math.max(0.25 * line.sizePt, relativeWidth(SPACE) * pointsPerUnit(above));
    ceiling = Math.min(ceiling, above.right + space + (1 - SHARE_ERROR) * firstWordWidth(line));
  });
  return ceiling;
}

type Fonts = Readonly<Record<string, LayoutFont>>;

/** Word's own width for the runs' text, or null when a face's widths are not known. */
function naturalWidth(
  runs: Line['cells'][number]['runs'],
  fonts: Fonts,
  only?: string
): number | null {
  let width = 0;
  for (const run of only === undefined ? runs : runs.slice(0, 1)) {
    const font = fonts[run.fontKey];
    const face = font === undefined || run.hidden ? null : standardFaceOf(font);
    const own = face === null ? null : widthInFace(face, only ?? run.text, run.sizePt);
    if (own === null) return null;
    width += own;
  }
  return width;
}

/** Where `above` plus the first word of `line` would end at Word's own widths, or null when it cannot be told. */
function fitOf(above: Line, line: Line, fonts: Fonts, scale: number): number | null {
  const cell = above.cells[0];
  const next = line.cells[0];
  if (cell === undefined || next === undefined || above.cells.length > 1) return null;
  const word = (next.runs[0]?.text ?? '').trimStart().split(/\s/)[0] ?? '';
  if (word === '') return null;
  const full = naturalWidth(cell.runs, fonts);
  const more = naturalWidth(next.runs, fonts, ` ${word}`);
  return full === null || more === null ? null : above.x + scale * (full + more);
}

/**
 * The wrap ceiling of a JUSTIFIED paragraph. A justified line was stretched
 * to the measure, so its right edge says nothing about how much room the
 * next line's first word would have needed: `wrapCeiling` reads every line
 * as full and the ceiling as out of reach. Where the face's widths are known
 * the line's natural width is too, and the ceiling is real: a brief's "…is
 * not a protected / party." kept "party." on its own line in the PDF by half
 * a point, and a point of slack let it climb. Infinity where it cannot be told.
 */
export function naturalCeiling(lines: readonly Line[], fonts: Fonts, scale = 1): number {
  let ceiling = Number.POSITIVE_INFINITY;
  lines.slice(1).forEach((line, index) => {
    const above = lines[index];
    const fit = above === undefined ? null : fitOf(above, line, fonts, scale);
    if (fit !== null) ceiling = Math.min(ceiling, fit);
  });
  return ceiling;
}
