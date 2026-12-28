/**
 * The search half of the ViewerApi contract: every hit for a term on one page,
 * with the boxes its letters are drawn in. Pure and unit-tested; the pdfjs half
 * (`use-document-search.ts`) only supplies the page's text and glyphs.
 *
 * Matching and placing both live in `lib/glyphs`, shared with the selection
 * menu, so a Find highlight, a search-and-redact mark and a highlight drawn
 * from a selection all land on the same glyphs. Quads are in PDF user space
 * (origin bottom-left, points) and go straight to a core/ op.
 *
 * Without glyph positions (`map` left out) nothing is guessed: each hit boxes
 * the WHOLE text run it sits in. Too wide is safe; beside the word is a leak.
 */

import type { TextMatch } from '@shared/types';
import { findInPage, relatedHits } from '../../lib/glyphs/find-in-page';
import type { PageHit } from '../../lib/glyphs/find-in-page';
import { searchTextOf } from '../../lib/glyphs/page-search-text';
import { unmappedPageText } from '../../lib/glyphs/page-text-map';
import type { PageTextMap, TextRun } from '../../lib/glyphs/page-text-map';
import { foldQuery } from '@shared/text-fold';

/** The slice of a pdfjs TextItem the matcher needs. */
export type SearchTextItem = TextRun;

export interface PageSearchResult {
  matches: TextMatch[];
  /** Ordinal to hand the next page, so `TextMatch.index` runs document-wide. */
  nextIndex: number;
  /** The same hits with what placing them found out, one per match. */
  hits: PageHit[];
  /** Hits boxed as a whole text run because the letters' positions were not known. */
  approximate: number;
  /** Hits that could not be placed at all (vertical writing) and are NOT in `matches`. */
  unplaced: number;
  /**
   * Places that are offered, not hits: the term running on into the next
   * column, and places that look related to it. Never marked by themselves.
   */
  related: TextMatch[];
}

/** Offered places keep ordinals far above any hit's. */
const OFFERED_BASE = 2_000_000;

/**
 * Every hit for `query` on one page. Matching ignores case and the difference
 * between typed and typeset characters (quotes, dashes, blanks, ligatures), and
 * reads a line break as a blank; see `lib/glyphs/text-fold.ts`.
 * `startIndex` continues the document-wide ordinal.
 */
export function findMatchesOnPage(
  items: readonly unknown[],
  query: string,
  page: number,
  startIndex: number,
  map: PageTextMap = unmappedPageText(items)
): PageSearchResult {
  const needle = foldQuery(query);
  if (needle === '') {
    return {
      matches: [],
      nextIndex: startIndex,
      hits: [],
      approximate: 0,
      unplaced: 0,
      related: [],
    };
  }
  const text = searchTextOf(map);
  const found = findInPage(map, text, needle, page, startIndex);
  const offered = [
    ...found.offered,
    ...relatedHits(map, text, needle, found, page, OFFERED_BASE + startIndex),
  ];
  return {
    related: offered.map((each) => each.hit.match),
    matches: found.hits.map((hit) => hit.match),
    nextIndex: startIndex + found.hits.length,
    hits: found.hits,
    approximate: found.hits.filter((hit) => hit.approximate).length,
    unplaced: found.unplaced,
  };
}
