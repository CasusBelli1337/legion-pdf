import { describe, expect, it } from 'vitest';
import type { SearchSurvey } from '@renderer/components/viewer';
import {
  findingsOf,
  hiddenSuffix,
  labelUnseenHits,
  pageRanges,
  picturePagesNote,
  relatedHeading,
  relatedLabel,
} from './search-findings';

const QUAD = { x: 100, y: 500, width: 40, height: 11 };

function survey(overrides: Partial<SearchSurvey>): SearchSurvey {
  return {
    matches: [],
    related: [],
    picturePages: [],
    sparsePages: [],
    unreadablePages: [],
    pagesLeftOut: [],
    approximate: 0,
    unplaced: 0,
    extraLetters: () => 0,
    ...overrides,
  };
}

describe('search findings', () => {
  it('writes page runs the way a person would', () => {
    expect(pageRanges([12, 7, 8, 9, 10, 11, 15])).toBe('7–12, 15');
    expect(pageRanges([3])).toBe('3');
  });

  it('calls out the pages search cannot see', () => {
    expect(picturePagesNote([7, 8, 9, 10, 11, 12])).toBe(
      'Pages 7–12 are pictures; search cannot see them. Look at them yourself or make the scan searchable first.'
    );
    expect(picturePagesNote([4])).toMatch(/^Page 4 is a picture; search cannot see it\./);
    expect(picturePagesNote([])).toBeNull();
  });

  it('calls out pages with almost no text, which may be scans under a typed header', () => {
    expect(findingsOf(survey({ sparsePages: [1, 2, 3] })).notes).toEqual([
      'Pages 1–3 have almost no searchable text. If they are scans under a typed header or stamp, search cannot see the scanned words. Look at them yourself or make the scan searchable first.',
    ]);
    expect(findingsOf(survey({ sparsePages: [9] })).notes[0]).toMatch(/^Page 9 has almost no/);
  });

  it('says first, in the shared sentence, which pages could not be searched at all', () => {
    const notes = findingsOf(survey({ pagesLeftOut: [7], picturePages: [4] })).notes;
    expect(notes[0]).toBe('Page 7 was left out: a part of it unpacks to more than 256 MB.');
    expect(notes[1]).toMatch(/^Page 4 is a picture/);
  });

  it('calls out pages whose text cannot be read as letters', () => {
    expect(findingsOf(survey({ unreadablePages: [6] })).notes).toEqual([
      'Page 6 has text Legion PDF cannot read as letters; search cannot see it. Look at it yourself and draw boxes by hand.',
    ]);
  });

  it('labels hidden text, in the notes and on the mark', () => {
    const seen = { page: 1, text: 'Vale', index: 0, quads: [QUAD] };
    const hidden = { ...seen, index: 1, hidden: true };
    expect(findingsOf(survey({ matches: [seen, hidden] })).notes).toEqual([
      '1 of the instances is hidden text: invisible, white, off the page or under a picture. It is in the file, so it is marked like the others.',
    ]);
    expect(hiddenSuffix(hidden)).toBe(' (hidden text)');
    expect(hiddenSuffix(seen)).toBe('');
    expect(hiddenSuffix(undefined)).toBe('');
  });

  it('says nothing when the search covered everything', () => {
    expect(findingsOf(survey({}))).toEqual({ notes: [], related: [] });
  });

  it('tells the attorney about hits it could not place or could only box roughly', () => {
    const { notes } = findingsOf(survey({ unplaced: 1, approximate: 2 }));
    expect(notes[0]).toMatch(/^1 instance is in text written top to bottom/);
    expect(notes[1]).toMatch(/^For 2 instances the exact position/);
  });

  it('counts the marks that swallow letters of the words beside them', () => {
    const match = { page: 1, text: 'Ash', index: 0, quads: [QUAD] };
    const { notes } = findingsOf(survey({ matches: [match, match], extraLetters: () => 1 }));
    expect(notes).toEqual([
      '2 of the marks will also cover 2 letters of the words beside them. Look at the marks before you apply.',
    ]);
  });

  it('offers the related places and never uses an em dash', () => {
    const place = {
      page: 4,
      shown: '…met D. Ashford at…',
      match: { page: 4, text: 'Ashford', index: 9, quads: [QUAD] },
    };
    expect(relatedHeading(3)).toBe('Also found 3 places that look related but were not marked:');
    expect(relatedHeading(1)).toBe('Also found 1 place that looks related but was not marked:');
    expect(relatedLabel(place)).toBe('Page 4 – "Ashford" in …met D. Ashford at…');
    expect(findingsOf(survey({ related: [place] })).related).toEqual([place]);
    const runsOn = { ...place, shown: 'Ashford (continues on the next page)' };
    expect(relatedLabel(runsOn)).toBe('Page 4 – Ashford (continues on the next page)');
  });
});

// R3-H2 (red team round 3): search must still find hidden text – that is how
// it gets redacted – and the scrub's rule (a switched-off layer, background
// color, covered, clipped) labels a hit "hidden text" like the page reader's own.
describe('hits on text nobody can see', () => {
  const unseen = new Map([[4, [{ x: 70, y: 595, width: 220, height: 16 }]]]);
  const hit = (page: number, y: number) => ({
    page,
    text: 'Perrin Vale',
    index: 0,
    quads: [{ x: 72, y, width: 66, height: 12 }],
  });

  it('labels a hit lying on unseen glyphs, and only that one', () => {
    const hits = [hit(4, 597), hit(4, 400), hit(2, 597)];
    labelUnseenHits(hits, unseen);
    expect(hits.map((each) => hiddenSuffix(each))).toEqual([' (hidden text)', '', '']);
  });

  it('labels nothing when main could not say', () => {
    const hits = [hit(4, 597)];
    labelUnseenHits(hits, new Map());
    expect(hiddenSuffix(hits[0])).toBe('');
  });
});
