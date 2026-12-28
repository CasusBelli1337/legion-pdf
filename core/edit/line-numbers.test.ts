import { describe, expect, it } from 'vitest';
import { groupLines, type PlacedGlyph } from './text-lines';
import { leadingNumeral, lineNumbersOf } from './line-numbers';

/** A glyph half an em wide at (x, y); a space is a real glyph here, as Word writes one. */
function glyph(character: string, x: number, y: number, size = 12): PlacedGlyph {
  return {
    code: character.charCodeAt(0),
    origin: { x, y },
    box: { x, y: y - size * 0.2, width: size * 0.5, height: size },
    advance: size * 0.5,
    show: 0,
    item: 0,
    index: 0,
    fontName: 'F1',
    size,
    fillColor: '#000000',
    renderMode: 0,
    angle: 0,
    tag: null,
  };
}

function typed(text: string, x: number, y: number): PlacedGlyph[] {
  return [...text].map((character, index) => glyph(character, x + index * 6, y));
}

const decode = (item: PlacedGlyph): string => String.fromCharCode(item.code);
const read = { along: (item: PlacedGlyph) => item.origin.x, decode, wordGap: 0.18 };

/** Numbers 1–10 ending at x = 86, one row every 24pt, the way pleading paper sets them. */
function margin(): PlacedGlyph[] {
  return Array.from({ length: 10 }, (_unused, index) => {
    const number = String(index + 1);
    return typed(number, 86 - number.length * 6, 700 - index * 24);
  }).flat();
}

describe('leadingNumeral', () => {
  it('finds a number standing a word gap before text, with the spaces after it', () => {
    const numeral = leadingNumeral(typed('12 individual,', 74, 100), read);
    expect(numeral).toMatchObject({ glyphs: 3, end: 86, value: 12 });
  });

  it('finds none in a list label, a statute or a year', () => {
    for (const text of ['1. The parties', '2030.300 requires', '2026 was', 'Item 3']) {
      expect(leadingNumeral(typed(text, 74, 100), read)).toBeNull();
    }
  });
});

describe('groupLines on pleading paper', () => {
  it('cuts a margin number off the text that shares its baseline', () => {
    // Row 8 (y = 532): the text sits exactly on the number's grid line, 14pt to its right.
    const lines = groupLines(
      [...margin(), ...typed('Attorneys for Plaintiff', 100, 532)],
      0,
      decode
    );
    const texts = lines.map((line) => line.text);
    expect(texts).toContain('8');
    expect(texts).toContain('Attorneys for Plaintiff');
    expect(lineNumbersOf(lines).size).toBe(10);
  });

  it('leaves a number at the start of a line alone when no column of numbers stands there', () => {
    const lines = groupLines(typed('12 jurors were sworn', 74, 532), 0, decode);
    expect(lines.map((line) => line.text)).toEqual(['12 jurors were sworn']);
  });

  it('measures a line from its ink, not from the spaces of an empty cell beside it', () => {
    const row = [...typed(' ', 105, 400), ...typed('PLAINTIFFS MEMORANDUM', 345, 400)];
    const [line] = groupLines(row, 0, decode).filter((item) => item.text !== '');
    expect(line?.start).toBe(345);
    expect(line?.firstWordWidth).toBe('PLAINTIFFS'.length * 6);
  });
});
