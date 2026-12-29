import type { AiMessage, PdfRect, RedactionBox } from '@shared/types';
import { fold } from '@shared/text-fold';
import { itemSpan, spanOverlaps } from '@shared/unseen-text';
import { pagesOf } from '@renderer/features/redact/redaction-store';
import { documentTextOf } from '@renderer/lib/glyphs/document-text';
import type { MappedRun, PageTextMap } from '@renderer/lib/glyphs/page-text-map';
import { loadDocument } from '@renderer/lib/pdfjs';

const WITHHELD = '[withheld]';
const UNREADABLE = /[\p{Co}\p{Cc}\p{Cn}\uFFFD]/u;
const HAS_WORD = /[\p{L}\p{N}]/u;
const MIN_FRAGMENT = 4;

function overlaps(a: PdfRect, b: PdfRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function markedRun({ run, tied, glyphOf }: MappedRun, box: PdfRect, covered: Set<number>): string {
  // An untied run can still tell us what was written, even when it cannot place each letter.
  if (!tied) return spanOverlaps(itemSpan(run), [box]) ? run.str : '';
  return [...run.str.matchAll(/\S+/gu)]
    .filter(({ 0: token, index }) =>
      glyphOf.subarray(index, index + token.length).some((glyph) => covered.has(glyph))
    )
    .map(([token]) => token)
    .join(' ');
}

function textUnderMark(map: PageTextMap, mark: RedactionBox): string | null {
  const covered = new Set<number>();
  for (const [index, glyph] of map.glyphs.entries()) {
    if (!overlaps(glyph.box, mark.rect)) continue;
    if (glyph.uncertain || glyph.unicode === '' || UNREADABLE.test(glyph.unicode)) return null;
    covered.add(index);
  }
  const marked = map.runs
    .map((run) => markedRun(run, mark.rect, covered))
    .filter(Boolean)
    .join(' ');
  return HAS_WORD.test(fold(marked)) && !UNREADABLE.test(marked) ? marked : null;
}

async function readMarkedText(
  bytes: Uint8Array,
  marks: readonly RedactionBox[]
): Promise<string[] | null> {
  const document = await loadDocument(bytes);
  try {
    const reader = documentTextOf(document);
    const passages = new Set<string>();
    for (const page of pagesOf(marks)) {
      const map = await reader.map(page);
      for (const mark of marks.filter((box) => box.page === page)) {
        const text = textUnderMark(map, mark);
        if (text === null) return null;
        passages.add(text);
        // A search hit can cover more than one line and have a mark for each.
        if (mark.sourceMatch !== undefined) passages.add(mark.sourceMatch.text);
      }
    }
    return [...passages];
  } finally {
    await document.loadingTask.destroy();
  }
}

interface Span {
  from: number;
  to: number;
}

interface IndexedText {
  chars: string[];
  offsets: Span[];
  starts: number[];
  ends: Set<number>;
}

/** Word edges keep a marked "mark" from matching inside "marketing". */
function indexText(text: string): IndexedText {
  const out: IndexedText = { chars: [], offsets: [], starts: [], ends: new Set() };
  for (const { 0: word, index } of text.matchAll(/[\p{L}\p{N}\p{M}\p{Cf}]+/gu)) {
    const start = out.chars.length;
    let from = index;
    for (const [original] of word.matchAll(/.\p{M}*/gu)) {
      const to = from + original.length;
      for (const char of fold(original)) {
        if (!HAS_WORD.test(char)) continue;
        out.chars.push(char);
        out.offsets.push({ from, to });
      }
      from = to;
    }
    if (out.chars.length === start) continue;
    out.starts.push(start);
    out.ends.add(out.chars.length);
  }
  return out;
}

interface Quote {
  mayBeName: boolean;
  text: IndexedText;
  start: number;
}

/**
 * Words every sentence has. A marked sentence holds some, and blanking each one in the
 * whole conversation left it unreadable and protected nothing.
 */
const EVERYDAY = new Set(
  (
    'a an and are as at be been but by did do does for from had has have he her his i if in is it its ' +
    'may me my no not of on or our shall she so than that the their them then there these they this ' +
    'to under upon was we were what when which who will with would you your'
  ).split(' ')
);

/** Everyday words that are also a name, when the marked text writes them as one. */
const NAME_TOO = /^(?:Will|May)(?![\p{L}\p{N}])/u;

function quotesOf(passages: readonly string[]): Map<string, Quote[]> {
  const quotes = new Map<string, Quote[]>();
  for (const passage of passages) {
    const text = indexText(passage);
    for (const start of text.starts) {
      const first = text.chars[start] ?? '';
      const written = passage.slice(text.offsets[start]?.from ?? 0);
      const matches = quotes.get(first) ?? [];
      matches.push({ text, start, mayBeName: NAME_TOO.test(written) });
      quotes.set(first, matches);
    }
  }
  return quotes;
}

function quoteEnd(text: IndexedText, from: number, quote: Quote): number {
  let end = from;
  let at = from;
  let other = quote.start;
  while (at < text.chars.length && text.chars[at] === quote.text.chars[other]) {
    at += 1;
    other += 1;
    if (quote.text.ends.has(other)) end = Math.max(end, wordEnd(text, from, at));
  }
  const isWholeMark = end - from === quote.text.chars.length;
  return !isWholeMark && !quote.mayBeName && EVERYDAY.has(text.chars.slice(from, end).join(''))
    ? from
    : end;
}

/** `at` when a word of the text ends there, or one letter on when only a plural's "s" follows. */
function wordEnd(text: IndexedText, from: number, at: number): number {
  if (text.ends.has(at)) return at;
  const isPlural = at - from >= MIN_FRAGMENT && text.chars[at] === 's' && text.ends.has(at + 1);
  return isPlural ? at + 1 : from;
}

function fragmentsOf(passages: readonly string[]): Set<string> {
  const fragments = new Set<string>();
  const add = (chars: string[]): void => {
    for (let at = 0; at <= chars.length - MIN_FRAGMENT; at += 1) {
      fragments.add(chars.slice(at, at + MIN_FRAGMENT).join(''));
    }
  };
  for (const passage of passages) {
    // Consecutive digit-bearing groups can be one account number or code with spaces.
    let code: string[] = [];
    for (const group of fold(passage)
      .replace(/ *([-./]) */g, '$1')
      .split(/ +/)) {
      if (/\p{N}/u.test(group)) {
        for (const char of group) if (HAS_WORD.test(char)) code.push(char);
      } else if (code.length > 0 && HAS_WORD.test(group)) {
        add(code);
        code = [];
      }
    }
    add(code);
  }
  return fragments;
}

function matchSpans(
  text: IndexedText,
  quotes: ReadonlyMap<string, Quote[]>,
  fragments: ReadonlySet<string>
): Span[] {
  const ranges: Span[] = [];
  const add = (from: number, to: number): void => {
    const first = text.offsets[from];
    const last = text.offsets[to - 1];
    if (first !== undefined && last !== undefined && from < to) {
      ranges.push({ from: first.from, to: last.to });
    }
  };
  for (const from of text.starts) {
    let end = from;
    for (const quote of quotes.get(text.chars[from] ?? '') ?? []) {
      end = Math.max(end, quoteEnd(text, from, quote));
    }
    add(from, end);
  }
  if (fragments.size === 0) return ranges;
  for (let from = 0; from <= text.chars.length - MIN_FRAGMENT; from += 1) {
    const to = from + MIN_FRAGMENT;
    if (fragments.has(text.chars.slice(from, to).join(''))) add(from, to);
  }
  return ranges;
}

function replaceQuotes(text: string, spans: Span[]): string {
  const merged: Span[] = [];
  for (const span of spans.sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last === undefined || span.from > last.to) merged.push(span);
    else last.to = Math.max(last.to, span.to);
  }
  let result = '';
  let end = 0;
  for (const { from, to } of merged) {
    result += text.slice(end, from) + WITHHELD;
    end = to;
  }
  return result + text.slice(end);
}

/** Null means at least one mark could not be read, so no earlier turn can safely be sent. */
export async function withholdConversation(
  bytes: Uint8Array,
  marks: readonly RedactionBox[],
  messages: AiMessage[]
): Promise<AiMessage[] | null> {
  if (marks.length === 0) return messages;
  const passages = await readMarkedText(bytes, marks).catch(() => null);
  if (passages === null) return null;
  const quotes = quotesOf(passages);
  const fragments = fragmentsOf(passages);
  return messages.map(({ role, content }) => ({
    role,
    content: replaceQuotes(content, matchSpans(indexText(content), quotes, fragments)),
  }));
}
