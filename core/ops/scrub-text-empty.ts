/**
 * Glyphs that draw nothing: text set in a font whose letters are blank shows
 * as an empty line, yet copies out, is found by a search and feeds an
 * extraction word for word.
 *
 * Only the font's own program can prove a glyph blank, and only two kinds are
 * read here, the two where the code on the page names its glyph without a
 * guess:
 *
 *   Type 3      each glyph is a little drawing; one with no painting
 *               instruction in it draws nothing;
 *   TrueType    in a two-byte font whose codes ARE glyph numbers
 *               (Identity-H/V with an identity CIDToGIDMap): a glyph with no
 *               outline data draws nothing.
 *
 * Any other font, or a program that cannot be read, answers "not known", and
 * the text is judged as if this file did not exist.
 */

import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { decodeCapped } from '@core/streams/decode-capped';
import { tokenize } from '../edit/content-lexer';
import { parseTrueType } from '../edit/truetype-glyphs';

/** True when the glyph a code shows is proved to draw nothing. */
export type EmptyGlyphs = (code: number) => boolean;

/** Every instruction that lays down ink, or hands off to something that may. */
const PAINTS = new Set([
  ...['f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's', 'sh', 'Do', 'BI'],
  ...['Tj', 'TJ', "'", '"'],
]);

function bytesOf(stream: unknown): Uint8Array | null {
  return stream instanceof PDFRawStream ? decodeCapped(stream) : null;
}

function nameAt(dict: PDFDict | undefined, key: string): string {
  const value = dict?.lookup(PDFName.of(key));
  return value instanceof PDFName ? value.decodeText() : '';
}

/** `/Differences [65 /A /B 97 /a]` as code → glyph name. */
function glyphNames(font: PDFDict): Map<number, string> {
  const names = new Map<number, string>();
  const encoding = font.lookup(PDFName.of('Encoding'));
  const listed = encoding instanceof PDFDict ? encoding.lookup(PDFName.of('Differences')) : null;
  if (!(listed instanceof PDFArray)) return names;
  let code = 0;
  for (let index = 0; index < listed.size(); index += 1) {
    const entry = listed.lookup(index);
    if (entry instanceof PDFNumber) code = entry.asNumber();
    else if (entry instanceof PDFName) {
      names.set(code, entry.decodeText());
      code += 1;
    }
  }
  return names;
}

function type3Empty(font: PDFDict): EmptyGlyphs | null {
  const procs = font.lookup(PDFName.of('CharProcs'));
  if (!(procs instanceof PDFDict)) return null;
  const names = glyphNames(font);
  const known = new Map<number, boolean>();
  return (code) => {
    const cached = known.get(code);
    if (cached !== undefined) return cached;
    const empty = drawsNoInk(procs, names.get(code));
    known.set(code, empty);
    return empty;
  };
}

function drawsNoInk(procs: PDFDict, name: string | undefined): boolean {
  try {
    // A code with no drawing of its own is not PROVED blank: readers differ on what they do.
    const drawing = name === undefined ? null : bytesOf(procs.lookup(PDFName.of(name)));
    if (drawing === null) return false;
    return !tokenize(drawing).some((token) => token.kind === 'operator' && PAINTS.has(token.text));
  } catch {
    return false;
  }
}

/** Tables that draw glyphs without outlines: bitmaps, color layers, SVG. */
const PICTURE_TABLES = new Set(['sbix', 'CBDT', 'EBDT', 'COLR', 'SVG ']);

/** A font that can draw a glyph from a picture table is not blank where its outline is. */
function drawsFromPictures(bytes: Uint8Array): boolean {
  const count = ((bytes[4] ?? 0) << 8) | (bytes[5] ?? 0);
  for (let index = 0; index < count; index += 1) {
    const at = 12 + index * 16;
    if (PICTURE_TABLES.has(String.fromCharCode(...bytes.subarray(at, at + 4)))) return true;
  }
  return false;
}

/** The descendant of a two-byte font whose codes are its glyph numbers; undefined for any other. */
function identityDescendant(font: PDFDict): PDFDict | undefined {
  if (!/^Identity-[HV]$/.test(nameAt(font, 'Encoding'))) return undefined;
  const descendants = font.lookup(PDFName.of('DescendantFonts'));
  const descendant = descendants instanceof PDFArray ? descendants.lookup(0) : undefined;
  if (!(descendant instanceof PDFDict) || nameAt(descendant, 'Subtype') !== 'CIDFontType2') {
    return undefined;
  }
  const map = descendant.lookup(PDFName.of('CIDToGIDMap'));
  const identity = map === undefined || (map instanceof PDFName && map.decodeText() === 'Identity');
  return identity ? descendant : undefined;
}

function trueTypeEmpty(font: PDFDict): EmptyGlyphs | null {
  const descriptor = identityDescendant(font)?.lookup(PDFName.of('FontDescriptor'));
  const file = descriptor instanceof PDFDict ? descriptor.lookup(PDFName.of('FontFile2')) : null;
  const bytes = bytesOf(file);
  const program = bytes === null || drawsFromPictures(bytes) ? null : parseTrueType(bytes);
  if (program === null || program.numGlyphs === 0) return null;
  // Glyph 0 is the "missing glyph" box, and a number past the end is not a glyph at all.
  return (code) => code > 0 && code < program.numGlyphs && !program.hasOutline(code);
}

const READ = new WeakMap<PDFDict, EmptyGlyphs | null>();

/** The blank test for one font, or null when its program is not one this reads. */
export function emptyGlyphsOf(font: PDFDict): EmptyGlyphs | null {
  const known = READ.get(font);
  if (known !== undefined) return known;
  let found: EmptyGlyphs | null = null;
  try {
    const subtype = nameAt(font, 'Subtype');
    if (subtype === 'Type3') found = type3Empty(font);
    else if (subtype === 'Type0') found = trueTypeEmpty(font);
  } catch {
    found = null;
  }
  READ.set(font, found);
  return found;
}
