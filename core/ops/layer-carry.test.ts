/** A layer that is off, locked, nested, or off on paper only stays that way in every file made from its page. */

import type { PDFArray } from 'pdf-lib';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { deletePages } from './delete-pages';
import { extractPages } from './extract';
import { insertPagesFrom } from './insert';
import { mergeDocuments } from './merge';
import { forensicHits } from './scrub-forensics.testkit';
import { layeredPdf, type LayeredSpec } from './scrub-layers-fixtures.testkit';
import { dictAt, refsIn } from './scrub-layers-dict';
import { inkOnLines } from './layer-carry.testkit';
import { splitByRanges } from './split';

const ROWS = [250, 210, 170, 130, 90];
const line = (words: string, row: number): string =>
  `BT /F1 12 Tf 20 ${ROWS[row]} Td (${words}) Tj ET`;
const inLayer = (layer: number, body: string): string => `/OC /L${layer} BDC ${body} EMC`;

/** Row 1 is off, row 2 locked, row 3 inside a layer that is off, row 4 off on paper only. */
const FIRST: LayeredSpec = {
  layers: [
    { name: 'Quill draft', off: true },
    { name: 'Quill survey' },
    { name: 'Quill outer', off: true },
    { name: 'Quill inner' },
    { name: 'Quill proof', usage: { print: 'OFF', view: 'ON' } },
    { name: 'ONLYONPAGETWO', off: true },
  ],
  autoStates: true,
  content: [
    line('Always shown', 0),
    inLayer(0, line('Switched off', 1)),
    inLayer(1, line('Locked and shown', 2)),
    inLayer(2, inLayer(3, line('Nested in one that is off', 3))),
    inLayer(4, line('Not on paper', 4)),
  ].join('\n'),
  build({ document, groups, page }) {
    const config = dictAt(dictAt(document.catalog, 'OCProperties'), 'D');
    const locked = groups[1];
    const inner = groups[3];
    if (!config || !locked || !inner) throw new Error('No layers in the fixture.');
    config.set(PDFName.of('Locked'), document.context.obj([locked]));
    const heading = PDFString.of('Quill set');
    const order = document.context.obj([groups[0], groups[1], groups[2]]) as PDFArray;
    order.push(document.context.obj([heading, inner]));
    order.push(groups[5] ?? inner);
    config.set(PDFName.of('Order'), order);
    const second = document.addPage([300, 300]);
    const resources = page.node.Resources();
    if (resources) second.node.set(PDFName.Resources, resources);
    const words = inLayer(5, line('Second page', 1));
    second.node.set(PDFName.Contents, document.context.register(document.context.stream(words)));
  },
};
const SCREEN = [true, false, true, false, true];
const PAPER = [true, false, true, false, false];

async function plain(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([300, 300]);
  return document.save();
}

async function expectSame(bytes: Uint8Array, page: number): Promise<void> {
  expect(await inkOnLines(bytes, page, ROWS, 'screen')).toEqual(SCREEN);
  expect(await inkOnLines(bytes, page, ROWS, 'print')).toEqual(PAPER);
}

describe('the layers of a page', () => {
  it('are what the fixture says before anything is done', async () => {
    await expectSame(await layeredPdf(FIRST), 1);
  });

  it('come along with Extract, Split and Delete', async () => {
    const source = await layeredPdf(FIRST);
    await expectSame(
      (await extractPages(source, { pages: [1], removeFromSource: false })).bytes,
      1
    );
    await expectSame((await splitByRanges(source, ['1', '2'])).detail.parts[0] ?? source, 1);
    await expectSame((await deletePages(source, { pages: [2] })).bytes, 1);
  });

  it('come along with Combine and Insert, beside those of another file', async () => {
    const source = await layeredPdf(FIRST);
    const other = await layeredPdf({
      layers: [{ name: 'Violet off' }, { name: 'Violet on' }],
      baseOffExcept: [1],
      content: [inLayer(0, line('Hidden', 1)), inLayer(1, line('Shown', 2))].join('\n'),
    });
    const sources = [other, source, await plain()].map((bytes, index) => ({
      bytes,
      name: `${index}.pdf`,
    }));
    const merged = (await mergeDocuments(sources, { preserveBookmarks: true })).bytes;
    expect(await inkOnLines(merged, 1, ROWS, 'screen')).toEqual([false, false, true, false, false]);
    await expectSame(merged, 2);
    const inserted = await insertPagesFrom(other, { atPage: 1, sourceBytes: source });
    await expectSame(inserted.bytes, 1);
    expect(await inkOnLines(inserted.bytes, 3, ROWS, 'print')).toEqual([
      false,
      false,
      true,
      false,
      false,
    ]);
  });

  it('leave the names of layers that are only on other pages behind', async () => {
    const source = await layeredPdf(FIRST);
    expect(forensicHits(source, 'ONLYONPAGETWO')).toBeGreaterThan(0);
    const { bytes } = await extractPages(source, { pages: [1], removeFromSource: false });
    expect(forensicHits(bytes, 'ONLYONPAGETWO')).toBe(0);
    const kept = await PDFDocument.load(bytes);
    const list = dictAt(kept.catalog, 'OCProperties');
    expect(refsIn(kept.context, list?.get(PDFName.of('OCGs')))).toHaveLength(5);
    expect(refsIn(kept.context, dictAt(list, 'D')?.get(PDFName.of('Locked')))).toHaveLength(1);
  });

  it('come from a damaged list that contains itself, too', async () => {
    const source = await PDFDocument.load(await layeredPdf(FIRST));
    const config = dictAt(dictAt(source.catalog, 'OCProperties'), 'D');
    const order = source.context.obj([]);
    const ref = source.context.register(order);
    order.push(ref);
    config?.set(PDFName.of('Order'), ref);
    const { bytes } = await extractPages(await source.save(), {
      pages: [1],
      removeFromSource: false,
    });
    await expectSame(bytes, 1);
  });

  it('do not appear in a file that has none', async () => {
    const { bytes } = await extractPages(await plain(), { pages: [1], removeFromSource: false });
    expect((await PDFDocument.load(bytes)).catalog.has(PDFName.of('OCProperties'))).toBe(false);
  });
});
