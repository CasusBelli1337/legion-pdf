import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import type { PDFPage } from 'pdf-lib';
import { carriedLines } from '@shared/carried';
import { layeredPdf } from '../ops/scrub-layers-fixtures.testkit';
import { surveyCarried } from './carried';

/** A plain one-page letter with nothing behind it. Fictional parties throughout. */
async function letter(build?: (document: PDFDocument, page: PDFPage) => Promise<void> | void) {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([612, 792]);
  page.drawText('Daniel R. Ashford v. Marlowe Freight Co.', { x: 72, y: 700, size: 12, font });
  await build?.(document, page);
  return document.save({ useObjectStreams: false });
}

function addNote(document: PDFDocument, page: PDFPage, text: string): void {
  const note = document.context.register(
    document.context.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [400, 690, 420, 710],
      Contents: PDFHexString.fromText(text),
      T: PDFString.of('Dana Whitfield'),
    })
  );
  page.node.set(PDFName.of('Annots'), document.context.obj([note]));
}

function addBookmark(document: PDFDocument, page: PDFPage): void {
  const { context } = document;
  const outlines = context.nextRef();
  const item = context.register(
    context.obj({ Title: PDFString.of('Fees'), Parent: outlines, Dest: [page.ref, 'Fit'] })
  );
  context.assign(outlines, context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }));
  document.catalog.set(PDFName.of('Outlines'), outlines);
}

describe('surveyCarried', () => {
  it('finds nothing in a clean document', async () => {
    expect(await surveyCarried(await letter())).toEqual([]);
  });

  it('lists comments, an attachment, the properties, form answers and bookmarks in order', async () => {
    const bytes = await letter(async (document, page) => {
      document.setAuthor('Dana Whitfield');
      document.setTitle('Engagement letter – internal draft 7');
      addNote(document, page, 'ask Daniel about the retainer cap');
      await document.attach(new Uint8Array([1, 2, 3]), 'billing-notes.txt');
      const form = document.getForm();
      const name = form.createTextField('client.name');
      name.setText('Daniel R. Ashford');
      name.addToPage(page, { x: 72, y: 560, width: 200, height: 20 });
      form
        .createTextField('client.phone')
        .addToPage(page, { x: 72, y: 520, width: 200, height: 20 });
      const agrees = form.createCheckBox('client.agrees');
      agrees.addToPage(page, { x: 72, y: 480, width: 14, height: 14 });
      agrees.check();
      addBookmark(document, page);
    });
    const items = await surveyCarried(bytes);
    expect(items.map((item) => [item.kind, item.count])).toEqual([
      ['comments', 1],
      ['attachments', 1],
      ['properties', 1],
      ['form-values', 2],
      ['bookmarks', 1],
    ]);
    expect(carriedLines(items)).toEqual([
      '1 comment or markup',
      '1 attached file',
      'Document properties: author “Dana Whitfield”, title “Engagement letter – internal draft 7”',
      '2 form fields with answers filled in',
      '1 bookmark',
    ]);
  });

  it('counts a layer the file opens with switched off', async () => {
    const bytes = await layeredPdf({
      layers: [{ name: 'Internal notes', off: true }],
      content: '/OC /L0 BDC BT /F1 12 Tf 20 200 Td (settlement floor) Tj ET EMC',
    });
    const items = await surveyCarried(bytes);
    expect(items).toContainEqual({ kind: 'hidden-layers', count: 1, pages: [1] });
  });

  it('names the pages that hold text nobody can see', async () => {
    const bytes = await letter((document, page) => {
      const stream = document.context.register(
        document.context.stream('BT /F1 12 Tf 3 Tr 72 500 Td (privileged note) Tj ET')
      );
      const helvetica = document.context.register(
        document.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' })
      );
      page.node.Resources()?.set(PDFName.of('Font'), document.context.obj({ F1: helvetica }));
      page.node.set(PDFName.Contents, document.context.obj([stream]));
    });
    const hidden = (await surveyCarried(bytes)).find((item) => item.kind === 'hidden-text');
    expect(hidden?.pages).toEqual([1]);
    expect(carriedLines(hidden === undefined ? [] : [hidden])).toEqual([
      'Text nobody can see on page 1',
    ]);
  });

  it('keeps a property value to one short line', async () => {
    const bytes = await letter((document) => {
      document.setAuthor(`Dana\nWhitfield ${'x'.repeat(300)}`);
    });
    const [line] = carriedLines(await surveyCarried(bytes));
    expect(line).not.toContain('\n');
    expect(line?.length).toBeLessThan(130);
  });

  it('says it could not check bytes that are not a PDF, rather than calling them clean', async () => {
    const items = await surveyCarried(new TextEncoder().encode('not a pdf at all'));
    expect(items).toEqual([{ kind: 'unchecked', count: 1, pages: [] }]);
  });

  it('changes nothing in the bytes it reads', async () => {
    const bytes = await letter((document, page) => addNote(document, page, 'kept'));
    const before = bytes.slice();
    await surveyCarried(bytes);
    expect(bytes).toEqual(before);
  });
});
