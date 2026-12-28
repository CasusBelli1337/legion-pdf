/**
 * Hiding places the redaction census must find that "Remove hidden
 * information" does not remove — they are part of how a document works, so
 * the census reports them instead.
 */

import { PDFHexString, PDFName, PDFNumber, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFPage } from 'pdf-lib';
import { annotate, type Carrier } from '@core/ops/scrub-plant.testkit';

function catalogNames(document: PDFDocument, key: string, value: unknown[]): void {
  document.catalog.set(
    PDFName.of('Names'),
    document.context.obj({ [key]: { Names: value } } as never)
  );
}

function structure(document: PDFDocument, page: PDFPage, key: string, marker: string): void {
  const element = document.context.obj({
    S: 'P',
    Pg: page.ref,
    K: [PDFNumber.of(0)],
    [key]: PDFHexString.fromText(marker),
  } as never);
  document.catalog.set(
    PDFName.of('StructTreeRoot'),
    document.context.obj({ Type: 'StructTreeRoot', K: [document.context.register(element)] })
  );
}

export const REPORTED_CARRIERS: { carrier: Carrier; kind: string }[] = [
  {
    kind: 'form-field',
    carrier: {
      name: 'form field value and tooltip',
      plant: (d, p, m) => {
        const field = d.getForm().createTextField('client');
        field.setText(m);
        field.addToPage(p, { x: 10, y: 100, width: 200, height: 20 });
        field.acroField.dict.set(PDFName.of('TU'), PDFString.of(m));
      },
    },
  },
  {
    kind: 'bookmark',
    carrier: {
      name: 'bookmark title',
      plant: (d, _p, m) => {
        const item = d.context.register(d.context.obj({ Title: PDFHexString.fromText(m) }));
        const root = d.context.register(
          d.context.obj({ Type: 'Outlines', First: item, Last: item })
        );
        d.catalog.set(PDFName.of('Outlines'), root);
      },
    },
  },
  {
    kind: 'link',
    carrier: {
      name: 'link address',
      plant: (d, p, m) =>
        void annotate(d, p, {
          Subtype: 'Link',
          A: { S: 'URI', URI: PDFString.of(`https://x.test/${m}`) },
        }),
    },
  },
  {
    kind: 'named-destination',
    carrier: {
      name: 'named destination',
      plant: (d, p, m) => catalogNames(d, 'Dests', [PDFString.of(m), [p.ref, PDFName.of('Fit')]]),
    },
  },
  {
    kind: 'page-label',
    carrier: {
      name: 'page label prefix',
      plant: (d, _p, m) =>
        d.catalog.set(
          PDFName.of('PageLabels'),
          d.context.obj({ Nums: [0, { S: 'D', P: PDFString.of(`${m}-`) }] })
        ),
    },
  },
  {
    kind: 'tags',
    carrier: { name: 'tag ActualText', plant: (d, p, m) => structure(d, p, 'ActualText', m) },
  },
  { kind: 'tags', carrier: { name: 'tag Alt', plant: (d, p, m) => structure(d, p, 'Alt', m) } },
  {
    kind: 'tags',
    carrier: { name: 'tag expansion (E)', plant: (d, p, m) => structure(d, p, 'E', m) },
  },
  {
    kind: 'layer',
    carrier: {
      name: 'layer name',
      plant: (d, _p, m) => {
        const group = d.context.register(d.context.obj({ Type: 'OCG', Name: PDFString.of(m) }));
        d.catalog.set(
          PDFName.of('OCProperties'),
          d.context.obj({ OCGs: [group], D: { OFF: [group] } })
        );
      },
    },
  },
];
