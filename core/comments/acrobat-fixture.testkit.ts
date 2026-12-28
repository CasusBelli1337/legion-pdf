/**
 * A page commented the way Acrobat writes comments, for the interop tests and
 * the live check: literal strings, dates with a time-zone offset, rich text
 * (/RC) beside /Contents, a sticky note answered by a reply (/IRT, /RT /R) and a
 * reply to that reply, a highlight with a second piece grouped to it
 * (/RT /Group), a text box, a rectangle, and two annotations that are NOT
 * comments (a link and a form field). Fictional people only.
 *
 * Imports nothing but pdf-lib, so it can also be bundled and run on its own to
 * write the PDF the live app opens.
 */

import { PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import type { PDFDict, PDFPage, PDFRef } from 'pdf-lib';

const RICH = (text: string): string =>
  '<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" ' +
  'xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/" xfa:APIVersion="Acrobat:23.8.0" ' +
  `xfa:spec="2.0.2"><p dir="ltr">${text}</p></body>`;

export const ACROBAT = {
  stickyText: 'Please confirm the closing date with Meridian.',
  replyText: 'Confirmed by phone, Dec 2.',
  replyToReplyText: 'Thanks – noted in the file.',
  highlightText: 'Is ten days realistic?',
  freeText: 'Exhibit 4',
  squareText: 'Signature block is missing a date.',
  richOnlyText: 'See paragraph 7 & schedule B',
} as const;

/** Acrobat writes plain ASCII as a literal string and anything else as UTF-16 with a byte-order mark. */
function acrobatText(text: string): PDFString | PDFHexString {
  return /^[\x20-\x7e]*$/.test(text) ? PDFString.of(text) : PDFHexString.fromText(text);
}

interface Base {
  subtype: string;
  rect: [number, number, number, number];
  author?: string;
  contents?: string;
  rich?: string;
  extra?: Record<string, unknown>;
}

function annotation(
  document: PDFDocument,
  page: PDFPage,
  base: Base
): { ref: PDFRef; dict: PDFDict } {
  const dict = document.context.obj({
    Type: 'Annot',
    Subtype: base.subtype,
    Rect: base.rect,
    F: 4,
    P: page.ref,
    ...(base.extra ?? {}),
  });
  if (base.contents !== undefined) dict.set(PDFName.of('Contents'), acrobatText(base.contents));
  if (base.rich !== undefined) dict.set(PDFName.of('RC'), PDFString.of(RICH(base.rich)));
  if (base.author !== undefined) dict.set(PDFName.of('T'), PDFString.of(base.author));
  dict.set(PDFName.of('M'), PDFString.of("D:20261201103000-08'00'"));
  dict.set(PDFName.of('CreationDate'), PDFString.of("D:20261201102500-08'00'"));
  dict.set(PDFName.of('NM'), PDFString.of(`acro-${base.subtype}-${base.rect.join('-')}`));
  const ref = document.context.register(dict);
  page.node.addAnnot(ref);
  return { ref, dict };
}

function withPopup(document: PDFDocument, page: PDFPage, parent: { ref: PDFRef; dict: PDFDict }) {
  const popup = annotation(document, page, {
    subtype: 'Popup',
    rect: [420, 600, 600, 700],
    extra: { Parent: parent.ref, Open: false },
  });
  parent.dict.set(PDFName.of('Popup'), popup.ref);
}

function notesAndReplies(document: PDFDocument, page: PDFPage) {
  const note = annotation(document, page, {
    subtype: 'Text',
    rect: [500, 700, 520, 720],
    author: 'Dana Whitlock',
    contents: ACROBAT.stickyText,
    rich: ACROBAT.stickyText,
    extra: { Name: 'Comment', Subj: PDFString.of('Sticky Note'), C: [1, 1, 0], F: 28 },
  });
  withPopup(document, page, note);
  const reply = annotation(document, page, {
    subtype: 'Text',
    rect: [500, 700, 520, 720],
    author: 'Daniel R. Ashford',
    contents: ACROBAT.replyText,
    rich: ACROBAT.replyText,
    extra: { IRT: note.ref, RT: 'R', Name: 'Comment', F: 28 },
  });
  withPopup(document, page, reply);
  annotation(document, page, {
    subtype: 'Text',
    rect: [500, 700, 520, 720],
    author: 'Dana Whitlock',
    contents: ACROBAT.replyToReplyText,
    extra: { IRT: reply.ref, RT: 'R', Name: 'Comment', F: 28 },
  });
  return note;
}

function markup(document: PDFDocument, page: PDFPage) {
  const highlight = annotation(document, page, {
    subtype: 'Highlight',
    rect: [72, 640, 300, 652],
    author: 'Dana Whitlock',
    contents: ACROBAT.highlightText,
    rich: ACROBAT.highlightText,
    extra: { QuadPoints: [72, 652, 300, 652, 72, 640, 300, 640], C: [1, 0.819, 0], CA: 1 },
  });
  withPopup(document, page, highlight);
  annotation(document, page, {
    subtype: 'Highlight',
    rect: [72, 624, 180, 636],
    extra: { IRT: highlight.ref, RT: 'Group', QuadPoints: [72, 636, 180, 636, 72, 624, 180, 624] },
  });
  annotation(document, page, {
    subtype: 'FreeText',
    rect: [400, 740, 520, 760],
    author: 'Dana Whitlock',
    contents: ACROBAT.freeText,
    extra: { DA: PDFString.of('0 0 1 rg /Helv 12 Tf') },
  });
  const square = annotation(document, page, {
    subtype: 'Square',
    rect: [60, 80, 300, 140],
    author: 'Ana Núñez',
    rich: ACROBAT.richOnlyText.replace('&', '&amp;'),
    extra: { C: [1, 0, 0] },
  });
  square.dict.set(PDFName.of('T'), PDFHexString.fromText('Ana Núñez'));
  annotation(document, page, {
    subtype: 'Circle',
    rect: [320, 80, 400, 140],
    author: 'Ana Núñez',
    contents: ACROBAT.squareText,
  });
  return highlight;
}

function notComments(document: PDFDocument, page: PDFPage): void {
  annotation(document, page, {
    subtype: 'Link',
    rect: [72, 50, 200, 62],
    extra: { A: { S: 'URI', URI: PDFString.of('https://example.com') } },
  });
  annotation(document, page, {
    subtype: 'Widget',
    rect: [300, 50, 400, 62],
    extra: { FT: 'Tx', T: PDFString.of('Client name') },
  });
}

export interface AcrobatFixture {
  bytes: Uint8Array;
  noteId: string;
  highlightId: string;
}

const idOf = (ref: PDFRef): string => `${ref.objectNumber}-${ref.generationNumber}`;

export async function acrobatCommentedPdf(): Promise<AcrobatFixture> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.TimesRoman);
  const page = document.addPage([612, 792]);
  page.drawText('Payment shall be made by wire transfer within ten days of closing,', {
    x: 72,
    y: 642,
    size: 11,
    font,
  });
  page.drawText('time being of the essence.', { x: 72, y: 626, size: 11, font });
  const note = notesAndReplies(document, page);
  const highlight = markup(document, page);
  notComments(document, page);
  document.addPage([612, 792]).drawText('Second page – no comments.', { x: 72, y: 700, font });
  return { bytes: await document.save(), noteId: idOf(note.ref), highlightId: idOf(highlight.ref) };
}
