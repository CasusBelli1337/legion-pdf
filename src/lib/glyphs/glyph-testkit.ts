/**
 * TEST SUPPORT ONLY. Lines of text as pdfjs would hand them over: one run per
 * call, with one glyph per letter at the widths given (default 5 points, a
 * blank 3), so a test can say exactly where every letter is.
 */

import type { PageGlyph } from './glyph-walk';
import { mapPageText } from './page-text-map';
import type { PageTextMap, TextRun } from './page-text-map';

export interface TestLine {
  text: string;
  x: number;
  y: number;
  /** Letters drawn by one glyph, e.g. ['fi'] for a ligature. */
  ligatures?: readonly string[];
  hasEOL?: boolean;
  /** Width per letter; a ligature is as wide as its letters together. */
  width?: number;
  uncertain?: boolean;
}

const SIZE = 10;
const BLANK = 3;

function glyphAt(unicode: string, x: number, y: number, width: number): PageGlyph {
  return {
    unicode,
    box: { x, y: y - 2, width, height: 11 },
    origin: { x, y },
    angle: 0,
    size: SIZE,
    invisible: false,
    hidden: false,
    offPage: false,
    uncertain: false,
  };
}

export interface TestPage {
  items: TextRun[];
  glyphs: PageGlyph[];
  map: PageTextMap;
}

function pieces(text: string, ligatures: readonly string[]): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length;) {
    const ligature = ligatures.find((each) => text.startsWith(each, at));
    out.push(ligature ?? text[at] ?? '');
    at += ligature?.length ?? 1;
  }
  return out;
}

export function testPage(lines: readonly TestLine[]): TestPage {
  const items: TextRun[] = [];
  const glyphs: PageGlyph[] = [];
  for (const line of lines) {
    const each = line.width ?? 5;
    let x = line.x;
    for (const piece of pieces(line.text, line.ligatures ?? [])) {
      const width = piece === ' ' ? BLANK : each * piece.length;
      glyphs.push({ ...glyphAt(piece, x, line.y, width), uncertain: line.uncertain === true });
      x += width;
    }
    items.push({
      str: line.text,
      transform: [SIZE, 0, 0, SIZE, line.x, line.y],
      width: x - line.x,
      height: SIZE,
      ...(line.hasEOL === undefined ? {} : { hasEOL: line.hasEOL }),
    });
  }
  return { items, glyphs, map: mapPageText(items, glyphs) };
}
