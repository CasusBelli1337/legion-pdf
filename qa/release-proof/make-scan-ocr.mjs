// Fixture builder, run by hand (not by the proof): the scanned deposition with
// the text layer Legion PDF's own text recognition gives it. The proof uses
// this file only on a machine where the app cannot run Tesseract.
//
//   npm run build
//   xvfb-run -a node qa/release-proof/make-scan-ocr.mjs     (needs tesseract)
//
// Output: qa/release-proof/fixtures/deposition-scan-ocr.pdf (committed).
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { answer, closeApp, launchApp } from './app.mjs';

const HERE = import.meta.dirname;
const SCAN = path.join(HERE, 'fixtures/deposition-scan.pdf');
const OUT = path.join(HERE, 'fixtures/deposition-scan-ocr.pdf');

const work = mkdtempSync(path.join(tmpdir(), 'release-proof-ocr-'));
const { app, page } = await launchApp(work, [SCAN]);
const button = (name) => page.getByRole('button', { name, exact: true }).first();
try {
  await page.waitForSelector('[data-page] > canvas', { timeout: 60000 });
  await button('All tools').click();
  await button('Recognize text (OCR)').click();
  await page.getByRole('button', { name: /^Recognize text on [\d,]+ pages?$/ }).click();
  await button('Check again').waitFor({ timeout: 240000 });
  rmSync(OUT, { force: true });
  await answer(app, 'save', OUT);
  await button('Save As').click();
  for (let waited = 0; waited < 30000 && !existsSync(OUT); waited += 250) {
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1000);
  process.stdout.write(existsSync(OUT) ? `wrote ${OUT}\n` : 'FAILED: nothing was saved\n');
} finally {
  await closeApp(app);
  rmSync(work, { recursive: true, force: true });
}
process.exit(existsSync(OUT) ? 0 : 1);
