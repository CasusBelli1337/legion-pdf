/**
 * Paragraphs set on Word's "multiple" line spacing (single, 1.15, double),
 * not on an exact pitch. Everything here is otherwise rebuilt on EXACT line
 * boxes, whose baseline sits four fifths of the way down the box; on multiple
 * spacing Word puts the text at the TOP of each line's box and the extra room
 * under it. So a double-spaced paragraph's first line sits a single line
 * below whatever is above it, not a double one — closer than an exact box of
 * its pitch allows. Held to exact boxes, such a paragraph had to be squeezed
 * to fit under its heading: every line of a letter or a contract a few points
 * tighter than the page, and the rest of the page riding up.
 *
 * Where a paragraph of several lines cannot have its exact box, and its face
 * is one whose line height is known, it is set on multiple spacing instead:
 * the same pitch, the text at the top of each box, as it was typed.
 */

import type { LayoutFont } from '@shared/types';
import type { TextParagraph } from './model';
import { runStyleFor } from './styles';

export interface AutoSpacing {
  /** From the top of a line's box down to its baseline, points. */
  ascentPt: number;
  /** One single-spaced line of the face at this size, points: Word's unit for "multiple". */
  singlePt: number;
}

/** Ascent and single line height, as shares of the type size, for the faces Word's metrics are known for. */
const FACES: Readonly<Record<string, { ascent: number; single: number }>> = {
  'Times New Roman': { ascent: 0.891, single: 1.149 },
  Arial: { ascent: 0.905, single: 1.149 },
  'Courier New': { ascent: 0.833, single: 1.133 },
};

/** The face most of the paragraph's first line is set in, with its size. */
function leadFace(
  paragraph: TextParagraph,
  fonts: Readonly<Record<string, LayoutFont>>
): { name: string; sizePt: number } | null {
  const line = paragraph.lines[0];
  const run = line?.cells
    .flatMap((cell) => cell.runs)
    .sort((a, b) => b.text.length - a.text.length)[0];
  const font = run === undefined ? undefined : fonts[run.fontKey];
  if (line === undefined || run === undefined || font === undefined || run.hidden) return null;
  return { name: runStyleFor(font).wordFont, sizePt: line.sizePt };
}

/** How the paragraph would sit on multiple spacing, or null when its face's metrics are not known. */
export function autoSpacingOf(
  paragraph: TextParagraph,
  fonts: Readonly<Record<string, LayoutFont>>
): AutoSpacing | null {
  const face = leadFace(paragraph, fonts);
  const metrics = face === null ? undefined : FACES[face.name];
  if (face === null || metrics === undefined) return null;
  const singlePt = metrics.single * face.sizePt;
  // Tighter than single spacing is an exact pitch, whatever else it is.
  if (paragraph.leadingPt < 0.98 * singlePt) return null;
  return { ascentPt: metrics.ascent * face.sizePt, singlePt };
}

/** Word's `w:line` for multiple spacing: 240ths of a single line. */
export function autoLineOf(paragraph: TextParagraph, spacing: AutoSpacing): number {
  return Math.round((paragraph.leadingPt / spacing.singlePt) * 240);
}
