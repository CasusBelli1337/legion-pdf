/**
 * Replacement and alternate text written INSIDE drawing instructions:
 * `/Span <</ActualText (…) /MCID 3>> BDC … EMC`. A reader copies and searches
 * the replacement instead of the letters drawn, so it can say anything – and
 * nothing on the page shows it.
 *
 * The content lexer (core/edit) walks past `<<` and `>>` without reporting
 * them, so the property list's shape is rebuilt here from the bytes between
 * tokens: only a key at the list's own top level, holding a string, is an
 * entry. Removal splices exactly that key and string out and proves the rest
 * of the stream is untouched: the same instructions in the same order, and no
 * such entry left.
 */

import { PDFHexString } from 'pdf-lib';
import { applyEdits, tokenize, type ShowEdit, type StreamToken } from '@core/edit';

/** Alternate description, replacement text, and the expansion of an abbreviation. */
export const ALT_KEYS: readonly string[] = ['Alt', 'ActualText', 'E'];

export interface MarkedEntry {
  key: string;
  text: string;
  /** Byte range of the key and its string, in the stream given. */
  start: number;
  end: number;
}

type Bracket = 'open' | 'close';

/** The `<<` and `>>` between two tokens; a comment there is skipped. */
function bracketsBetween(content: Uint8Array, from: number, to: number): Bracket[] {
  const found: Bracket[] = [];
  for (let index = from; index < to; index += 1) {
    const code = content[index];
    if (code === 0x25) {
      while (index < to && content[index] !== 0x0a && content[index] !== 0x0d) index += 1;
    } else if (code === 0x3c && content[index + 1] === 0x3c) {
      found.push('open');
      index += 1;
    } else if (code === 0x3e && content[index + 1] === 0x3e) {
      found.push('close');
      index += 1;
    }
  }
  return found;
}

interface ListWalk {
  depth: number;
  arrays: number;
  expectKey: boolean;
  key: StreamToken | null;
  found: { key: StreamToken; value: StreamToken }[];
}

function atTop(walk: ListWalk): boolean {
  return walk.depth === 1 && walk.arrays === 0;
}

/** A nested dictionary or array opening at the top is a value, never a string. */
function opening(walk: ListWalk): void {
  if (atTop(walk)) walk.key = null;
}

/** Back at the top after a nested value: the next thing is a key. */
function closing(walk: ListWalk): void {
  if (atTop(walk)) walk.expectKey = true;
}

function onBracket(walk: ListWalk, bracket: Bracket): void {
  if (bracket === 'open') {
    opening(walk);
    walk.depth += 1;
    return;
  }
  walk.depth -= 1;
  closing(walk);
}

/** True when the token was an array bracket, now accounted for. */
function onArray(walk: ListWalk, token: StreamToken): boolean {
  if (token.kind === 'arrayOpen') {
    opening(walk);
    walk.arrays += 1;
    return true;
  }
  if (token.kind !== 'arrayClose') return false;
  walk.arrays -= 1;
  closing(walk);
  return true;
}

function onValue(walk: ListWalk, value: StreamToken): void {
  const key = walk.key;
  if (key !== null && value.kind === 'string' && ALT_KEYS.includes(decodeName(key.text))) {
    walk.found.push({ key, value });
  }
  walk.key = null;
  walk.expectKey = true;
}

function onToken(walk: ListWalk, token: StreamToken): void {
  if (onArray(walk, token) || !atTop(walk)) return;
  if (!walk.expectKey) {
    onValue(walk, token);
    return;
  }
  walk.key = token.kind === 'name' ? token : null;
  walk.expectKey = false;
}

function decodeName(raw: string): string {
  return raw.replace(/#([0-9A-Fa-f]{2})/g, (_match, hex: string) =>
    String.fromCharCode(parseInt(hex, 16))
  );
}

/** A string's bytes as text: UTF-16 with its byte-order mark, else PDFDocEncoding. */
function textOfBytes(bytes: readonly number[]): string {
  return PDFHexString.of(Buffer.from(bytes).toString('hex')).decodeText();
}

/** The entries of the inline property list among one instruction's operands. */
function entriesOf(
  content: Uint8Array,
  tokens: readonly StreamToken[],
  first: number,
  at: number
): MarkedEntry[] {
  const tag = tokens[first];
  if (tag === undefined || first >= at) return [];
  const walk: ListWalk = { depth: 0, arrays: 0, expectKey: true, key: null, found: [] };
  let cursor = tag.end;
  for (let index = first + 1; index <= at; index += 1) {
    const token = tokens[index];
    if (token === undefined) break;
    for (const bracket of bracketsBetween(content, cursor, token.start)) onBracket(walk, bracket);
    if (index < at) onToken(walk, token);
    cursor = token.end;
  }
  return walk.found.map(({ key, value }) => ({
    key: decodeName(key.text),
    text: textOfBytes(value.bytes),
    start: key.start,
    end: value.end,
  }));
}

/** Every Alt / ActualText / E entry in the inline property lists of one stream. */
export function markedEntries(content: Uint8Array): MarkedEntry[] {
  const tokens = tokenize(content);
  const entries: MarkedEntry[] = [];
  let first = 0;
  tokens.forEach((token, index) => {
    if (token.kind !== 'operator') return;
    if (token.text === 'BDC' || token.text === 'DP') {
      entries.push(...entriesOf(content, tokens, first, index));
    }
    first = index + 1;
  });
  return entries;
}

function operatorsOf(content: Uint8Array): string {
  return tokenize(content)
    .filter((token) => token.kind === 'operator')
    .map((token) => token.text)
    .join(' ');
}

/** The splices that take each entry out; a space keeps its neighbours apart. */
export function editsRemoving(entries: readonly MarkedEntry[]): ShowEdit[] {
  return entries.map((entry) => ({
    start: entry.start,
    end: entry.end,
    text: ' ',
    glyphsRemoved: 0,
    bytesRemoved: 0,
  }));
}

/**
 * The stream without its entries, or null when the result cannot be proved: an
 * instruction changed, or an entry is still there.
 */
export function withoutEntries(
  content: Uint8Array,
  entries: readonly MarkedEntry[]
): Uint8Array | null {
  const after = applyEdits(content, editsRemoving(entries));
  if (operatorsOf(after) !== operatorsOf(content)) return null;
  return markedEntries(after).length === 0 ? after : null;
}
