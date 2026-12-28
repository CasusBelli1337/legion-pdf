/**
 * Strings as real writers spell them – short octal escapes and odd-length hex –
 * through the two edits that prove themselves by counting shown characters:
 * Cover and retype's removal, and Edit text's rewrite.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { PdfRect } from '@shared/types';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { makeRawTextPdf } from './edit-testkit';
import { inspectTextAt } from './inspect-text';
import { removeTextInRect } from './remove-text-in-rect';
import { replaceText } from './replace-text';

const LIBERATION_SANS = fileURLToPath(
  new URL('../../src/public/pdfjs/standard_fonts/LiberationSans-Regular.ttf', import.meta.url)
);

const LINE: PdfRect = { x: 40, y: 190, width: 300, height: 30 };

async function textOf(bytes: Uint8Array): Promise<string> {
  return (await extractTextItems(bytes, 1)).map((item) => item.str).join('');
}

async function removeLine(bytes: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const detail = await removeTextInRect(document, { page: 1, rect: LINE });
  expect(detail.glyphsRemoved).toBeGreaterThan(0);
  return document.save();
}

/**
 * A page set in an embedded Type0 face (two bytes a code, as Word writes) whose
 * one string is spelled `<hex>` with an odd number of digits: a reader pads the
 * last digit with 0, which leaves a stray half code after the real ones.
 */
async function twoByteOddHexPage(text: string): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  document.registerFontkit(fontkit);
  const font = await document.embedFont(await readFile(LIBERATION_SANS), { subset: false });
  const page = document.addPage([400, 400]);
  const fonts = PDFDict.withContext(document.context);
  fonts.set(PDFName.of('F1'), font.ref);
  page.node.set(PDFName.Resources, document.context.obj({ Font: fonts }));
  const hex = font.encodeText(text).toString().slice(1, -1);
  const content = `BT /F1 12 Tf 50 200 Td <${hex}0> Tj ET\nBT /F1 12 Tf 50 100 Td <${font.encodeText('KEEP').toString().slice(1, -1)}> Tj ET`;
  page.node.set(PDFName.Contents, document.context.register(document.context.stream(content)));
  return document.save();
}

describe('removing covered text written with short octal escapes', () => {
  it('removes a line whose strings use one- and two-digit octal codes', async () => {
    const bytes = await makeRawTextPdf(
      'BT /F1 12 Tf 50 200 Td (ASHFORD\\0) Tj ( \\53\\61) Tj ET\nBT /F1 12 Tf 50 100 Td (KEEP) Tj ET'
    );
    const edited = await removeLine(bytes);
    const after = await textOf(edited);
    expect(after).not.toContain('ASHFORD');
    expect(after).toContain('KEEP');
  });
});

describe('removing covered text written as an odd-length hex string', () => {
  it('removes a one-byte line whose last digit stands alone', async () => {
    // <4153484652443> is "ASHFRD" then 0x30, "0": the lone 3 is read as 30.
    const bytes = await makeRawTextPdf(
      'BT /F1 12 Tf 50 200 Td <4153484652443> Tj ET\nBT /F1 12 Tf 50 100 Td (KEEP) Tj ET'
    );
    expect(await textOf(bytes)).toContain('ASHFRD0');
    const after = await textOf(await removeLine(bytes));
    expect(after).not.toContain('ASHFRD');
    expect(after).toContain('KEEP');
  });

  it('removes a two-byte line that ends in a stray half code', async () => {
    const bytes = await twoByteOddHexPage('ASHFORD');
    const after = await textOf(await removeLine(bytes));
    expect(after).not.toContain('ASHFORD');
    expect(after).toContain('KEEP');
  });
});

describe('editing text written in those shapes', () => {
  it('rewrites a paragraph whose string is an odd-length hex string', async () => {
    const bytes = await makeRawTextPdf('BT /F1 12 Tf 50 200 Td <41534846524433> Tj ET');
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    const block = await inspectTextAt(document, { page: 1, at: { x: 60, y: 203 } });
    expect(block?.text).toBe('ASHFRD3');
    if (block === null) return;
    const result = await replaceText(bytes, { page: 1, block, text: 'DONE' });
    expect(await textOf(result.bytes)).toContain('DONE');
    expect(await textOf(result.bytes)).not.toContain('ASHFRD');
  });

  it('rewrites a two-byte paragraph that ends in a stray half code', async () => {
    const bytes = await twoByteOddHexPage('ASHFORD');
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    const block = await inspectTextAt(document, { page: 1, at: { x: 60, y: 203 } });
    expect(block?.text).toBe('ASHFORD');
    if (block === null) return;
    const result = await replaceText(bytes, { page: 1, block, text: 'DONE' });
    expect(await textOf(result.bytes)).toContain('DONE');
    expect(await textOf(result.bytes)).not.toContain('ASHFORD');
  });
});
