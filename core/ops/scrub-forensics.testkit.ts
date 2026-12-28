/**
 * What a forensic examiner would do to a file we promised was clean, as test
 * helpers. Deliberately independent of the code it checks: it reads the RAW
 * bytes, inflates every stream it can find (object streams included, because
 * they are streams), and looks for a marker in every form a PDF can store it.
 */

import { inflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { unreachableRefs } from './scrub-reachable';

interface Chunks {
  /** The file with every stream payload cut out: dictionaries, strings, xref. */
  syntax: string;
  /** Each stream payload as stored, and inflated where it is Flate-compressed. */
  payloads: Buffer[];
}

/**
 * The file split the way a reader sees it. String syntax is only parsed outside
 * stream payloads: a compressed stream is full of stray parentheses that would
 * otherwise swallow the strings that follow it.
 */
function chunksOf(bytes: Uint8Array): Chunks {
  const buffer = Buffer.from(bytes);
  const raw = buffer.toString('latin1');
  const payloads: Buffer[] = [];
  let syntax = '';
  let cursor = 0;
  for (;;) {
    const start = raw.indexOf('stream', cursor);
    if (start === -1) break;
    let from = start + 'stream'.length;
    if (raw[from] === '\r') from += 1;
    if (raw[from] === '\n') from += 1;
    const end = raw.indexOf('endstream', from);
    if (end === -1) break;
    syntax += raw.slice(cursor, start);
    const payload = buffer.subarray(from, end);
    payloads.push(payload);
    try {
      payloads.push(inflateSync(payload));
    } catch {
      // Not Flate: the stored bytes are already in the list.
    }
    cursor = end + 'endstream'.length;
  }
  return { syntax: syntax + raw.slice(cursor), payloads };
}

const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };

/** One escape sequence at `index` (the backslash): its text and how far it reaches. */
function unescape(text: string, index: number): { value: string; length: number } {
  const octal = /^[0-7]{1,3}/.exec(text.slice(index + 1, index + 4));
  if (octal !== null) {
    return { value: String.fromCharCode(parseInt(octal[0], 8)), length: octal[0].length + 1 };
  }
  const next = text[index + 1] ?? '';
  const isLineBreak = next === '\n' || next === '\r';
  return { value: ESCAPES[next] ?? (isLineBreak ? '' : next), length: 2 };
}

/** One literal string opening at `start` (its "("): the unescaped text and where it ends. */
function readLiteral(text: string, start: number): { value: string; end: number } {
  let depth = 1;
  let value = '';
  let index = start + 1;
  while (index < text.length && depth > 0) {
    const char = text[index] ?? '';
    if (char === '\\') {
      const escape = unescape(text, index);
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

/** The contents of every (literal) string in a stretch of PDF syntax, unescaped. */
function literalStrings(text: string): string[] {
  const strings: string[] = [];
  for (let open = text.indexOf('('); open !== -1;) {
    const literal = readLiteral(text, open);
    strings.push(literal.value);
    open = text.indexOf('(', literal.end);
  }
  return strings;
}

/** Hex strings (<...>) decoded to bytes as latin1, whitespace inside allowed. */
function hexStrings(text: string): string[] {
  return [...text.matchAll(/<([0-9A-Fa-f\s]+)>/g)].map((match) => {
    const digits = (match[1] ?? '').replace(/\s+/g, '');
    return Buffer.from(digits.length % 2 === 0 ? digits : `${digits}0`, 'hex').toString('latin1');
  });
}

/** A string's bytes as UTF-16BE text when it carries the byte-order mark. */
function asUtf16(value: string): string {
  if (!value.startsWith('þÿ')) return value;
  return Buffer.from(value.slice(2), 'latin1').swap16().toString('utf16le');
}

/** Every view of one stretch of bytes a reader could recover the marker from. */
function viewsOf(chunk: Buffer): string[] {
  const latin1 = chunk.toString('latin1');
  const strings = [...literalStrings(latin1), ...hexStrings(latin1)];
  const utf16 = (offset: number, bigEndian: boolean): string => {
    const aligned = Buffer.from(chunk.subarray(offset, offset + ((chunk.length - offset) & ~1)));
    return (bigEndian ? aligned.swap16() : aligned).toString('utf16le');
  };
  return [
    latin1,
    chunk.toString('utf8'),
    utf16(0, true),
    utf16(1, true),
    utf16(0, false),
    utf16(1, false),
    strings.map(asUtf16).join(''),
  ];
}

/**
 * How many readable copies of `marker` the file holds, counted over the raw
 * bytes and every inflated stream, as plain text, UTF-8, UTF-16 (both byte
 * orders), hex in either case, and string contents joined across TJ pieces.
 */
export function forensicHits(bytes: Uint8Array, marker: string): number {
  const needle = marker.toLowerCase();
  const hexNeedles = [
    Buffer.from(marker, 'latin1').toString('hex'),
    Buffer.from(marker, 'utf16le').swap16().toString('hex'),
  ];
  const { syntax, payloads } = chunksOf(bytes);
  const chunks = [Buffer.from(bytes), Buffer.from(syntax, 'latin1'), ...payloads];
  let hits = 0;
  for (const chunk of chunks) {
    for (const view of viewsOf(chunk)) hits += count(view.toLowerCase(), needle);
    const squeezed = chunk.toString('latin1').replace(/\s+/g, '').toLowerCase();
    for (const hex of hexNeedles) hits += count(squeezed, hex);
  }
  return hits;
}

function count(haystack: string, needle: string): number {
  let total = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    total += 1;
  }
  return total;
}

export interface FileStructure {
  /** `%%EOF` markers: one per saved revision. */
  eofMarkers: number;
  startxrefs: number;
  /** Any /Prev key: a pointer back to an earlier revision's cross-reference. */
  hasPrev: boolean;
  /** Indirect objects nothing reachable from the trailer points at. */
  unreachable: number;
}

/**
 * The trailer dictionaries and cross-reference stream dictionaries — the only
 * places a /Prev means "an earlier revision" (an outline item has one too).
 */
function crossReferenceDicts(raw: string): string[] {
  const trailers = raw
    .split('trailer')
    .slice(1)
    .map((tail) => tail.slice(0, tail.indexOf('>>')));
  const xrefStreams = [
    ...raw.matchAll(/<<((?:(?!>>)[\s\S])*\/Type\s*\/XRef[\s\S]*?)>>\s*stream/g),
  ].map((match) => match[1] ?? '');
  return [...trailers, ...xrefStreams];
}

/** The shape every file we write must have: one revision, nothing orphaned. */
export async function fileStructure(bytes: Uint8Array): Promise<FileStructure> {
  const raw = Buffer.from(bytes).toString('latin1');
  const document = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  return {
    eofMarkers: count(raw, '%%EOF'),
    startxrefs: count(raw, 'startxref'),
    hasPrev: crossReferenceDicts(raw).some((dict) => /\/Prev\s*\d/.test(dict)),
    unreachable: unreachableRefs(document.context).length,
  };
}

export const CLEAN_STRUCTURE: FileStructure = {
  eofMarkers: 1,
  startxrefs: 1,
  hasPrev: false,
  unreachable: 0,
};
