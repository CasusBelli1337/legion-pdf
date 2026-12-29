// Deterministic 300 dpi Letter scan with an OCR-style text layer. Requires poppler.
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import {
  PDFDocument,
  StandardFonts,
  TextRenderingMode,
  beginText,
  endText,
  grayscale,
  popGraphicsState,
  pushGraphicsState,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
} from 'pdf-lib';
import { encodePng, readPnm } from '../release-proof/pixels.mjs';

const OUTPUT = new URL('../fixtures/word-export/scan-lines.pdf', import.meta.url);
const LETTER = [612, 792];
const DPI = 300;
const [WIDTH, HEIGHT] = LETTER.map((pt) => (pt * DPI) / 72);
const EPOCH = new Date('2000-01-01T00:00:00Z');
const TEXT = [
  ['Bramble Fen Record of Filed Materials', 80.16, 104.16, 14],
  ['Bramble Fen Studio', 82.08, 160.32, 12],
  ['Petitioner', 82.08, 180.24, 12],
  ['v. Juniper Quay Works', 82.08, 200.16, 12],
  ['Case Number', 262.08, 160.32, 12],
  ['Docket Register', 262.08, 180.24, 12],
  ['Fictional Filing', 262.08, 200.16, 12],
  ['Filed inventory noted', 80.16, 274.56, 11.5],
  ['Clerk verified copies', 80.16, 321.12, 12],
  ['Sample', 88.08, 397.92, 12],
  ['Status', 196.08, 397.92, 12],
  ['Reed', 88.08, 433.92, 12],
  ['Checked', 196.08, 433.92, 12],
  ['Register complete for this fictional docket', 80.16, 520.08, 12],
];

// Top-left coordinates, points, then thickness in native pixels. The fine
// grey lines are readable at 300 dpi and can fade when redrawn at 200 dpi.
const LEVEL = [
  [80.16, 212.16, 169.92, 3, 0],
  [80.16, 276, 99.36, 1, 132],
  [80.16, 322.8, 101.04, 2, 155],
  ...[374.16, 410.16, 446.16].map((y) => [80.16, y, 216, 3, 0]),
];
const UPRIGHT = [
  [250.08, 140.16, 72, 3],
  ...[80.16, 188.16, 296.16].map((x) => [x, 374.16, 72, 3]),
];

function inkText(page, font, rendering) {
  const key = page.node.newFontDictionary(font.name, font.ref);
  page.pushOperators(
    pushGraphicsState(),
    beginText(),
    setTextRenderingMode(rendering),
    ...TEXT.flatMap(([text, x, y, size]) => [
      setFontAndSize(key, size),
      setTextMatrix(1, 0, 0, 1, x, LETTER[1] - y),
      showText(font.encodeText(text)),
    ]),
    endText(),
    popGraphicsState()
  );
}

const pixel = (pt) => Math.round((pt * DPI) / 72);

async function scannedInk() {
  const type = await PDFDocument.create({ updateMetadata: false });
  const font = await type.embedFont(StandardFonts.TimesRoman);
  inkText(type.addPage(LETTER), font, TextRenderingMode.Fill);
  const bitmap = execFileSync('pdftoppm', ['-r', String(DPI), '-gray', '-singlefile', '-'], {
    input: await type.save(),
    maxBuffer: 2 * WIDTH * HEIGHT,
  });
  const { width, height, rgb } = readPnm(bitmap);
  if (width !== WIDTH || height !== HEIGHT)
    throw new Error(`Unexpected scan size ${width}×${height}`);
  const grey = Buffer.alloc(WIDTH * HEIGHT);
  for (let i = 0; i < grey.length; i += 1) grey[i] = rgb[i * 3];
  for (const [left, top, length, thickness, value] of LEVEL) {
    const x = pixel(left);
    const y = pixel(top);
    for (let row = y; row < y + thickness; row += 1) {
      grey.fill(value, row * WIDTH + x, row * WIDTH + x + pixel(length));
    }
  }
  for (const [left, top, length, thickness] of UPRIGHT) {
    const x = pixel(left);
    const y = pixel(top);
    for (let row = y; row < y + pixel(length); row += 1) {
      grey.fill(0, row * WIDTH + x, row * WIDTH + x + thickness);
    }
  }
  return encodePng(WIDTH, HEIGHT, grey, 1);
}

function stamp(page) {
  // An opaque filing-mark imitation on an otherwise empty corner, well clear of the rules.
  page.drawRectangle({ x: 448, y: 602, width: 54, height: 23, color: grayscale(0.85) });
  // Outlined FILED lettering leaves the searchable layer identical on both pages.
  page.drawSvgPath(
    'M 0 8 V 0 H 5 M 0 4 H 4 M 8 0 H 12 M 10 0 V 8 M 8 8 H 12 M 15 0 V 8 H 20 M 28 0 H 23 V 8 H 28 M 23 4 H 27 M 31 0 H 34 L 37 2 V 6 L 34 8 H 31 Z',
    { x: 456, y: 617, borderColor: grayscale(0.3), borderWidth: 0.8 }
  );
  page.drawLine({
    start: { x: 453, y: 585 },
    end: { x: 499, y: 585 },
    thickness: 0.5,
    color: grayscale(0),
  });
}

const pdf = await PDFDocument.create({ updateMetadata: false });
pdf.setProducer('Fictional Bramble Fen scan station');
pdf.setCreationDate(EPOCH);
pdf.setModificationDate(EPOCH);
const image = await pdf.embedPng(await scannedInk());
const font = await pdf.embedFont(StandardFonts.TimesRoman);
for (const overlay of [false, true]) {
  const page = pdf.addPage(LETTER);
  page.drawImage(image, { x: 0, y: 0, width: LETTER[0], height: LETTER[1] });
  inkText(page, font, TextRenderingMode.Invisible);
  if (overlay) stamp(page);
}
await writeFile(OUTPUT, await pdf.save());
