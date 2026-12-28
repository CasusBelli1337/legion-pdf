import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib';
import type { PdfRect } from '@shared/types';
import { annotationCounts, makeTestPdf } from '../ops/test-fixtures';
import {
  addTextComment,
  HIGHLIGHT_FLAGS,
  listComments,
  NOTE_FLAGS,
  QUOTE_KEY,
  removeComment,
} from './index';
import { quadPoints } from './text-comment';

const NOON = new Date('2026-12-14T12:00:00Z');
const QUOTE = 'wire transfer within ten days of closing';
/** Two lines of a selection on Letter paper, as the selection engine hands them over. */
const QUADS: PdfRect[] = [
  { x: 300, y: 600, width: 180, height: 11 },
  { x: 72, y: 586, width: 120, height: 11 },
];

async function withTextComment(text = 'Client wants 15 days here.', quads = QUADS) {
  const bytes = await makeTestPdf({ pages: [{ label: 'TERMS', width: 612, height: 792 }] });
  return addTextComment(
    bytes,
    { page: 1, quads, quote: QUOTE, text, author: 'Daniel R. Ashford' },
    NOON
  );
}

async function dictOf(bytes: Uint8Array, id: string): Promise<[PDFDocument, PDFDict]> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const [objectNumber = 0, generation = 0] = id.split('-').map(Number);
  return [document, document.context.lookup(PDFRef.of(objectNumber, generation), PDFDict)];
}

const name = (dict: PDFDict, key: string) =>
  dict.lookupMaybe(PDFName.of(key), PDFName)?.decodeText();
const text = (dict: PDFDict, key: string) =>
  (dict.lookup(PDFName.of(key)) as { decodeText?: () => string } | undefined)?.decodeText?.();
const numbers = (dict: PDFDict, key: string) =>
  dict
    .lookup(PDFName.of(key), PDFArray)
    .asArray()
    .map((item) => (item as PDFNumber).asNumber());

describe('addTextComment', () => {
  it('writes a /Highlight a reader lists as a comment on highlighted text', async () => {
    const result = await withTextComment();
    const [, note] = await dictOf(result.bytes, result.detail.id);

    expect(name(note, 'Type')).toBe('Annot');
    expect(name(note, 'Subtype')).toBe('Highlight');
    expect(text(note, 'Contents')).toBe('Client wants 15 days here.');
    expect(text(note, 'T')).toBe('Daniel R. Ashford');
    expect(text(note, 'Subj')).toBe('Highlight');
    expect(text(note, QUOTE_KEY)).toBe(QUOTE);
    expect(text(note, 'NM')).toMatch(/^[0-9a-f-]{36}$/);
    expect(text(note, 'M')).toBe('D:20261214120000Z');
    expect(text(note, 'CreationDate')).toBe('D:20261214120000Z');
    expect(note.get(PDFName.of('P'))).toBeInstanceOf(PDFRef);
  });

  it('marks each line in Acrobat’s corner order, inside a /Rect around them all', async () => {
    const result = await withTextComment();
    const [, note] = await dictOf(result.bytes, result.detail.id);

    expect(numbers(note, 'QuadPoints')).toEqual(quadPoints(QUADS));
    expect(quadPoints([QUADS[0] as PdfRect])).toEqual([300, 611, 480, 611, 300, 600, 480, 600]);
    expect(numbers(note, 'Rect')).toEqual([72, 586, 480, 611]);
  });

  it('prints the highlight like ink, and keeps the note in an unprinted popup', async () => {
    const result = await withTextComment();
    const [document, note] = await dictOf(result.bytes, result.detail.id);
    const popupRef = note.get(PDFName.of('Popup')) as PDFRef;
    const popup = document.context.lookup(popupRef, PDFDict);

    expect(HIGHLIGHT_FLAGS & 4).toBe(4);
    expect(note.lookup(PDFName.of('F'), PDFNumber).asNumber()).toBe(HIGHLIGHT_FLAGS);
    expect(name(popup, 'Subtype')).toBe('Popup');
    expect(popup.get(PDFName.of('Parent'))?.toString()).toBe(
      PDFRef.of(...(result.detail.id.split('-').map(Number) as [number, number])).toString()
    );
    expect(popup.lookup(PDFName.of('F'), PDFNumber).asNumber()).toBe(NOTE_FLAGS);
    expect(NOTE_FLAGS & 4).toBe(0);
  });

  it('carries its own picture: a form over the /Rect, painted in multiply', async () => {
    const result = await withTextComment();
    const [, note] = await dictOf(result.bytes, result.detail.id);
    const appearance = note.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'));
    if (!(appearance instanceof PDFRawStream)) throw new Error('no appearance stream');

    expect(name(appearance.dict, 'Subtype')).toBe('Form');
    expect(numbers(appearance.dict, 'BBox')).toEqual([72, 586, 480, 611]);
    const states = appearance.dict
      .lookup(PDFName.of('Resources'), PDFDict)
      .lookup(PDFName.of('ExtGState'), PDFDict);
    const [state] = states.values();
    expect(
      name(
        state instanceof PDFRef ? states.context.lookup(state, PDFDict) : (state as PDFDict),
        'BM'
      )
    ).toBe('Multiply');
  });

  it('lists as a comment on words: the quote, one box per line, the first line’s corner', async () => {
    const result = await withTextComment();
    const [note] = await listComments(result.bytes);

    expect(note).toMatchObject({
      id: result.detail.id,
      kind: 'text-markup',
      subtype: 'Highlight',
      quote: QUOTE,
      text: 'Client wants 15 days here.',
      boxes: QUADS,
      at: { x: 300, y: 611 },
      editable: true,
    });
  });

  it('adds exactly one comment, and the highlight plus its popup to the page', async () => {
    const before = await makeTestPdf({ pages: [{ label: 'TERMS', width: 612, height: 792 }] });
    const result = await withTextComment();

    expect(await annotationCounts(before)).toEqual([0]);
    expect(await annotationCounts(result.bytes)).toEqual([2]);
    expect(result.detail).toMatchObject({ notesBefore: 0, notesAfter: 1, page: 1 });
  });

  it('round-trips a note and a quote outside plain ASCII', async () => {
    const bytes = await makeTestPdf({ pages: [{ label: 'X', width: 612, height: 792 }] });
    const result = await addTextComment(bytes, {
      page: 1,
      quads: QUADS,
      quote: 'Müller – 契約',
      text: 'Ask Zoë about the “closing” date',
      author: 'Ana Núñez',
    });
    const [note] = await listComments(result.bytes);

    expect(note).toMatchObject({
      quote: 'Müller – 契約',
      text: 'Ask Zoë about the “closing” date',
      author: 'Ana Núñez',
    });
  });

  it('refuses no selection, a line with no size, a line off the page and an empty note', async () => {
    const bytes = await makeTestPdf({ pages: [{ label: 'X', width: 612, height: 792 }] });
    const base = { page: 1, quote: QUOTE, text: 'note', author: '' };

    await expect(addTextComment(bytes, { ...base, quads: [] })).rejects.toThrow(
      /nothing was selected/
    );
    await expect(
      addTextComment(bytes, { ...base, quads: [{ x: 10, y: 10, width: 0, height: 5 }] })
    ).rejects.toThrow(/no width or height/);
    await expect(
      addTextComment(bytes, { ...base, quads: [{ x: 900, y: 10, width: 10, height: 5 }] })
    ).rejects.toThrow(/outside page 1/);
    await expect(addTextComment(bytes, { ...base, quads: QUADS, text: '  ' })).rejects.toThrow(
      /empty note/
    );
    await expect(addTextComment(bytes, { ...base, page: 2, quads: QUADS })).rejects.toThrow(
      /no page 2/
    );
  });

  it('goes away whole on delete: highlight, popup and the count', async () => {
    const result = await withTextComment();
    const removed = await removeComment(result.bytes, { id: result.detail.id });

    expect(removed.detail).toMatchObject({ notesBefore: 1, notesAfter: 0 });
    expect(await annotationCounts(removed.bytes)).toEqual([0]);
    expect(await listComments(removed.bytes)).toEqual([]);
  });
});
