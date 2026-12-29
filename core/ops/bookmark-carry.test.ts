import { PDFDict, PDFName, PDFString } from 'pdf-lib';
import { expect, it } from 'vitest';
import { rebuildWithImagePages } from '../redact/image-pages';
import { fakePageRaster } from '../redact/raster.testkit';
import { getBookmarks } from './bookmarks';
import { writeOutline } from './bookmarks-write';
import { deletePages } from './delete-pages';
import { extractPages } from './extract';
import { mergeDocuments } from './merge';
import { loadPdf } from './pdf-io';
import { threePages } from './scrub-annots-rebuild.testkit';
import { forensicHits } from './scrub-forensics.testkit';
import { splitByRanges } from './split';

const key = PDFName.of;
const lost = 'UNKNOWNHEADINGQ72';
const bad = ['MISSINGLEAFQ72', 'NEGATIVEQ72', 'FRACTIONQ72', 'PASTENDQ72', 'REMOTEQ72'];

function outlinePdf() {
  return threePages((doc, [, , last]) => {
    const leaf = (title: string) => ({ title, page: 1, children: [] });
    writeOutline(doc, [
      { title: lost, page: 1, children: [leaf('Number')] },
      { title: 'Group', page: 1, children: [leaf('Named'), leaf('Reference')] },
      ...bad.map(leaf),
    ]);
    const { context, catalog } = doc;
    catalog.set(key('Dests'), context.obj({ section: [last.ref, 'Fit'] }));
    const root = catalog.lookup(key('Outlines'), PDFDict);
    const broken = root.lookup(key('First'), PDFDict);
    broken.set(key('Dest'), PDFString.of('absent'));
    broken.lookup(key('First'), PDFDict).set(key('Dest'), context.obj([2, 'Fit']));
    const group = broken.lookup(key('Next'), PDFDict);
    group.delete(key('Dest'));
    const named = group.lookup(key('First'), PDFDict);
    named.delete(key('Dest'));
    named.set(key('A'), context.obj({ S: 'GoTo', D: key('section') }));
    const empty = group.lookup(key('Next'), PDFDict);
    empty.delete(key('Dest'));
    let at = empty;
    for (const number of [-1, 0.5, 3]) {
      at = at.lookup(key('Next'), PDFDict);
      at.set(key('Dest'), context.obj([number, 'Fit']));
    }
    const remote = at.lookup(key('Next'), PDFDict);
    remote.delete(key('Dest'));
    remote.set(
      key('A'),
      context.obj({ S: 'GoToR', D: [0, 'Fit'], F: PDFString.of('Elsewhere.pdf') })
    );
  });
}

async function checkSubset(bytes: Uint8Array, notes: string[], page: number) {
  for (const title of [lost, ...bad]) expect(forensicHits(bytes, title), title).toBe(0);
  const tree = await getBookmarks(bytes);
  expect(tree.map((node) => node.title)).toEqual(['Number', 'Group']);
  expect(tree[0]?.page).toBe(page);
  expect(tree[1]?.children).toEqual([
    { title: 'Named', page, children: [] },
    { title: 'Reference', page: 1, children: [] },
  ]);
  const root = (await loadPdf(bytes)).catalog.lookup(key('Outlines'), PDFDict);
  expect(root.lookup(key('Last'), PDFDict).has(key('Dest'))).toBe(false);
  expect(notes.join(' ')).toMatch(/6 bookmarks/i);
}

it('Delete, Split and Extract promote children of unknown targets and keep headings', async () => {
  const source = await outlinePdf();
  expect(forensicHits(source, lost)).toBeGreaterThan(0);
  const deleted = await deletePages(source, { pages: [2] });
  await checkSubset(deleted.bytes, deleted.detail.notes, 2);
  const extracted = await extractPages(source, { pages: [1, 3], removeFromSource: false });
  await checkSubset(extracted.bytes, extracted.detail.notes, 2);
  const split = await splitByRanges(source, ['1,3']);
  const part = split.detail.parts[0];
  if (!part) throw new Error('Missing split part');
  await checkSubset(part, split.detail.notes, 2);
});

it('redaction drops unresolved titles even with every page number still present', async () => {
  const raster = fakePageRaster({ crop: { x: 0, y: 0, width: 300, height: 300 }, dpi: 36 });
  const result = await rebuildWithImagePages(await outlinePdf(), [{ page: 2, ...raster }], {
    needles: [],
    marksByPage: new Map(),
    keepQuotingComments: false,
  });
  await checkSubset(result.bytes, result.carryOver.notCarried, 3);
});

it('a heading with no surviving child disappears', async () => {
  const result = await deletePages(await outlinePdf(), { pages: [1, 3] });
  expect(await getBookmarks(result.bytes)).toEqual([]);
});

it('full copies preserve unresolved targets and never invent destinations for groups', async () => {
  const source = await outlinePdf();
  const extracted = await extractPages(source, { pages: [1, 2, 3], removeFromSource: false });
  const merged = await mergeDocuments([{ name: 'Exhibit.pdf', bytes: source }], {
    preserveBookmarks: true,
    bookmarkEachFile: false,
  });
  for (const { bytes } of [extracted, merged]) {
    const root = (await loadPdf(bytes)).catalog.lookup(key('Outlines'), PDFDict);
    const first = root.lookup(key('First'), PDFDict);
    expect(first.lookup(key('Dest'), PDFString).decodeText()).toBe('absent');
    expect(first.lookup(key('Next'), PDFDict).has(key('Dest'))).toBe(false);
    expect(root.lookup(key('Last'), PDFDict).lookup(key('A'), PDFDict).get(key('S'))).toBe(
      key('GoToR')
    );
    expect(forensicHits(bytes, lost)).toBeGreaterThan(0);
  }
});

it('identifies which parts omitted bookmarks and leaves the full part alone', async () => {
  const source = await outlinePdf();
  const split = await splitByRanges(source, ['1', '1-3', '3']);
  expect(split.detail.notes).toEqual([
    expect.stringMatching(/part 1.*6 bookmarks/i),
    expect.stringMatching(/part 3.*6 bookmarks/i),
  ]);
  const moved = await extractPages(source, { pages: [1], removeFromSource: true });
  expect(moved.detail.notes).toEqual([
    expect.stringMatching(/extracted.*6 bookmarks/i),
    expect.stringMatching(/remaining.*6 bookmarks/i),
  ]);
  for (const bytes of [moved.bytes, moved.detail.sourceBytes])
    expect(forensicHits(bytes, lost)).toBe(0);
});
