/**
 * Pictures written straight into drawing instructions (BI … ID … EI) instead of
 * kept as objects of their own. pdf.js unpacks one like any other picture, by
 * the size its own small dictionary gives, so a page can carry a few bytes of
 * picture that say they are 100,000 x 100,000 pixels. This reads those
 * dictionaries – with the abbreviated keys inline pictures use – and says
 * whether any of them unpacks past the ceiling. A JPEG written inline is also
 * held to the size its own header claims, the larger of the two counting.
 *
 * The instructions are read token by token, as pdf.js reads them, so "BI"
 * inside a string or a comment is never taken for a picture.
 */

import { headerBytes } from './codec-size';
import { componentsNamed } from './drawn-size';

const WHITE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIMITERS = new Set([...'()<>[]{}/%'].map((char) => char.charCodeAt(0)));
/** Nothing here reads a longer word, and a hostile one could be megabytes. */
const LONGEST_WORD = 127;
/** Arrays and dictionaries nested deeper than this are not a picture's dictionary. */
const DEEPEST = 16;

const JPEG = new Set(['DCT', 'DCTDecode']);

type Value = number | string | boolean | null | Value[];
type Kind = 'name' | 'number' | 'word' | 'open' | 'close' | 'skipped' | 'dict' | 'end-dict';

interface Token {
  kind: Kind;
  text: string;
  end: number;
}

function isRegular(byte: number | undefined): boolean {
  return byte !== undefined && !WHITE.has(byte) && !DELIMITERS.has(byte);
}

/** Past white space and comments. */
function skipSpace(data: Uint8Array, from: number): number {
  let at = from;
  while (at < data.length) {
    const byte = data[at] ?? 0;
    if (byte === 0x25) {
      while (at < data.length && data[at] !== 0x0a && data[at] !== 0x0d) at += 1;
    } else if (WHITE.has(byte)) at += 1;
    else return at;
  }
  return at;
}

/** Past a literal string, nested brackets and backslash escapes included. */
function endOfString(data: Uint8Array, from: number): number {
  let depth = 0;
  for (let at = from; at < data.length; at += 1) {
    const byte = data[at];
    if (byte === 0x5c) at += 1;
    else if (byte === 0x28) depth += 1;
    else if (byte === 0x29 && --depth === 0) return at + 1;
  }
  return data.length;
}

function regularRun(data: Uint8Array, from: number): number {
  let at = from;
  while (isRegular(data[at])) at += 1;
  return at;
}

function textOf(data: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...data.subarray(from, Math.min(to, from + LONGEST_WORD)));
}

/** Strings, brackets and dictionary marks; null for a name or a word. */
function punctuation(data: Uint8Array, at: number): Token | null {
  const byte = data[at];
  if (byte === 0x28) return { kind: 'skipped', text: '', end: endOfString(data, at) };
  if (byte === 0x3c && data[at + 1] === 0x3c) return { kind: 'dict', text: '<<', end: at + 2 };
  if (byte === 0x3e && data[at + 1] === 0x3e) return { kind: 'end-dict', text: '>>', end: at + 2 };
  if (byte === 0x3c) {
    const close = data.indexOf(0x3e, at);
    return { kind: 'skipped', text: '', end: close === -1 ? data.length : close + 1 };
  }
  if (byte === 0x5b) return { kind: 'open', text: '[', end: at + 1 };
  if (byte === 0x5d) return { kind: 'close', text: ']', end: at + 1 };
  return null;
}

/** One token of drawing instructions; strings come back 'skipped', since nothing here reads them. */
function nextToken(data: Uint8Array, from: number): Token | null {
  const at = skipSpace(data, from);
  if (at >= data.length) return null;
  const marked = punctuation(data, at);
  if (marked !== null) return marked;
  if (data[at] === 0x2f) {
    const end = regularRun(data, at + 1);
    return { kind: 'name', text: textOf(data, at + 1, end), end };
  }
  const end = Math.max(regularRun(data, at), at + 1);
  const word = textOf(data, at, end);
  return { kind: /^[+-]?(\d+\.?\d*|\.\d+)$/.test(word) ? 'number' : 'word', text: word, end };
}

interface Read {
  value: Value;
  end: number;
}

function scalar(token: Token): Value {
  if (token.kind === 'number') return Number(token.text);
  if (token.kind === 'name') return token.text;
  if (token.kind === 'word' && (token.text === 'true' || token.text === 'false')) {
    return token.text === 'true';
  }
  return null;
}

/** A value of the picture's dictionary. An array comes back whole; a dictionary is stepped over. */
function readValue(data: Uint8Array, token: Token, depth: number): Read | null {
  if (token.kind !== 'open' && token.kind !== 'dict')
    return { value: scalar(token), end: token.end };
  if (depth >= DEEPEST) return null;
  const closing: Kind = token.kind === 'open' ? 'close' : 'end-dict';
  const items: Value[] = [];
  for (let at = token.end; ;) {
    const item = nextToken(data, at);
    if (item === null) return null;
    if (item.kind === closing)
      return { value: token.kind === 'open' ? items : null, end: item.end };
    const read = readValue(data, item, depth + 1);
    if (read === null) return null;
    items.push(read.value);
    at = read.end;
  }
}

interface InlinePicture {
  entries: Map<string, Value>;
  /** Where the picture's data starts: past ID and the one white-space byte after it. */
  data: number;
}

/** The dictionary between BI and ID; null when it is not a well-formed one. */
function readPicture(data: Uint8Array, from: number): InlinePicture | null {
  const entries = new Map<string, Value>();
  for (let at = from; ;) {
    const key = nextToken(data, at);
    if (key === null) return null;
    if (key.kind === 'word' && key.text === 'ID') return { entries, data: key.end + 1 };
    if (key.kind !== 'name') return null;
    const value = nextToken(data, key.end);
    const read = value === null ? null : readValue(data, value, 0);
    if (read === null) return null;
    entries.set(key.text, read.value);
    at = read.end;
  }
}

/** An entry by its short key (W) or its full one (Width). */
function entry(entries: Map<string, Value>, short: string, full: string): Value | undefined {
  return entries.get(short) ?? entries.get(full);
}

function numberEntry(entries: Map<string, Value>, short: string, full: string): number | undefined {
  const value = entry(entries, short, full);
  return typeof value === 'number' ? value : undefined;
}

/** A colour space by name, short or full, or as an array; one the page names in its resources counts as the widest. */
function componentsOf(space: Value | undefined): number {
  if (typeof space === 'string') return componentsNamed(space);
  const [family, detail] = Array.isArray(space) ? space : [];
  if (family === 'DeviceN' && Array.isArray(detail)) return detail.length;
  return componentsNamed(typeof family === 'string' ? family : '');
}

/** What the dictionary says the picture unpacks to: its pixels at its own depth. */
function declaredBytes(entries: Map<string, Value>): number {
  const width = numberEntry(entries, 'W', 'Width') ?? 0;
  const height = numberEntry(entries, 'H', 'Height') ?? 0;
  const mask = entry(entries, 'IM', 'ImageMask') === true;
  const bits = mask ? 1 : (numberEntry(entries, 'BPC', 'BitsPerComponent') ?? 8);
  const components = mask ? 1 : componentsOf(entry(entries, 'CS', 'ColorSpace'));
  return Math.ceil((width * components * bits) / 8) * height;
}

/** A JPEG's own header, when the picture is one: the decoder sizes it by that, not the dictionary. */
function claimedBytes(content: Uint8Array, picture: InlinePicture): number {
  const filter = entry(picture.entries, 'F', 'Filter');
  const only = Array.isArray(filter) && filter.length === 1 ? filter[0] : filter;
  if (typeof only !== 'string' || !JPEG.has(only)) return 0;
  return headerBytes('DCTDecode', content.subarray(picture.data)) ?? 0;
}

/** Past the EI that ends a picture's data: white space before it, a token break after. */
function endOfPicture(data: Uint8Array, from: number): number {
  for (let at = data.indexOf(0x45, from); at !== -1; at = data.indexOf(0x45, at + 1)) {
    if (data[at + 1] === 0x49 && WHITE.has(data[at - 1] ?? 0) && !isRegular(data[at + 2])) {
      return at + 2;
    }
  }
  return data.length;
}

/** A cheap first look: "BI" standing as a word of its own anywhere in the bytes. */
function mentionsBI(data: Uint8Array): boolean {
  for (let at = data.indexOf(0x42); at !== -1; at = data.indexOf(0x42, at + 1)) {
    if (data[at + 1] === 0x49 && !isRegular(data[at - 1]) && !isRegular(data[at + 2])) return true;
  }
  return false;
}

/** True when a picture written into these drawing instructions unpacks past `limit`. */
export function inlinePicturesPastLimit(content: Uint8Array, limit: number): boolean {
  if (!mentionsBI(content)) return false;
  for (let token = nextToken(content, 0); token !== null;) {
    let resume = token.end;
    const picture =
      token.kind === 'word' && token.text === 'BI' ? readPicture(content, resume) : null;
    if (picture !== null) {
      if (Math.max(declaredBytes(picture.entries), claimedBytes(content, picture)) > limit) {
        return true;
      }
      resume = endOfPicture(content, picture.data);
    }
    token = nextToken(content, resume);
  }
  return false;
}
