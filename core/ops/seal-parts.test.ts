import { PDFDocument } from 'pdf-lib';
import { expect, it } from 'vitest';
import { extractPages } from './extract';
import { addRawPage } from './scrub-resources.testkit';
import { splitByRanges } from './split';

// A second revision marker in an uncompressed stream trips the write guard
// without changing the number of pages the saved document reports.
async function markedSecondPage() {
  const doc = await PDFDocument.create();
  doc.addPage();
  addRawPage(doc, '% startxref\n');
  return doc.save();
}

it('checks the bytes of even a later split part before returning any parts', async () => {
  await expect(splitByRanges(await markedSecondPage(), ['1', '2'])).rejects.toThrow(
    /part 2.*more than one saved version/i
  );
});

it('checks the bytes left in the source when moving pages out', async () => {
  await expect(
    extractPages(await markedSecondPage(), { pages: [1], removeFromSource: true })
  ).rejects.toThrow(/remaining document.*more than one saved version/i);
});
