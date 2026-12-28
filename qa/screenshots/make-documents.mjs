// node qa/screenshots/make-documents.mjs <outdir>
// Writes the FICTIONAL documents shown in docs/screenshots: every party, firm, bank,
// street, town and number is invented.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeDeclaration } from './declaration.mjs';
import { annotate, PDFString } from './pleading.mjs';
import { makeAgreement, makePurchaseOrder, makeEmails, makeProduction } from './exhibits.mjs';

const out = process.argv[2];
mkdirSync(out, { recursive: true });

async function write(name, pdfPromise, check) {
  const pdf = await pdfPromise;
  if (check) check(pdf);
  const bytes = await pdf.save();
  if (bytes.byteLength < 1000) throw new Error(`${name}: suspiciously small`);
  writeFileSync(join(out, name), bytes);
  process.stdout.write(`${name}: ${pdf.getPageCount()} pages, ${bytes.byteLength} bytes\n`);
}

function addReview(pdf) {
  const page = pdf.getPage(1);
  const note = (rect, text, author) =>
    annotate(pdf, page, {
      Subtype: 'Text',
      Rect: rect,
      Open: false,
      Name: 'Comment',
      Contents: PDFString.of(text),
      T: PDFString.of(author),
      C: [1, 0.85, 0],
      M: PDFString.of("D:20261209101500-08'00'"),
    });
  note(
    [556, 690, 576, 710],
    'Confirm the wire date against the bank statement before we file.',
    'H. Kastrup'
  );
  note([556, 545, 576, 565], 'Add the line cite: Bexley 47:3-9.', 'R. Ostrander');
  const quads = (x1, y1, x2, y2) => [x1, y2, x2, y2, x1, y1, x2, y1];
  annotate(pdf, page, {
    Subtype: 'Highlight',
    Rect: [108, 535, 540, 554],
    C: [1, 0.92, 0.3],
    QuadPoints: quads(108, 536, 540, 553),
    Contents: PDFString.of('Key admission. Lead with this in the reply.'),
    T: PDFString.of('H. Kastrup'),
    M: PDFString.of("D:20261209102000-08'00'"),
  });
}

const PREFIX = '2026-12-08 Ashford v Meridian';
await write(`${PREFIX} - Whitlock Decl ISO MSA.pdf`, makeDeclaration());
await write(`${PREFIX} - Whitlock Decl - review copy.pdf`, makeDeclaration(), addReview);
await write('Exhibit 1 - Supply Agreement.pdf', makeAgreement());
await write('Exhibit 2 - Purchase Order 4471.pdf', makePurchaseOrder());
await write('Exhibit 3 - Bexley and Whitlock emails.pdf', makeEmails());
await write('Meridian production - vendor correspondence.pdf', makeProduction());
