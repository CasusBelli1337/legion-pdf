/**
 * A pleading's line numbers: the numerals 1–28 down the left margin of
 * pleading paper (1–25 on a transcript). Nobody edits them, and they must
 * never be read as part of the text beside them.
 *
 * They are found twice. Before lines exist, a number is cut off the text that
 * happens to share its baseline: on pleading paper a line of text sitting
 * exactly on a number's grid line is one row with it, a word gap apart, and
 * read as one line "8 Attorneys for Plaintiff" was a paragraph with a line
 * number in it – outlined, editable, and its outline reaching into the margin.
 * After lines exist, `lineNumbersOf` names the number lines so nothing
 * outlines or opens them.
 *
 * A column of numbers is recognised by what it is: at least `NUMBERED_LINES`
 * different one- or two-digit numerals, each first on its row, ending at the
 * same place. A table whose first column holds that many small numbers loses
 * them to the same rule; that costs an edit of a number, never a wrong edit.
 */

import type { PlacedGlyph, TextLine } from './text-lines';

/** How many numbers must stand in a column before it is a pleading's line numbering. */
export const NUMBERED_LINES = 8;

/** How a row is read: where a glyph starts along the baseline, and what it shows. */
export interface RowReader {
  along(glyph: PlacedGlyph): number;
  decode(glyph: PlacedGlyph): string;
  /** A gap this many sizes wide is a word space. */
  wordGap: number;
}

/** A numeral that starts a row: how many glyphs it takes (with the spaces after it) and where its ink ends. */
export interface LeadingNumeral {
  glyphs: number;
  end: number;
  size: number;
  value: number;
}

function skipBlanks(run: readonly PlacedGlyph[], from: number, read: RowReader): number {
  let index = from;
  for (let glyph = run[index]; glyph !== undefined && read.decode(glyph).trim() === '';) {
    index += 1;
    glyph = run[index];
  }
  return index;
}

function digitsFrom(run: readonly PlacedGlyph[], from: number, read: RowReader): string {
  let digits = '';
  for (let index = from; index < run.length && digits.length <= 2; index += 1) {
    const shown = read.decode(run[index] as PlacedGlyph);
    if (!/^\d$/.test(shown)) break;
    digits += shown;
  }
  return digits;
}

/**
 * The one- or two-digit numeral a run of glyphs (ordered along the baseline)
 * begins with, when it stands apart from whatever follows; null otherwise.
 * "12 individual," starts with one; "1. The parties" and "2030.300" do not.
 */
export function leadingNumeral(
  run: readonly PlacedGlyph[],
  read: RowReader
): LeadingNumeral | null {
  const first = skipBlanks(run, 0, read);
  const digits = digitsFrom(run, first, read);
  const last = run[first + digits.length - 1];
  if (digits.length === 0 || digits.length > 2 || last === undefined) return null;
  const end = read.along(last) + last.advance;
  const afterDigits = first + digits.length;
  const next = skipBlanks(run, afterDigits, read);
  const following = run[next];
  const touching =
    following !== undefined &&
    next === afterDigits &&
    read.along(following) - end <= read.wordGap * last.size;
  return touching ? null : { glyphs: next, end, size: last.size, value: Number(digits) };
}

/**
 * Which rows' leading numerals form a line-number column: the indices of the
 * rows whose numeral ends where enough other different numerals end.
 */
export function numberedRows(numerals: readonly (LeadingNumeral | null)[]): Set<number> {
  const found = new Set<number>();
  numerals.forEach((numeral, row) => {
    if (numeral === null) return;
    const aligned = numerals.filter(
      (other) => other !== null && Math.abs(other.end - numeral.end) <= numeral.size
    );
    const values = new Set(aligned.map((other) => other?.value));
    if (values.size >= NUMBERED_LINES) found.add(row);
  });
  return found;
}

/**
 * Each row's pieces (ordered along the baseline) with a margin line number cut
 * off the text it shares a row with, so the number is always a piece of its own.
 */
export function cutLineNumbers(
  rows: readonly (readonly PlacedGlyph[][])[],
  read: RowReader
): PlacedGlyph[][][] {
  const numerals = rows.map(([first]) =>
    first === undefined ? null : leadingNumeral(first, read)
  );
  const numbered = numberedRows(numerals);
  return rows.map((segments, row) => {
    const [first, ...rest] = segments;
    const numeral = numerals[row];
    if (!numbered.has(row) || first === undefined || numeral === null || numeral === undefined) {
      return [...segments];
    }
    if (numeral.glyphs >= first.length) return [...segments];
    return [first.slice(0, numeral.glyphs), first.slice(numeral.glyphs), ...rest];
  });
}

/**
 * The line numbers down the margin of pleading paper: one or two numerals each,
 * many of them, ending at the same place.
 */
export function lineNumbersOf(lines: readonly TextLine[]): Set<TextLine> {
  const numbers = lines.filter((line) => /^\d{1,2}$/.test(line.text));
  return new Set(
    numbers.filter(
      (line) =>
        numbers.filter((other) => Math.abs(other.end - line.end) <= line.size).length >=
        NUMBERED_LINES
    )
  );
}
