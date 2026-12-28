/// <reference types="node" />
/**
 * The editing probe: what happens when an attorney types a sentence into the
 * middle of a paragraph. A sentence is put into the first long body paragraph
 * a quarter of the way into the document, the file is rendered again, and the two
 * renderings are compared: did the page count hold, did the page's line
 * numbers stay put, does the text after the sentence still sit on the lines
 * the page had, and was a page left nearly empty in the middle of the
 * document. A second probe deletes a sentence from the same paragraph.
 */

import JSZip from 'jszip';
import type { BboxPage, BboxWord } from './bbox';

export const PROBE_SENTENCE =
  ' Zyxprobe the undersigned adds this sentence to see whether the page holds together when an attorney types into the middle of a paragraph.';

export interface EditProbe {
  /** Null when no paragraph long enough to edit was found. */
  page: number | null;
  pagesBefore: number;
  pagesAfter: number;
  /** Line numbers on the edited page that moved or went missing. */
  numbersMoved: number;
  /** Share of the edited page's words that still sit on a line the page had before. */
  onGridShare: number;
  /**
   * Pages left nearly empty in the middle of the document that the first
   * rendering did not have: under a third of a typical page's words, and not
   * the last page.
   */
  strandedPages: number;
  /** Whether the page after the edited one opens with different words: the edit ran on through the page turn. */
  ranOn: boolean;
  /** Whether every later page still opens with the words it opened with. */
  laterPagesHold: boolean;
}

const MIN_CHARS = 260;

function textOf(paragraph: string): string {
  return (paragraph.match(/<w:t[^>]*>[^<]*<\/w:t>/g) ?? [])
    .map((piece) => piece.replace(/<[^>]*>/g, ''))
    .join('');
}

/** What the delete probe takes out where the text piece holds no whole sentence, characters. */
const CUT_CHARS = 90;

/** The paragraph to edit: the first long one a quarter of the way into the document, outside tables. */
function targetOf(xml: string): { start: number; end: number } | null {
  const body = xml.replace(/<w:tbl>.*?<\/w:tbl>/gs, (table) => ' '.repeat(table.length));
  const candidates: { start: number; end: number }[] = [];
  for (const match of body.matchAll(/<w:p\b[^>]*>.*?<\/w:p>/gs)) {
    if (textOf(match[0]).length >= MIN_CHARS && !/<w:fldChar/.test(match[0]))
      candidates.push({ start: match.index, end: match.index + match[0].length });
  }
  // A quarter of the way in: past the caption, on a page with pages after it.
  const from = 0.25 * body.length;
  return candidates.find((entry) => entry.start > from) ?? candidates[0] ?? null;
}

/** The sentence put after a sentence end near the middle of the paragraph's longest text piece. */
function withSentence(paragraph: string): string | null {
  const pieces = [...paragraph.matchAll(/(<w:t[^>]*>)([^<]*)(<\/w:t>)/g)];
  const piece = pieces.sort((a, b) => (b[2] ?? '').length - (a[2] ?? '').length)[0];
  if (piece === undefined || (piece[2] ?? '').length < 40) return null;
  const text = piece[2] ?? '';
  const middle = text.indexOf(' ', Math.floor(text.length / 2));
  if (middle < 0) return null;
  const edited = `${text.slice(0, middle)}${PROBE_SENTENCE}${text.slice(middle)}`;
  const open = (piece[1] ?? '').includes('xml:space') ? piece[1] : '<w:t xml:space="preserve">';
  const at = piece.index;
  return `${paragraph.slice(0, at)}${open}${edited}${piece[3]}${paragraph.slice(at + piece[0].length)}`;
}

interface Span {
  from: number;
  to: number;
}

/** A whole sentence from the text's middle third on: after one full stop, through the next. */
function sentenceIn(text: string): Span | null {
  const from = text.indexOf('. ', Math.floor(text.length / 3));
  const to = from < 0 ? -1 : text.indexOf('. ', from + 60);
  return from < 0 || to < 0 ? null : { from: from + 1, to: to + 1 };
}

/** Where the piece holds no whole sentence: a sentence's worth of its words, between two spaces. */
function wordsIn(text: string): Span | null {
  const from = text.indexOf(' ', Math.floor(text.length / 3));
  const to = from < 0 ? -1 : text.indexOf(' ', from + CUT_CHARS);
  return from < 0 || to < 0 ? null : { from, to };
}

/** A sentence of the paragraph's longest text piece, from its middle, taken out. */
function withoutSentence(paragraph: string): string | null {
  const pieces = [...paragraph.matchAll(/(<w:t[^>]*>)([^<]*)(<\/w:t>)/g)];
  const piece = pieces.sort((a, b) => (b[2] ?? '').length - (a[2] ?? '').length)[0];
  const text = piece?.[2] ?? '';
  const span = sentenceIn(text) ?? wordsIn(text);
  if (piece === undefined || span === null) return null;
  const cut = `${text.slice(0, span.from)}${text.slice(span.to)}`;
  const at = piece.index;
  return `${paragraph.slice(0, at)}${piece[1]}${cut}${piece[3]}${paragraph.slice(at + piece[0].length)}`;
}

async function edited(
  bytes: Uint8Array,
  change: (paragraph: string) => string | null
): Promise<Uint8Array | null> {
  const zip = await JSZip.loadAsync(bytes);
  const entry = zip.file('word/document.xml');
  if (entry === null) return null;
  const xml = await entry.async('string');
  const target = targetOf(xml);
  if (target === null) return null;
  const changed = change(xml.slice(target.start, target.end));
  if (changed === null) return null;
  zip.file('word/document.xml', `${xml.slice(0, target.start)}${changed}${xml.slice(target.end)}`);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** The .docx with a sentence deleted from the paragraph the probe sentence goes into, or null. */
export function withoutProbeSentence(bytes: Uint8Array): Promise<Uint8Array | null> {
  return edited(bytes, withoutSentence);
}

/** The .docx with the probe sentence typed in, or null when nothing in it could be edited. */
export function withProbeSentence(bytes: Uint8Array): Promise<Uint8Array | null> {
  return edited(bytes, withSentence);
}

function isNumber(word: BboxWord, page: BboxPage): boolean {
  return /^\d{1,2}$/.test(word.text) && word.xMax < page.width * 0.18;
}

/** The page's first words of body text, top down: the foot of the page and the numbers aside. */
function opening(page: BboxPage | undefined): string {
  if (page === undefined) return '';
  return page.words
    .filter((word) => !isNumber(word, page) && word.yMax < 0.9 * page.height)
    .sort((a, b) => Math.round(a.yMax) - Math.round(b.yMax) || a.xMin - b.xMin)
    .slice(0, 6)
    .map((word) => word.text)
    .join(' ');
}

function numbersMoved(before: BboxPage, after: BboxPage): number {
  const now = after.words.filter((word) => isNumber(word, after));
  return before.words
    .filter((word) => isNumber(word, before))
    .filter(
      (word) =>
        !now.some((other) => other.text === word.text && Math.abs(other.yMax - word.yMax) < 0.3)
    ).length;
}

function onGridShare(before: BboxPage, after: BboxPage): number {
  const lines = before.words.map((word) => word.yMax);
  const words = after.words.filter((word) => !isNumber(word, after));
  if (words.length === 0) return 0;
  const held = words.filter((word) => lines.some((line) => Math.abs(line - word.yMax) < 1));
  return held.length / words.length;
}

/** Later pages hold when each opening of the first rendering still opens a page after it. */
function laterPagesHold(
  before: readonly BboxPage[],
  after: readonly BboxPage[],
  from: number
): boolean {
  const openings = new Set(after.map(opening));
  return before.slice(from).every((page) => page.words.length < 8 || openings.has(opening(page)));
}

function bodyWords(page: BboxPage): number {
  return page.words.filter((word) => !isNumber(word, page)).length;
}

/** Pages in the middle of the document holding under a third of a typical page's words. */
function shortPages(pages: readonly BboxPage[]): number {
  const counts = pages.map(bodyWords).sort((a, b) => a - b);
  const typical = counts[Math.floor(counts.length / 2)] ?? 0;
  return pages.slice(0, -1).filter((page) => bodyWords(page) < typical / 3).length;
}

/** The probe's reading of two renderings; `marker` is a word only the edited page holds, when there is one. */
export function probeOf(
  before: readonly BboxPage[],
  after: readonly BboxPage[],
  page?: number
): EditProbe {
  const found = after.findIndex((entry) => entry.words.some((word) => word.text === 'Zyxprobe'));
  const index = page === undefined ? found : page - 1;
  const was = before[index];
  const now = after[index];
  return {
    page: index < 0 ? null : index + 1,
    pagesBefore: before.length,
    pagesAfter: after.length,
    numbersMoved: was === undefined || now === undefined ? 0 : numbersMoved(was, now),
    onGridShare: was === undefined || now === undefined ? 0 : onGridShare(was, now),
    strandedPages: Math.max(0, shortPages(after) - shortPages(before)),
    ranOn: index >= 0 && opening(before[index + 1]) !== opening(after[index + 1]),
    laterPagesHold: index < 0 ? false : laterPagesHold(before, after, index + 1),
  };
}
