/**
 * The box around a paragraph: the one the Edit tool outlines and the one the
 * editor opens over, which must be the same box (an outline is a promise).
 *
 * It is drawn around INK. The spaces a writer leaves are glyphs too – Word
 * fills an empty caption cell with one, and pads the far side of a table with
 * more – and a box stretched over them reached from the title in a caption's
 * right column back across the empty left cell to the margin, over every
 * paragraph in between.
 */

import type { PdfRect } from '@shared/types';
import type { TextLine } from './text-lines';

export function inkBoundsOf(lines: readonly TextLine[]): PdfRect {
  const all = lines.flatMap((line) => line.glyphs);
  const ink = lines.flatMap((line) =>
    line.glyphs.filter((_glyph, index) => (line.chars[index] ?? '').trim() !== '')
  );
  const boxes = (ink.length > 0 ? ink : all).map((glyph) => glyph.box);
  const left = Math.min(...boxes.map((box) => box.x));
  const bottom = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const top = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: bottom, width: right - left, height: top - bottom };
}
