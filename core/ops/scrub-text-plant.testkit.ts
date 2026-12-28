/**
 * TEST SUPPORT ONLY — never imported by shipping code.
 *
 * One-page documents that carry a marker where a reader cannot see it, beside
 * a marker a reader CAN see. pdf-lib's `drawText` covers colour, size and
 * placement; render modes, pictures with known bytes and transparency need
 * raw operators, which this spells.
 */

import {
  PDFDocument,
  PDFOperator,
  PDFOperatorNames,
  PDFString,
  StandardFonts,
  TextRenderingMode,
  beginText,
  concatTransformationMatrix,
  drawObject,
  endText,
  moveText,
  popGraphicsState,
  pushGraphicsState,
  setFontAndSize,
  setGraphicsState,
  setTextRenderingMode,
} from 'pdf-lib';
import type { PDFFont, PDFHexString, PDFPage } from 'pdf-lib';
import type { PdfRect } from '@shared/types';

/** Drawn last on every planted page, in black, where nothing covers it. */
export const VISIBLE = 'ZQXVISIBLEASHFORD';
export const VISIBLE_AT = { x: 40, y: 350 };

export { TextRenderingMode };

export interface PictureOptions {
  /** Becomes the picture's pixel bytes, uncompressed, so the file carries it as written. */
  data?: string;
  /** Fill transparency (`ca`) in force while the picture is drawn. */
  alpha?: number;
}

export interface PlantKit {
  document: PDFDocument;
  page: PDFPage;
  font: PDFFont;
  /** The page's resource name for `font`, for raw text operators. */
  fontKey: string;
  /** Raw operators appended to the page's drawing. */
  raw(operators: PDFOperator[]): void;
  /**
   * Text in a render mode `drawText` cannot set, wrapped in q/Q so the mode does
   * not leak. A string is encoded in Helvetica; a string object is written as given.
   */
  modeText(
    text: string | PDFString | PDFHexString,
    at: { x: number; y: number },
    mode: TextRenderingMode,
    options?: { fontKey?: string }
  ): void;
  /** An RGB picture stretched over `rect`. */
  picture(rect: PdfRect, options?: PictureOptions): void;
  /** Registers a two-byte face on the page and returns its resource name. */
  twoByteFont(): string;
}

function pixelsOf(data: string | undefined): Uint8Array {
  if (data === undefined) return new Uint8Array(12).fill(90);
  const padded = data.padEnd(Math.ceil(data.length / 3) * 3, ' ');
  return Uint8Array.from(padded, (char) => char.charCodeAt(0) & 0xff);
}

function pictureOperators(kit: PlantKit, rect: PdfRect, options: PictureOptions): PDFOperator[] {
  const { context } = kit.document;
  const pixels = pixelsOf(options.data);
  const image = context.stream(pixels, {
    Type: 'XObject',
    Subtype: 'Image',
    Width: pixels.length / 3,
    Height: 1,
    ColorSpace: 'DeviceRGB',
    BitsPerComponent: 8,
  });
  const name = kit.page.node.newXObject('Im', context.register(image));
  const settings =
    options.alpha === undefined
      ? []
      : [
          setGraphicsState(
            kit.page.node.newExtGState('GS', context.obj({ Type: 'ExtGState', ca: options.alpha }))
          ),
        ];
  return [
    pushGraphicsState(),
    ...settings,
    concatTransformationMatrix(rect.width, 0, 0, rect.height, rect.x, rect.y),
    drawObject(name),
    popGraphicsState(),
  ];
}

/**
 * A two-byte (Type0, Identity-H) face with no program, only a default width:
 * enough for the text walker to place its glyphs, the way Word's subset fonts
 * are read.
 */
function twoByteFont(document: PDFDocument, page: PDFPage): string {
  const { context } = document;
  const descendant = context.obj({
    Type: 'Font',
    Subtype: 'CIDFontType2',
    BaseFont: 'FixtureCID',
    CIDSystemInfo: {
      Registry: PDFString.of('Adobe'),
      Ordering: PDFString.of('Identity'),
      Supplement: 0,
    },
    DW: 600,
  });
  const font = context.obj({
    Type: 'Font',
    Subtype: 'Type0',
    BaseFont: 'FixtureCID',
    Encoding: 'Identity-H',
    DescendantFonts: [context.register(descendant)],
  });
  return page.node.newFontDictionary('T', context.register(font)).decodeText();
}

function kitFor(document: PDFDocument, page: PDFPage, font: PDFFont): PlantKit {
  const fontKey = page.node.newFontDictionary('F', font.ref).decodeText();
  const kit: PlantKit = {
    document,
    page,
    font,
    fontKey,
    raw: (operators) => page.pushOperators(...operators),
    modeText: (text, at, mode, options = {}) =>
      kit.raw([
        pushGraphicsState(),
        beginText(),
        setFontAndSize(options.fontKey ?? fontKey, 12),
        setTextRenderingMode(mode),
        moveText(at.x, at.y),
        PDFOperator.of(PDFOperatorNames.ShowText, [
          typeof text === 'string' ? font.encodeText(text) : text,
        ]),
        endText(),
        popGraphicsState(),
      ]),
    picture: (rect, options = {}) => kit.raw(pictureOperators(kit, rect, options)),
    twoByteFont: () => twoByteFont(document, page),
  };
  return kit;
}

/** A 400 x 400 page built by `build`, with the visible marker drawn last; saved and returned. */
export async function plantedPage(
  build: (kit: PlantKit) => void | Promise<void>
): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([400, 400]);
  await build(kitFor(document, page, font));
  page.drawText(VISIBLE, { ...VISIBLE_AT, size: 12, font });
  return document.save();
}
