/**
 * Release proof, finding F2: a filled form field that shows a marked term, on
 * the page being redacted, was drawn into the page picture in plain sight –
 * and with the searchable layer off the report said "0 copies left".
 */

import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { FieldNotCoveredError, assertFieldsCovered, uncoveredFields } from './field-coverage';

const TERM = 'Brennecke';
const FIELD = { x: 100, y: 500, width: 200, height: 20 };

async function filledForm(value: string): Promise<PDFDocument> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([612, 792]);
  page.drawText(`Declarant: Dana ${TERM}`, { x: 100, y: 700, size: 12, font });
  const field = pdf.getForm().createTextField('declarant.name');
  field.setText(value);
  field.addToPage(page, FIELD);
  pdf.addPage([612, 792]);
  return PDFDocument.load(await pdf.save());
}

const PRINTED_COPY = { x: 95, y: 695, width: 300, height: 20 };

describe('a form field that shows a marked term on a page being redacted', () => {
  it('is named, and the redaction refused, when no mark covers it', async () => {
    const document = await filledForm(`Dana ${TERM}`);
    const marks = new Map([[1, [PRINTED_COPY]]]);
    expect(uncoveredFields(document, [TERM], marks)).toEqual([
      { page: 1, name: 'declarant.name', term: TERM },
    ]);
    expect(() => assertFieldsCovered(document, [TERM], marks)).toThrow(FieldNotCoveredError);
    expect(() => assertFieldsCovered(document, [TERM], marks)).toThrow(
      'The form field “declarant.name” on page 1 shows “Brennecke”, and no mark covers it. ' +
        'Nothing was redacted. Draw a box over the whole field, then apply again.'
    );
  });

  it('passes once a box is drawn over the whole field', async () => {
    const document = await filledForm(`Dana ${TERM}`);
    const over = { x: 98, y: 498, width: 204, height: 24 };
    expect(uncoveredFields(document, [TERM], new Map([[1, [PRINTED_COPY, over]]]))).toEqual([]);
  });

  it('does not accept a box over part of the field', async () => {
    const document = await filledForm(`Dana ${TERM}`);
    const half = { x: 98, y: 498, width: 100, height: 24 };
    expect(uncoveredFields(document, [TERM], new Map([[1, [half]]]))).toHaveLength(1);
  });

  it('matches whatever the case, and leaves other fields and other pages alone', async () => {
    const shouting = await filledForm(`DANA ${TERM.toUpperCase()}`);
    expect(uncoveredFields(shouting, [TERM], new Map([[1, [PRINTED_COPY]]]))).toHaveLength(1);
    const other = await filledForm('Perrin Vale');
    expect(uncoveredFields(other, [TERM], new Map([[1, [PRINTED_COPY]]]))).toEqual([]);
    // Page 2 is redacted, page 1 is kept: its field stays a field, which the verify step judges.
    const kept = await filledForm(`Dana ${TERM}`);
    expect(uncoveredFields(kept, [TERM], new Map([[2, [PRINTED_COPY]]]))).toEqual([]);
  });
});
