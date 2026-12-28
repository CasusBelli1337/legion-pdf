/**
 * Pages that are hard for a search mark to land on, made by real producers and
 * by hand, for qa/search-marks.sh. Fictional text only.
 *
 *   node qa/make-search-fixtures.mjs        # writes out/qa/search-fixtures/*.pdf
 *
 * - chrome-typeset.pdf       Chrome print-to-PDF: justified text, a small-caps
 *                            heading, two columns, ligatures, letter-spacing,
 *                            curly quotes, non-breaking hyphens, turned text
 * - libreoffice-typeset.pdf  the same page through LibreOffice
 * - chrome-turned-page.pdf   the Chrome page with /Rotate 90
 * - operators.pdf            hand-written content stream: character and word
 *                            spacing, horizontal scaling, TJ kerning, rise, text
 *                            at 30 and 90 degrees, text inside a form XObject,
 *                            and a Type 3 font
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';

const OUT = path.join(import.meta.dirname, '..', 'out', 'qa', 'search-fixtures');

const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: letter; margin: 1in }
body { font-family: "Liberation Serif", "Times New Roman", serif; font-size: 12pt; line-height: 1.5 }
h1 { font-variant: small-caps; font-size: 15pt; text-align: center; letter-spacing: 0.5pt }
p.just { text-align: justify; hyphens: auto }
div.cols { column-count: 2; column-gap: 0.4in; text-align: justify }
p.spaced { letter-spacing: 2pt; word-spacing: 6pt }
p.sans { font-family: "Liberation Sans", Arial, sans-serif; font-style: italic }
span.turned { display: inline-block; transform: rotate(-25deg); transform-origin: left; margin: 30pt 0 40pt 40pt }
</style></head><body lang="en">
<h1>Declaration of Perrin Vale in Support of Ashford Holdings</h1>
<p class="just">I, Perrin Vale, declare that the official affidavit filed by Meridian Fabrication
Corp. in the Superior Court of California is, to the best of my knowledge, a fluffy and
inefficient piece of work. Halverson Dynamics, Inc. signed the supply agreement on
March 9, 2026, and the first shipment of rolled steel was due within sixty days of that
signature. Meridian’s chief financial officer, Rowan O’Brien, told me that the
“difficult” shipment would be final by the fifteenth of the following month.</p>
<div class="cols"><p>Witness Marisol Quintero-Ferreira testified that the affiliated offices in
Sacramento and Fresno kept separate ledgers. Her taxpayer number 545‑45‑6789 appears on
the wire confirmation, and the confirmation itself was produced as ASH000412. The
self‑employed driver, Teodoro Winterbourne, signed for the delivery at the loading dock and
kept the waffle‑patterned packing slip in his office filing cabinet until the audit.</p></div>
<p class="spaced">CONFIDENTIAL – SUBJECT TO PROTECTIVE ORDER</p>
<p class="sans">Affirmed and filed: Winterbourne Freight, 412 Imaginary Avenue, Suite 9.</p>
<span class="turned">Received by Perrin Vale</span>
</body></html>`;

function chrome(html, pdf) {
  execFileSync(
    'google-chrome',
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--no-pdf-header-footer',
      `--print-to-pdf=${pdf}`,
      `file://${html}`,
    ],
    { stdio: 'ignore', timeout: 120_000 }
  );
}

function libreoffice(html, pdf) {
  execFileSync(
    'soffice',
    [
      '--headless',
      '--convert-to',
      'pdf:writer_web_pdf_Export',
      '--outdir',
      path.dirname(pdf),
      html,
    ],
    { stdio: 'ignore', timeout: 180_000 }
  );
}

async function turnedPage(source, target) {
  const document = await PDFDocument.load(readFileSync(source));
  for (const page of document.getPages()) page.setRotation(degrees(90));
  writeFileSync(target, await document.save());
}

/** A Type 3 face with two box-shaped glyphs, A and B, each 600 units wide. */
function type3Font(document) {
  const glyph = (inset) =>
    document.context.register(
      document.context.flateStream(`600 0 d0 ${inset} 0 ${500 - inset} 700 re f`)
    );
  return document.context.register(
    document.context.obj({
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, -200, 600, 800],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      CharProcs: { A: glyph(50), B: glyph(120) },
      Encoding: { Type: 'Encoding', Differences: [65, PDFName.of('A'), PDFName.of('B')] },
      FirstChar: 65,
      LastChar: 66,
      Widths: [600, 600],
    })
  );
}

const OPERATORS = `
BT /F1 14 Tf 72 720 Td (Plain line for Ashford Holdings) Tj ET
BT /F1 14 Tf 2.5 Tc 72 690 Td (Character spacing Quintero) Tj ET
BT /F1 14 Tf 0 Tc 9 Tw 72 660 Td (Word spacing moves every blank Winterbourne) Tj ET
BT /F1 14 Tf 0 Tw 60 Tz 72 630 Td (Horizontal scaling sixty percent Halverson) Tj ET
BT /F1 14 Tf 150 Tz 72 600 Td (Scaled wide Meridian) Tj ET
BT /F1 14 Tf 100 Tz 72 570 Td [(Ker) -350 (ned) 400 ( apart ) -900 (Perrin) 120 ( Vale)] TJ ET
BT /F1 14 Tf 72 540 Td (Raised ) Tj 6 Ts (Sacramento) Tj 0 Ts ( lowered ) Tj -4 Ts (Fresno) Tj ET
BT /F1 14 Tf 0.866 0.5 -0.5 0.866 100 400 Tm (Turned thirty degrees Ashford) Tj ET
BT /F1 14 Tf 0 1 -1 0 560 300 Tm (Sideways ninety degrees Meridian) Tj ET
BT /F1 14 Tf 16 TL 72 330 Td (First line Vale) ' (Second line Quintero) ' ET
q 1.2 0 0 1.2 60 200 cm /Fm1 Do Q
BT /T3 20 Tf 72 150 Td (ABBA) Tj 80 0 Td (BAB) Tj ET
`;

async function operatorPage(target) {
  const document = await PDFDocument.create();
  const page = document.addPage([612, 792]);
  const helvetica = await document.embedFont(StandardFonts.Helvetica);
  const form = document.context.register(
    document.context.flateStream(
      'BT /F1 12 Tf 10 10 Td (Inside a reusable graphic Winterbourne) Tj ET',
      {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 400, 40],
        Resources: { Font: { F1: helvetica.ref } },
      }
    )
  );
  page.node.set(
    PDFName.of('Resources'),
    document.context.obj({
      Font: { F1: helvetica.ref, T3: type3Font(document) },
      XObject: { Fm1: form },
    })
  );
  page.node.set(
    PDFName.of('Contents'),
    document.context.register(document.context.flateStream(OPERATORS))
  );
  writeFileSync(target, await document.save());
}

mkdirSync(OUT, { recursive: true });
const html = path.join(OUT, 'typeset.html');
writeFileSync(html, HTML);
chrome(html, path.join(OUT, 'chrome-typeset.pdf'));
try {
  libreoffice(html, path.join(OUT, 'typeset.pdf'));
  writeFileSync(
    path.join(OUT, 'libreoffice-typeset.pdf'),
    readFileSync(path.join(OUT, 'typeset.pdf'))
  );
} catch (error) {
  console.warn('LibreOffice did not make its copy:', error.message);
}
await turnedPage(path.join(OUT, 'chrome-typeset.pdf'), path.join(OUT, 'chrome-turned-page.pdf'));
await operatorPage(path.join(OUT, 'operators.pdf'));
process.stdout.write(`Wrote the search fixtures to ${OUT}\n`);
