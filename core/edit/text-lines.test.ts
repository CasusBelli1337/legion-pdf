import { describe, expect, it } from 'vitest';
import { alignmentOf, leadingOf } from './paragraph-shape';
import { paragraphAround } from './paragraphs';
import { decode, glyph, typed } from './glyph-testkit';
import { fromFrame, groupLines, lineAt, toFrame, type TextLine } from './text-lines';

describe('groupLines', () => {
  it('puts glyphs on the same baseline together, in reading order, with word gaps as spaces', () => {
    const glyphs = [
      ...typed('WORLD', 136, 100),
      ...typed('HELLO', 100, 100),
      ...typed('BELOW', 100, 80),
    ];
    const lines = groupLines(glyphs, 0, decode);
    expect(lines.map((line) => line.text)).toEqual(['HELLO WORLD', 'BELOW']);
    expect(lines[0]?.start).toBe(100);
    expect(lines[0]?.end).toBe(136 + 5 * 6);
  });

  it('leaves invisible (mode 3) text out — nobody can see it to edit it', () => {
    const hidden = typed('OCR', 100, 100).map((item) => ({ ...item, renderMode: 3 }));
    expect(
      groupLines([...hidden, ...typed('SEEN', 100, 80)], 0, decode).map((l) => l.text)
    ).toEqual(['SEEN']);
  });

  it('reads text running up the page when asked for that angle', () => {
    const angle = Math.PI / 2;
    const glyphs = 'UP'
      .split('')
      .map((character, index) => glyph(character, 300, 100 + index * 6, 12, angle));
    const lines = groupLines(glyphs, angle, decode);
    expect(lines.map((line) => line.text)).toEqual(['UP']);
    expect(groupLines(glyphs, 0, decode)).toEqual([]);
  });
});

describe('lineAt', () => {
  const lines = groupLines([...typed('TOP LINE', 100, 200), ...typed('NEXT', 100, 186)], 0, decode);

  it('finds the line under the click, and the nearest one just off it', () => {
    expect(lineAt(lines, { along: 110, across: 203 })).toBe(0);
    expect(lineAt(lines, { along: 110, across: 184 })).toBe(1);
  });

  it('answers -1 well away from any text', () => {
    expect(lineAt(lines, { along: 110, across: 300 })).toBe(-1);
    expect(lineAt(lines, { along: 400, across: 200 })).toBe(-1);
  });
});

/** A justified block of prose: every line but the last fills the measure. */
function prose(): TextLine[] {
  const glyphs = [
    ...typed('AAAA AAAA AAAA', 100, 300),
    ...typed('BBBB BBBB BBBB', 100, 286),
    ...typed('CCCC CCCC CCCC', 100, 272),
    ...typed('DD', 100, 258),
    // A separate paragraph after a blank line.
    ...typed('EEEE EEEE EEEE', 100, 230),
    ...typed('FFFF FFFF FFFF', 100, 216),
    // Pleading-style line numbers in their own column, never part of prose.
    ...Array.from({ length: 8 }, (_, row) => typed(String(row + 1), 40, 300 - row * 14)).flat(),
  ];
  return groupLines(glyphs, 0, decode);
}

describe('paragraphAround', () => {
  it('gathers the lines above and below up to the paragraph break', () => {
    const lines = prose();
    const hit = lines.findIndex((line) => line.text.startsWith('CCCC'));
    const block = paragraphAround(lines, hit).map((index) => lines[index]?.text);
    expect(block).toEqual(['AAAA AAAA AAAA', 'BBBB BBBB BBBB', 'CCCC CCCC CCCC', 'DD']);
  });

  it('does not run on from a short last line into the next paragraph', () => {
    const lines = prose();
    const hit = lines.findIndex((line) => line.text.startsWith('EEEE'));
    const block = paragraphAround(lines, hit).map((index) => lines[index]?.text);
    expect(block).toEqual(['EEEE EEEE EEEE', 'FFFF FFFF FFFF']);
  });

  it('keeps a line number apart from the prose beside it, and from the next number', () => {
    const lines = prose();
    const hit = lines.findIndex((line) => line.text === '1');
    expect(paragraphAround(lines, hit).map((index) => lines[index]?.text)).toEqual(['1']);
  });

  it('starts a new paragraph at a line with a label of its own', () => {
    const glyphs = [
      ...typed('1.', 60, 300),
      ...typed('AAAA AAAA AAAA', 100, 300),
      ...typed('2.', 60, 286),
      ...typed('BBBB BBBB BBBB', 100, 286),
      ...typed('CCCC', 100, 272),
    ];
    const lines = groupLines(glyphs, 0, decode);
    const hit = lines.findIndex((line) => line.text.startsWith('BBBB'));
    expect(paragraphAround(lines, hit).map((index) => lines[index]?.text)).toEqual([
      'BBBB BBBB BBBB',
      'CCCC',
    ]);
  });
});

describe('paragraphAround: a block set to a narrower measure than the text below it', () => {
  /**
   * Regression, from a real memo: an indented "RE:" block four lines long, then
   * a rule and full-width body text. Measured against the BODY's right margin,
   * the block's third line looked as if it had stopped short on purpose and its
   * last line became a paragraph of its own.
   */
  const lines = groupLines(
    [
      ...typed('AAAA BBBB CCCC DDDD EEEE FFFF', 130, 400),
      ...typed('GGGG HHHH IIII JJJJ KKKKKK', 130, 386),
      ...typed('LLLL MMMM NNNN OOOO PPPPP', 130, 372),
      ...typed('QQQQQ RRR', 130, 358),
      // The body: a blank band away, starting further left and running further right.
      ...typed('SSSS TTTT UUUU VVVV WWWW XXXX YYYY ZZZZ AAAA BBBB', 70, 300),
      ...typed('CCCC DDDD EEEE FFFF GGGG HHHH IIII JJJJ KKKK LLLL', 70, 286),
    ],
    0,
    decode
  );

  it('keeps the block together, every line of it', () => {
    expect(paragraphAround(lines, 0)).toEqual([0, 1, 2, 3]);
    expect(paragraphAround(lines, 3)).toEqual([0, 1, 2, 3]);
  });

  it('still ends the block where the blank band is', () => {
    expect(paragraphAround(lines, 4)).toEqual([4, 5]);
  });
});

describe('paragraphAround: every line of a paragraph opens the same paragraph', () => {
  /**
   * Regression, from a memo's header: narrow labels down the left ("FROM:",
   * "DATE:", "RE:") beside wider values. Walking from the narrowest label saw
   * only the labels, judged them against each other's width, and gathered
   * three unrelated lines into one "paragraph" that none of the others agreed to.
   */
  const lines = groupLines(
    [
      ...typed('An addressee line that runs well out to the right margin', 130, 420),
      ...typed('FROM: A. Lawyer of Counsel', 70, 400),
      ...typed('DATE: October the 28th day', 70, 380),
      ...typed('RE:', 70, 360),
      ...typed('A long subject line set to the right of its label here', 130, 360),
    ],
    0,
    decode
  );

  it('keeps each label line to itself, whichever one is clicked', () => {
    const re = lines.findIndex((line) => line.text === 'RE:');
    expect(re).toBeGreaterThanOrEqual(0);
    expect(paragraphAround(lines, re)).toEqual([re]);
    lines.forEach((_line, index) => {
      for (const member of paragraphAround(lines, index)) {
        expect(paragraphAround(lines, member)).toContain(index);
      }
    });
  });
});

describe('alignment and leading', () => {
  it('reads a filled block as justified and measures its leading', () => {
    const lines = prose().filter((line) => /^[ABCD]/.test(line.text));
    expect(alignmentOf(lines)).toBe('justify');
    expect(leadingOf(lines)).toBe(14);
  });

  it('reads ragged-right prose as left-aligned', () => {
    const lines = groupLines(
      [...typed('AAAA AAAA', 100, 300), ...typed('BBBBB BB', 100, 286), ...typed('C', 100, 272)],
      0,
      decode
    );
    expect(alignmentOf(lines)).toBe('left');
  });

  it('reads lines sharing a right edge as right-aligned and a middle as centred', () => {
    const right = groupLines([...typed('AAAAAA', 100, 300), ...typed('BB', 124, 286)], 0, decode);
    expect(alignmentOf(right)).toBe('right');
    const centred = groupLines([...typed('AAAAAA', 100, 300), ...typed('BB', 112, 286)], 0, decode);
    expect(alignmentOf(centred)).toBe('center');
  });
});

describe('the text frame', () => {
  it('round-trips a point through a rotated frame', () => {
    const angle = Math.PI / 3;
    const point = { x: 123.4, y: 56.7 };
    const back = fromFrame(toFrame(point, angle), angle);
    expect(back.x).toBeCloseTo(point.x, 9);
    expect(back.y).toBeCloseTo(point.y, 9);
  });
});
