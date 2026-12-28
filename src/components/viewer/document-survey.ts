/**
 * Searching a whole document: every hit with its boxes, and – for redaction –
 * what the search could NOT do. Pages that are pictures or whose text cannot
 * be read as letters (search cannot see them), hits whose letters could not be
 * placed exactly, and places that are probably the term but were not hit:
 * a look-alike, the term running on into the next column or the next page.
 * Those are offered for the attorney to add, never marked by themselves.
 */

import type { PdfRect, TextMatch } from '@shared/types';
import { foldQuery } from '@shared/text-fold';
import { cutsAWord, extraGlyphsInside } from '../../lib/glyphs/char-quads';
import { headsAtLineEnd, tailsAtLineStart } from '../../lib/glyphs/continued';
import type { TermPiece } from '../../lib/glyphs/continued';
import type { DocumentText } from '../../lib/glyphs/document-text';
import { PageTooLargeError } from '../../lib/page-guard';
import { findInPage, hitFor, mayHold, relatedHits } from '../../lib/glyphs/find-in-page';
import type { OfferedHit, PageHit } from '../../lib/glyphs/find-in-page';
import { looksUnreadable, originalText } from '../../lib/glyphs/page-search-text';
import type { CharRange, PageSearchText } from '../../lib/glyphs/page-search-text';
import type { PageTextMap } from '../../lib/glyphs/page-text-map';
import type { SearchProgress } from './viewer-types';

/** A place that is probably the term but was not hit. */
export interface RelatedPlace {
  page: number;
  /** The words as the page shows them, with a word either side for context. */
  shown: string;
  /** The place itself, ready to be marked. */
  match: TextMatch;
}

export interface SearchSurvey {
  matches: TextMatch[];
  related: RelatedPlace[];
  /** Pages with no text at all: scans, photographs. */
  picturePages: number[];
  /** Mostly picture, with only a few words: a scan under a typed header, stamp or page number. */
  sparsePages: number[];
  /** Pages whose text does not come out as letters: the fonts do not say which letter a glyph is. */
  unreadablePages: number[];
  /** Pages too large to draw (lib/page-guard.ts): not searched at all, and said so. */
  pagesLeftOut: number[];
  /** Hits boxed as a whole text run because the letters' positions were not known. */
  approximate: number;
  /** Hits that could not be placed at all (vertical writing); NOT in `matches`. */
  unplaced: number;
  /** How many letters of OTHER words fall inside `marks` drawn for `match`. */
  extraLetters(match: TextMatch, marks: readonly PdfRect[]): number;
}

export interface SurveyOptions {
  /** Run the second pass for related places. Find does not need it. */
  related: boolean;
}

/** Offered places keep ordinals far above any hit's, so a mark made from one never shares an id. */
const RELATED_BASE = 2_000_000;
const RELATED_LIMIT = 200;
/** Characters of context shown either side of a related place. */
const CONTEXT = 18;
/** A page with fewer letters than this may be a scan that only carries a typed header or stamp. */
const SPARSE_LETTERS = 150;
/** …when a picture covers at least this much of it. Without one it is only a short page. */
const SCAN_SHARE = 0.5;
/** How far from a page's foot or head (in characters) a term cut by the page break is looked for. */
const PAGE_EDGE = 400;

interface PageFound {
  hits: PageHit[];
  map: PageTextMap;
}

function letterCount(text: PageSearchText): number {
  return (text.variants[0]?.text ?? '').replace(/\s+/g, '').length;
}

function contextOf(map: PageTextMap, text: PageSearchText, range: CharRange): string {
  const wide = {
    first: Math.max(0, range.first - CONTEXT),
    last: Math.min(text.refs.length - 1, range.last + CONTEXT),
  };
  const shown = originalText(map, text.refs, wide);
  return `${wide.first > 0 ? '…' : ''}${shown}${wide.last < text.refs.length - 1 ? '…' : ''}`;
}

/** The first words of the term at the foot of the page before, waiting for the rest. */
interface OpenHead {
  page: number;
  text: PageSearchText;
  pieces: TermPiece[];
}

interface Survey {
  text: DocumentText;
  needle: string;
  options: SurveyOptions;
  out: SearchSurvey;
  found: Map<number, PageFound>;
  open: OpenHead | null;
}

function sameSpot(a: TextMatch, b: TextMatch): boolean {
  const [first] = a.quads;
  const [other] = b.quads;
  return a.page === b.page && first !== undefined && first.x === other?.x && first.y === other.y;
}

function offer(survey: Survey, page: number, shown: string, hit: PageHit | null): void {
  const { related } = survey.out;
  if (hit === null) return;
  // The same place offered twice keeps the label that says more (the later one).
  const again = related.findIndex((place) => sameSpot(place.match, hit.match));
  if (again !== -1) related.splice(again, 1);
  if (related.length >= RELATED_LIMIT) return;
  related.push({ page, shown, match: hit.match });
}

function shownFor(each: OfferedHit, map: PageTextMap, text: PageSearchText): string {
  const [range] = each.hit.ranges;
  if (each.reason === 'next-column') return `${each.hit.match.text} (runs on into the next column)`;
  return range === undefined ? each.hit.match.text : contextOf(map, text, range);
}

interface PageRead {
  map: PageTextMap;
  text: PageSearchText;
}

/** The term cut by the page break: its first words end the page before, the rest start this one. */
async function offerAcrossPages(survey: Survey, page: number, read: PageRead): Promise<void> {
  const open = survey.open;
  survey.open = null;
  const { text } = read;
  const heads = headsAtLineEnd(text, survey.needle).filter(
    (piece) => piece.range.last >= text.refs.length - PAGE_EDGE
  );
  if (heads.length > 0) survey.open = { page, text, pieces: heads };
  if (open === null || open.page !== page - 1) return;
  const tails = tailsAtLineStart(text, survey.needle).filter(
    (piece) => piece.range.first <= PAGE_EDGE
  );
  for (const head of open.pieces) {
    const tail = tails.find((piece) => piece.words === head.words);
    if (tail === undefined) continue;
    const before = await survey.text.map(open.page);
    const first = hitFor(before, open.text, [head.range], open.page, 0);
    const rest = hitFor(read.map, text, [tail.range], page, 0);
    offer(survey, open.page, `${first?.match.text ?? ''} (continues on the next page)`, first);
    offer(survey, page, `${rest?.match.text ?? ''} (continued from the page before)`, rest);
  }
}

/**
 * Redaction reads everything the file draws on the page, text off the page
 * included, which needs the page's glyphs. Find reads pdfjs' text alone and
 * asks for glyphs only where something was found.
 */
async function readPage(survey: Survey, page: number): Promise<PageRead> {
  const { text, needle, options } = survey;
  if (options.related) return { map: await text.map(page), text: await text.fullSearchText(page) };
  const plain = await text.plain(page);
  const folded = await text.searchText(page);
  return { text: folded, map: mayHold(plain, folded, needle) ? await text.map(page) : plain };
}

function searchPage(survey: Survey, page: number, read: PageRead): void {
  const { out, needle } = survey;
  const { map, text } = read;
  const found = findInPage(map, text, needle, page, out.matches.length);
  out.matches.push(...found.hits.map((hit) => hit.match));
  out.approximate += found.hits.filter((hit) => hit.approximate).length;
  out.unplaced += found.unplaced;
  if (found.hits.length > 0) survey.found.set(page, { hits: found.hits, map });
  if (!survey.options.related) return;
  for (const each of [...found.offered, ...relatedHits(map, text, needle, found, page, 0)]) {
    offer(survey, page, shownFor(each, map, text), each.hit);
  }
}

/** A page too large to draw is left out of the search, never the end of it. */
async function readOrLeaveOut(survey: Survey, page: number): Promise<PageRead | null> {
  try {
    return await readPage(survey, page);
  } catch (error) {
    if (!(error instanceof PageTooLargeError)) throw error;
    survey.out.pagesLeftOut.push(page);
    survey.open = null;
    return null;
  }
}

async function looksScanned({ text }: Survey, page: number, letters: number): Promise<boolean> {
  return letters < SPARSE_LETTERS && (await text.pictureShare(page)) >= SCAN_SHARE;
}

async function surveyPage(survey: Survey, page: number): Promise<void> {
  const { out } = survey;
  const read = await readOrLeaveOut(survey, page);
  if (read === null) return;
  const letters = letterCount(read.text);
  if (letters === 0) {
    out.picturePages.push(page);
    survey.open = null;
    return;
  }
  if (looksUnreadable(read.text)) out.unreadablePages.push(page);
  else if (await looksScanned(survey, page, letters)) out.sparsePages.push(page);
  searchPage(survey, page, read);
  if (survey.options.related) await offerAcrossPages(survey, page, read);
}

/** Every offered place gets an ordinal of its own, far above any hit's. */
function numberOffers(out: SearchSurvey): void {
  out.related.forEach((place, order) => {
    place.match.index = RELATED_BASE + order;
  });
}

function extraLettersIn(found: ReadonlyMap<number, PageFound>) {
  return (match: TextMatch, marks: readonly PdfRect[]): number => {
    const page = found.get(match.page);
    const hit = page?.hits.find((each) => each.match.index === match.index);
    if (page === undefined || hit === undefined) return 0;
    return marks.reduce((total, mark) => total + extraGlyphsInside(page.map, mark, hit.glyphs), 0);
  };
}

/** Search every page. Progress is reported per page – a long search must show movement. */
export async function surveyDocument(
  text: DocumentText,
  query: string,
  options: SurveyOptions,
  onProgress?: SearchProgress
): Promise<SearchSurvey> {
  const found = new Map<number, PageFound>();
  const out: SearchSurvey = {
    matches: [],
    related: [],
    picturePages: [],
    sparsePages: [],
    unreadablePages: [],
    pagesLeftOut: [],
    approximate: 0,
    unplaced: 0,
    extraLetters: extraLettersIn(found),
  };
  const needle = foldQuery(query);
  if (needle === '') return out;
  const survey: Survey = { text, needle, options, out, found, open: null };
  for (let page = 1; page <= text.pageCount; page += 1) {
    await surveyPage(survey, page);
    onProgress?.(page, text.pageCount);
  }
  numberOffers(out);
  return out;
}

/** How many of these hand-drawn boxes take only part of a word. */
export async function countPartWordBoxes(
  text: DocumentText,
  boxes: readonly { page: number; rect: PdfRect }[]
): Promise<number> {
  let count = 0;
  for (const box of boxes) {
    if (box.page < 1 || box.page > text.pageCount) continue;
    if (cutsAWord(await text.map(box.page), box.rect)) count += 1;
  }
  return count;
}
