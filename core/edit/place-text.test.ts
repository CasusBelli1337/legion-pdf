import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { TextEditBlock } from '@shared/types';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { makeRawTextPdf } from './edit-testkit';
import { inspectTextAt, readPageText } from './inspect-text';
import { replaceText } from './replace-text';

async function open(bytes: Uint8Array, x: number, y: number): Promise<TextEditBlock> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const block = await inspectTextAt(document, { page: 1, at: { x, y } });
  if (block === null) throw new Error('The fixture paragraph was not found.');
  return block;
}

/** The page's text items in the order the content stream draws them. */
async function drawn(bytes: Uint8Array): Promise<{ str: string; x: number; y: number }[]> {
  return (await extractTextItems(bytes, 1)).filter((item) => item.str.trim() !== '');
}

/** The page's content as text, every stream joined. */
async function contentOf(bytes: Uint8Array): Promise<string> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  return new TextDecoder('latin1').decode((await readPageText(document, 1)).joined.bytes);
}

/** Three lines of one paragraph in one text object, then an unrelated line. */
const PARAGRAPH = [
  'BT',
  '/F1 12 Tf',
  '60 300 Td',
  '(The parties agree that the closing date is) Tj',
  '0 -14 Td',
  '(March 3, 2026 unless extended in writing) Tj',
  '0 -14 Td',
  '(by both of them.) Tj',
  '0 -42 Td',
  '(UNRELATED PARAGRAPH BELOW) Tj',
  'ET',
].join('\n');

describe('where the new words go in the content stream', () => {
  it('writes a changed line where the old one stood, so the page still reads in order', async () => {
    const bytes = await makeRawTextPdf(PARAGRAPH);
    const block = await open(bytes, 100, 290);
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: block.text.replace('March 3, 2026', 'April 9, 2026'),
    });
    expect(result.detail.inReadingOrder).toBe(true);
    const order = (await drawn(result.bytes)).map((item) => item.str);
    const at = (start: string): number => order.findIndex((text) => text.startsWith(start));
    expect(at('The parties')).toBeLessThan(at('April 9, 2026'));
    expect(at('April 9, 2026')).toBeLessThan(at('by both'));
    expect(at('by both')).toBeLessThan(at('UNRELATED'));
  });

  it('leaves every later line of the text object exactly where it was', async () => {
    const bytes = await makeRawTextPdf(PARAGRAPH);
    const before = await drawn(bytes);
    const block = await open(bytes, 100, 290);
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: block.text.replace('unless extended in writing', 'unless moved'),
    });
    const after = await drawn(result.bytes);
    for (const start of ['The parties', 'UNRELATED']) {
      const was = before.find((item) => item.str.startsWith(start));
      const is = after.find((item) => item.str.startsWith(start));
      expect(is?.x).toBeCloseTo(was?.x ?? Number.NaN, 3);
      expect(is?.y).toBeCloseTo(was?.y ?? Number.NaN, 3);
    }
  });

  it('starts on a line of its own when the writer packed its operators tight', async () => {
    // LibreOffice writes "/F2 12 Tf[<…>]TJ": text spliced in front of the "[" once read "Tf0 Tc".
    const packed = 'BT 60 300 Td /F1 12 Tf[(Packed tight by its writer)]TJ ET';
    const bytes = await makeRawTextPdf(packed);
    const block = await open(bytes, 100, 303);
    const result = await replaceText(bytes, { page: 1, block, text: 'Packed tight, edited' });
    expect(result.detail.inReadingOrder).toBe(true);
    expect(await contentOf(result.bytes)).not.toMatch(/Tf0/);
    expect((await drawn(result.bytes)).map((item) => item.str).join(' ')).toContain(
      'Packed tight, edited'
    );
  });

  it("hands back the spacing, the line step and the pen it borrowed (PDFMaker's ' lines)", async () => {
    const spaced = [
      'BT /F1 12 Tf 14 TL 0.2 Tc 1.5 Tw 60 300 Td',
      '(A line set with its own spacing here and) Tj',
      "(a second line.) '",
      "(A third that must not move at all.) '",
      'ET',
    ].join('\n');
    const bytes = await makeRawTextPdf(spaced);
    const before = await drawn(bytes);
    const block = await open(bytes, 100, 289);
    expect(block.lines).toHaveLength(2);
    const result = await replaceText(bytes, {
      page: 1,
      block,
      text: block.text.replace('a second line', 'a 2nd line'),
    });
    expect(result.detail.inReadingOrder).toBe(true);
    const third = (items: typeof before) => items.find((item) => item.str.startsWith('A third'));
    expect(third(await drawn(result.bytes))?.y).toBeCloseTo(third(before)?.y ?? Number.NaN, 3);
    expect(third(await drawn(result.bytes))?.x).toBeCloseTo(third(before)?.x ?? Number.NaN, 3);
  });

  it('puts the pen back mid-line for text that follows on the same line', async () => {
    const gap = ' '.repeat(24);
    const line = `BT /F1 12 Tf 30 300 Td (LABEL) Tj (${gap}) Tj (edit these words) Tj (${gap}) Tj (FAR RIGHT) Tj ET`;
    const bytes = await makeRawTextPdf(line, 600);
    const before = await drawn(bytes);
    const block = await open(bytes, 160, 303);
    expect(block.text).toBe('edit these words');
    const result = await replaceText(bytes, { page: 1, block, text: 'edited words' });
    const far = (items: typeof before) => items.find((item) => item.str.includes('FAR RIGHT'));
    expect(far(await drawn(result.bytes))?.x).toBeCloseTo(far(before)?.x ?? Number.NaN, 3);
  });

  it('draws at the end of the page instead when a clipping path would cut the new line off', async () => {
    // The clip is one line tall; the longer text needs a second line, which lies outside it.
    const clipped = [
      'q 50 292 220 18 re W n',
      'BT /F1 12 Tf 60 300 Td (A short clipped line of text) Tj ET',
      'Q',
    ].join('\n');
    const bytes = await makeRawTextPdf(clipped);
    const block = await open(bytes, 100, 303);
    const text = `${block.text} that now runs on to a second line`;
    const result = await replaceText(bytes, { page: 1, block, text });
    expect(result.detail.inReadingOrder).toBe(false);
    expect(result.detail.linesAfter).toBeGreaterThan(1);
    const content = await contentOf(result.bytes);
    // Appended after the page's own content, outside its clip.
    expect(content.lastIndexOf('TJ')).toBeGreaterThan(content.lastIndexOf('W n'));
    expect(content.trimEnd().endsWith('Q')).toBe(true);
  });
});
