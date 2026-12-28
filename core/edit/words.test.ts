import { describe, expect, it } from 'vitest';
import { groupLines, type PlacedGlyph } from './text-lines';
import { matchKeys } from './match-keys';
import { tokensOfText } from './typed-tokens';
import { flowText, planTokens, tokensOfLines } from './words';

/** A glyph half an em wide; `font` and `size` let a test dress one word differently. */
function glyph(character: string, x: number, y: number, font = 'F1', size = 12): PlacedGlyph {
  const advance = size * 0.5;
  return {
    code: character.charCodeAt(0),
    origin: { x, y },
    box: { x, y: y - size * 0.2, width: advance, height: size },
    advance,
    show: 0,
    item: 0,
    index: 0,
    fontName: font,
    size,
    fillColor: '#000000',
    renderMode: 0,
    angle: 0,
    tag: null,
  };
}

/** A string as glyphs from (x, y), a space being a gap not a glyph. */
function typed(text: string, x: number, y: number, font = 'F1', size = 12): PlacedGlyph[] {
  return [...text].flatMap((character, index) =>
    character === ' ' ? [] : [glyph(character, x + index * 6, y, font, size)]
  );
}

const decode = (item: PlacedGlyph): string => String.fromCharCode(item.code);

function tokensOf(glyphs: PlacedGlyph[]) {
  return tokensOfLines(groupLines(glyphs, 0, decode), 0);
}

describe('tokensOfLines and flowText', () => {
  it('reads a paragraph as running text, whatever lines it stands on', () => {
    const tokens = tokensOf([
      ...typed('The closing date', 100, 300),
      ...typed('is March 3.', 100, 286),
    ]);
    expect(flowText(tokens)).toBe('The closing date is March 3.');
    expect(tokens.map((token) => token.line)).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it('glues a word broken at a hyphen across two lines back together', () => {
    const tokens = tokensOf([...typed('a long-', 100, 300), ...typed('term lease', 100, 286)]);
    expect(flowText(tokens)).toBe('a long-term lease');
  });

  it('keeps a dash that stands alone as a word of its own', () => {
    const tokens = tokensOf([...typed('due -', 100, 300), ...typed('time is short', 100, 286)]);
    expect(flowText(tokens)).toBe('due - time is short');
  });

  it('remembers a tab stop: the word after a wide gap keeps its place', () => {
    const tokens = tokensOf([...typed('RE:', 100, 300), ...typed('Ashford v. Meridian', 136, 300)]);
    expect(tokens.map((token) => token.tab)).toEqual([null, 136, null, null]);
  });

  it('keeps each glyph with the face it was set in', () => {
    const tokens = tokensOf([
      ...typed('See', 100, 300),
      ...typed('Ashford', 124, 300, 'Italic'),
      ...typed('at 5.', 172, 300),
    ]);
    expect(tokens[1]?.units.every((unit) => unit.style.fontName === 'Italic')).toBe(true);
    expect(tokens[0]?.units.every((unit) => unit.style.fontName === 'F1')).toBe(true);
  });
});

describe('tokensOfText', () => {
  it('cuts typed text the way the page is cut, and counts the line breaks typed', () => {
    expect(tokensOfText('attorney-client  privilege\n\nNext')).toEqual([
      { text: 'attorney-', glued: false, breaks: 0 },
      { text: 'client', glued: true, breaks: 0 },
      { text: 'privilege', glued: false, breaks: 0 },
      { text: 'Next', glued: false, breaks: 2 },
    ]);
  });
});

describe('matchKeys', () => {
  it('matches what did not change around what did', () => {
    expect(matchKeys(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd'])).toEqual([0, -1, 2, 3]);
    expect(matchKeys(['a', 'b', 'c'], ['a', 'b', 'new', 'words', 'c'])).toEqual([0, 1, -1, -1, 2]);
    expect(matchKeys(['a', 'b', 'c', 'd'], ['a', 'd'])).toEqual([0, 3]);
    expect(matchKeys([], ['a'])).toEqual([-1]);
  });

  it('finds a common run in the middle of two different ends', () => {
    expect(matchKeys(['x', 'b', 'c', 'y'], ['p', 'b', 'c', 'q'])).toEqual([-1, 1, 2, -1]);
  });
});

describe('planTokens', () => {
  const old = tokensOf([
    ...typed('See', 100, 300),
    ...typed('Ashford', 124, 300, 'Italic'),
    ...typed('at 5.', 172, 300),
    ...typed('1', 202, 304, 'F1', 7),
  ]);

  it('hands back untouched words as the very glyphs the page has', () => {
    const planned = planTokens(old, 'See Ashford at 5.1');
    expect(planned.map((token) => token.old)).toEqual([0, 1, 2, 3]);
    expect(planned.every((token) => token.pieces.every((piece) => piece.kind === 'kept'))).toBe(
      true
    );
  });

  it('dresses a changed word like the word it replaced: the case name stays italic', () => {
    const planned = planTokens(old, 'See Meridian at 5.1');
    const [piece] = planned[1]?.pieces ?? [];
    expect(planned[1]?.old).toBe(-1);
    expect(piece?.kind === 'fresh' && piece.style.fontName).toBe('Italic');
  });

  it('keeps the raised mark on a word whose letters changed in front of it', () => {
    const planned = planTokens(old, 'See Ashford at 9.1');
    const pieces = planned[3]?.pieces ?? [];
    const last = pieces.at(-1);
    expect(pieces.map((piece) => piece.kind)).toEqual(['fresh', 'kept']);
    const mark = last?.kind === 'kept' ? last.units.at(-1) : undefined;
    expect(mark?.style.size).toBe(7);
    expect(mark?.style.rise).toBeGreaterThan(0);
  });

  it('dresses added words like the word before them', () => {
    const planned = planTokens(old, 'See Ashford Holdings LLC at 5.1');
    const styles = planned
      .slice(2, 4)
      .map((token) => token.pieces.map((piece) => piece.kind === 'fresh' && piece.style.fontName));
    expect(styles).toEqual([['Italic'], ['Italic']]);
  });
});
