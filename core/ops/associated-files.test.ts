import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import type { PDFDict, PDFRef } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { deletePages } from './delete-pages';
import { extractPages } from './extract';
import { insertPagesFrom } from './insert';
import { mergeDocuments } from './merge';
import { forensicHits } from './scrub-forensics.testkit';
import { splitByRanges } from './split';

const marker = 'HOOKEDFILEWORDS';
const name = 'Clover Fen.pdf';
const note = 'The 1 file attached to Clover Fen.pdf was not carried over.';

type Hook = (document: PDFDocument, page: PDFDict, file: PDFRef) => void;

async function withFile(hook: Hook, listed = false): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const text of ['First page', 'Second page']) {
    document.addPage([300, 300]).drawText(text, { x: 40, y: 200, font });
  }
  const { context } = document;
  const payload = context.register(context.flateStream(marker, { Type: 'EmbeddedFile' }));
  const file = context.register(
    context.obj({ Type: 'Filespec', F: PDFString.of('Ledger.txt'), EF: { F: payload } })
  );
  if (listed) {
    const tree = { EmbeddedFiles: { Names: [PDFString.of('Ledger.txt'), file] } };
    document.catalog.set(PDFName.of('Names'), context.obj(tree));
  }
  hook(document, document.getPage(0).node, file);
  return document.save();
}

const AF = PDFName.of('AF');
const hooks: [string, Hook][] = [
  ['the page, in a list', ({ context }, page, file) => page.set(AF, context.obj([file]))],
  ['the page, alone', (_, page, file) => page.set(AF, file)],
  [
    'a picture part of the page',
    ({ context }, page, file) => {
      const form = context.stream('', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 9, 9],
        AF: [file],
      });
      const resources = page.lookup(PDFName.of('Resources')) as PDFDict;
      resources.set(PDFName.of('XObject'), context.obj({ Fx: context.register(form) }));
      page.set(PDFName.of('Contents'), context.register(context.stream('/Fx Do')));
    },
  ],
  [
    'marked words',
    ({ context }, page, file) => {
      const resources = page.lookup(PDFName.of('Resources')) as PDFDict;
      resources.set(PDFName.of('Properties'), context.obj({ Mc: file }));
      page.set(PDFName.of('Contents'), context.register(context.stream('/AF /Mc BDC EMC')));
    },
  ],
];

describe.each(hooks)('a file that hangs on %s', (_, hook) => {
  it('stays behind in every new file, and the receipt says so', async () => {
    const source = await withFile(hook);
    expect(forensicHits(source, marker)).toBeGreaterThan(0);
    const extracted = await extractPages(
      source,
      { pages: [1], removeFromSource: false },
      undefined,
      name
    );
    const deleted = await deletePages(source, { pages: [2] }, undefined, name);
    const split = await splitByRanges(source, ['1', '2'], undefined, name);
    const combined = await mergeDocuments([{ name, bytes: source }], { preserveBookmarks: false });
    const host = await withFile(() => undefined);
    const inserted = await insertPagesFrom(host, {
      atPage: 1,
      sourceBytes: source,
      sourceName: name,
    });
    const outputs = [extracted, deleted, combined, inserted].map(({ bytes }) => bytes);
    for (const bytes of [...outputs, ...split.detail.parts]) {
      expect(forensicHits(bytes, marker)).toBe(0);
    }
    for (const { detail } of [extracted, deleted, split, combined, inserted]) {
      expect(detail.notes).toEqual([note]);
    }
  });
});

it('counts a file once that hangs on the page and is listed for the document too', async () => {
  const source = await withFile((_, page, file) => page.set(AF, file), true);
  const { bytes, detail } = await extractPages(
    source,
    { pages: [1], removeFromSource: false },
    undefined,
    name
  );
  expect(forensicHits(bytes, marker)).toBe(0);
  expect(detail.notes).toEqual([note]);
});

it('Insert leaves the files on the pages of the document it inserts into', async () => {
  const host = await withFile((_, page, file) => page.set(AF, file));
  const sourceBytes = await withFile(() => undefined);
  const { bytes, detail } = await insertPagesFrom(host, { atPage: 1, sourceBytes });
  expect(forensicHits(bytes, marker)).toBeGreaterThan(0);
  expect(detail.notes).toEqual([]);
});
