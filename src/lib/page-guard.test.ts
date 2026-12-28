/**
 * The renderer's page guard on REAL pdf.js page proxies (the legacy build, as
 * every Node test here reads pages). Which pages are too large is the main
 * process's answer (core/streams/page-unpack.test.ts, and the doc store test
 * that carries it into the session); here the session simply names page 2.
 */

import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { openBytes } from './layout/node-pipeline.testkit';
import {
  PageTooLargeError,
  guardPages,
  pagesTooLargeIn,
  rememberPagesTooLarge,
} from './page-guard';

interface TextPage {
  getViewport(options: { scale: number }): { width: number; height: number };
  getTextContent(): Promise<{ items: Array<{ str?: string }> }>;
  getOperatorList(): Promise<unknown>;
  render(parameters: object): unknown;
}

interface Pages {
  getPage(page: number): Promise<TextPage>;
}

/** Two pages of fictional text: "Exhibit A", then "Exhibit B". */
async function twoPages(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const label of ['Exhibit A', 'Exhibit B']) {
    document.addPage([612, 792]).drawText(label, { x: 72, y: 700, font, size: 12 });
  }
  return document.save();
}

async function guarded(bytes: Uint8Array): Promise<Pages> {
  return guardPages(await openBytes(bytes), pagesTooLargeIn(bytes)) as unknown as Pages;
}

async function textOf(page: TextPage): Promise<string> {
  return (await page.getTextContent()).items.map((item) => item.str ?? '').join('');
}

describe('the page guard', () => {
  it('stops pdf.js at the page the session named, and only there', async () => {
    const bytes = await twoPages();
    rememberPagesTooLarge({ bytes, pagesTooLargeToDraw: [2] });

    const document = await guarded(bytes);
    expect(await textOf(await document.getPage(1))).toContain('Exhibit A');

    const second = await document.getPage(2);
    // Its size still comes through, so the page keeps its place in the scroll.
    expect(second.getViewport({ scale: 1 }).width).toBe(612);
    await expect(second.getTextContent()).rejects.toBeInstanceOf(PageTooLargeError);
    await expect(second.getOperatorList()).rejects.toBeInstanceOf(PageTooLargeError);
    expect(() => second.render({})).toThrow(
      'Page 2 was not drawn: a part of it unpacks to more than 256 MB.'
    );
  });

  it('belongs to the exact bytes it came with: a copy, or bytes nobody named, draw as before', async () => {
    const bytes = await twoPages();
    rememberPagesTooLarge({ bytes, pagesTooLargeToDraw: [2] });
    expect(pagesTooLargeIn(bytes)).toEqual(new Set([2]));

    const copy = new Uint8Array(bytes);
    expect(pagesTooLargeIn(copy).size).toBe(0);
    expect(await textOf(await (await guarded(copy)).getPage(2))).toContain('Exhibit B');

    rememberPagesTooLarge({ bytes: copy, pagesTooLargeToDraw: [] });
    expect(pagesTooLargeIn(copy).size).toBe(0);
  });

  it('hands back the very same document when nothing is named', () => {
    const document = { getPage: async () => ({}) };
    const original = document.getPage;
    expect(guardPages(document, new Set())).toBe(document);
    expect(document.getPage).toBe(original);
  });
});
