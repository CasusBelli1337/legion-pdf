/**
 * Synthetic glyphs for the line and paragraph tests: every glyph half an em
 * wide, so a line's ends are arithmetic (`x + characters × size / 2`).
 */

import type { PlacedGlyph } from './text-lines';

/** A glyph half an em wide, drawn at (x, y) — the shape every line test builds from. */
export function glyph(character: string, x: number, y: number, size = 12, angle = 0): PlacedGlyph {
  const advance = size * 0.5;
  return {
    code: character.charCodeAt(0),
    origin: { x, y },
    box: { x, y: y - size * 0.2, width: advance, height: size },
    advance,
    show: 0,
    item: 0,
    index: 0,
    fontName: 'F1',
    size,
    fillColor: '#000000',
    renderMode: 0,
    angle,
    tag: null,
  };
}

/** Lays a string out as glyphs from (x, y), a space being a gap not a glyph. */
export function typed(text: string, x: number, y: number, size = 12): PlacedGlyph[] {
  const glyphs: PlacedGlyph[] = [];
  let pen = x;
  for (const character of text) {
    if (character !== ' ') glyphs.push(glyph(character, pen, y, size));
    pen += size * 0.5;
  }
  return glyphs;
}

export const decode = (item: PlacedGlyph): string => String.fromCharCode(item.code);
