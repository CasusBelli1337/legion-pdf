/// <reference types="node" />
/**
 * A pleading the app's own tools stamped: a diagonal CONFIDENTIAL watermark, a
 * Bates number, and "Page N of 28" in the left margin. Proved in real Word
 * (`npm run test:word`): the export is handed over (it was refused, for the
 * page field's placeholder left in the margin text), the watermark is out of
 * the text and named in the receipt, and every page prints its own number.
 */

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { wordsOf } from './bbox';
import { tesseractReachable } from './ocr';
import { exportLikeTheApp } from './page-pictures';
import { renderCached } from './render-cache';
import { popplerReachable, wordReachable } from './word-render';

const ROOT = path.join(import.meta.dirname, '../..');
const SOURCE = path.join(ROOT, 'qa/fixtures/word-export/pleading-stamped.pdf');
const OUTPUT = path.join(ROOT, 'qa/output/word-export/stamped');

const ready = wordReachable() && popplerReachable() && tesseractReachable() && existsSync(SOURCE);

describe.skipIf(!ready)('a stamped, watermarked pleading in real Word', () => {
  it('opens, leaves the watermark out with a note, and numbers every page', async () => {
    await mkdir(OUTPUT, { recursive: true });
    const { build } = await exportLikeTheApp(SOURCE, 'pleading-stamped');
    const docx = path.join(OUTPUT, 'pleading-stamped.docx');
    await writeFile(docx, build.bytes);
    expect(build.receipt.dropped.join(' ')).toContain(
      'The watermark across the pages ("CONFIDENTIAL") was left out of the text.'
    );
    const pages = await wordsOf(await renderCached(docx, path.join(OUTPUT, 'cache')));
    expect(pages).toHaveLength(28);
    pages.forEach((page, index) => {
      const text = page.words.map((word) => word.text).join(' ');
      expect(text, `page ${index + 1}`).toContain(`Page ${index + 1} of 28`);
      // No piece of the watermark among the page's words (it is drawn in pieces: C O N FI D EN TI A L).
      expect(page.words.filter((word) => /^(FI|EN|TI)$/.test(word.text))).toEqual([]);
    });
  });
});
