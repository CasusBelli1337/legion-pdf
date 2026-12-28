/// <reference types="node" />
/**
 * The battery's rubric as numbers, one record per document: pages in and out,
 * words kept, words on their own page and line, line numbers on their lines,
 * and how the .docx is built (real paragraphs or a paragraph per line, the
 * numbers in the header or in the body, footnotes, tables, faces).
 */

import JSZip from 'jszip';
import type { BboxPage } from './bbox';
import { numbersOffLines } from './compare';
import type { Fidelity } from './compare';

export interface DocxShape {
  textParagraphs: number;
  numbersIn: 'header' | 'word-numbering' | 'none';
  footnotes: number;
  tables: number;
  hardPageBreaks: number;
  sections: number;
  fonts: string[];
}

export interface BatteryMetrics {
  pagesIn: number;
  pagesOut: number;
  sourceWords: number;
  exportedWords: number;
  /** Words of the source found nowhere in the export (whole document, a multiset). */
  lostWords: number;
  /** Letters and digits of the source's text pages, and how many of them the export holds nowhere. */
  sourceChars: number;
  lostChars: number;
  /** Letters and digits the export holds beyond the source's. */
  extraChars: number;
  /**
   * Letters on a different page than in the source: each page's letters
   * against the same page of the export, summed. Letters, because some
   * producers cut words into pieces ("certifi" + "ed") and a word count then
   * reads every such word as moved.
   */
  lettersOffPage: number;
  /** Words on a different page than in the source (per-page multiset misses). */
  wordsOffPage: number;
  pagesWithWordsOff: number;
  /** Matched words more than a third of a line (4 pt) from their source baseline. */
  wordsOffLine: number;
  worstMedianDy: number;
  worstP95Dy: number;
  medianAbsDx: number;
  lineNumbers: number;
  numbersOffLines: number;
  numbersMissing: number;
  sourceLines: number;
  paragraphsPerLine: number;
}

const OFF_LINE_PT = 4;

function key(text: string): string {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, '');
}

function countsOf(pages: readonly BboxPage[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const page of pages)
    for (const word of page.words)
      counts.set(key(word.text), (counts.get(key(word.text)) ?? 0) + 1);
  return counts;
}

/** Source words the export holds nowhere, counted as a multiset over the whole document. */
export function lostWordsOf(source: readonly BboxPage[], exported: readonly BboxPage[]): string[] {
  const held = countsOf(exported);
  const lost: string[] = [];
  for (const [word, count] of countsOf(source)) {
    const short = count - (held.get(word) ?? 0);
    for (let index = 0; index < short; index += 1) lost.push(word);
  }
  return lost;
}

function lettersOf(pages: readonly BboxPage[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const page of pages)
    for (const word of page.words)
      for (const letter of word.text.normalize('NFKD').toLowerCase())
        if (/[a-z0-9]/.test(letter)) counts.set(letter, (counts.get(letter) ?? 0) + 1);
  return counts;
}

/**
 * Letters and digits lost and gained over the whole document. Counting letters
 * instead of words makes the figure blind to how each PDF happens to cut its
 * text into items ("Plain" + "tiff" against "Plaintiff").
 */
export function letterBalance(
  source: readonly BboxPage[],
  exported: readonly BboxPage[]
): { total: number; lost: number; extra: number } {
  const [from, to] = [lettersOf(source), lettersOf(exported)];
  let [total, lost, extra] = [0, 0, 0];
  for (const [letter, count] of from) {
    total += count;
    lost += Math.max(0, count - (to.get(letter) ?? 0));
  }
  for (const [letter, count] of to) extra += Math.max(0, count - (from.get(letter) ?? 0));
  return { total, lost, extra };
}

function sourceLinesOf(pages: readonly BboxPage[]): number {
  let lines = 0;
  for (const page of pages) {
    const baselines = new Set(
      page.words
        .filter((word) => !(/^\d{1,2}$/.test(word.text) && word.xMax < page.width * 0.18))
        .map((word) => Math.round(word.yMax / 2))
    );
    lines += baselines.size;
  }
  return lines;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

async function partsOf(
  bytes: Uint8Array
): Promise<{ xml: string; headers: string; notes: string }> {
  const zip = await JSZip.loadAsync(bytes);
  const read = async (name: string): Promise<string> =>
    (await zip.file(name)?.async('string')) ?? '';
  const headers = await Promise.all(zip.file(/word\/header\d*\.xml/).map((f) => f.async('string')));
  return {
    xml: await read('word/document.xml'),
    headers: headers.join(''),
    notes: await read('word/footnotes.xml'),
  };
}

function facesOf(xml: string): string[] {
  const fonts = new Map<string, number>();
  for (const match of xml.matchAll(/w:rFonts w:ascii="([^"]+)"/g))
    fonts.set(match[1] ?? '', (fonts.get(match[1] ?? '') ?? 0) + 1);
  return [...fonts]
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name)
    .slice(0, 4);
}

function numbersIn(xml: string, headers: string): DocxShape['numbersIn'] {
  if (/>2[78]<\/w:t>/.test(headers)) return 'header';
  return /<w:lnNumType/.test(xml) ? 'word-numbering' : 'none';
}

const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

export async function docxShapeOf(bytes: Uint8Array): Promise<DocxShape> {
  const { xml, headers, notes } = await partsOf(bytes);
  const paragraphs = xml.match(/<w:p\b[^>]*>.*?<\/w:p>/gs) ?? [];
  return {
    textParagraphs: paragraphs.filter((paragraph) => /<w:t[ >]/.test(paragraph)).length,
    numbersIn: numbersIn(xml, headers),
    footnotes: count(notes, /<w:footnote w:id="\d+">/g),
    tables: count(xml, /<w:tbl>/g),
    hardPageBreaks: count(xml, /<w:pageBreakBefore\/>|<w:br w:type="page"\/>/g),
    sections: count(xml, /<w:sectPr/g),
    fonts: facesOf(xml),
  };
}

export function metricsOf(
  fidelity: Fidelity,
  source: readonly BboxPage[],
  exported: readonly BboxPage[],
  shape: DocxShape,
  picturePages: readonly number[] = []
): BatteryMetrics {
  // A page kept as a picture has no words in the export by design; it is graded as a picture.
  const pages = fidelity.pages.filter((page) => !picturePages.includes(page.page));
  const textPages = source.filter((page) => !picturePages.includes(page.page));
  const letters = letterBalance(textPages, exported);
  const sum = (pick: (page: (typeof pages)[number]) => number): number =>
    pages.reduce((total, page) => total + pick(page), 0);
  const matched = pages.flatMap((page) => page.matched);
  const numbers = pages.flatMap((page) => page.lineNumbers);
  const sourceLines = sourceLinesOf(textPages);
  return {
    pagesIn: fidelity.sourcePages,
    pagesOut: fidelity.exportedPages,
    sourceWords: sum((page) => page.sourceWords),
    exportedWords: exported.reduce((total, page) => total + page.words.length, 0),
    lostWords: lostWordsOf(textPages, exported).length,
    sourceChars: letters.total,
    lostChars: letters.lost,
    extraChars: letters.extra,
    lettersOffPage: textPages.reduce(
      (total, page) =>
        total +
        letterBalance([page], exported[page.page - 1] ? [exported[page.page - 1]!] : []).lost,
      0
    ),
    wordsOffPage: sum((page) => page.missing.length),
    pagesWithWordsOff: pages.filter((page) => page.missing.length > 3).length,
    wordsOffLine: matched.filter((word) => Math.abs(word.dy) > OFF_LINE_PT).length,
    worstMedianDy: Math.max(0, ...pages.map((page) => page.medianDy)),
    worstP95Dy: Math.max(0, ...pages.map((page) => page.p95Dy)),
    medianAbsDx: median(matched.map((word) => Math.abs(word.dx))),
    lineNumbers: numbers.length,
    numbersOffLines: sum(numbersOffLines),
    numbersMissing: numbers.filter((entry) => entry.dy === null).length,
    sourceLines,
    paragraphsPerLine: sourceLines === 0 ? 0 : shape.textParagraphs / sourceLines,
  };
}
