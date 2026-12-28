/**
 * Two facts about a font that only matter once a glyph is about to be doubted
 * or called hidden, so they are read then and not before (an embedded font
 * program is parsed to answer the first; each font is read once).
 *
 * BLANK GLYPHS. A space draws no ink, so there is nothing of it to hide and
 * nothing to doubt. Word ends nearly every table cell with a space that pokes
 * out of the cell's clip; without this, every such page would be listed as
 * "could not check" over a glyph nobody could ever see. A glyph is blank when
 * the font itself says its code is white space, and that is only ever used to
 * drop a DOUBT, never to call anything hidden.
 *
 * GLYPHS THAT BRING THEIR OWN COLOUR. A Type 3 font's glyphs are little
 * drawings that may set their own colours, so the text colour in force says
 * nothing sure about what a reader sees. Such text is never called hidden for
 * matching its background.
 *
 * GLYPHS THAT DRAW NOTHING. scrub-text-empty.ts reads the font's program for
 * them; this adds the one exception that keeps a space a space.
 */

import { PDFDict, PDFName } from 'pdf-lib';
import { fontCodecOf, type FontCodec } from '../edit/font-codec';
import { emptyGlyphsOf } from './scrub-text-empty';
import { throwIfTooLarge } from '@core/streams/decode-capped';

export interface Faces {
  /** The font named `fontName` says `code` is white space. */
  blank(fontName: string, code: number): boolean;
  /** The font's glyphs may paint in colours of their own. */
  ownColours(fontName: string): boolean;
  /**
   * The font's program proves the glyph draws nothing, and the character is
   * not one that is meant to (a space, a soft hyphen, a joiner).
   */
  drawsNothing(fontName: string, code: number): boolean;
  /**
   * What the font says a code stands for: white space (or another character
   * meant to draw nothing), text a reader would expect to see, or nothing
   * this can read.
   */
  meaning(fontName: string, code: number): 'blank' | 'text' | 'unknown';
}

const CODECS = new WeakMap<PDFDict, FontCodec>();

function codecOf(font: PDFDict): FontCodec {
  const known = CODECS.get(font);
  if (known !== undefined) return known;
  const codec = fontCodecOf(font);
  CODECS.set(font, codec);
  return codec;
}

function fontNamed(resources: PDFDict | undefined, fontName: string): PDFDict | undefined {
  try {
    const fonts = resources?.lookupMaybe(PDFName.Font, PDFDict);
    return fonts?.lookupMaybe(PDFName.of(fontName), PDFDict);
  } catch {
    return undefined;
  }
}

function textOf(font: PDFDict, code: number): string | undefined {
  try {
    return codecOf(font).decode(code);
  } catch (error) {
    throwIfTooLarge(error);
    return undefined;
  }
}

function saysBlank(font: PDFDict, code: number): boolean {
  const text = textOf(font, code);
  return text !== undefined && text.length > 0 && text.trim() === '';
}

/** Characters that are meant to draw nothing: spaces, controls, soft hyphens, joiners, marks. */
const MEANT_BLANK: readonly (readonly [number, number])[] = [
  [0x00, 0x20],
  [0x7f, 0xa0],
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x1680, 0x1680],
  [0x2000, 0x200f],
  [0x2028, 0x202f],
  [0x205f, 0x206f],
  [0x3000, 0x3000],
  [0xfeff, 0xfeff],
  // The space and the no-break space of a symbol font, which live in the private-use area.
  [0xf020, 0xf020],
  [0xf0a0, 0xf0a0],
];

function isMeantBlank(text: string): boolean {
  return [...text].every((character) => {
    const point = character.codePointAt(0) ?? 0;
    return MEANT_BLANK.some(([low, high]) => point >= low && point <= high);
  });
}

/**
 * A blank glyph that stands for a space is a space, not hidden text. When the
 * font does not say what a code means, a one-byte code 32 is taken for a
 * space, and a two-byte code for anything at all: nothing is called hidden on
 * a guess.
 */
function meantBlank(font: PDFDict, code: number): boolean {
  const text = textOf(font, code);
  if (text !== undefined) return isMeantBlank(text);
  const subtype = font.get(PDFName.of('Subtype'));
  const twoByte = subtype instanceof PDFName && subtype.decodeText() === 'Type0';
  return twoByte || code === 32;
}

/** The facts for the fonts one resource dictionary names. */
export function facesOf(resources: PDFDict | undefined): Faces {
  const fonts = new Map<string, PDFDict | undefined>();
  const named = (fontName: string): PDFDict | undefined => {
    if (!fonts.has(fontName)) fonts.set(fontName, fontNamed(resources, fontName));
    return fonts.get(fontName);
  };
  return {
    blank: (fontName, code) => {
      const font = named(fontName);
      return font !== undefined && saysBlank(font, code);
    },
    ownColours: (fontName) => {
      const font = named(fontName);
      // A font that cannot be read is not trusted to take the text colour either.
      if (font === undefined) return true;
      const subtype = font.get(PDFName.of('Subtype'));
      return !(subtype instanceof PDFName) || subtype.decodeText() === 'Type3';
    },
    meaning: (fontName, code) => {
      const font = named(fontName);
      const text = font === undefined ? undefined : textOf(font, code);
      if (text === undefined || text.length === 0) return 'unknown';
      return isMeantBlank(text) ? 'blank' : 'text';
    },
    drawsNothing: (fontName, code) => {
      const font = named(fontName);
      const empty = font === undefined ? null : emptyGlyphsOf(font);
      return font !== undefined && empty !== null && empty(code) && !meantBlank(font, code);
    },
  };
}
