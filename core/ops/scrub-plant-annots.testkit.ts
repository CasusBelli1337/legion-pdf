/**
 * Hiding places on and around the page: comments in every form they take,
 * attachments, and the parts of a form that are not its visible value.
 */

import { PDFHexString, PDFName, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFPage } from 'pdf-lib';
import { annotate, stream, utf16Literal, type Carrier } from './scrub-plant.testkit';

function splitForTj(marker: string): string {
  const half = Math.floor(marker.length / 2);
  return `[(${marker.slice(0, half)}) -20 (${marker.slice(half)})] TJ`;
}

/** The structure tree points at the note too: unhooking it from the page is not enough. */
function taggedComment(document: PDFDocument, page: PDFPage, marker: string): void {
  const note = annotate(document, page, { Subtype: 'Text', Contents: PDFString.of(marker) });
  const objr = document.context.obj({ Type: 'OBJR', Obj: note, Pg: page.ref });
  const element = document.context.obj({ S: 'Annot', K: [objr], Alt: PDFString.of('note') });
  document.catalog.set(
    PDFName.of('StructTreeRoot'),
    document.context.obj({ Type: 'StructTreeRoot', K: [document.context.register(element)] })
  );
}

export const COMMENT_CARRIERS: Carrier[] = [
  {
    name: 'note text (UTF-16 literal, as Acrobat writes it)',
    plant: (d, p, m) => void annotate(d, p, { Subtype: 'Text', Contents: utf16Literal(m) }),
  },
  {
    name: 'note rich text (RC)',
    plant: (d, p, m) =>
      void annotate(d, p, { Subtype: 'Text', RC: PDFString.of(`<body><p>${m}</p></body>`) }),
  },
  {
    name: 'note author (T) and subject',
    plant: (d, p, m) =>
      void annotate(d, p, {
        Subtype: 'Text',
        T: PDFHexString.fromText(m),
        Subj: PDFHexString.fromText(m),
      }),
  },
  {
    name: 'pop-up window text',
    plant: (d, p, m) => {
      const note = annotate(d, p, { Subtype: 'Text', Contents: PDFString.of('see popup') });
      annotate(d, p, { Subtype: 'Popup', Parent: note, Contents: PDFString.of(m) });
    },
  },
  {
    name: 'reply in a thread',
    plant: (d, p, m) => {
      const parent = annotate(d, p, { Subtype: 'Text', Contents: PDFString.of('question') });
      annotate(d, p, { Subtype: 'Text', IRT: parent, Contents: PDFHexString.fromText(m) });
    },
  },
  {
    name: 'highlight comment',
    plant: (d, p, m) =>
      void annotate(d, p, {
        Subtype: 'Highlight',
        QuadPoints: [10, 40, 40, 40, 10, 10, 40, 10],
        Contents: PDFString.of(m),
      }),
  },
  {
    name: 'typed text box appearance (split across TJ)',
    plant: (d, p, m) =>
      void annotate(d, p, {
        Subtype: 'FreeText',
        DA: PDFString.of('/Helv 10 Tf'),
        AP: { N: stream(d, `BT /Helv 10 Tf 2 2 Td ${splitForTj(m)} ET`, { BBox: [0, 0, 30, 30] }) },
      }),
  },
  { name: 'comment tied into the structure tree', plant: taggedComment },
];

export const ATTACHMENT_CARRIERS: Carrier[] = [
  {
    name: 'attached file (name and contents)',
    plant: (d, _p, m) => d.attach(Buffer.from(m), `${m}.txt`, { description: m }),
  },
  {
    name: 'file pinned to a page',
    plant: (d, p, m) => {
      const file = stream(d, m, { Type: 'EmbeddedFile' });
      const spec = d.context.obj({ Type: 'Filespec', F: PDFString.of(m), EF: { F: file } });
      annotate(d, p, { Subtype: 'FileAttachment', FS: spec, Contents: PDFString.of(m) });
    },
  },
];

export const FORM_CARRIERS: Carrier[] = [
  {
    name: 'form field default value',
    plant: (d, p, m) => {
      const field = d.getForm().createTextField('client');
      field.setText('today');
      field.addToPage(p, { x: 10, y: 100, width: 100, height: 20 });
      field.acroField.dict.set(PDFName.of('DV'), PDFString.of(m));
    },
  },
  {
    name: 'form field script',
    plant: (d, p, m) => {
      const field = d.getForm().createTextField('amount');
      field.addToPage(p, { x: 10, y: 130, width: 100, height: 20 });
      field.acroField.dict.set(
        PDFName.of('AA'),
        d.context.obj({ K: { S: 'JavaScript', JS: PDFString.of(m) } })
      );
    },
  },
  {
    // Built by hand: pdf-lib's own form code deletes XFA the moment it is used.
    name: 'XFA form data',
    plant: (d, _p, m) => {
      const xfa = stream(d, `<xdp><data>${m}</data></xdp>`, {});
      d.catalog.set(PDFName.of('AcroForm'), d.context.obj({ Fields: [], XFA: xfa }));
    },
  },
];
