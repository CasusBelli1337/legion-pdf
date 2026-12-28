/**
 * Reading a content stream that holds inline images (`BI … ID <data> EI`)
 * for the names it uses.
 *
 * core/edit's lexer takes every byte for syntax, and an inline image's picture
 * data is not syntax: a stray "(" in it opens a string that swallows the
 * operators after the picture – the very `/F1 Tf` or `/Im0 Do` whose resource
 * must be kept. So the data is stepped over, but only where its end can be
 * PROVED: from a declared length, from the exact size of an uncompressed
 * picture, from the end marker of a text-safe filter, or – for a compressed
 * picture – from an `EI` followed by nothing but genuine drawing instructions.
 * A picture whose end cannot be proved makes the stream unreadable (null), and
 * the caller leaves its page as it was.
 */

import { tokenize, type StreamToken } from '../edit/content-lexer';
import { imageFacts, rawImageSize, type ComponentsOf } from './scrub-resources-image';

export type { ComponentsOf } from './scrub-resources-image';

export interface SteppedTokens {
  /** Every token of the stream except picture data, in order. */
  tokens: StreamToken[];
  inlineImages: number;
}

const WHITESPACE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIMITERS = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

/** Filters whose data is plain text with an end marker no picture byte can fake. */
const TEXT_FILTER_END: Readonly<Record<string, string>> = {
  AHx: '>',
  ASCIIHexDecode: '>',
  A85: '~>',
  ASCII85Decode: '~>',
};

/** Every operator a content stream may use (plus the three keyword values). */
const KNOWN_OPERATORS = new Set(
  [
    'b B b* B* BDC BI BMC BT BX c cm CS cs d d0 d1 Do DP EI EMC ET EX f F f* G g gs h i ID',
    'j J K k l m M MP n q Q re RG rg ri s S SC sc SCN scn sh T* Tc Td TD Tf Tj TJ TL Tm Tr Ts',
    `Tw Tz v w W W* y ' " true false null`,
  ]
    .join(' ')
    .split(' ')
);

/** How much of the stream after a candidate `EI` must read as drawing instructions. */
const PROOF_WINDOW = 256;

function isOperator(token: StreamToken, text: string): boolean {
  return token.kind === 'operator' && token.text === text;
}

/** An `EI` token at `index`: white space, a delimiter or the end right after it. */
function eiAt(content: Uint8Array, index: number): boolean {
  if (content[index] !== 0x45 || content[index + 1] !== 0x49) return false;
  const after = content[index + 2];
  return after === undefined || WHITESPACE.has(after) || DELIMITERS.has(after);
}

/** The `EI` that must follow the data ending at `from`, after optional white space. */
function eiAfter(content: Uint8Array, from: number): number | null {
  let index = from;
  while (index < content.length && WHITESPACE.has(content[index] ?? 0)) index += 1;
  return eiAt(content, index) ? index : null;
}

function indexOfText(content: Uint8Array, text: string, from: number): number {
  const first = text.charCodeAt(0);
  for (
    let index = content.indexOf(first, from);
    index >= 0;
    index = content.indexOf(first, index + 1)
  ) {
    if ([...text].every((char, offset) => content[index + offset] === char.charCodeAt(0))) {
      return index;
    }
  }
  return -1;
}

/** A string token the window edge cut off, or one never closed. */
function unclosed(content: Uint8Array, token: StreamToken): boolean {
  const last = content[token.end - 1];
  return token.kind === 'string' && last !== 0x29 && last !== 0x3e;
}

/**
 * How many known operators the window holds before it ends (or the next `ID`,
 * whose picture data follows); -1 at anything that is not an instruction.
 */
function knownOperators(window: Uint8Array, settledOnly: boolean): number {
  let operators = 0;
  for (const token of tokenize(window)) {
    if (settledOnly && token.end >= window.length) break;
    if (unclosed(window, token)) return -1;
    if (token.kind !== 'operator') continue;
    if (!KNOWN_OPERATORS.has(token.text)) return -1;
    operators += 1;
    if (token.text === 'ID') break;
  }
  return operators;
}

/**
 * True when what follows `from` reads as real drawing instructions: every
 * operator a known one, no string left open, and at least two operators – or,
 * where the stream ends within reach, at least one or nothing at all.
 */
function instructionsFollow(content: Uint8Array, from: number): boolean {
  const reachesEnd = from + PROOF_WINDOW >= content.length;
  const window = content.subarray(from, Math.min(content.length, from + PROOF_WINDOW));
  const operators = knownOperators(window, !reachesEnd);
  if (operators < 0) return false;
  if (!reachesEnd) return operators >= 2;
  return operators >= 1 || window.every((code) => WHITESPACE.has(code));
}

/** The first standalone `EI` after compressed data that drawing instructions follow. */
function provedEi(content: Uint8Array, from: number): number | null {
  for (let index = from; index + 1 < content.length; index += 1) {
    if (!WHITESPACE.has(content[index - 1] ?? 0) || !eiAt(content, index)) continue;
    if (instructionsFollow(content, index + 2)) return index;
  }
  return null;
}

/** Where the `EI` closing one inline image starts, or null when that cannot be proved. */
function imageEnd(
  content: Uint8Array,
  id: StreamToken,
  dict: readonly StreamToken[],
  componentsOf: ComponentsOf
): number | null {
  if (!WHITESPACE.has(content[id.end] ?? -1)) return null;
  const from = id.end + 1;
  const facts = imageFacts(content, dict);
  if (facts === null) return null;
  if (facts.length !== undefined) return eiAfter(content, from + facts.length);
  const filter = facts.filters[0];
  if (filter === undefined) {
    const size = rawImageSize(facts, componentsOf);
    return size === null ? null : eiAfter(content, from + size);
  }
  const marker = TEXT_FILTER_END[filter];
  if (marker === undefined) return provedEi(content, from);
  const at = indexOfText(content, marker, from);
  return at < 0 ? null : eiAfter(content, at + marker.length);
}

/** How much is lexed at a time, so the rest of a stream is not re-read after every picture. */
const CHUNK = 8192;

/** Tokens read on demand from `position` on, a chunk at a time. */
interface Reader {
  content: Uint8Array;
  position: number;
  buffer: StreamToken[];
  index: number;
}

/**
 * Lexes the next chunk. Only tokens that END inside the chunk are taken: one
 * the chunk edge may have cut (a name, a string) is read again with the next
 * chunk. The lexer only ever moves forward from a token's end, so reading on
 * from there yields exactly the tokens one pass over the whole stream would.
 */
function refill(reader: Reader): void {
  const { content } = reader;
  const from = reader.position;
  reader.index = 0;
  for (let size = CHUNK; from < content.length; size *= 2) {
    const end = Math.min(content.length, from + size);
    const shifted = tokenize(content.subarray(from, end)).map((token) => ({
      ...token,
      start: token.start + from,
      end: token.end + from,
    }));
    const settled = end === content.length ? shifted : shifted.filter((token) => token.end < end);
    if (settled.length === 0 && end < content.length) continue;
    reader.buffer = settled;
    reader.position = settled.at(-1)?.end ?? end;
    return;
  }
  reader.buffer = [];
}

function nextToken(reader: Reader): StreamToken | undefined {
  if (reader.index >= reader.buffer.length) refill(reader);
  const token = reader.buffer[reader.index];
  reader.index += 1;
  return token;
}

function jumpTo(reader: Reader, offset: number): void {
  reader.position = offset;
  reader.buffer = [];
  reader.index = 0;
}

export interface CertainTokens extends SteppedTokens {
  /**
   * Where reading stopped being certain – the data of a picture whose end
   * cannot be proved, a `BI` never closed, a string never closed – or null
   * when the whole stream was read with certainty. Nothing from here on can be
   * told apart from syntax.
   */
  uncertainFrom: number | null;
}

/**
 * The stream's tokens with every inline image's picture data stepped over, up
 * to the first place that cannot be read with certainty.
 */
export function tokensUntilUncertain(
  content: Uint8Array,
  componentsOf: ComponentsOf
): CertainTokens {
  const reader: Reader = { content, position: 0, buffer: [], index: 0 };
  const tokens: StreamToken[] = [];
  let dict: StreamToken[] | null = null;
  let dictStart = 0;
  let inlineImages = 0;
  for (let token = nextToken(reader); token !== undefined; token = nextToken(reader)) {
    if (unclosed(content, token)) return { tokens, inlineImages, uncertainFrom: token.start };
    tokens.push(token);
    if (isOperator(token, 'ID')) {
      const end = dict === null ? null : imageEnd(content, token, dict, componentsOf);
      if (end === null) return { tokens, inlineImages, uncertainFrom: token.end };
      [dict, inlineImages] = [null, inlineImages + 1];
      jumpTo(reader, end);
    } else if (dict !== null) dict.push(token);
    else if (isOperator(token, 'BI')) [dict, dictStart] = [[], token.start];
  }
  return { tokens, inlineImages, uncertainFrom: dict === null ? null : dictStart };
}

/**
 * The stream's tokens with every inline image's picture data stepped over;
 * null when a picture's end cannot be proved (or `BI`/`ID` do not pair up).
 */
export function tokensSteppingImages(
  content: Uint8Array,
  componentsOf: ComponentsOf
): SteppedTokens | null {
  const read = tokensUntilUncertain(content, componentsOf);
  return read.uncertainFrom === null
    ? { tokens: read.tokens, inlineImages: read.inlineImages }
    : null;
}
