/**
 * Finding the `%` comments in one stream of drawing instructions, and taking
 * them out. A comment draws nothing, yet anyone can read it from the file: a
 * producer (or a person) can leave a note there that no viewer ever shows.
 *
 * A `%` is a comment only outside a string `( … )` (nested, with escapes), a
 * hex string `< … >`, and an inline image's picture data (`BI … ID <data> EI`).
 * The lexer reads the strings; the picture data is stepped over only where its
 * end can be PROVED (scrub-resources-inline.ts). Every `%` the lexer skipped
 * between two tokens therefore starts a comment. Anything uncertain – a picture
 * whose end cannot be proved, a string the stream never closes – makes the
 * whole stream unreadable (null), and the caller leaves it as it was.
 */

import { tokenize, type StreamToken } from '../edit/content-lexer';
import { tokensSteppingImages, type ComponentsOf } from './scrub-resources-inline';

/** One comment: from its `%` up to, not including, the end of its line (or of the stream). */
export interface CommentRange {
  start: number;
  end: number;
}

const PERCENT = 0x25;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const SPACE = 0x20;

function lineEnd(content: Uint8Array, from: number): number {
  let index = from;
  while (index < content.length) {
    const code = content[index];
    if (code === LINE_FEED || code === CARRIAGE_RETURN) return index;
    index += 1;
  }
  return index;
}

/**
 * Every `%` of the stream, walked forward once: gaps between tokens only ever
 * move forward, so one pointer serves them all and a long stream is not
 * searched again for every gap.
 */
interface Marks {
  positions: number[];
  next: number;
}

function marksOf(content: Uint8Array): Marks {
  const positions: number[] = [];
  for (
    let index = content.indexOf(PERCENT);
    index >= 0;
    index = content.indexOf(PERCENT, index + 1)
  ) {
    positions.push(index);
  }
  return { positions, next: 0 };
}

function markAtOrAfter(marks: Marks, from: number): number | undefined {
  while ((marks.positions[marks.next] ?? Infinity) < from) marks.next += 1;
  return marks.positions[marks.next];
}

/** The comments among the bytes the lexer skipped in `gap` (a `%` inside a comment is its text). */
function commentsBetween(
  content: Uint8Array,
  marks: Marks,
  gap: CommentRange,
  out: CommentRange[]
): void {
  let index = markAtOrAfter(marks, gap.start);
  while (index !== undefined && index < gap.end) {
    const end = lineEnd(content, index);
    out.push({ start: index, end });
    index = markAtOrAfter(marks, end);
  }
}

/**
 * A string the stream ends inside of. A hex string without its `>` runs one
 * past the end; a literal that reaches the very end is closed there only if a
 * byte added after it stays outside it.
 */
function unclosedString(content: Uint8Array, token: StreamToken): boolean {
  if (token.kind !== 'string') return false;
  if (token.end !== content.length) return token.end > content.length;
  const tail = new Uint8Array(content.length - token.start + 1);
  tail.set(content.subarray(token.start));
  tail[tail.length - 1] = SPACE;
  return (tokenize(tail)[0]?.end ?? tail.length) >= tail.length;
}

function isImageData(previous: StreamToken | undefined): boolean {
  return previous?.kind === 'operator' && previous.text === 'ID';
}

/**
 * Every comment in `content`, in order; null when the stream cannot be read
 * with certainty. `componentsOf` sizes uncompressed inline pictures that name
 * a colour space resource.
 */
export function commentRanges(
  content: Uint8Array,
  componentsOf: ComponentsOf
): CommentRange[] | null {
  // No `%` byte anywhere: no comment, whatever the rest of the stream holds.
  if (!content.includes(PERCENT)) return [];
  const stepped = tokensSteppingImages(content, componentsOf);
  if (stepped === null) return null;
  const marks = marksOf(content);
  const ranges: CommentRange[] = [];
  let cursor = 0;
  let previous: StreamToken | undefined;
  for (const token of stepped.tokens) {
    if (unclosedString(content, token)) return null;
    // The bytes between `ID` and `EI` are picture data: a `%` there is a pixel.
    if (!isImageData(previous)) {
      commentsBetween(content, marks, { start: cursor, end: token.start }, ranges);
    }
    cursor = Math.max(cursor, token.end);
    previous = token;
  }
  if (!isImageData(previous)) {
    commentsBetween(content, marks, { start: cursor, end: content.length }, ranges);
  }
  return ranges;
}

/**
 * `content` with every comment taken out and every other byte kept, line ends
 * included, so the tokens either side stay apart. With `keepFinalMark`, a
 * comment the stream ends inside keeps its bare `%`: the stream is a part of a
 * page's /Contents that another part follows, and a viewer joining the parts
 * without a line break would read the next part's first line as comment too –
 * the bare mark keeps every viewer drawing exactly what it drew before.
 */
export function withoutComments(
  content: Uint8Array,
  ranges: readonly CommentRange[],
  keepFinalMark: boolean
): Uint8Array {
  const kept: Uint8Array[] = [];
  let cursor = 0;
  for (const range of ranges) {
    kept.push(content.subarray(cursor, range.start));
    if (keepFinalMark && range.end === content.length) kept.push(Uint8Array.of(PERCENT));
    cursor = range.end;
  }
  kept.push(content.subarray(cursor));
  const out = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of kept) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
