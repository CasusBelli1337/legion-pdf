/**
 * Court-form shapes whose answers reach past their own page: one field with a
 * box on two pages, a parent field with kids on different pages, radio groups
 * split across pages, a calculation order, a field merged with its only box,
 * and a field with no box at all. Every party and answer is fictional.
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFPage, PDFRef } from 'pdf-lib';
import type { Planter } from './scrub-annots-rebuild.testkit';

export const SHARED_VALUE = 'ZQXAshfordSharedAnswer';
export const SHARED_DEFAULT = 'ZQXAshfordSharedDefault';
export const SECOND_BOX = 'ZQXAshfordSecondBox';
export const NAME_VALUE = 'ZQXAshfordNameAnswer';
export const SSN_VALUE = 'ZQXAshfordSsnAnswer';
export const PLAIN_OPTION = 'Joint legal custody';
export const RADIO_OPTION = 'ZQXPageTwoOption';
export const NAMED_STATE = 'ZQXNamedStateTwo';
export const CALC_VALUE = 'ZQXCalculatedTotal';
export const MERGED_VALUE = 'ZQXMergedAnswer';
export const BARE_VALUE = 'ZQXBareFieldValue';

const BOX = { x: 20, y: 200, width: 150, height: 20 };

/** "Case number" typed once, shown on pages 1 and 2; a Clear form button on page 3 names it. */
export const plantSharedField: Planter = (document, [one, two, three]) => {
  const form = document.getForm();
  const field = form.createTextField('caseNumber');
  field.setText(SHARED_VALUE);
  field.addToPage(one, BOX);
  field.addToPage(two, BOX);
  field.acroField.dict.set(PDFName.of('DV'), PDFHexString.fromText(SHARED_DEFAULT));
  const second = field.acroField.getWidgets()[1];
  second?.dict.set(PDFName.of('Contents'), PDFHexString.fromText(SECOND_BOX));
  const clear = form.createButton('clearForm');
  clear.addToPage('Clear', three, { ...BOX, y: 100 });
  clear.acroField
    .getWidgets()[0]
    ?.dict.set(PDFName.of('A'), document.context.obj({ S: 'ResetForm', Fields: [field.ref] }));
};

/** client.name on page 2 and client.ssn on page 1, under one parent "client". */
export const plantNestedFields: Planter = (document, [one, two]) => {
  const form = document.getForm();
  const name = form.createTextField('client.name');
  name.setText(NAME_VALUE);
  name.addToPage(two, { ...BOX, y: 160 });
  const ssn = form.createTextField('client.ssn');
  ssn.setText(SSN_VALUE);
  ssn.addToPage(one, { ...BOX, y: 160 });
};

/** A radio group with one button on page 1 and one on page 2 (pdf-lib writes /Opt). */
export function plantRadio(selected: string): Planter {
  return (document, [one, two]) => {
    const radio = document.getForm().createRadioGroup('custody');
    radio.addOptionToPage(PLAIN_OPTION, one, { x: 20, y: 120, width: 20, height: 20 });
    radio.addOptionToPage(RADIO_OPTION, two, { x: 20, y: 120, width: 20, height: 20 });
    radio.select(selected);
  };
}

function radioBox(document: PDFDocument, page: PDFPage, parent: PDFRef, state: string): PDFRef {
  const { context } = document;
  const look = (ink: string): PDFRef =>
    context.register(
      context.stream(ink, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 20] })
    );
  const box = context.register(
    context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      Rect: [20, 80, 40, 100],
      Parent: parent,
      P: page.ref,
      AS: state === NAMED_STATE ? state : 'Off',
      AP: { N: { [state]: look('5 5 10 10 re f'), Off: look('') } },
    })
  );
  page.node.addAnnot(box);
  return box;
}

/** A radio group written by hand the older way: no /Opt, the state names ARE the answers. */
export const plantNamedStateRadio: Planter = (document, [one, two]) => {
  const { context } = document;
  const field = context.obj({
    FT: 'Btn',
    Ff: 49152,
    T: PDFHexString.fromText('custodyNamed'),
    V: NAMED_STATE,
  });
  const ref = context.register(field);
  const kids = [
    radioBox(document, one, ref, 'JointState'),
    radioBox(document, two, ref, NAMED_STATE),
  ];
  field.set(PDFName.of('Kids'), context.obj(kids));
  formFields(document).push(ref);
};

/** subtotal on page 1 and total on page 2, both in the calculation order. */
export const plantCalculation: Planter = (document, [one, two]) => {
  const form = document.getForm();
  const subtotal = form.createTextField('subtotal');
  subtotal.setText('100');
  subtotal.addToPage(one, { ...BOX, y: 40 });
  const total = form.createTextField('total');
  total.setText(CALC_VALUE);
  total.addToPage(two, { ...BOX, y: 40 });
  const script = PDFString.of('AFSimple_Calculate("SUM", ["subtotal"]);');
  for (const field of [subtotal, total]) {
    field.acroField.dict.set(
      PDFName.of('AA'),
      document.context.obj({ C: { S: 'JavaScript', JS: script } })
    );
  }
  form.acroForm.dict.set(PDFName.of('CO'), document.context.obj([subtotal.ref, total.ref]));
};

function mergedField(document: PDFDocument, page: PDFPage, name: string, value: string): PDFRef {
  const { context } = document;
  const ref = context.register(
    context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Tx',
      T: PDFHexString.fromText(name),
      V: PDFHexString.fromText(value),
      Rect: [20, 250, 170, 270],
      P: page.ref,
    })
  );
  page.node.addAnnot(ref);
  return ref;
}

/**
 * The form's field list, made when the document has none. Written by hand, not
 * through pdf-lib's form: its save-time appearance pass throws on a field with
 * no box, which is exactly the shape some fixtures need.
 */
function formFields(document: PDFDocument): PDFArray {
  const { context, catalog } = document;
  const found = context.lookup(catalog.get(PDFName.of('AcroForm')));
  const form = found instanceof PDFDict ? found : context.obj({});
  if (!(found instanceof PDFDict)) catalog.set(PDFName.of('AcroForm'), context.register(form));
  const fields = context.lookup(form.get(PDFName.of('Fields')));
  if (fields instanceof PDFArray) return fields;
  const created = context.obj([]);
  form.set(PDFName.of('Fields'), created);
  return created;
}

/**
 * Acrobat's usual shape for a field with one box: field and box are one dict.
 * One sits on page 1, one on page 2; a third field has no box on any page.
 */
export const plantMergedFields: Planter = (document, [one, two]) => {
  const { context } = document;
  const bare = context.register(
    context.obj({
      FT: 'Tx',
      T: PDFHexString.fromText('internalNote'),
      V: PDFHexString.fromText(BARE_VALUE),
    })
  );
  const fields = formFields(document);
  fields.push(mergedField(document, one, 'witness', 'Plain witness answer'));
  fields.push(mergedField(document, two, 'privileged', MERGED_VALUE));
  fields.push(bare);
};
