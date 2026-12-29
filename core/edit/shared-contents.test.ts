/**
 * Pages that share their drawing instructions: an edit on one page used to change
 * the others too, and a whiteout that removes the covered text deleted it on pages
 * nobody had touched (also in 0.10.1).
 */

import { readFile } from 'node:fs/promises';
import { PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { linesByPage, SHARED_LINE, sharingPdf, type Sharing } from '../shared-contents.testkit';
import { applyWhiteout } from '../stamps/whiteout';
import { makeTrueTypePdf } from './edit-testkit';
import { inspectTextAt } from './inspect-text';
import { replaceText } from './replace-text';

const SHARED: Sharing[] = ['list', 'stream'];
const COVER = { rect: { x: 10, y: 110, width: 250, height: 30 }, removeCoveredText: true };

describe('Edit Text on a page that shares its instructions', () => {
  it.each(SHARED)('changes only that page (one %s)', async (how) => {
    const bytes = await sharingPdf(how);
    const block = await inspectTextAt(await PDFDocument.load(bytes), {
      page: 2,
      at: { x: 40, y: 123 },
    });
    if (block === null) throw new Error('The fixture line was not found.');
    const edited = await replaceText(bytes, { page: 2, block, text: 'Violet Dune did not sign' });
    expect(await linesByPage(edited.bytes)).toEqual([
      SHARED_LINE,
      'Violet Dune did not sign',
      SHARED_LINE,
    ]);
  });
});

/** The words need a face the page does not have, which wraps the shared list before the edit is written. */
it('Edit Text in a built-in face changes only that page', async () => {
  const face = new URL(
    '../../src/public/pdfjs/standard_fonts/LiberationSans-Regular.ttf',
    import.meta.url
  );
  const line = 'Hello World, this is the first line';
  const lines = [{ text: line, x: 60, y: 300 }];
  const source = await PDFDocument.load(await makeTrueTypePdf({ lines }, await readFile(face)));
  const first = source.getPage(0).node;
  const shared = source.context.register(source.context.obj([first.get(PDFName.Contents)!]));
  first.set(PDFName.Contents, shared);
  const second = source.addPage([612, 792]).node;
  second.set(PDFName.Contents, shared);
  second.set(PDFName.Resources, first.get(PDFName.Resources)!);
  const block = await inspectTextAt(source, { page: 1, at: { x: 80, y: 302 } });
  if (block === null) throw new Error('The fixture line was not found.');
  const edited = await replaceText(await source.save(), { page: 1, block, text: 'Hello Zed' });
  expect(edited.detail.fontMode).toBe('built-in-font');
  expect(await linesByPage(edited.bytes, 2)).toEqual(['Hello Zed', line]);
});

describe('Whiteout with the covered text removed', () => {
  it.each(SHARED)('takes it from the covered page only (one %s)', async (how) => {
    const covered = await applyWhiteout(await sharingPdf(how), { ...COVER, page: 1 });
    expect(covered.detail.glyphsRemoved).toBeGreaterThan(0);
    expect(await linesByPage(covered.bytes)).toEqual(['', SHARED_LINE, SHARED_LINE]);
    const both = await applyWhiteout(covered.bytes, { ...COVER, page: 3 });
    expect(await linesByPage(both.bytes)).toEqual(['', SHARED_LINE, '']);
  });

  it('is refused, and changes no page, when the words are in a graphic pages share', async () => {
    const bytes = await sharingPdf('graphic');
    await expect(applyWhiteout(bytes, { ...COVER, page: 1 })).rejects.toThrow(/reusable graphic/);
    expect(await linesByPage(bytes)).toEqual([SHARED_LINE, SHARED_LINE, SHARED_LINE]);
  });
});
