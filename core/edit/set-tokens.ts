/**
 * Giving each word of an edit the glyphs it will be drawn with.
 *
 * words.ts says what every token reads and whose dress it wears; this asks the
 * fonts. A token the attorney left alone keeps the very codes the page already
 * shows — no font has to be able to spell it again. New letters go to the face
 * they are dressed in when its character map can be run backwards and it
 * really carries those glyphs; otherwise to the closest built-in face, and the
 * plan names the characters that forced it. Never a silent font swap, and
 * never the whole paragraph re-set because of one word.
 */

import type { PDFDocument, PDFFont, StandardFonts } from 'pdf-lib';
import type { TextFontChoice } from '@shared/types';
import { builtInChoiceFor } from '@shared/font-family-rules';
import { standardFontFor } from '../fonts/standard-faces';
import type { FontCodec } from './font-codec';
import type { PageText } from './inspect-text';
import type { LayoutToken } from './text-layout';
import { sameStyle, type GlyphUnit, type Piece, type PlannedToken, type Style } from './words';

/** A run of one token set in one style. */
export interface Segment {
  text: string;
  style: Style;
  /** Codes in the page's own font `style.fontName`; null when `builtIn` draws it. */
  codes: number[] | null;
  builtIn: PDFFont | null;
  width: number;
}

export interface SetToken extends LayoutToken {
  /** The old token this is, untouched; -1 when new or changed. */
  old: number;
  segments: Segment[];
  /** The page font's own space glyph, when the token's last face has one. */
  spaceCode: number | null;
}

export interface DressedTokens {
  tokens: SetToken[];
  /** Characters the document's fonts could not show, in the order met. */
  missing: string[];
  /** The built-in face used, when any word needed one. */
  choice: TextFontChoice | null;
}

/**
 * How wide pdf-lib will actually DRAW a word. Its `widthOfTextAtSize` tightens
 * kerned pairs ("Yo", "W.", "AT") that `drawText` then sets unkerned, so a word
 * measured that way is drawn wider than its measure and eats the gap after it:
 * "You asked" was written, and read back, as "Youasked".
 */
export function drawnWidth(font: PDFFont, text: string, size: number): number {
  let width = 0;
  for (const character of text) width += font.widthOfTextAtSize(character, size);
  return width;
}

/** A character no face can show is refused by name, never dropped from the page. */
function assertBuiltInCanPrint(font: PDFFont, text: string): void {
  for (const character of text) {
    try {
      font.encodeText(character);
    } catch {
      throw new RangeError(
        `"${character}" cannot be typed into this document: neither its own font nor the ` +
          'built-in fonts can show it. Remove that character and try again.'
      );
    }
  }
}

function choiceFor(codec: FontCodec | undefined): TextFontChoice {
  const choice = builtInChoiceFor(codec?.baseFont ?? '', codec?.family ?? 'serif');
  if (codec?.bold === true) choice.bold = true;
  if (codec?.italic === true) choice.italic = true;
  return choice;
}

class Dresser {
  readonly missing: string[] = [];
  choice: TextFontChoice | null = null;
  private readonly builtIns = new Map<string, PDFFont>();
  private readonly spaces = new Map<string, number | null>();

  constructor(
    private readonly document: PDFDocument,
    private readonly pageText: PageText
  ) {}

  private widthOf(style: Style, codes: readonly number[]): number {
    const metrics = this.pageText.resources.fonts.get(style.fontName);
    return codes.reduce(
      (total, code) => total + ((metrics?.widthOf(code) ?? 500) / 1000) * style.size,
      0
    );
  }

  /** Glyphs the page already draws, gathered into runs of one style. */
  private kept(units: readonly GlyphUnit[]): Segment[] {
    const segments: Segment[] = [];
    for (const unit of units) {
      const last = segments.at(-1);
      if (last !== undefined && sameStyle(last.style, unit.style) && last.codes !== null) {
        last.text += unit.chars;
        last.codes.push(unit.code);
      } else {
        segments.push({
          text: unit.chars,
          style: unit.style,
          codes: [unit.code],
          builtIn: null,
          width: 0,
        });
      }
    }
    for (const segment of segments)
      segment.width = this.widthOf(segment.style, segment.codes ?? []);
    return segments;
  }

  private async builtInFor(codec: FontCodec | undefined): Promise<PDFFont> {
    const choice = choiceFor(codec);
    this.choice ??= choice;
    const name = standardFontFor(choice);
    const known = this.builtIns.get(name);
    if (known !== undefined) return known;
    const font = await this.document.embedFont(name as StandardFonts);
    this.builtIns.set(name, font);
    return font;
  }

  private async fresh(text: string, style: Style): Promise<Segment> {
    const codec = this.pageText.codecs.get(style.fontName);
    const encoded = codec?.reusable === true ? codec.encode(text) : null;
    if (encoded !== null && encoded.missing.length === 0) {
      return {
        text,
        style,
        codes: encoded.codes,
        builtIn: null,
        width: this.widthOf(style, encoded.codes),
      };
    }
    for (const character of encoded?.missing ?? []) {
      if (!this.missing.includes(character)) this.missing.push(character);
    }
    const builtIn = await this.builtInFor(codec);
    assertBuiltInCanPrint(builtIn, text);
    return { text, style, codes: null, builtIn, width: drawnWidth(builtIn, text, style.size) };
  }

  /** The page font's own code for a space, from its map or from a space the page shows. */
  private spaceCodeOf(fontName: string): number | null {
    const known = this.spaces.get(fontName);
    if (known !== undefined) return known;
    const codec = this.pageText.codecs.get(fontName);
    const encoded = codec?.reusable === true ? codec.encode(' ') : null;
    const shown = this.pageText.glyphs.find(
      (glyph) => glyph.fontName === fontName && codec?.decode(glyph.code) === ' '
    );
    const code =
      encoded !== null && encoded.missing.length === 0
        ? (encoded.codes[0] ?? null)
        : (shown?.code ?? null);
    this.spaces.set(fontName, code);
    return code;
  }

  private spaceAfter(segment: Segment | undefined): { space: number; spaceCode: number | null } {
    if (segment === undefined) return { space: 0, spaceCode: null };
    const { style } = segment;
    if (segment.builtIn !== null) {
      return { space: segment.builtIn.widthOfTextAtSize(' ', style.size), spaceCode: null };
    }
    const spaceCode = this.spaceCodeOf(style.fontName);
    if (spaceCode === null) return { space: style.size * 0.25, spaceCode };
    return { space: this.widthOf(style, [spaceCode]), spaceCode };
  }

  private async segmentsOf(pieces: readonly Piece[]): Promise<Segment[]> {
    const segments: Segment[] = [];
    for (const piece of pieces) {
      if (piece.kind === 'kept') segments.push(...this.kept(piece.units));
      else segments.push(await this.fresh(piece.text, piece.style));
    }
    return segments;
  }

  async dress(token: PlannedToken): Promise<SetToken> {
    const segments = await this.segmentsOf(token.pieces);
    return {
      text: token.text,
      glued: token.glued,
      breaks: token.breaks,
      tab: token.tab,
      old: token.old,
      segments,
      width: segments.reduce((total, segment) => total + segment.width, 0),
      // A raised footnote mark at the end of a word does not set the width of the space after it.
      ...this.spaceAfter(
        segments.findLast((segment) => segment.style.rise === 0) ?? segments.at(-1)
      ),
    };
  }
}

/** Every token with its glyphs and widths, and what the fonts could not do. */
export async function dressTokens(
  document: PDFDocument,
  pageText: PageText,
  planned: readonly PlannedToken[]
): Promise<DressedTokens> {
  const dresser = new Dresser(document, pageText);
  const tokens: SetToken[] = [];
  for (const token of planned) tokens.push(await dresser.dress(token));
  return { tokens, missing: dresser.missing, choice: dresser.choice };
}
