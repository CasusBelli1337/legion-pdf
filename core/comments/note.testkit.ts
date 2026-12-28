/**
 * Shared set-up for the sticky-note tests: a Letter document with a note on it,
 * one written the way Acrobat writes one (plain strings, /RC, a reply, a link),
 * and a look at an annotation's raw dictionary.
 */

import { PDFDict, PDFDocument, PDFName, PDFRef, PDFString } from 'pdf-lib';
import { makeTestPdf } from '../ops/test-fixtures';
import { addComment } from './index';

export const NOON = new Date('2026-12-14T12:00:00Z');
export const LATER = new Date('2026-12-15T09:30:00Z');

export function letterPages(count: number) {
  return Array.from({ length: count }, (_unused, index) => ({
    label: `PAGE-${index + 1}`,
    width: 612,
    height: 792,
  }));
}

export async function withNote(text = 'Check the date on this exhibit.', page = 1) {
  const bytes = await makeTestPdf({ pages: letterPages(3) });
  return addComment(
    bytes,
    { page, at: { x: 100, y: 700 }, text, author: 'Daniel R. Ashford' },
    NOON
  );
}

export async function annotationDict(
  bytes: Uint8Array,
  id: string
): Promise<[PDFDocument, PDFDict]> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const [objectNumber, generation] = id.split('-').map(Number);
  const dict = document.context.lookup(PDFRef.of(objectNumber ?? 0, generation ?? 0), PDFDict);
  return [document, dict];
}

export function nameOf(dict: PDFDict, key: string): string | undefined {
  return dict.lookupMaybe(PDFName.of(key), PDFName)?.decodeText();
}

/** A note written the way Acrobat writes one: plain strings, /RC, no /AP. */
export async function withAcrobatNote(): Promise<{
  bytes: Uint8Array;
  id: string;
  replyId: string;
}> {
  const document = await PDFDocument.load(await makeTestPdf({ pages: letterPages(2) }), {
    updateMetadata: false,
  });
  const page = document.getPage(1);
  const { context } = document;
  const note = context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [300, 500, 320, 520] });
  note.set(PDFName.of('Contents'), PDFString.of('Old wording'));
  note.set(PDFName.of('RC'), PDFString.of('<body><p>Old wording</p></body>'));
  note.set(PDFName.of('T'), PDFString.of('Opposing Counsel'));
  note.set(PDFName.of('M'), PDFString.of("D:20261101093000-08'00'"));
  const noteRef = context.register(note);
  const popupRef = context.register(
    context.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [330, 400, 530, 520], Parent: noteRef })
  );
  note.set(PDFName.of('Popup'), popupRef);
  const reply = context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [300, 500, 320, 520] });
  reply.set(PDFName.of('Contents'), PDFString.of('Agreed'));
  reply.set(PDFName.of('IRT'), noteRef);
  const replyRef = context.register(reply);
  const link = context.register(
    context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 50, 50] })
  );
  for (const ref of [link, noteRef, popupRef, replyRef]) page.node.addAnnot(ref);
  return {
    bytes: await document.save(),
    id: `${noteRef.objectNumber}-0`,
    replyId: `${replyRef.objectNumber}-0`,
  };
}
