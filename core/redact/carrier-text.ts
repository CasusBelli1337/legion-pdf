/**
 * Every readable rendering of the text one PDF object holds — the raw material
 * the carrier census searches.
 *
 * A word can be stored as a literal string with escapes, as hex, as UTF-16 with
 * or without a byte-order mark, inside a compressed stream, inside XML (rich
 * text comments, XMP) between tags, or split into pieces across a TJ array in
 * an appearance stream. Each view here undoes one of those, so the census
 * matches on what a reader would see rather than on how the bytes happen to be
 * spelled.
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFStream, PDFString } from 'pdf-lib';
import type { PDFContext, PDFObject } from 'pdf-lib';
import { decodedStream } from '@core/ops';
import { appearanceText } from './carrier-fonts';

/** Lowercased, whitespace runs collapsed: how both sides of a match are compared. */
export function normalized(text: string): string {
  return text.replace(/[\s\u00a0]+/g, ' ').toLowerCase();
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** The words of an XML document: tags dropped, entities decoded. */
export function xmlText(xml: string): string {
  return xml
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
      if (code.startsWith('#x') || code.startsWith('#X')) {
        return String.fromCodePoint(parseInt(code.slice(2), 16));
      }
      if (code.startsWith('#')) return String.fromCodePoint(parseInt(code.slice(1), 10));
      return ENTITIES[code.toLowerCase()] ?? whole;
    });
}

function utf16(bytes: Buffer, bigEndian: boolean): string {
  const even = Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2)));
  return (bigEndian ? even.swap16() : even).toString('utf16le');
}

/** A string's bytes read as UTF-16BE when they carry the byte-order mark. */
function decodedPiece(piece: string): string {
  if (!piece.startsWith('þÿ')) return piece;
  return utf16(Buffer.from(piece.slice(2), 'latin1'), true);
}

const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };

function escapeAt(text: string, index: number): { value: string; length: number } {
  const octal = /^[0-7]{1,3}/.exec(text.slice(index + 1, index + 4));
  if (octal !== null) {
    return { value: String.fromCharCode(parseInt(octal[0], 8)), length: octal[0].length + 1 };
  }
  const next = text[index + 1] ?? '';
  return { value: ESCAPES[next] ?? (next === '\n' || next === '\r' ? '' : next), length: 2 };
}

function literalAt(text: string, start: number): { value: string; end: number } {
  let depth = 1;
  let value = '';
  let index = start + 1;
  while (index < text.length && depth > 0) {
    const char = text[index] ?? '';
    if (char === '\\') {
      const escape = escapeAt(text, index);
      value += escape.value;
      index += escape.length;
      continue;
    }
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth > 0) value += char;
    index += 1;
  }
  return { value, end: index };
}

/**
 * The strings a content stream shows, joined in order — how text split across
 * a TJ array ("[(Dan) -20 (iel)] TJ") reads back as one word.
 */
export function shownStrings(content: string): string {
  const pieces: string[] = [];
  for (let at = content.search(/[(<]/); at !== -1 && at < content.length;) {
    if (content[at] === '(') {
      const literal = literalAt(content, at);
      pieces.push(decodedPiece(literal.value));
      at = literal.end;
    } else {
      const close = content.indexOf('>', at);
      const digits = content.slice(at + 1, close === -1 ? at + 1 : close).replace(/\s+/g, '');
      if (/^[0-9a-f]*$/i.test(digits) && content[at + 1] !== '<') {
        // A lone last digit reads as if a 0 followed; Buffer would drop it.
        pieces.push(
          decodedPiece(
            Buffer.from(digits.padEnd(digits.length + (digits.length % 2), '0'), 'hex').toString(
              'latin1'
            )
          )
        );
      }
      at = close === -1 ? -1 : close + 1;
    }
    if (at === -1) break;
    const next = content.slice(at).search(/[(<]/);
    at = next === -1 ? -1 : at + next;
  }
  return pieces.join('');
}

/** Every view of a decoded stream a reader could recover words from. */
export function streamViews(bytes: Uint8Array): string[] {
  const buffer = Buffer.from(bytes);
  const latin1 = buffer.toString('latin1');
  return [
    latin1,
    buffer.toString('utf8'),
    utf16(buffer, true),
    utf16(buffer.subarray(1), true),
    utf16(buffer, false),
    xmlText(buffer.toString('utf8')),
    shownStrings(latin1),
  ];
}

function isPage(object: PDFObject): boolean {
  if (!(object instanceof PDFDict)) return false;
  const type = object.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText();
  return type === 'Page' || type === 'Pages';
}

function isImage(stream: PDFStream): boolean {
  return stream.dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'Image';
}

/** The text of one value itself — not what it refers to. */
export function ownViews(object: PDFObject): string[] {
  if (object instanceof PDFString || object instanceof PDFHexString) {
    const text = object.decodeText();
    return [text, xmlText(text)];
  }
  if (object instanceof PDFName) return [object.decodeText()];
  if (object instanceof PDFStream && !isImage(object)) {
    const bytes = decodedStream(object);
    if (bytes === null) return [];
    // An appearance drawn in a subset font shows glyph numbers, not letters.
    const throughFonts = object.dict.has(PDFName.of('Resources')) ? [appearanceText(object)] : [];
    return [...streamViews(bytes), ...throughFonts];
  }
  return [];
}

export interface GatherLimits {
  /** Keys never followed: the back-references that lead out of a carrier. */
  skipKeys: ReadonlySet<string>;
  /** Indirect objects already gathered; shared so a census claims each once. */
  claimed: Set<string>;
}

/** Every view of `root` and of everything it leads to, stopping at `skipKeys`. */
export function gatherViews(context: PDFContext, root: PDFObject, limits: GatherLimits): string[] {
  const views: string[] = [];
  const seen = new Set<PDFObject>();
  const pending: PDFObject[] = [root];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (next instanceof PDFRef) {
      const target = context.lookup(next);
      // A page is never part of a carrier: following a link's destination into
      // it would read the page's own text as the link's.
      if (target === undefined || isPage(target)) continue;
      limits.claimed.add(next.tag);
      pending.push(target);
      continue;
    }
    if (seen.has(next)) continue;
    seen.add(next);
    views.push(...ownViews(next));
    pending.push(...followed(next, limits.skipKeys));
  }
  return views;
}

/** Keys that hold geometry, encodings or font programs: never words. */
const NEVER_WORDS = new Set([
  'Font',
  'ColorSpace',
  'Pattern',
  'Shading',
  'ExtGState',
  'Thumb',
  'Length',
  'Filter',
  'DecodeParms',
  'Rect',
  'BBox',
  'Matrix',
  'QuadPoints',
  'InkList',
  'Vertices',
]);

function followed(object: PDFObject, skipKeys: ReadonlySet<string>): PDFObject[] {
  const dict = object instanceof PDFStream ? object.dict : object;
  if (dict instanceof PDFArray) return dict.asArray();
  if (!(dict instanceof PDFDict)) return [];
  return dict
    .entries()
    .filter(([key]) => !skipKeys.has(key.decodeText()) && !NEVER_WORDS.has(key.decodeText()))
    .map(([, value]) => value);
}

/**
 * Every view inside one object, through its direct dictionaries and arrays but
 * no reference. `told` holds the parts another walker has reported already.
 */
export function directViews(object: PDFObject, told: ReadonlySet<PDFObject> = new Set()): string[] {
  const views: string[] = [];
  const pending: PDFObject[] = [object];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (told.has(next)) continue;
    views.push(...ownViews(next));
    const dict = next instanceof PDFStream ? next.dict : next;
    if (dict instanceof PDFDict) pending.push(...dict.values());
    if (dict instanceof PDFArray) pending.push(...dict.asArray());
  }
  return views;
}
