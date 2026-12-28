/**
 * Deleting a comment takes its whole reply chain, at any depth, with every
 * popup – and none of it may stay in the saved file, referenced or not (a
 * reply left behind still holds its words, which a redaction or a scrub must
 * not miss). Regression for the red team's finding: replies were followed one
 * level only, so a reply to a reply survived its comment.
 */

import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import type { PDFPage, PDFRef } from 'pdf-lib';
import { annotationCounts } from '../ops/test-fixtures';
import { acrobatCommentedPdf } from './acrobat-fixture.testkit';
import { countComments, listComments, removeComment } from './index';

const CHAIN = ['Root note', 'First reply', 'Second-level reply', 'Third-level reply'];

function note(document: PDFDocument, page: PDFPage, text: string, answers?: PDFRef): PDFRef {
  const dict = document.context.obj({
    Type: 'Annot',
    Subtype: 'Text',
    Rect: [500, 700, 520, 720],
    Contents: PDFString.of(text),
    T: PDFString.of('Dana Whitlock'),
    P: page.ref,
    ...(answers === undefined ? {} : { IRT: answers, RT: 'R' }),
  });
  const ref = document.context.register(dict);
  const popup = document.context.register(
    document.context.obj({
      Type: 'Annot',
      Subtype: 'Popup',
      Rect: [520, 600, 700, 720],
      Parent: ref,
    })
  );
  dict.set(PDFName.of('Popup'), popup);
  page.node.addAnnot(ref);
  page.node.addAnnot(popup);
  return ref;
}

/** A note answered three levels deep, its pieces out of order on the page, and a bystander. */
async function chainPdf(): Promise<{ bytes: Uint8Array; rootId: string; chain: PDFRef[] }> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const page = document.addPage([612, 792]);
  const other = document.addPage([612, 792]);
  const root = note(document, page, CHAIN[0] as string);
  const first = note(document, page, CHAIN[1] as string, root);
  const second = note(document, page, CHAIN[2] as string, first);
  const third = note(document, page, CHAIN[3] as string, second);
  note(document, other, 'Unrelated note on page two');
  const bytes = await document.save({ useObjectStreams: false });
  return { bytes, rootId: `${root.objectNumber}-0`, chain: [root, first, second, third] };
}

describe('deleting a comment with a reply chain', () => {
  it('takes all four notes and all four popups, and leaves the bystander', async () => {
    const { bytes, rootId } = await chainPdf();
    const removed = await removeComment(bytes, { id: rootId });

    expect(removed.detail).toMatchObject({ notesBefore: 5, notesAfter: 1 });
    expect(await annotationCounts(bytes)).toEqual([8, 2]);
    expect(await annotationCounts(removed.bytes)).toEqual([0, 2]);
    expect((await listComments(removed.bytes)).map((entry) => entry.text)).toEqual([
      'Unrelated note on page two',
    ]);
  });

  it('leaves no object of the chain in the saved file, so none of its words survive', async () => {
    const { bytes, rootId, chain } = await chainPdf();
    const removed = await removeComment(bytes, { id: rootId });
    const document = await PDFDocument.load(removed.bytes, { updateMetadata: false });

    const survivors = document.context
      .enumerateIndirectObjects()
      .filter(([, object]) => object instanceof PDFDict)
      .map(([, object]) =>
        (object as PDFDict).lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
      )
      .filter((subtype) => subtype === 'Text' || subtype === 'Popup');
    expect(survivors).toEqual(['Text', 'Popup']);
    for (const ref of chain) expect(document.context.lookup(ref)).toBeUndefined();
    const text = Buffer.from(removed.bytes).toString('latin1');
    for (const words of CHAIN) expect(text).not.toContain(words);
  });
});

describe('countComments', () => {
  it('counts every comment the panel lists, replies included', async () => {
    const { bytes } = await acrobatCommentedPdf();
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    // Sticky note, 2 replies, highlight (its grouped piece is part of it), text box, square, circle.
    expect(countComments(document)).toEqual({ total: 7, replies: 2 });
  });
});
