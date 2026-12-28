/// <reference types="node" />
/**
 * Pages that run on into each other, proved in real Word on the fictional
 * pleadings (`npm run test:word`): the exported file holds no page break, a
 * sentence typed into a paragraph moves the text after it down through the
 * page turns without adding a page or leaving one nearly empty, and a
 * sentence deleted closes the text up the same way — the line numbers staying
 * where they are both times. This is what a pleading typed in Word does, and
 * what the export did not do while every page opened with a page break.
 */

import { existsSync } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { documentXmlOf } from '@core/export';
import { editProbes } from './battery-probes';
import { tesseractReachable } from './ocr';
import { exportLikeTheApp } from './page-pictures';
import { renderCached } from './render-cache';
import { popplerReachable, wordReachable } from './word-render';

const ROOT = path.join(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'qa/fixtures/word-export');
const OUTPUT = path.join(ROOT, 'qa/output/word-export/flow');
const TYPED = ['pleading-word', 'pleading-distilled'];

const ready =
  wordReachable() &&
  popplerReachable() &&
  tesseractReachable() &&
  TYPED.every((name) => existsSync(path.join(FIXTURES, `${name}.pdf`)));

type Probes = Awaited<ReturnType<typeof editProbes>>;

function expectReflow({ edit, cut }: Probes): void {
  if (edit === null || cut === null) throw new Error('No paragraph long enough to edit was found.');
  // Typed in: the same pages, none left nearly empty, the numbers where they were,
  // and the page after the edit opening with different words – the text ran on.
  expect(edit.pagesAfter).toBe(edit.pagesBefore);
  expect(edit.strandedPages).toBe(0);
  expect(edit.numbersMoved).toBe(0);
  expect(edit.ranOn).toBe(true);
  // Deleted: no page gained, the numbers where they were.
  expect(cut.pagesAfter).toBeLessThanOrEqual(cut.pagesBefore);
  expect(cut.numbersMoved).toBe(0);
}

describe.skipIf(!ready)('pages that run on, edited in real Word', () => {
  for (const name of TYPED) {
    it(`${name}: no page break, and an edit reflows through the page turns`, async () => {
      await mkdir(OUTPUT, { recursive: true });
      const out = path.join(OUTPUT, name);
      const { build } = await exportLikeTheApp(path.join(FIXTURES, `${name}.pdf`), name);
      await writeFile(`${out}.docx`, build.bytes);
      const xml = await documentXmlOf(build.bytes);
      expect(xml.match(/<w:pageBreakBefore\/>/g) ?? []).toHaveLength(0);
      expect(build.receipt.kept.join(' ')).toContain('Text flows from page to page');

      const cache = path.join(OUTPUT, 'cache');
      await copyFile(await renderCached(`${out}.docx`, cache), `${out}.word.pdf`);
      expectReflow(await editProbes(build.bytes, out, cache));
    });
  }
});
