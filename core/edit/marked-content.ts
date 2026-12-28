/**
 * The marked-content sequences of a content stream, with the byte range of
 * every piece of replacement text a sequence carries inline.
 *
 * `/Span <</ActualText (old words)>> BDC … EMC` says "whatever is drawn in
 * here READS as these words". Word and InDesign write it around hyphens and
 * ligatures, Acrobat around whole lines. An edit that rewrites the glyphs and
 * leaves the property list alone has left the old sentence in the file, so the
 * editor needs to know which sequences enclose a rewritten operator and exactly
 * which bytes hold `/ActualText`, `/Alt` and `/E`.
 *
 * The lexer walks past `<< >>` (it never rewrites a dictionary); this reads the
 * dictionary's own bytes instead, entry by entry, so a value of any shape —
 * a string with parentheses in it, a nested dictionary — is cut out whole.
 */

import { tokenize, type StreamToken } from './content-lexer';

/** The three ways a tagged PDF restates text in words of its own. */
export const REPLACEMENT_KEYS: readonly string[] = ['ActualText', 'Alt', 'E'];

const WHITESPACE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIMITERS = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);
const DECODER = new TextDecoder('latin1');
/** Words the lexer reports as operators that are values inside a property list. */
const LITERALS = new Set(['true', 'false', 'null']);
/** Operators that put something inside a sequence: text, or a form that may hold text. */
const DRAWS = new Set(['Tj', 'TJ', "'", '"', 'Do']);
const MAX_NESTING = 16;

export interface ByteRange {
  start: number;
  end: number;
}

export interface MarkedSequence {
  /** First byte after the `BDC`/`BMC` operator. */
  bodyStart: number;
  /** First byte of the closing `EMC`, or the end of the stream when it never closes. */
  bodyEnd: number;
  /** The `/Properties` resource name of a property list given by name, decoded. */
  property: string | null;
  /** The id an INLINE property list carries; a named list's id is in the resource. */
  mcid: number | null;
  /** Each inline `/ActualText`, `/Alt` or `/E` entry: key and value together. */
  replacementText: ByteRange[];
  /** False when nothing inside the sequence shows a glyph or draws a form. */
  draws: boolean;
  /** True when the property list is written in a way this could not read. */
  unread: boolean;
}

interface Entry extends ByteRange {
  key: string;
  valueStart: number;
}

/** `/Actual#54ext` is `/ActualText`: a name may spell any byte as `#xx`. */
export function decodeName(raw: string): string {
  return raw.replace(/#([0-9a-fA-F]{2})/g, (_match, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16))
  );
}

function skipSpace(bytes: Uint8Array, from: number): number {
  let index = from;
  while (index < bytes.length) {
    const code = bytes[index] ?? 0;
    if (code === 0x25) {
      while (index < bytes.length && bytes[index] !== 0x0a && bytes[index] !== 0x0d) index += 1;
    } else if (WHITESPACE.has(code)) index += 1;
    else break;
  }
  return index;
}

function regularEnd(bytes: Uint8Array, from: number): number {
  let index = from;
  while (index < bytes.length) {
    const code = bytes[index] ?? 0;
    if (WHITESPACE.has(code) || DELIMITERS.has(code)) break;
    index += 1;
  }
  return index;
}

function literalEnd(bytes: Uint8Array, from: number): number {
  let depth = 0;
  for (let index = from; index < bytes.length; index += 1) {
    const code = bytes[index];
    if (code === 0x5c) index += 1;
    else if (code === 0x28) depth += 1;
    else if (code === 0x29 && (depth -= 1) === 0) return index + 1;
  }
  return -1;
}

function arrayEnd(bytes: Uint8Array, from: number, depth: number): number {
  let index = skipSpace(bytes, from + 1);
  while (index >= 0 && index < bytes.length) {
    if (bytes[index] === 0x5d) return index + 1;
    const next = valueEnd(bytes, index, depth + 1);
    if (next < 0) return -1;
    index = skipSpace(bytes, next);
  }
  return -1;
}

function angleEnd(bytes: Uint8Array, from: number, depth: number): number {
  if (bytes[from + 1] === 0x3c) return dictEntries(bytes, from, depth + 1)?.end ?? -1;
  const close = bytes.indexOf(0x3e, from);
  return close < 0 ? -1 : close + 1;
}

/** One past the value that starts at `from`, or -1 when it is not a value this can read. */
function valueEnd(bytes: Uint8Array, from: number, depth: number): number {
  if (depth > MAX_NESTING) return -1;
  const code = bytes[from];
  if (code === 0x28) return literalEnd(bytes, from);
  if (code === 0x3c) return angleEnd(bytes, from, depth);
  if (code === 0x5b) return arrayEnd(bytes, from, depth);
  const end = regularEnd(bytes, code === 0x2f ? from + 1 : from);
  return end > from ? end : -1;
}

/** The top-level entries of the dictionary whose `<<` is at `open`; null when it is malformed. */
function dictEntries(
  bytes: Uint8Array,
  open: number,
  depth = 0
): { entries: Entry[]; end: number } | null {
  const entries: Entry[] = [];
  let index = skipSpace(bytes, open + 2);
  while (index < bytes.length) {
    if (bytes[index] === 0x3e && bytes[index + 1] === 0x3e) return { entries, end: index + 2 };
    if (bytes[index] !== 0x2f) return null;
    const keyEnd = regularEnd(bytes, index + 1);
    const valueStart = skipSpace(bytes, keyEnd);
    const end = valueEnd(bytes, valueStart, depth);
    if (end < 0) return null;
    const key = decodeName(DECODER.decode(bytes.subarray(index + 1, keyEnd)));
    entries.push({ key, start: index, valueStart, end });
    index = skipSpace(bytes, end);
  }
  return null;
}

function mcidIn(bytes: Uint8Array, entries: readonly Entry[]): number | null {
  const entry = entries.find((candidate) => candidate.key === 'MCID');
  if (entry === undefined) return null;
  const value = Number(DECODER.decode(bytes.subarray(entry.valueStart, entry.end)));
  return Number.isInteger(value) ? value : null;
}

type Properties = Pick<MarkedSequence, 'property' | 'mcid' | 'replacementText' | 'unread'>;

/** The property list written right after `tag`, when it ends exactly where the operator begins. */
function inlineList(bytes: Uint8Array, tag: StreamToken, operatorStart: number): Properties | null {
  const open = tag.kind === 'name' ? skipSpace(bytes, tag.end) : -1;
  if (open < 0 || bytes[open] !== 0x3c || bytes[open + 1] !== 0x3c) return null;
  const dict = dictEntries(bytes, open);
  if (dict === null || skipSpace(bytes, dict.end) !== operatorStart) return null;
  return {
    property: null,
    unread: false,
    mcid: mcidIn(bytes, dict.entries),
    replacementText: dict.entries
      .filter((entry) => REPLACEMENT_KEYS.includes(entry.key))
      .map(({ start, end }) => ({ start, end })),
  };
}

/**
 * What a `BDC`'s operands say: `/Tag << … >>` (read here) or `/Tag /Name` (the
 * list lives in the page's resources).
 */
function propertiesOf(
  bytes: Uint8Array,
  operands: readonly StreamToken[],
  operatorStart: number
): Properties {
  for (const operand of operands) {
    const inline = inlineList(bytes, operand, operatorStart);
    if (inline !== null) return inline;
  }
  const last = operands.at(-1);
  const named = operands.length >= 2 && last?.kind === 'name';
  const from = operands[0]?.start ?? operatorStart;
  const unread = DECODER.decode(bytes.subarray(from, operatorStart)).includes('<<');
  return { ...NO_PROPERTIES, property: named ? decodeName(last.text) : null, unread };
}

const NO_PROPERTIES: Properties = {
  property: null,
  mcid: null,
  replacementText: [],
  unread: false,
};

interface Scan {
  content: Uint8Array;
  sequences: MarkedSequence[];
  open: MarkedSequence[];
}

function begin(scan: Scan, operator: StreamToken, operands: readonly StreamToken[]): void {
  const properties =
    operator.text === 'BDC' ? propertiesOf(scan.content, operands, operator.start) : NO_PROPERTIES;
  const sequence = {
    ...properties,
    bodyStart: operator.end,
    bodyEnd: scan.content.length,
    draws: false,
  };
  scan.sequences.push(sequence);
  scan.open.push(sequence);
}

function step(scan: Scan, operator: StreamToken, operands: readonly StreamToken[]): void {
  if (operator.text === 'BDC' || operator.text === 'BMC') begin(scan, operator, operands);
  else if (operator.text === 'EMC') {
    const closed = scan.open.pop();
    if (closed !== undefined) closed.bodyEnd = operator.start;
  } else if (DRAWS.has(operator.text)) {
    for (const sequence of scan.open) sequence.draws = true;
  }
}

/** Every marked-content sequence in the stream, outer ones before the ones they hold. */
export function markedSequences(content: Uint8Array): MarkedSequence[] {
  const scan: Scan = { content, sequences: [], open: [] };
  let operands: StreamToken[] = [];
  for (const token of tokenize(content)) {
    if (token.kind !== 'operator' || LITERALS.has(token.text)) {
      operands.push(token);
      continue;
    }
    step(scan, token, operands);
    operands = [];
  }
  return scan.sequences;
}

/** How many inline `/ActualText`, `/Alt` and `/E` entries the stream's sequences carry. */
export function inlineReplacementCount(content: Uint8Array): number {
  return markedSequences(content).reduce(
    (total, sequence) => total + sequence.replacementText.length,
    0
  );
}
