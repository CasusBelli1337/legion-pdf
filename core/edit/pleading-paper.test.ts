/**
 * Edit text on pleading paper, against the fictional filings Word wrote
 * (`qa/fixtures/word-export`). Regression: the line numbers down the margin were
 * read as part of whatever text sat on their baseline ("8 Attorneys for
 * Plaintiff", "22 defendant Halverson…"), so they were outlined and editable,
 * and the spaces Word leaves in an empty caption cell stretched the title's
 * outline back across the caption over its neighbours.
 */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { PdfRect, TextEditBlock } from '@shared/types';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { NoEditableTextError, findBlock, readPageText, type PageText } from './inspect-text';
import { listBlocks } from './list-blocks';
import { replaceText } from './replace-text';

const FIXTURES = resolve(import.meta.dirname, '../../qa/fixtures/word-export');

async function load(name: string): Promise<{ bytes: Uint8Array; document: PDFDocument }> {
  const bytes = new Uint8Array(await readFile(resolve(FIXTURES, name)));
  return { bytes, document: await PDFDocument.load(bytes, { updateMetadata: false }) };
}

interface Page {
  text: PageText;
  outlines: PdfRect[];
  blocks: TextEditBlock[];
}

async function pagesOf(name: string): Promise<Page[]> {
  const { document } = await load(name);
  const pages: Page[] = [];
  for (let number = 1; number <= document.getPageCount(); number += 1) {
    const text = await readPageText(document, number);
    const outlines = listBlocks(text).blocks;
    pages.push({
      text,
      outlines: outlines.map((outline) => outline.rect),
      blocks: outlines.flatMap((outline) => findBlock(text, outline.anchor)?.block ?? []),
    });
  }
  return pages;
}

/** Where the margin's numbers end: every number glyph is a digit left of the text column. */
function numbersEnd(text: PageText, before: number): number {
  const digits = text.glyphs.filter((glyph) => glyph.origin.x < before);
  return Math.max(...digits.map((glyph) => glyph.box.x + glyph.box.width));
}

function overlap(a: PdfRect, b: PdfRect): { x: number; y: number } {
  return {
    x: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    y: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  };
}

describe.each([
  ['pleading-word.pdf', 95],
  ['deposition-word.pdf', 85],
])('%s', (name, textColumn) => {
  it('never outlines a line number, nor lets an outline reach into the margin', async () => {
    for (const page of await pagesOf(name)) {
      const margin = numbersEnd(page.text, textColumn);
      for (const rect of page.outlines) expect(rect.x).toBeGreaterThan(margin);
    }
  });

  it('keeps neighbouring outlines apart but for the sliver a font is taller than its line', async () => {
    for (const page of await pagesOf(name)) {
      page.outlines.forEach((a, i) =>
        page.outlines.slice(i + 1).forEach((b) => {
          const shared = overlap(a, b);
          if (shared.x <= 0 || shared.y <= 0) return;
          // Stacked single-spaced paragraphs only: the screen layer parts these.
          expect(shared.y).toBeLessThan(3);
          expect(shared.x).toBeGreaterThan(shared.y);
        })
      );
    }
  });
});

describe('the caption of a pleading', () => {
  it('reads the title as one paragraph and the case number as another', async () => {
    const [first] = await pagesOf('pleading-word.pdf');
    const texts = first?.blocks.map((block) => block.text) ?? [];
    expect(texts).toContain('Case No. 26CV-LP0412');
    expect(texts).toContain(
      "PLAINTIFF'S MEMORANDUM OF POINTS AND AUTHORITIES IN SUPPORT OF MOTION TO COMPEL " +
        'FURTHER RESPONSES TO SPECIAL INTERROGATORIES, SET ONE'
    );
    expect(texts).toContain('Attorneys for Plaintiff');
    expect(texts).toContain('vs.');
  });

  it('refuses a click on a line number in plain words', async () => {
    const [first] = await pagesOf('pleading-word.pdf');
    if (first === undefined) throw new Error('The fixture has no first page.');
    const eight = first.text.glyphs.find(
      (glyph) => glyph.origin.x < 95 && glyph.box.y > 540 && glyph.box.y < 552
    );
    if (eight === undefined) throw new Error('No line number 8 on the fixture.');
    const at = { x: eight.box.x + eight.box.width / 2, y: eight.box.y + eight.box.height / 2 };
    expect(() => findBlock(first.text, at)).toThrow(NoEditableTextError);
    expect(() => findBlock(first.text, at)).toThrow(/line numbers/);
  });

  it('edits the text beside a line number and leaves the number where it was', async () => {
    const { bytes } = await load('pleading-word.pdf');
    const [first] = await pagesOf('pleading-word.pdf');
    const block = first?.blocks.find((candidate) => candidate.text === 'Attorneys for Plaintiff');
    if (block === undefined) throw new Error('No "Attorneys for Plaintiff" paragraph.');
    const before = await extractTextItems(bytes, 1);
    const result = await replaceText(bytes, { page: 1, block, text: 'Attorneys for Petitioner' });
    const after = await extractTextItems(result.bytes, 1);
    expect(after.map((item) => item.str).join(' ')).toContain('Attorneys for Petitioner');
    const eight = (items: typeof before) => items.find((item) => item.str.trim() === '8');
    expect(eight(after)?.x).toBeCloseTo(eight(before)?.x ?? Number.NaN, 3);
    expect(eight(after)?.y).toBeCloseTo(eight(before)?.y ?? Number.NaN, 3);
  });
});
