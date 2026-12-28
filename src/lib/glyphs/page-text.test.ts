import { describe, expect, it } from 'vitest';
import { foldQuery } from '@shared/text-fold';
import { cutsAWord, extraGlyphsInside, placeSlices } from './char-quads';
import { findInPage } from './find-in-page';
import { testPage } from './glyph-testkit';
import type { TestLine } from './glyph-testkit';
import { searchTextOf } from './page-search-text';
import { mapPageText, unmappedPageText } from './page-text-map';
import { relatedRanges } from './related';

function find(lines: readonly TestLine[], query: string) {
  const page = testPage(lines);
  return { page, found: findInPage(page.map, searchTextOf(page.map), foldQuery(query), 1, 0) };
}

describe('mapPageText', () => {
  it('ties every letter of a run to the glyph that draws it', () => {
    const { map } = testPage([{ text: 'Ash ford', x: 100, y: 500 }]);
    expect(map.runs[0]?.tied).toBe(true);
    expect([...(map.runs[0]?.glyphOf ?? [])]).toEqual([0, 1, 2, -1, 4, 5, 6, 7]);
  });

  it('ties both letters of a ligature to its one glyph', () => {
    const { map } = testPage([{ text: 'office', x: 0, y: 0, ligatures: ['ffi'] }]);
    expect([...(map.runs[0]?.glyphOf ?? [])]).toEqual([0, 1, 1, 1, 2, 3]);
  });

  it('keeps the text layer indices: an entry that is not text becomes an empty run', () => {
    const page = testPage([{ text: 'Vale', x: 0, y: 0 }]);
    const map = mapPageText([{ type: 'beginMarkedContent' }, ...page.items], page.glyphs);
    expect(map.runs).toHaveLength(2);
    expect(map.runs[1]?.tied).toBe(true);
  });

  it('never ties a run to the same word drawn somewhere else', () => {
    const page = testPage([
      { text: 'Vale', x: 0, y: 700 },
      { text: 'Vale', x: 300, y: 100 },
    ]);
    // Only the second run is asked about: the first glyphs spell it too, but sit elsewhere.
    const map = mapPageText([page.items[1]], page.glyphs);
    expect([...(map.runs[0]?.glyphOf ?? [])]).toEqual([4, 5, 6, 7]);
  });

  it('leaves a run untied when its glyphs cannot be found', () => {
    const page = testPage([{ text: 'Vale', x: 0, y: 0 }]);
    expect(mapPageText(page.items, []).runs[0]?.tied).toBe(false);
    expect(unmappedPageText([{ str: '  ', transform: [1, 0, 0, 1, 0, 0] }]).runs[0]?.tied).toBe(
      true
    );
  });
});

describe('finding and placing', () => {
  it('boxes exactly the glyphs of the hit', () => {
    const { found } = find([{ text: 'HALVERSON DYNAMICS, INC.', x: 100, y: 500 }], 'dynamics');
    // Nine letters and a blank come first: 9 * 5 + 3.
    expect(found.hits[0]?.match.quads).toEqual([{ x: 148, y: 498, width: 40, height: 11 }]);
    expect(found.hits[0]?.match.text).toBe('DYNAMICS');
  });

  it('covers the whole ligature when the term ends inside it', () => {
    const { found } = find([{ text: 'office', x: 0, y: 0, ligatures: ['ffi'] }], 'of');
    expect(found.hits[0]?.match.quads[0]?.width).toBe(20);
  });

  it('finds a name the page breaks a line in, one box per line', () => {
    const { found } = find(
      [
        { text: 'the witness Perrin', x: 100, y: 500, hasEOL: true },
        { text: 'Vale agreed', x: 72, y: 486 },
      ],
      'Perrin Vale'
    );
    expect(found.hits).toHaveLength(1);
    expect(found.hits[0]?.match.text).toBe('Perrin Vale');
    expect(found.hits[0]?.match.quads).toHaveLength(2);
  });

  it('reads typeset characters as the plain ones an attorney types', () => {
    const lines = [
      { text: 'O\u2019Brien, 545\u201145\u20116789, co\u00adoperate, a\u00a0b', x: 0, y: 0 },
    ];
    for (const query of ["O'Brien", '545-45-6789', 'cooperate', 'a b']) {
      expect(find(lines, query).found.hits, query).toHaveLength(1);
    }
    expect(find([{ text: "O'Brien", x: 0, y: 0 }], 'O\u2019BRIEN').found.hits).toHaveLength(1);
  });

  it('offers a word split at a line end, whole and hyphenated', () => {
    const lines = [
      { text: 'against Hal-', x: 100, y: 500, hasEOL: true },
      { text: 'verson and the self-', x: 72, y: 486, hasEOL: true },
      { text: 'employed driver', x: 72, y: 472 },
    ];
    expect(find(lines, 'Halverson').found.hits[0]?.match.quads).toHaveLength(2);
    expect(find(lines, 'self-employed').found.hits).toHaveLength(1);
    expect(find(lines, 'self- employed').found.hits).toHaveLength(1);
  });

  it('finds a letter-spaced heading as the word it is, and as typed', () => {
    const lines = [{ text: 'S E A L E D', x: 100, y: 700 }];
    expect(find(lines, 'sealed').found.hits).toHaveLength(1);
    expect(find(lines, 's e a l e d').found.hits).toHaveLength(1);
  });

  it('finds overlapping instances, so none is left uncovered', () => {
    expect(find([{ text: '0000', x: 0, y: 0 }], '000').found.hits).toHaveLength(2);
  });

  it('boxes the whole run, and says so, when the glyphs are not known', () => {
    const page = testPage([{ text: 'HALVERSON DYNAMICS', x: 100, y: 500 }]);
    const map = unmappedPageText(page.items);
    const found = findInPage(map, searchTextOf(map), 'dynamics', 1, 0);
    expect(found.hits[0]?.approximate).toBe(true);
    expect(found.hits[0]?.match.quads[0]?.x).toBe(100);
    expect(found.hits[0]?.match.quads[0]?.width).toBe(page.items[0]?.width);
  });

  it('refuses vertical writing instead of guessing', () => {
    const { found } = find([{ text: 'Vale', x: 0, y: 0, uncertain: true }], 'vale');
    expect(found.hits).toHaveLength(0);
    expect(found.unplaced).toBe(1);
  });

  it('counts the neighbouring letters a padded mark swallows', () => {
    const { page, found } = find([{ text: 'Ashford', x: 100, y: 500, width: 3 }], 'Ash');
    const hit = found.hits[0];
    const quad = hit?.match.quads[0] ?? { x: 0, y: 0, width: 0, height: 0 };
    const padded = { x: quad.x - 2, y: quad.y - 2, width: quad.width + 4, height: quad.height + 4 };
    expect(extraGlyphsInside(page.map, quad, hit?.glyphs ?? [])).toBe(0);
    expect(extraGlyphsInside(page.map, padded, hit?.glyphs ?? [])).toBe(1);
  });

  it('skips a slice of nothing but blanks', () => {
    const { map } = testPage([{ text: 'a  b', x: 0, y: 0 }]);
    expect(placeSlices(map, [{ run: 0, from: 1, to: 3 }]).quads).toEqual([]);
  });
});

describe('cutsAWord', () => {
  const { map } = testPage([{ text: 'Ashford Holdings', x: 100, y: 500 }]);
  const box = (x: number, width: number) => ({ x, y: 496, width, height: 14 });

  it('is quiet for a box around whole words, or around none', () => {
    expect(cutsAWord(map, box(98, 39))).toBe(false);
    expect(cutsAWord(map, box(98, 90))).toBe(false);
    expect(cutsAWord(map, box(300, 40))).toBe(false);
  });

  it('speaks up when a box cuts through a letter or stops inside a word', () => {
    expect(cutsAWord(map, box(98, 14.5))).toBe(true);
    expect(cutsAWord(map, box(98, 17))).toBe(true);
  });

  it('does not count a box that only grazes the room above the letters', () => {
    expect(cutsAWord(map, { x: 98, y: 508, width: 39, height: 20 })).toBe(false);
  });
});

describe('relatedRanges', () => {
  function related(text: string, query: string): string[] {
    const page = testPage([{ text, x: 0, y: 0 }]);
    const search = searchTextOf(page.map);
    const needle = foldQuery(query);
    const taken = findInPage(page.map, search, needle, 1, 0).hits.flatMap((hit) => hit.ranges);
    return relatedRanges(search, needle, taken).map(({ range }) =>
      text.slice(range.first, range.last + 1)
    );
  }

  it('offers the surname alone, a scanner misreading and a misspelling', () => {
    expect(
      related(
        'Daniel R. Ashford met D. Ashford; Ashf0rd and Ashfrod signed. Danie1 left.',
        'Daniel R. Ashford'
      )
    ).toEqual(['Ashford', 'Ashf0rd', 'Ashfrod', 'Danie1']);
  });

  it('offers the term written with blanks or without its punctuation', () => {
    expect(related('SSN 545 45 6789 and 545456789', '545-45-6789')).toEqual([
      '545 45 6789',
      '545456789',
    ]);
  });

  it('never offers a different name as the same one', () => {
    const page =
      'HALVERSON DYNAMICS and Corinne Halvorsen, Hanson, Petersen, Smyth-Jones and Ashfort.';
    expect(related(page, 'Corinne Halvorsen-Pike')).toEqual(['Corinne', 'Halvorsen']);
    expect(related(page, 'Halverson')).toEqual([]);
    expect(related(page, 'Marta Hansen')).toEqual([]);
    expect(related(page, 'Lee Peterson')).toEqual([]);
    expect(related(page, 'Daniel Ashford')).toEqual([]);
  });

  it('offers accent, case, hyphen, blank and plural forms of the name', () => {
    expect(
      related('JOSÉ MUÑOZ; Halvorsen Pike; HALVORSENPIKE; the Halvorsens', 'Jose Munoz')
    ).toEqual([]); // hit by the search itself, so there is nothing left to offer
    expect(related('Muñoz and the Munozes', 'Jose Munoz')).toEqual(['Muñoz', 'Munozes']);
    expect(related('HALVORSEN PIKE; HALVORSENPIKE; the Halvorsens', 'Halvorsen-Pike')).toEqual([
      'HALVORSEN PIKE',
      'HALVORSENPIKE',
      'Halvorsens',
    ]);
  });

  it('offers nothing for common words or for what was already hit', () => {
    expect(related('The Vale of the company and Vale Inc.', 'Vale Inc.')).toEqual(['Vale']);
    expect(related('Ashford and Ashford', 'Ashford')).toEqual([]);
  });
});
