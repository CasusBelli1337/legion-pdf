/**
 * A content stream as a list of operations – an operator with its operands –
 * each with the byte range it occupies, so one can be cut or replaced and every
 * other byte left exactly where it was.
 *
 * core/edit's lexer does the tokenizing. What it does not do is step over an
 * inline image: the bytes between `ID` and `EI` are picture data, not syntax,
 * and read as syntax a stray "(" in them swallows the operators that follow –
 * the `EMC` that closes a hidden layer among them, which would make the rest of
 * the page look hidden. So each inline image is one operation of its own and
 * the lexer starts again after it. (That re-reads the rest of the stream once
 * per inline image; streams are only read here when they can name a layer.)
 */

import { tokenize, type StreamToken } from '../edit/content-lexer';

export interface Operation {
  /** The operator; 'BI' for a whole inline image, '' for operands no operator took. */
  operator: string;
  operands: StreamToken[];
  /** First byte of the first operand, or of the operator when it has none. */
  start: number;
  /** One past the operator; for an inline image, one past its `EI`. */
  end: number;
  /** An inline image's picture data: bytes no reader may take for syntax. */
  data?: { start: number; end: number };
}

/** A byte range of a stream and what replaces it. */
export interface Edit {
  start: number;
  end: number;
  text: string;
}

const WHITESPACE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIMITERS = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);
const LETTER_E = 0x45;
const LETTER_I = 0x49;

function isWhitespace(code: number | undefined): boolean {
  return code !== undefined && WHITESPACE.has(code);
}

/** `EI` standing alone: white space before it, white space, a delimiter or the end after. */
function closesImage(content: Uint8Array, index: number): boolean {
  if (content[index] !== LETTER_E || content[index + 1] !== LETTER_I) return false;
  const after = content[index + 2];
  const endsHere = after === undefined || WHITESPACE.has(after) || DELIMITERS.has(after);
  return isWhitespace(content[index - 1]) && endsHere;
}

/** The data length the image declares (`/L` or `/Length`), when it declares one. */
function declaredLength(operands: readonly StreamToken[]): number | undefined {
  const key = operands.findIndex(
    (token) => token.kind === 'name' && (token.text === 'L' || token.text === 'Length')
  );
  const value = key < 0 ? undefined : operands[key + 1];
  return value?.kind === 'number' ? Number(value.text) : undefined;
}

/** Where the picture data stops: at the `EI` that closes it, or at the end of the stream. */
function dataEnd(content: Uint8Array, from: number, length: number | undefined): number {
  if (length !== undefined && length >= 0) {
    let index = from + length;
    while (isWhitespace(content[index])) index += 1;
    if (closesImage(content, index)) return index;
  }
  for (let index = from; index + 1 < content.length; index += 1) {
    if (closesImage(content, index)) return index;
  }
  return content.length;
}

function shifted(token: StreamToken, by: number): StreamToken {
  return { ...token, start: token.start + by, end: token.end + by };
}

function strays(operands: StreamToken[], out: Operation[]): void {
  const first = operands[0];
  const last = operands.at(-1);
  if (first === undefined || last === undefined) return;
  out.push({ operator: '', operands, start: first.start, end: last.end });
}

/** One inline image from its `BI` to its `EI`; returns where reading goes on. */
function inlineImage(
  content: Uint8Array,
  start: number,
  operands: StreamToken[],
  id: StreamToken,
  out: Operation[]
): number {
  const from = Math.min(id.end + 1, content.length);
  const stop = dataEnd(content, from, declaredLength(operands));
  const end = Math.min(stop + 2, content.length);
  out.push({ operator: 'BI', operands, start, end, data: { start: from, end: stop } });
  return end;
}

/** Operations from `from` on, up to the end of the first inline image; returns where to go on. */
function readFrom(content: Uint8Array, from: number, out: Operation[]): number {
  let operands: StreamToken[] = [];
  let imageAt = -1;
  for (const raw of tokenize(content.subarray(from))) {
    const token = shifted(raw, from);
    if (token.kind !== 'operator') {
      operands.push(token);
      continue;
    }
    if (token.text === 'BI') {
      strays(operands, out);
      [operands, imageAt] = [[], token.start];
      continue;
    }
    const start = imageAt >= 0 ? imageAt : (operands[0]?.start ?? token.start);
    if (token.text === 'ID') return inlineImage(content, start, operands, token, out);
    out.push({ operator: token.text, operands, start, end: token.end });
    [operands, imageAt] = [[], -1];
  }
  strays(operands, out);
  return content.length;
}

/** Every operation in one content stream, in order. */
export function operationsOf(content: Uint8Array): Operation[] {
  const out: Operation[] = [];
  for (let from = 0; from < content.length;) from = readFrom(content, from, out);
  return out;
}

/** The stream with its picture data blanked, offsets unchanged, for readers that would trip on it. */
export function withoutImageData(
  content: Uint8Array,
  operations: readonly Operation[]
): Uint8Array {
  const images = operations.filter((operation) => operation.data !== undefined);
  if (images.length === 0) return content;
  const copy = content.slice();
  for (const { data } of images) {
    if (data !== undefined) copy.fill(0x20, data.start, data.end);
  }
  return copy;
}
