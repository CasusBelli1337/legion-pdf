/// <reference types="node" />
/**
 * The glyph geometry against files real producers made (Word, Word's print
 * driver, LibreOffice), judged by a reader that shares no code with it: every
 * search mark made here from pdfjs' glyphs must pass core/redact's coverage
 * proof, which finds the same letters through core/edit's own content-stream
 * reader and font widths. Two engines agree, or the test fails.
 *
 * The ink itself is measured by `bash qa/search-marks.sh` (it needs MuPDF).
 *
 * It lives in scripts/ because it joins src/ and core/, which neither TypeScript
 * project may do; no shipping code crosses that line.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RedactionBox } from '@shared/types';
import { proveMarksCoverText } from '@core/redact/coverage';
import { findMatchesOnPage } from '@renderer/components/viewer/text-search';
import { marksFromMatches } from '@renderer/features/redact/mark-geometry';
import { openBytes, pdfjs } from '@renderer/lib/layout/node-pipeline.testkit';
import { readPageTextMap } from '@renderer/lib/glyphs/read-page-text';
import type { GlyphSourcePage } from '@renderer/lib/glyphs/read-page-text';

const FIXTURES = path.join(import.meta.dirname, '../qa/fixtures');

interface Marked {
  boxes: RedactionBox[];
  hits: number;
  approximate: number;
  untied: number;
}

async function markOnPageOne(bytes: Uint8Array, terms: readonly string[]): Promise<Marked> {
  const { OPS } = await pdfjs();
  const document = await openBytes(bytes);
  try {
    const page = (await document.getPage(1)) as GlyphSourcePage;
    const { items } = await page.getTextContent();
    const map = await readPageTextMap(page, OPS, items);
    const marked: Marked = {
      boxes: [],
      hits: 0,
      approximate: 0,
      untied: map.runs.filter((run) => !run.tied).length,
    };
    for (const term of terms) {
      const found = findMatchesOnPage(items, term, 1, marked.hits, map);
      marked.boxes.push(...marksFromMatches(found.matches, `find-${term}`));
      marked.hits += found.matches.length;
      marked.approximate += found.approximate;
    }
    return marked;
  } finally {
    await document.loadingTask.destroy();
  }
}

const CASES: { file: string; terms: string[] }[] = [
  { file: 'word-export/pleading-word.pdf', terms: ['DYNAMICS', 'HALVERSON', 'VANTERPOOL', 'INC.'] },
  { file: 'word-letter.pdf', terms: ['the', 'and', 'of'] },
  { file: 'edit-memo-word.pdf', terms: ['Meridian', 'Ashford', 'deposit', 'ASH000412'] },
  { file: 'edit-memo-print.pdf', terms: ['Meridian', 'Ashford', 'deposit', 'ASH000412'] },
  { file: 'edit-memo-libreoffice.pdf', terms: ['Meridian', 'Ashford', 'deposit', 'ASH000412'] },
];

describe('search marks on real producers', () => {
  it.each(CASES)('$file: every mark covers its letters, by a second reader', async (each) => {
    const bytes = new Uint8Array(await readFile(path.join(FIXTURES, each.file)));
    const marked = await markOnPageOne(bytes, each.terms);
    expect(marked.hits).toBeGreaterThan(each.terms.length - 1);
    expect(marked.untied).toBe(0);
    expect(marked.approximate).toBe(0);

    const proof = await proveMarksCoverText(bytes, {
      boxes: marked.boxes,
      dpi: 300,
      reOcr: false,
      verifyStrings: [],
    });
    expect(proof.unlocated).toBe(0);
    expect(proof.proved).toBe(marked.hits);
  });

  it('the even split this replaced fails the same proof', async () => {
    const bytes = new Uint8Array(
      await readFile(path.join(FIXTURES, 'word-export/pleading-word.pdf'))
    );
    const marked = await markOnPageOne(bytes, ['DYNAMICS']);
    // Slide every mark the 14 points the old estimate was off by on this page.
    const slid = marked.boxes.map((box) => ({ ...box, rect: { ...box.rect, x: box.rect.x - 14 } }));
    await expect(
      proveMarksCoverText(bytes, { boxes: slid, dpi: 300, reOcr: false, verifyStrings: [] })
    ).rejects.toThrow(/does not cover all of that text/);
  });
});
