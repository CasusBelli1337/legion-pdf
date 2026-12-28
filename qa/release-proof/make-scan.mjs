// Fixture builder, run by hand (not by the proof): a "scanned" deposition.
// Three pages of the Word-made fictional transcript are drawn to grey pictures
// at 150 dpi, tilted a third of a degree and speckled the way a sheet-fed
// scanner leaves them, and wrapped in a PDF with NO text layer.
//
//   node qa/release-proof/make-scan.mjs        (needs pdftoppm)
//
// Output: qa/release-proof/fixtures/deposition-scan.pdf (committed).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { encodePng, readPnm } from './pixels.mjs';

const HERE = import.meta.dirname;
const SOURCE = path.resolve(HERE, '../fixtures/word-export/deposition-word.pdf');
const OUT = path.join(HERE, 'fixtures/deposition-scan.pdf');
const PAGES = 3;
const DPI = 150;
const TILT = (0.3 * Math.PI) / 180;

/** The same speckle every time: a small linear congruential generator. */
function speckle(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function scanLook(image, seed) {
  const { width, height } = image;
  const grey = Buffer.alloc(width * height, 255);
  const [cos, sin] = [Math.cos(TILT), Math.sin(TILT)];
  const random = speckle(seed);
  const sample = (x, y) =>
    x < 0 || y < 0 || x >= width || y >= height ? 255 : image.rgb[(y * width + x) * 3];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sx = cos * (x - width / 2) - sin * (y - height / 2) + width / 2;
      const sy = sin * (x - width / 2) + cos * (y - height / 2) + height / 2;
      const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
      const [fx, fy] = [sx - x0, sy - y0];
      const value =
        sample(x0, y0) * (1 - fx) * (1 - fy) +
        sample(x0 + 1, y0) * fx * (1 - fy) +
        sample(x0, y0 + 1) * (1 - fx) * fy +
        sample(x0 + 1, y0 + 1) * fx * fy;
      // Paper is never pure white, and one pixel in three thousand is a fleck.
      const paper = Math.min(value, 246);
      // Sixteen grey levels, as a scanner's "text" setting saves them (and a third of the bytes).
      grey[y * width + x] = random() < 1 / 3000 ? 119 : Math.round(paper / 17) * 17;
    }
  }
  return grey;
}

const work = mkdtempSync(path.join(tmpdir(), 'release-proof-scan-'));
try {
  const pdf = await PDFDocument.create();
  for (let page = 1; page <= PAGES; page += 1) {
    const stem = path.join(work, `p${page}`);
    execFileSync('pdftoppm', [
      '-r',
      String(DPI),
      '-gray',
      '-f',
      String(page),
      '-l',
      String(page),
      '-singlefile',
      SOURCE,
      stem,
    ]);
    const image = readPnm(readFileSync(`${stem}.pgm`));
    const png = encodePng(image.width, image.height, scanLook(image, page * 7919), 1);
    const embedded = await pdf.embedPng(png);
    const sheet = pdf.addPage([(image.width / DPI) * 72, (image.height / DPI) * 72]);
    sheet.drawImage(embedded, { x: 0, y: 0, width: sheet.getWidth(), height: sheet.getHeight() });
  }
  pdf.setProducer('Fictional sheet-fed scanner');
  pdf.setCreator('Fictional scan station 3');
  pdf.setCreationDate(new Date('2026-08-20T17:12:00Z'));
  pdf.setModificationDate(new Date('2026-08-20T17:12:00Z'));
  writeFileSync(OUT, await pdf.save());
  process.stdout.write(`wrote ${OUT} (${PAGES} pages)\n`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
