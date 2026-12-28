/**
 * What an inline image's dictionary (`BI /W 8 /H 2 /CS /G /BPC 8 ID`) says
 * about the data that follows it: its declared length, its filters, and the
 * facts that fix the exact size of uncompressed data. Read from the lexer's
 * tokens, which walk straight past `<< >>`, so a nested dictionary (`/DP`) is
 * found in the raw bytes and taken as one value.
 */

import { PDFArray, PDFName, PDFNumber, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFObject } from 'pdf-lib';
import type { StreamToken } from '../edit/content-lexer';

/** The colour components of a colour space resource, by its name in the current resources. */
export type ComponentsOf = (colourSpaceName: string) => number | undefined;

export interface ImageFacts {
  width?: number;
  height?: number;
  bitsPerComponent?: number;
  /** The colour space as written: a family or resource name, or an array's first name. */
  space?: string;
  mask: boolean;
  /** Filter names in the order they apply; empty for uncompressed data. */
  filters: string[];
  /** A length the dictionary declares (`/L`), when it declares one. */
  length?: number;
}

/** Inline abbreviations and their full key names. */
const KEY_NAMES: Readonly<Record<string, string>> = {
  W: 'Width',
  H: 'Height',
  BPC: 'BitsPerComponent',
  CS: 'ColorSpace',
  IM: 'ImageMask',
  F: 'Filter',
  L: 'Length',
};

/** Colour space families an inline image can name, with their component counts. */
const FAMILY_COMPONENTS: Readonly<Record<string, number>> = {
  G: 1,
  DeviceGray: 1,
  CalGray: 1,
  I: 1,
  Indexed: 1,
  Separation: 1,
  RGB: 3,
  DeviceRGB: 3,
  CalRGB: 3,
  Lab: 3,
  CMYK: 4,
  DeviceCMYK: 4,
};

const WHITESPACE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const ANGLE_OPEN = 0x3c;
const ANGLE_CLOSE = 0x3e;

/** One past the `>>` closing the dictionary whose `<<` is at `from`. */
function dictionaryEnd(content: Uint8Array, from: number): number | null {
  let depth = 0;
  for (let index = from; index + 1 < content.length; index += 1) {
    const pair = [content[index], content[index + 1]];
    if (pair[0] === ANGLE_OPEN && pair[1] === ANGLE_OPEN) depth += 1;
    else if (pair[0] === ANGLE_CLOSE && pair[1] === ANGLE_CLOSE) depth -= 1;
    else continue;
    index += 1;
    if (depth === 0) return index + 1;
  }
  return null;
}

function arrayEnd(tokens: readonly StreamToken[], at: number): number | null {
  let depth = 0;
  for (let index = at; index < tokens.length; index += 1) {
    const kind = tokens[index]?.kind;
    if (kind === 'arrayOpen') depth += 1;
    if (kind === 'arrayClose') depth -= 1;
    if (depth === 0) return index + 1;
  }
  return null;
}

/** The index of the first token past a `<< >>` value whose `<<` is at byte `open`. */
function dictionaryValueEnd(
  content: Uint8Array,
  tokens: readonly StreamToken[],
  at: number,
  open: number
): number | null {
  const end = dictionaryEnd(content, open);
  if (end === null) return null;
  let index = at;
  while (index < tokens.length && (tokens[index]?.start ?? end) < end) index += 1;
  return index;
}

/** The index one past the value that starts after the key ending at byte `keyEnd`. */
function valueEnd(
  content: Uint8Array,
  tokens: readonly StreamToken[],
  at: number,
  keyEnd: number
): number | null {
  let first = keyEnd;
  while (WHITESPACE.has(content[first] ?? -1)) first += 1;
  if (content[first] === ANGLE_OPEN && content[first + 1] === ANGLE_OPEN) {
    return dictionaryValueEnd(content, tokens, at, first);
  }
  const token = tokens[at];
  if (token === undefined) return null;
  return token.kind === 'arrayOpen' ? arrayEnd(tokens, at) : at + 1;
}

/** Key → value tokens; null when the dictionary does not pair up. */
function entriesOf(
  content: Uint8Array,
  tokens: readonly StreamToken[]
): Map<string, StreamToken[]> | null {
  const entries = new Map<string, StreamToken[]>();
  let index = 0;
  while (index < tokens.length) {
    const key = tokens[index];
    if (key?.kind !== 'name') return null;
    const end = valueEnd(content, tokens, index + 1, key.end);
    if (end === null) return null;
    entries.set(KEY_NAMES[key.text] ?? key.text, tokens.slice(index + 1, end));
    index = end;
  }
  return entries;
}

function numberIn(value: readonly StreamToken[] | undefined): number | undefined {
  const token = value?.length === 1 ? value[0] : undefined;
  return token?.kind === 'number' ? Number(token.text) : undefined;
}

function namesIn(value: readonly StreamToken[] | undefined): string[] {
  return (value ?? []).filter((token) => token.kind === 'name').map((token) => token.text);
}

/** The facts an inline image's dictionary tokens state; null when they cannot be read. */
export function imageFacts(
  content: Uint8Array,
  dictionary: readonly StreamToken[]
): ImageFacts | null {
  const entries = entriesOf(content, dictionary);
  if (entries === null) return null;
  return {
    width: numberIn(entries.get('Width')),
    height: numberIn(entries.get('Height')),
    bitsPerComponent: numberIn(entries.get('BitsPerComponent')),
    space: namesIn(entries.get('ColorSpace'))[0],
    mask: entries.get('ImageMask')?.[0]?.text === 'true',
    filters: namesIn(entries.get('Filter')),
    length: numberIn(entries.get('Length')),
  };
}

function isCount(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value > 0;
}

/** The exact byte size of uncompressed data; null when the dictionary does not fix it. */
export function rawImageSize(facts: ImageFacts, componentsOf: ComponentsOf): number | null {
  const space = facts.space;
  const components = facts.mask
    ? 1
    : space === undefined
      ? undefined
      : (FAMILY_COMPONENTS[space] ?? componentsOf(space));
  const bits = facts.mask ? 1 : facts.bitsPerComponent;
  const { width, height } = facts;
  if (!isCount(width) || !isCount(height) || !isCount(components) || !isCount(bits)) return null;
  return Math.ceil((width * components * bits) / 8) * height;
}

/** Colour space array families whose component count is not in the table above. */
function arrayComponents(context: PDFContext, space: PDFArray): number | undefined {
  const family = space.lookup(0);
  const name = family instanceof PDFName ? family.decodeText() : '';
  if (name === 'ICCBased') {
    const profile = context.lookup(space.get(1));
    const count = profile instanceof PDFStream ? profile.dict.lookup(PDFName.of('N')) : undefined;
    return count instanceof PDFNumber ? count.asNumber() : undefined;
  }
  if (name === 'DeviceN') {
    const inks = context.lookup(space.get(1));
    return inks instanceof PDFArray ? inks.size() : undefined;
  }
  return FAMILY_COMPONENTS[name];
}

/** The colour components of a colour space resource's value (a name or an array). */
export function spaceComponents(
  context: PDFContext,
  value: PDFObject | undefined
): number | undefined {
  const space = context.lookup(value);
  if (space instanceof PDFName) return FAMILY_COMPONENTS[space.decodeText()];
  return space instanceof PDFArray ? arrayComponents(context, space) : undefined;
}
