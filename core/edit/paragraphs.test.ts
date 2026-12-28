/**
 * Paragraphs on pleading paper: double-spaced numbered paragraphs, each with
 * an indented first line and no blank line between them, numbers down the
 * margin. Glyphs are half an em (6 pt) wide, so a 50-character line from
 * x = 100 and a 44-character one from x = 136 both end exactly at 400.
 */

import { describe, expect, it } from 'vitest';
import { decode, typed } from './glyph-testkit';
import { paragraphAround } from './paragraphs';
import { groupLines, type TextLine } from './text-lines';

const LEFT = 100;
const INDENT = 136;

/** Rows of a pleading page, 24 pt apart, each with its line number in the margin. */
function pleading(rows: ReadonlyArray<readonly [string, number]>): TextLine[] {
  const glyphs = rows.flatMap(([text, x], row) => {
    const y = 700 - row * 24;
    return [...typed(String(row + 1), 40, y), ...typed(text, x, y)];
  });
  return groupLines(glyphs, 0, decode);
}

/** The paragraph a click on the line starting with `start` opens, as each line's start. */
function opened(lines: readonly TextLine[], start: string): string[] {
  const hit = lines.findIndex((line) => line.text.startsWith(start));
  expect(hit).toBeGreaterThanOrEqual(0);
  return paragraphAround(lines, hit).map((index) => lines[index]?.text.slice(0, 4) ?? '');
}

/** Every line of every expected paragraph opens exactly that paragraph. */
function expectParagraphs(lines: readonly TextLine[], paragraphs: string[][]): void {
  for (const paragraph of paragraphs) {
    for (const start of paragraph) expect(opened(lines, start)).toEqual(paragraph);
  }
}

describe('paragraphAround on pleading paper', () => {
  /**
   * Regression (screenshots of a fictional declaration): a paragraph whose last
   * line happened to run to the margin was read as running on into the next
   * paragraph's indented first line. The walks from its lines then disagreed,
   * and Edit text outlined "4. Meridian did not…" and "wrote to Meridian…" as
   * two paragraphs, and "…attached as Exhibit A." on its own.
   */
  it('keeps a paragraph whose last line is full apart from the indented one under it', () => {
    const lines = pleading([
      ['4. AAAA AAAA AAAA AAAA AAAA AAAA AAAA AAAA A', INDENT],
      ['BBBB BBBB BBBB BBBB BBBB BBBB BBBB BBBB BBBB BBBBB', LEFT],
      ['5. CCCC CCCC CCCC CCCC CCCC CCCC CCCC CCCC C', INDENT],
      ['DDDD DDDD DDDD DDDD DDDD DDDD DDDD DDDD DDDD DDDDD', LEFT],
      ['EEEE EEEE EEEE EEEE EEEE EEEE EEEE EEEE EEEE EEEEE', LEFT],
      ['6. FFFF FFFF FFFF FFFF FFFF FFFF FFFF FFFF F', INDENT],
      ['GGGG GGGG GGGG.', LEFT],
    ]);
    expectParagraphs(lines, [
      ['4. A', 'BBBB'],
      ['5. C', 'DDDD', 'EEEE'],
      ['6. F', 'GGGG'],
    ]);
  });

  /**
   * Regression: a short last line ("publicly.") starts left of where the
   * indented first line starts, so the two do not overlap at all. Walking up
   * from it stopped at the middle line, and the outlines of "6. The
   * guarantor's…" and "name and account number…" both claimed that line: one
   * dashed edge ran straight through its words.
   */
  it('reaches the indented first line from a last line too short to sit under it', () => {
    const lines = pleading([
      ['5. AAAA AAAA AAAA AAAA AAAA AAAA AAAA AAAA A', INDENT],
      ['BBBB BBBB BBBB BBBB BBBB BBBB BBBB BBBB BBBB BBBBB', LEFT],
      ['6. CCCC CCCC CCCC CCCC CCCC CCCC CCCC CCCC C', INDENT],
      ['DDDD DDDD DDDD DDDD DDDD DDDD DDDD DDDD DDDD D', LEFT],
      ['Pub.', LEFT],
      ['7. EEEE EEEE EEEE EEEE EEEE EEEE EEEE EEEE E', INDENT],
      ['FFFF FFFF FFFF.', LEFT],
    ]);
    expectParagraphs(lines, [
      ['5. A', 'BBBB'],
      ['6. C', 'DDDD', 'Pub.'],
      ['7. E', 'FFFF'],
    ]);
  });

  it('still keeps a hanging item of three lines together', () => {
    const lines = pleading([
      ['GGGG GGGG GGGG GGGG GGGG GGGG GGGG GGGG GGGG GGGGG', LEFT],
      ['HHHH HHHH HHHH HHHH HHHH HHHH HHHH HHHH HHHH HH', 118],
      ['II.', 118],
      ['JJJJ JJJJ', LEFT],
    ]);
    expectParagraphs(lines, [['GGGG', 'HHHH', 'II.']]);
  });
});
