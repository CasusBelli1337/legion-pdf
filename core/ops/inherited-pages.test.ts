import { PDFDocument, PDFName } from 'pdf-lib';
import { expect, it } from 'vitest';
import { insertSlipSheet } from '../stamps/slip-sheet';
import { insertBlankPages, insertPagesFrom } from './insert';
import { reorderPages } from './reorder';
import { forensicHits } from './scrub-forensics.testkit';
import { addRawPage, grayPicture } from './scrub-resources.testkit';

const marker = 'GRPPICTUREQ31';

async function groupedPages() {
  const doc = await PDFDocument.create();
  const { context, catalog } = doc;
  addRawPage(doc, '/Photo Do');
  const first = doc.getPage(0);
  const second = doc.addPage([240, 240]);
  const group = context.register(
    context.obj({
      Type: 'Pages',
      Parent: catalog.get(PDFName.of('Pages')),
      Kids: [first.ref],
      Count: 1,
      MediaBox: [0, 0, 400, 500],
      CropBox: [20, 30, 360, 480],
      Rotate: 90,
      Resources: { XObject: { Photo: grayPicture(context, marker) } },
    })
  );
  first.node.delete(PDFName.MediaBox);
  first.node.set(PDFName.Parent, group);
  catalog.Pages().set(PDFName.of('Kids'), context.obj([group, second.ref]));
  return doc.save();
}

async function checkGroup(bytes: Uint8Array, index: number) {
  const page = (await PDFDocument.load(bytes)).getPage(index);
  expect(page.getRotation().angle).toBe(90);
  expect(page.getMediaBox()).toEqual({ x: 0, y: 0, width: 400, height: 500 });
  expect(page.getCropBox()).toEqual({ x: 20, y: 30, width: 340, height: 450 });
  expect(forensicHits(bytes, marker)).toBeGreaterThan(0);
}

it('reorder keeps the middle group’s settings and picture on the moved page', async () => {
  const source = await groupedPages();
  await checkGroup(source, 0);
  await checkGroup((await reorderPages(source, { order: [2, 1] })).bytes, 1);
});

it('inserted, blank and slip pages respect the original page groups', async () => {
  const source = await groupedPages();
  const inserted = await insertPagesFrom(source, {
    atPage: 1,
    sourceBytes: source,
    sourcePages: [1],
  });
  await checkGroup(inserted.bytes, 0);
  await checkGroup(inserted.bytes, 1);
  for (const result of [
    await insertBlankPages(source, { atPage: 1, count: 1 }),
    await insertSlipSheet(source, { atPage: 1, label: 'A' }),
  ]) {
    await checkGroup(result.bytes, 1);
    const added = (await PDFDocument.load(result.bytes)).getPage(0);
    expect(added.getRotation().angle).toBe(0);
    expect(added.getCropBox()).toEqual({ x: 0, y: 0, width: 450, height: 340 });
  }
});
