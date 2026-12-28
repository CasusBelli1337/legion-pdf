import { PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import type { PDFPage, PDFRef } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { TextCarrierHit, TextCarrierKind } from '@shared/types';
import { savePdf } from '@core/ops/pdf-io';
import { findTermCarriers } from './carriers';

const NAME = 'Vantongeren';
const NUMBER = '000-00-4817';
const TOWN = 'Fresno';
const ALL = `${NAME}, ${NUMBER}, ${TOWN}`;

function annotate(page: PDFPage, entries: Record<string, unknown>): PDFRef {
  const { context } = page.doc;
  const ref = context.register(
    context.obj({ Type: 'Annot', Rect: [500, 640, 520, 660], ...entries } as never)
  );
  page.node.addAnnot(ref);
  return ref;
}

function comment(page: PDFPage, words: string): PDFRef {
  const note = annotate(page, { Subtype: 'Text', Contents: PDFString.of(words) });
  // The window of the note, which readers write beside it with the same words.
  annotate(page, { Subtype: 'Popup', Parent: note, Contents: PDFString.of(words) });
  return note;
}

function bookmarks(document: PDFDocument, titles: readonly string[]): void {
  const { context } = document;
  const refs = titles.map(() => context.nextRef());
  const root = context.register(
    context.obj({ Type: 'Outlines', First: refs[0], Last: refs.at(-1) })
  );
  titles.forEach((title, index) => {
    const next = refs[index + 1];
    const item = context.obj({ Title: PDFHexString.fromText(title), Parent: root });
    if (next !== undefined) item.set(PDFName.of('Next'), next);
    const own = refs[index];
    if (own !== undefined) context.assign(own, item);
  });
  document.catalog.set(PDFName.of('Outlines'), root);
}

/** Known numbers of each kind, every one of them quoting more than one term. */
async function knownFile(): Promise<PDFDocument> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const first = document.addPage([612, 792]);
  const second = document.addPage([612, 792]);
  comment(first, `Call ${ALL}`);
  comment(first, `Ask ${NAME} about ${TOWN}`);
  const uri = `https://example.com/${NAME}/${NUMBER}`;
  annotate(second, { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of(uri) } });
  const form = document.getForm();
  for (const [index, name] of ['claimant', 'claimantAgain'].entries()) {
    const field = form.createTextField(name);
    field.setText(ALL);
    field.addToPage(second, { x: 72, y: 600 - index * 40, width: 300, height: 20 });
  }
  // One field shown in a second box: still one field.
  form.getTextField('claimant').addToPage(first, { x: 72, y: 400, width: 300, height: 20 });
  bookmarks(document, [`Declaration of ${ALL}`, `Testimony of ${NAME}`, 'Exhibits']);
  await document.attach(new TextEncoder().encode(ALL), `notes-${NAME}.txt`);
  document.setTitle(`Declaration of ${ALL}`);
  document.setSubject(NUMBER);
  return PDFDocument.load(await savePdf(document), { updateMetadata: false });
}

function countsOf(hits: readonly TextCarrierHit[]): Partial<Record<TextCarrierKind, number>> {
  const things = new Map<TextCarrierKind, Set<string>>();
  for (const { kind, items = [] } of hits) {
    things.set(kind, new Set([...(things.get(kind) ?? []), ...items]));
  }
  return Object.fromEntries([...things].map(([kind, marks]) => [kind, marks.size]));
}

describe('how many of each thing quote the terms', () => {
  it('is exact, however many terms each one quotes', async () => {
    const hits = findTermCarriers(await knownFile(), [NAME, NUMBER, TOWN]);
    expect(countsOf(hits)).toEqual({
      comment: 2,
      link: 1,
      'form-field': 2,
      bookmark: 2,
      attachment: 1,
      'document-info': 2,
    });
  });

  it('is the same count for one term alone', async () => {
    const hits = findTermCarriers(await knownFile(), [NAME]);
    expect(countsOf(hits)).toMatchObject({ comment: 2, link: 1, 'form-field': 2, attachment: 1 });
  });
});
