/// <reference types="node" />
/**
 * A debugging aid, not a test: `WORD_PARAS=<pdf> [WORD_PARAS_PAGES=9,10] npm run
 * test:word -- dump-paragraphs` prints what the exporter decided for each page
 * — every paragraph's alignment, indents, pitch, space above and first words —
 * so a page that came out wrong in Word can be read against its decisions.
 */

import path from 'node:path';
import { describe, it } from 'vitest';
import { groupSections, pageParagraphs, sectionGeometry, settlePage } from '@core/export';
import { withVerticalMargins } from '@core/export/page-setup';
import { lineText } from '@core/export/lines';
import type { Paragraph } from '@core/export/model';
import type { PageLayout } from '@shared/types';
import { pleadingPagesOf } from '@core/export/pleading-pages';
import { recognizedPagesOf } from '@core/export/recognized-pages';
import { layoutsOf } from '@renderer/lib/layout/node-pipeline.testkit';
import { readPdf, recognizeScannedPages } from './ocr';

const target = process.env.WORD_PARAS;
const only = process.env.WORD_PARAS_PAGES?.split(',').map(Number);

function describeParagraph(paragraph: Paragraph): string {
  if (paragraph.kind === 'image')
    return `  image ${paragraph.widthPt.toFixed(0)}x${paragraph.heightPt.toFixed(0)}`;
  if (paragraph.kind === 'table')
    return `  table ${paragraph.cells.length}x${paragraph.cells[0]?.length ?? 0} cols ${paragraph.columnEdges.map((edge) => edge.toFixed(0)).join(',')} before ${paragraph.spaceBeforePt.toFixed(1)}`;
  const first = paragraph.lines[0];
  const edges = paragraph.lines.map((line) => `${line.x.toFixed(0)}-${line.right.toFixed(0)}`);
  return (
    `  ${paragraph.alignment.padEnd(7)} L${paragraph.indentLeftPt.toFixed(1)} R${paragraph.indentRightPt.toFixed(1)} F${paragraph.firstLinePt.toFixed(1)} ` +
    `pitch ${paragraph.leadingPt.toFixed(2)}${paragraph.autoSpacing === undefined ? '' : ' AUTO'}${paragraph.markerTab === true ? ' MARKER' : ''} before ${paragraph.spaceBeforePt.toFixed(1)} lines ${paragraph.lines.length} tabs ${paragraph.tabStops.length} ` +
    `block ${first?.blockId ?? '-'} [${edges.slice(0, 4).join(' ')}] ${first === undefined ? '(blank)' : lineText(first).slice(0, 50)}`
  );
}

function dumpSection(group: PageLayout[]): void {
  const pages = pleadingPagesOf(group);
  const provisional = sectionGeometry(pages);
  const builds = pages.map((layout) => pageParagraphs(layout, provisional));
  const geometry = withVerticalMargins(
    provisional,
    builds.filter((built) => built.columns.flat().length > 0).map((built) => built.box)
  );
  const { frame, margins, pleading } = geometry;
  const numbers =
    pleading === null
      ? 'no'
      : `${pleading.grid ? 'grid' : 'follows'} pitch ${pleading.pitchPt.toFixed(2)}`;
  process.stdout.write(
    `section of ${pages.length} pages from ${pages[0]?.page}: frame ${frame.left.toFixed(1)}–${frame.right.toFixed(1)} text to ${frame.textRight.toFixed(1)}; ` +
      `margins t${margins.top.toFixed(1)} b${margins.bottom.toFixed(1)}; pleading ${numbers}\n`
  );
  const top = geometry.size.height - geometry.margins.top;
  pages.forEach((layout, index) => {
    const built = builds[index];
    if (built === undefined || only?.includes(layout.page) === false) return;
    process.stdout.write(`page ${layout.page}: ${built.notes.length} notes\n`);
    for (const paragraph of settlePage(built, top))
      process.stdout.write(`${describeParagraph(paragraph)}\n`);
  });
}

describe.skipIf(target === undefined)('paragraph dump', () => {
  it('prints the paragraphs', async () => {
    const pdfPath = path.resolve(target ?? '');
    const source = await recognizeScannedPages(await readPdf(pdfPath), pdfPath);
    const layouts = recognizedPagesOf(await layoutsOf(source.bytes));
    for (const group of groupSections(layouts)) dumpSection(group);
  });
});
