import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import type { PDFArray, PDFPage } from 'pdf-lib';
import { allHolders } from './copy-holders';
import { copyNotes } from './copy-notes';
import { setWordCopies } from './copy-ops';
import { StaleCopyError, applyWordCopies, findWordCopies } from './word-copies';

const text = (value: string) => PDFHexString.fromText(value);

function xyz(document: PDFDocument, page: PDFPage): PDFArray {
  return document.context.obj([page.ref, PDFName.of('XYZ'), 0, 792, 0]);
}

function addOutline(document: PDFDocument, items: Array<{ title: string; page: PDFPage }>): void {
  const root = document.context.register(document.context.obj({ Type: 'Outlines' }));
  const refs = items.map(() => document.context.nextRef());
  items.forEach((item, index) => {
    const entry = document.context.obj({
      Title: text(item.title),
      Parent: root,
      Dest: xyz(document, item.page),
    });
    if (index > 0) entry.set(PDFName.of('Prev'), refs[index - 1]!);
    if (index < items.length - 1) entry.set(PDFName.of('Next'), refs[index + 1]!);
    document.context.assign(refs[index]!, entry);
  });
  const outlines = document.context.lookup(root, PDFDict);
  outlines.set(PDFName.of('First'), refs[0]!);
  outlines.set(PDFName.of('Last'), refs.at(-1)!);
  document.catalog.set(PDFName.of('Outlines'), root);
}

function addAnnots(document: PDFDocument, page: PDFPage): void {
  const link = document.context.register(
    document.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [72, 700, 200, 714],
      Contents: text("Go to John Smith's declaration"),
      Dest: PDFString.of('John Smith summary'),
    })
  );
  const field = document.context.register(
    document.context.obj({ FT: 'Tx', T: PDFString.of('sig'), TU: text('Signature of John Smith') })
  );
  const widget = document.context.register(
    document.context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      Rect: [72, 600, 200, 620],
      Parent: field,
    })
  );
  page.node.set(PDFName.of('Annots'), document.context.obj([link, widget]));
}

function addDestinations(document: PDFDocument, page: PDFPage): void {
  const tree = document.context.obj({
    Names: [
      PDFString.of('Alpha'),
      xyz(document, page),
      PDFString.of('John Smith summary'),
      xyz(document, page),
    ],
  });
  document.catalog.set(PDFName.of('Names'), document.context.obj({ Dests: tree }));
  document.catalog.set(
    PDFName.of('Dests'),
    document.context.obj({ Smith_notes: xyz(document, page) })
  );
}

/** Three pages; bookmarks on pages 1 and 2; a link, a field and two destinations on page 1. */
async function fixture(): Promise<PDFDocument> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const pages = [document.addPage(), document.addPage(), document.addPage()];
  addOutline(document, [
    { title: 'I.\tINTRODUCTION', page: pages[0]! },
    { title: 'Declaration of John Smith', page: pages[1]! },
    { title: 'Exhibit list', page: pages[0]! },
  ]);
  addAnnots(document, pages[0]!);
  addDestinations(document, pages[0]!);
  return document;
}

const SMITH = [{ old: 'John Smith', new: 'J. Doe' }];

describe('copies of the old words outside the page', () => {
  it('finds the link, the field and the destination on the page – not a bookmark for another page', async () => {
    const copies = findWordCopies(await fixture(), { page: 1, phrases: SMITH });
    expect(copies.updated).toEqual([]);
    expect(copies.left.map(({ kind, text, proposed }) => ({ kind, text, proposed }))).toEqual([
      { kind: 'destination', text: 'John Smith summary', proposed: 'J. Doe summary' },
      {
        kind: 'link',
        text: "Go to John Smith's declaration",
        proposed: "Go to J. Doe's declaration",
      },
      { kind: 'field', text: 'Signature of John Smith', proposed: 'Signature of J. Doe' },
    ]);
  });

  it('follows the heading only where a bookmark said exactly the old paragraph', async () => {
    const document = await fixture();
    const paragraph = { old: 'I. INTRODUCTION', new: 'I. BACKGROUND' };
    const phrases = [{ old: 'INTRODUCTION', new: 'BACKGROUND' }];
    const copies = findWordCopies(document, { page: 1, paragraph, phrases });
    expect(copies.updated).toEqual([
      expect.objectContaining({
        kind: 'bookmark',
        text: 'I.\tINTRODUCTION',
        proposed: 'I. BACKGROUND',
      }),
    ]);
    expect(copies.left).toEqual([]);
    expect(copyNotes(copies, 'edit')).toEqual([
      'The bookmark “I. INTRODUCTION” was updated to match.',
    ]);
  });

  it('offers a bookmark that merely holds the words, never changing it by itself', async () => {
    const copies = findWordCopies(await fixture(), {
      page: 1,
      paragraph: { old: 'An exhibit list follows.', new: 'A list of exhibits follows.' },
      phrases: [{ old: 'Exhibit list', new: 'list of exhibits' }],
    });
    expect(copies.updated).toEqual([]);
    expect(copies.left).toEqual([
      expect.objectContaining({
        kind: 'bookmark',
        text: 'Exhibit list',
        proposed: 'list of exhibits',
      }),
    ]);
    expect(copyNotes(copies, 'edit')).toEqual(['A bookmark still says “Exhibit list”.']);
  });

  it('proposes taking covered words out, and a bookmark left with no words names its page', async () => {
    const copies = findWordCopies(await fixture(), {
      page: 1,
      phrases: [
        { old: 'INTRODUCTION', new: '' },
        { old: 'Exhibit list', new: '' },
      ],
    });
    expect(copies.left.map((copy) => copy.proposed)).toEqual(['I.', 'Page 1']);
    expect(copyNotes(copies, 'cover')).toEqual([
      'The covered words are still in the bookmark “I. INTRODUCTION”.',
      'The covered words are still in the bookmark “Exhibit list”.',
    ]);
  });

  it('writes what the attorney accepted: titles, tooltips, and a destination renamed with its links', async () => {
    const document = await fixture();
    const { left } = findWordCopies(document, { page: 1, phrases: SMITH });
    expect(applyWordCopies(document, left)).toBe(3);
    const texts = allHolders(document).map((holder) => holder.text);
    expect(texts).toContain('J. Doe summary');
    expect(texts).toContain("Go to J. Doe's declaration");
    expect(texts).toContain('Signature of J. Doe');
    expect(texts.filter((each) => each.includes('John Smith'))).toEqual([
      'Declaration of John Smith',
    ]);
    const link = allHolders(document).find((holder) => holder.kind === 'link');
    expect(link?.dict?.lookup(PDFName.of('Dest'), PDFString).decodeText()).toBe('J. Doe summary');
  });

  it('refuses an offer the document no longer matches, changing nothing', async () => {
    const document = await fixture();
    const { left } = findWordCopies(document, { page: 1, phrases: SMITH });
    const stale = left.map((copy) => ({ ...copy, text: `${copy.text} (old)` }));
    expect(() => applyWordCopies(document, stale)).toThrow(StaleCopyError);
    expect(allHolders(document).some((holder) => holder.text.includes('J. Doe'))).toBe(false);
  });

  it('removes a tooltip that was nothing but the covered words, and proves the saved file', async () => {
    const bytes = await (await fixture()).save();
    const document = await PDFDocument.load(bytes);
    const { left } = findWordCopies(document, {
      page: 1,
      phrases: [{ old: 'Signature of John Smith', new: '' }],
    });
    expect(left).toEqual([expect.objectContaining({ kind: 'field', proposed: '' })]);
    const result = await setWordCopies(bytes, { changes: left });
    const after = allHolders(await PDFDocument.load(result.bytes));
    expect(after.some((holder) => holder.kind === 'field')).toBe(false);
    expect(result.detail?.changed).toBe(1);
  });
});
