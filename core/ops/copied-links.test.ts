import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { expect, it } from 'vitest';
import { rebuildWithImagePages } from '../redact/image-pages';
import { fakePageRaster } from '../redact/raster.testkit';
import { deletePages } from './delete-pages';
import { insertPagesFrom } from './insert';
import { mergeDocuments } from './merge';
import { threePages } from './scrub-annots-rebuild.testkit';
import { forensicHits } from './scrub-forensics.testkit';
import { annotate } from './scrub-plant.testkit';
import { splitByRanges } from './split';

const key = PDFName.of;
const marker = 'SECONDPICTUREMARKER';
const tagText = 'TAGTREEPRIVATEWORDS';

function namedLinks() {
  return threePages((doc, [first, second]) => {
    const { context, catalog } = doc;
    second.drawText(marker);
    catalog.set(
      key('Names'),
      context.obj({
        Dests: {
          Kids: [{ Names: [PDFString.of('sec1'), { D: [second.ref, 'XYZ', 13, 201, null] }] }],
        },
      })
    );
    catalog.set(key('Dests'), context.obj({ legacy: [1, 'FitH', 179] }));
    annotate(doc, first, { Subtype: 'Link', Dest: PDFString.of('sec1') });
    annotate(doc, first, { Subtype: 'Link', A: { S: 'GoTo', D: key('legacy') } });
    annotate(doc, first, {
      Subtype: 'Link',
      A: { S: 'GoToR', D: key('legacy'), F: PDFString.of('Other.pdf') },
    });
  });
}

async function checkTargets(bytes: Uint8Array, index: number) {
  const doc = await PDFDocument.load(bytes);
  const links = doc.getPage(index).node.Annots();
  const target = doc.getPage(index + 1).ref;
  const direct = links?.lookup(0, PDFDict).lookup(key('Dest'), PDFArray);
  expect(direct?.toString()).toBe(`[ ${target} /XYZ 13 201 null ]`);
  const action = links?.lookup(1, PDFDict).lookup(key('A'), PDFDict);
  expect(action?.lookup(key('D'), PDFArray).toString()).toBe(`[ ${target} /FitH 179 ]`);
  expect(links?.lookup(2, PDFDict).lookup(key('A'), PDFDict).get(key('D'))).toBe(key('legacy'));
}

it('Insert binds a name in the inserted file even when the host uses the same name', async () => {
  const sourceBytes = await namedLinks();
  const result = await insertPagesFrom(sourceBytes, { sourceBytes, atPage: 4 });
  await checkTargets(result.bytes, 3);
});

it('Combine keeps both positions relative to the file that defined them', async () => {
  const bytes = await namedLinks();
  const combined = await mergeDocuments(
    [
      { name: 'A.pdf', bytes },
      { name: 'B.pdf', bytes },
    ],
    { preserveBookmarks: false }
  );
  await checkTargets(combined.bytes, 0);
  await checkTargets(combined.bytes, 3);
});

it('Split cuts links to an omitted page and keeps them in a later part that includes it', async () => {
  const source = await namedLinks();
  expect(forensicHits(source, marker)).toBeGreaterThan(0);
  const { detail } = await splitByRanges(source, ['1', '1-2']);
  const [short, long] = detail.parts;
  if (!short || !long) throw new Error('Missing part');
  expect(forensicHits(short, marker)).toBe(0);
  const links = (await PDFDocument.load(short)).getPage(0).node.Annots();
  expect(links?.size()).toBe(1);
  expect(links?.lookup(0, PDFDict).lookup(key('A'), PDFDict).get(key('S'))).toBe(key('GoToR'));
  await checkTargets(long, 0);
});

async function burnSecond(bytes: Uint8Array) {
  const raster = fakePageRaster({ crop: { x: 0, y: 0, width: 300, height: 300 }, dpi: 36 });
  return rebuildWithImagePages(bytes, [{ page: 2, ...raster }], {
    needles: [],
    marksByPage: new Map(),
    keepQuotingComments: false,
  });
}

it('redaction points named links at the burned page without copying its text', async () => {
  const result = await burnSecond(await namedLinks());
  expect(forensicHits(result.bytes, marker)).toBe(0);
  await checkTargets(result.bytes, 0);
});

function taggedLink() {
  return threePages((doc, [first, second, third]) => {
    const { context } = doc;
    const root = context.register(
      context.obj({
        Type: 'StructTreeRoot',
        K: [{ Pg: second.ref, ActualText: PDFString.of(tagText) }],
      })
    );
    doc.catalog.set(key('StructTreeRoot'), root);
    const element = context.register(
      context.obj({ Type: 'StructElem', P: root, Pg: third.ref, S: 'P' })
    );
    const action = context.register(
      context.obj({ S: 'GoTo', D: [third.ref, 'Fit'], SD: [element, 'Fit'] })
    );
    annotate(doc, first, { Subtype: 'Link', A: action });
  });
}

it.each(['Delete', 'Redact'])(
  '%s cuts the tag tree but keeps the ordinary GoTo destination',
  async (op) => {
    const source = await taggedLink();
    expect(forensicHits(source, tagText)).toBeGreaterThan(0);
    const { bytes } =
      op === 'Delete' ? await deletePages(source, { pages: [2] }) : await burnSecond(source);
    expect(forensicHits(bytes, tagText)).toBe(0);
    const doc = await PDFDocument.load(bytes);
    const action = doc.getPage(0).node.Annots()?.lookup(0, PDFDict).lookup(key('A'), PDFDict);
    expect(action?.has(key('SD'))).toBe(false);
    expect(action?.lookup(key('D'), PDFArray).get(0)).toBe(doc.getPages().at(-1)?.ref);
  }
);
