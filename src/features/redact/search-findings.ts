/**
 * What a search-and-redact search could NOT do, said in plain sentences.
 *
 * "12 instances on 4 pages" reads as "that is all of them". It is not, when six
 * pages are scans the search cannot read, or the name also appears as
 * "D. Ashford" two pages on. An attorney who is not told will not look.
 */

import { PRODUCT_NAME } from '@shared/product';
import { pagesLeftOutMessage } from '@shared/size-limits';
import type { RelatedPlace, SearchSurvey } from '@renderer/components/viewer';
import type { PdfRect, TextMatch } from '@shared/types';
import { spanIsUnseen } from '@shared/unseen-text';
import { mergeQuadsIntoLines, padRect } from './mark-geometry';

function plural(count: number, singular: string): string {
  return count === 1 ? singular : `${singular}s`;
}

function groupDigits(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

export interface SearchFindings {
  /** Sentences for the panel, most important first. */
  notes: string[];
  /** Places that look related to the term and were not hit. Offered, never marked by themselves. */
  related: RelatedPlace[];
}

export const NO_FINDINGS: SearchFindings = { notes: [], related: [] };

/** "7–12, 15" from [7, 8, 9, 10, 11, 12, 15]. */
export function pageRanges(pages: readonly number[]): string {
  const sorted = [...new Set(pages)].sort((left, right) => left - right);
  const parts: string[] = [];
  let start: number | null = null;
  let previous = 0;
  for (const page of sorted) {
    if (start !== null && page === previous + 1) {
      previous = page;
      continue;
    }
    if (start !== null) parts.push(start === previous ? `${start}` : `${start}–${previous}`);
    start = page;
    previous = page;
  }
  if (start !== null) parts.push(start === previous ? `${start}` : `${start}–${previous}`);
  return parts.join(', ');
}

export function picturePagesNote(pages: readonly number[]): string | null {
  if (pages.length === 0) return null;
  return pages.length === 1
    ? `Page ${pages[0]} is a picture; search cannot see it. Look at it yourself or make the scan searchable first.`
    : `Pages ${pageRanges(pages)} are pictures; search cannot see them. Look at them yourself or make the scan searchable first.`;
}

export function sparsePagesNote(pages: readonly number[]): string | null {
  if (pages.length === 0) return null;
  const one = pages.length === 1;
  return (
    `${one ? 'Page' : 'Pages'} ${pageRanges(pages)} ${one ? 'has' : 'have'} almost no searchable ` +
    `text. If ${one ? 'it is a scan' : 'they are scans'} under a typed header or stamp, search ` +
    `cannot see the scanned words. Look at ${one ? 'it' : 'them'} yourself or make the scan ` +
    'searchable first.'
  );
}

/** A page whose fonts do not say which letter each glyph is: it shows words search cannot see. */
export function unreadablePagesNote(pages: readonly number[]): string | null {
  if (pages.length === 0) return null;
  const one = pages.length === 1;
  return (
    `${one ? 'Page' : 'Pages'} ${pageRanges(pages)} ${one ? 'has' : 'have'} text ${PRODUCT_NAME} ` +
    `cannot read as letters; search cannot see it. Look at ${one ? 'it' : 'them'} yourself and ` +
    'draw boxes by hand.'
  );
}

/** What the marks list adds after a hit that is hidden text. */
export const HIDDEN_LABEL = 'hidden text';

export function hiddenSuffix(match: TextMatch | undefined): string {
  return match?.hidden === true ? ` (${HIDDEN_LABEL})` : '';
}

function hiddenNote(matches: readonly TextMatch[]): string | null {
  const count = matches.filter((match) => match.hidden === true).length;
  if (count === 0) return null;
  return (
    `${groupDigits(count)} of the ${plural(matches.length, 'instance')} ` +
    `${count === 1 ? 'is' : 'are'} ${HIDDEN_LABEL}: invisible, white, off the page or under a ` +
    `picture. ${count === 1 ? 'It is' : 'They are'} in the file, so ` +
    `${count === 1 ? 'it is' : 'they are'} marked like the others.`
  );
}

function unplacedNote(count: number): string | null {
  if (count === 0) return null;
  return (
    `${groupDigits(count)} ${plural(count, 'instance')} ${count === 1 ? 'is' : 'are'} in text ` +
    'written top to bottom, which cannot be marked automatically. Draw a box over ' +
    `${count === 1 ? 'it' : 'each'} by hand.`
  );
}

function approximateNote(count: number): string | null {
  if (count === 0) return null;
  return (
    `For ${groupDigits(count)} ${plural(count, 'instance')} the exact position of the letters ` +
    'could not be read, so the whole stretch of text around ' +
    `${count === 1 ? 'it' : 'each'} will be marked.`
  );
}

/** How many of the marks the hits would make swallow letters of the words beside them. */
function neighbourNote(survey: SearchSurvey): string | null {
  let marks = 0;
  let letters = 0;
  for (const match of survey.matches) {
    const boxes = mergeQuadsIntoLines(match.quads).map((line) => padRect(line));
    const extra = survey.extraLetters(match, boxes);
    if (extra === 0) continue;
    marks += 1;
    letters += extra;
  }
  if (marks === 0) return null;
  return (
    `${groupDigits(marks)} of the marks will also cover ${groupDigits(letters)} ` +
    `${plural(letters, 'letter')} of the words beside them. Look at the marks before you apply.`
  );
}

/** Unseen glyph boxes by page (`ops:unseenText`): empty when main could not say. */
export type UnseenByPage = ReadonlyMap<number, readonly PdfRect[]>;

function onUnseenText(match: TextMatch, unseen: UnseenByPage): boolean {
  const boxes = unseen.get(match.page) ?? [];
  if (boxes.length === 0 || match.quads.length === 0) return false;
  return match.quads.every((quad) =>
    spanIsUnseen(
      { x: quad.x, y: quad.y, width: quad.width, size: quad.height, characters: match.text.length },
      boxes
    )
  );
}

/**
 * Hits on text the scrub's rule calls unseen (layers switched off, background
 * colour, covered, clipped) get the same "hidden text" label as the ones the
 * page reader recognizes itself, so one rule decides both (R3-H2).
 */
export function labelUnseenHits(matches: readonly TextMatch[], unseen: UnseenByPage): void {
  for (const match of matches) {
    if (match.hidden !== true && onUnseenText(match, unseen)) match.hidden = true;
  }
}

export function findingsOf(survey: SearchSurvey, unseen: UnseenByPage = new Map()): SearchFindings {
  labelUnseenHits(survey.matches, unseen);
  const notes = [
    // First: a page the search never read at all, because it cannot be drawn.
    pagesLeftOutMessage(survey.pagesLeftOut),
    picturePagesNote(survey.picturePages),
    unreadablePagesNote(survey.unreadablePages),
    sparsePagesNote(survey.sparsePages),
    hiddenNote(survey.matches),
    unplacedNote(survey.unplaced),
    approximateNote(survey.approximate),
    neighbourNote(survey),
  ].filter((note): note is string => note !== null);
  return { notes, related: survey.related };
}

export function relatedHeading(count: number): string {
  return (
    `Also found ${groupDigits(count)} ${plural(count, 'place')} that ` +
    `${count === 1 ? 'looks' : 'look'} related but ${count === 1 ? 'was' : 'were'} not marked:`
  );
}

/** The word first, so it is still readable when the panel cuts the line short. */
export function relatedLabel(place: RelatedPlace): string {
  const words = `"${place.match.text}"${hiddenSuffix(place.match)}`;
  // A place offered because the term runs on elsewhere already says so in its own words.
  return place.shown.startsWith(place.match.text)
    ? `Page ${groupDigits(place.page)} – ${place.shown}${hiddenSuffix(place.match)}`
    : `Page ${groupDigits(place.page)} – ${words} in ${place.shown}`;
}
