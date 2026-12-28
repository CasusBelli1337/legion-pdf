/// <reference types="node" />
/**
 * Where Find and search-and-redact put a word, for every word asked about:
 * the app's own matcher and glyph geometry over pdfjs, run under Node.
 * Driven by qa/search-marks.py, which compares the answers with the ink.
 *
 *   node out/qa/search-marks.mjs <file.pdf> <queries.json> <out.json>
 *
 * queries.json: [{ "page": 1, "query": "DYNAMICS" }, ...]
 * out.json: per query, the padded marks from the glyph geometry ("marks") and,
 * for the before/after table, from the old even-split estimate ("oldMarks").
 */

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { PdfRect } from '@shared/types';
import { findMatchesOnPage } from '../src/components/viewer/text-search';
import { mergeQuadsIntoLines, padRect } from '../src/features/redact/mark-geometry';
import { isTextRun } from '../src/lib/glyphs/page-text-map';
import type { PageTextMap, TextRun } from '../src/lib/glyphs/page-text-map';
import { readPageTextMap } from '../src/lib/glyphs/read-page-text';
import type { GlyphSourcePage } from '../src/lib/glyphs/read-page-text';

interface Query {
  page: number;
  query: string;
}

interface PdfJs {
  OPS: Readonly<Record<string, number>>;
  getDocument(parameters: object): {
    promise: Promise<{ getPage(page: number): Promise<GlyphSourcePage> }>;
  };
}

const ROOT = path.join(import.meta.dirname, '../..');

function evenSplit(run: TextRun, from: number, to: number): PdfRect {
  const [a = 0, b = 0, , , e = 0, f = 0] = run.transform;
  const length = Math.hypot(a, b) || 1;
  const each = run.width / run.str.length;
  return {
    x: e + (a / length) * each * from,
    y: f + (b / length) * each * from,
    width: Math.max(each * (to - from), 0.01),
    height: Math.max(run.height, 1),
  };
}

/** The estimate this replaced: a run's width shared evenly among its characters. */
function oldQuads(runs: readonly TextRun[], query: string): PdfRect[][] {
  const needle = query.trim().toLowerCase();
  const spans = runs.map((run, index) => ({
    run,
    start: runs.slice(0, index).reduce((total, each) => total + each.str.length, 0),
  }));
  const text = runs
    .map((run) => run.str)
    .join('')
    .toLowerCase();
  const hits: PdfRect[][] = [];
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
    const quads: PdfRect[] = [];
    for (const { run, start } of spans) {
      const from = Math.max(at, start) - start;
      const to = Math.min(at + needle.length, start + run.str.length) - start;
      if (to > from && run.str.length > 0) quads.push(evenSplit(run, from, to));
    }
    if (quads.length > 0) hits.push(quads);
  }
  return hits;
}

const marksOf = (quads: readonly PdfRect[]): PdfRect[] =>
  mergeQuadsIntoLines(quads).map((line) => padRect(line));

async function main(): Promise<void> {
  const [file, queriesPath, outPath] = process.argv.slice(2);
  if (file === undefined || queriesPath === undefined || outPath === undefined) {
    throw new Error('usage: search-marks <file.pdf> <queries.json> <out.json>');
  }
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJs;
  const document = await pdfjs.getDocument({
    data: new Uint8Array(readFileSync(file)),
    useSystemFonts: false,
    standardFontDataUrl: path.join(ROOT, 'node_modules/pdfjs-dist/standard_fonts/'),
    cMapUrl: path.join(ROOT, 'node_modules/pdfjs-dist/cmaps/'),
    cMapPacked: true,
    verbosity: 0,
  }).promise;
  const queries = JSON.parse(readFileSync(queriesPath, 'utf8')) as Query[];
  const pages = new Map<number, { items: readonly unknown[]; map: PageTextMap }>();
  const out: unknown[] = [];
  for (const { page, query } of queries) {
    let read = pages.get(page);
    if (read === undefined) {
      const pdfPage = await document.getPage(page);
      const { items } = await pdfPage.getTextContent();
      read = { items, map: await readPageTextMap(pdfPage, pdfjs.OPS, items) };
      pages.set(page, read);
    }
    const found = findMatchesOnPage(read.items, query, page, 0, read.map);
    out.push({
      page,
      query,
      approximate: found.approximate,
      unplaced: found.unplaced,
      untiedRuns: read.map.runs.filter((run) => !run.tied).length,
      marks: found.matches.map((match) => marksOf(match.quads)),
      oldMarks: oldQuads(read.items.filter(isTextRun), query).map(marksOf),
    });
  }
  writeFileSync(outPath, JSON.stringify(out));
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  }
);
