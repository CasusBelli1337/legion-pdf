/**
 * Edit text against the same fictional memo as three real producers wrote it
 * (`qa/make-edit-memo.mjs`): Word's own "Save as PDF" (tagged, one id per
 * paragraph), "Microsoft Print to PDF" (untagged, sizes in the matrix), and
 * LibreOffice (tagged, one id per LINE). Constructed fixtures agreed with the
 * engine by construction; these do not.
 */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { TextEditBlock } from '@shared/types';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { findBlock, readPageText } from './inspect-text';
import { listBlocks } from './list-blocks';
import { replaceText } from './replace-text';

const FIXTURES = resolve(import.meta.dirname, '../../qa/fixtures');
const PRODUCERS = ['word', 'print', 'libreoffice'] as const;

interface Opened {
  bytes: Uint8Array;
  blocks: TextEditBlock[];
}

async function open(producer: (typeof PRODUCERS)[number]): Promise<Opened> {
  const bytes = new Uint8Array(await readFile(resolve(FIXTURES, `edit-memo-${producer}.pdf`)));
  const pageText = await readPageText(await PDFDocument.load(bytes, { updateMetadata: false }), 1);
  const blocks = listBlocks(pageText).blocks.flatMap(
    (outline) => findBlock(pageText, outline.anchor)?.block ?? []
  );
  return { bytes, blocks };
}

function blockStarting(opened: Opened, start: string): TextEditBlock {
  const block = opened.blocks.find((candidate) => candidate.text.startsWith(start));
  if (block === undefined) throw new Error(`No paragraph starts with "${start}".`);
  return block;
}

async function textOf(bytes: Uint8Array): Promise<string> {
  return (await extractTextItems(bytes, 1))
    .map((item) => item.str)
    .join(' ')
    .replace(/\s+/g, ' ');
}

describe.each(PRODUCERS)('the memo as %s wrote it', (producer) => {
  it('opens every paragraph at the size it is drawn at', async () => {
    const opened = await open(producer);
    // "No matter what the initial size": a printer driver writes `/F1 100 Tf` under a 0.12 scale.
    expect(blockStarting(opened, 'CONFIDENTIAL').font.sizePt).toBeCloseTo(24, 0);
    expect(blockStarting(opened, 'You asked').font.sizePt).toBeCloseTo(12, 0);
    expect(blockStarting(opened, 'March 3, 2026').font.sizePt).toBeCloseTo(11, 0);
    expect(blockStarting(opened, 'This memorandum').font.sizePt).toBeCloseTo(9, 0);
  });

  it('reads paragraphs as paragraphs and table cells as cells', async () => {
    const opened = await open(producer);
    const body = blockStarting(opened, 'You asked');
    expect(body.lines).toHaveLength(4);
    expect(body.text).toContain('under the supply agreement. In short, yes');
    expect(body.text).not.toContain('\n');
    // A cell does not run into the cell beside it, nor a list item into the next.
    expect(blockStarting(opened, 'Ashford wires').text).toMatch(/to Meridian$/);
    expect(blockStarting(opened, 'Draft the complaint').text).toMatch(/received\.$/);
  });

  it('changes one word and leaves the rest of the page exactly where it was', async () => {
    const opened = await open(producer);
    const body = blockStarting(opened, 'You asked');
    const before = await extractTextItems(opened.bytes, 1);
    const result = await replaceText(opened.bytes, {
      page: 1,
      block: body,
      text: body.text.replace('March 3, 2026', 'March 5, 2026'),
    });
    expect(result.detail.fontMode).toBe('document-font');
    expect(result.detail.linesAfter).toBe(4);
    // Only the line that changed was taken out and set again.
    expect(result.detail.glyphsRemoved).toBeLessThan(body.text.length / 2);
    const text = await textOf(result.bytes);
    expect(text).toContain('March 5, 2026');
    expect(text).not.toContain('wired on March 3, 2026');
    const after = await extractTextItems(result.bytes, 1);
    for (const probe of ['Key dates', 'ASH000530', 'Sacramento']) {
      const was = before.find((item) => item.str.includes(probe));
      const is = after.find((item) => item.str.includes(probe));
      expect(is?.x).toBeCloseTo(was?.x ?? Number.NaN, 3);
      expect(is?.y).toBeCloseTo(was?.y ?? Number.NaN, 3);
    }
  });

  it('keeps a table cell inside its column when it grows', async () => {
    const opened = await open(producer);
    const cell = blockStarting(opened, 'Ashford sends');
    const result = await replaceText(opened.bytes, {
      page: 1,
      block: cell,
      text: cell.text.replace('written notice', 'its notice'),
    });
    expect(await textOf(result.bytes)).toContain('Ashford sends its notice of termination');
    // Too long for its cell, with the next row right below: refused, not printed over it.
    const middle = blockStarting(opened, 'Delivery date');
    await expect(
      replaceText(opened.bytes, {
        page: 1,
        block: middle,
        text: `${middle.text} by certified mail and by overnight courier to both addresses`,
      })
    ).rejects.toThrow(/there is no room/);
  });
});

/**
 * Regression, found on Windows: "Microsoft Print to PDF" names every face
 * "CIDFont+F1", flags every one serif, and writes a stem width of 943 for every
 * one. Read from the descriptor, the whole memo was bold serif and the editor
 * showed body text bold and running past its outline. The embedded program
 * still records what it is.
 */
describe('fonts a printer driver has stripped of their names', () => {
  it('reads weight, slant and family from the embedded font itself', async () => {
    const opened = await open('print');
    const fontOf = (start: string) => blockStarting(opened, start).font;
    expect(fontOf('You asked')).toMatchObject({
      bold: false,
      italic: false,
      designFamily: 'serif',
    });
    expect(fontOf('CONFIDENTIAL')).toMatchObject({ bold: true, designFamily: 'serif' });
    expect(fontOf('Summary')).toMatchObject({ bold: true, designFamily: 'sans-serif' });
    expect(fontOf('This memorandum')).toMatchObject({ bold: false, italic: true });
  });
});

describe('what a re-set line keeps', () => {
  it('leaves the footnote mark small and raised when its paragraph is edited', async () => {
    const opened = await open('word');
    const body = blockStarting(opened, 'Meridian will argue');
    const result = await replaceText(opened.bytes, {
      page: 1,
      block: body,
      text: body.text.replace('ten days the clause', 'ten days that clause'),
    });
    const again = await open('word').then(() =>
      PDFDocument.load(result.bytes, { updateMetadata: false })
    );
    const pageText = await readPageText(again, 1);
    const mark = pageText.glyphs.filter(
      (glyph) => glyph.size < 8 && glyph.origin.y > 480 && glyph.origin.y < 520
    );
    expect(mark).toHaveLength(1);
    expect(await textOf(result.bytes)).toContain('ten days that clause requires.');
  });

  it('keeps the tab between a label and its text', async () => {
    const opened = await open('word');
    const re = blockStarting(opened, 'RE:');
    expect(re.text).toMatch(/^RE: Ashford Holdings LLC v\. Meridian/);
    const before = (await extractTextItems(opened.bytes, 1)).find((item) =>
      item.str.startsWith('Ashford Holdings LLC v.')
    );
    const result = await replaceText(opened.bytes, {
      page: 1,
      block: re,
      text: re.text.replace('supply agreement', 'supply contract'),
    });
    const after = (await extractTextItems(result.bytes, 1)).find((item) =>
      item.str.includes('Ashford Holdings LLC v.')
    );
    expect(await textOf(result.bytes)).toContain('breach of the supply contract');
    // The first line did not change, so the text after the tab never moved.
    expect(after?.y).toBeCloseTo(before?.y ?? Number.NaN, 3);
  });

  it('re-centres a centred title instead of letting it grow to the right', async () => {
    const opened = await open('word');
    const title = blockStarting(opened, 'CONFIDENTIAL');
    expect(title.alignment).toBe('center');
    const result = await replaceText(opened.bytes, { page: 1, block: title, text: 'MEMORANDUM' });
    const item = (await extractTextItems(result.bytes, 1)).find((entry) =>
      entry.str.includes('MEMORANDUM')
    );
    const middle = (item?.x ?? 0) + (item?.width ?? 0) / 2;
    expect(middle).toBeCloseTo(title.rect.x + title.rect.width / 2, -1);
  });
});
