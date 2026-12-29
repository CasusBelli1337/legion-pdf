/* global document */
// Real-app proof that a box drawn on a page wider than page 1 lands where it was drawn.
//
//   npm run build && xvfb-run -a node qa/mixed-width-proof.mjs [work-dir]
//
// Page 1 is a letter sheet, page 2 a sheet twice as wide, page 3 a narrow one. On each
// a box is dragged over a word where the PICTURE of the page shows it (at a zoom where
// page 2 does not fit and is squeezed into the window), the marks are applied, and the saved copy must be black over that word and not beside it.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { answer, closeApp, launchApp } from './release-proof/app.mjs';

const work = resolve(process.argv[2] ?? resolve(import.meta.dirname, 'output/mixed-width-proof'));
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const failures = [];
const check = (held, line) => {
  process.stdout.write(`${held ? 'PASS' : 'FAIL'}  ${line}\n`);
  if (!held) failures.push(line);
};

const SIZE = 16;
const PAGES = [
  { width: 612, height: 792, word: 'Violet', x: 400, y: 600 },
  { width: 1224, height: 792, word: 'Quillfeather', x: 1050, y: 640 },
  { width: 300, height: 792, word: 'Dune', x: 200, y: 560 },
];
const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
for (const page of PAGES) {
  const sheet = doc.addPage([page.width, page.height]);
  sheet.drawText(page.word, { x: page.x, y: page.y, size: SIZE, font });
  sheet.drawText('Nothing here is marked', { x: 30, y: 300, size: SIZE, font });
  page.wide = font.widthOfTextAtSize(page.word, SIZE);
}
const file = resolve(work, 'mixed.pdf');
writeFileSync(file, await doc.save());

/** How black the page is inside `area` (points from the lower left), 0 to 1. */
function blackIn(pdf, number, { width, height }, area) {
  const out = resolve(work, `p${number}`);
  execFileSync('pdftoppm', [
    '-r',
    '72',
    '-gray',
    '-f',
    `${number}`,
    '-l',
    `${number}`,
    '-singlefile',
    pdf,
    out,
  ]);
  const bytes = readFileSync(`${out}.pgm`);
  const [, w, h] = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(bytes.toString('latin1', 0, 40)).map(Number);
  const pixels = bytes.subarray(bytes.length - w * h);
  let black = 0;
  let all = 0;
  for (let y = Math.ceil(height - area.y - area.height); y < height - area.y; y += 1)
    for (let x = Math.ceil(area.x); x < area.x + area.width; x += 1) {
      all += 1;
      if (pixels[Math.floor((y * h) / height) * w + Math.floor((x * w) / width)] < 40) black += 1;
    }
  return black / all;
}

const { app, page } = await launchApp(work, [file]);
const button = (name) => page.getByRole('button', { name }).first();
const sheetOf = (number) => page.locator(`[data-page="${number}"]:has(canvas)`).first();

async function drawOver(number, { width, height, word, x, y, wide }) {
  await page.locator('input[aria-label*="age"]').first().fill(`${number}`);
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    ([n, w]) => document.querySelector(`[data-page="${n}"] .textLayer`)?.textContent?.includes(w),
    [number, word],
    { timeout: 30_000 }
  );
  await page.waitForTimeout(600);
  const shown = await sheetOf(number).boundingBox();
  const [sx, sy] = [shown.width / width, shown.height / height];
  const squeezed = Math.abs(sx / sy - 1) > 0.01;
  process.stdout.write(
    `      page ${number}: shown ${sx.toFixed(3)} by ${sy.toFixed(3)}${squeezed ? ' SQUEEZED' : ''}\n`
  );
  const at = (px, py) => [shown.x + px * sx, shown.y + (height - py) * sy];
  // The far end can be scrolled out of sight sideways.
  const view = await page.evaluate(() => ({ w: document.documentElement.clientWidth }));
  if (at(x + wide, y)[0] > view.w - 60) throw new Error(`Page ${number}: the word is not in view.`);
  await page.mouse.move(...at(x - 4, y - 5));
  await page.mouse.down();
  await page.mouse.move(...at(x + wide / 2, y + 6), { steps: 4 });
  await page.mouse.move(...at(x + wide + 4, y + SIZE + 1), { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(work, `drawn-${number}.png`) });
}

try {
  await button(/^Redact/).click();
  // A zoom of the attorney's own, at which page 2 is wider than the window.
  await button('Fit page').click();
  await page.waitForTimeout(400);
  await button('Zoom in').click();
  await page.waitForTimeout(400);
  await button('Draw a box on the page').click();
  for (const [index, sheet] of PAGES.entries()) await drawOver(index + 1, sheet);
  const saved = resolve(work, 'redacted.pdf');
  await answer(app, 'save', saved);
  await button(/^Redact and destroy/).click();
  const dialog = page.locator('[role=dialog]');
  await dialog.waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await dialog.getByRole('button', { name: 'Destroy and redact', exact: true }).click();
  await button('Mark something else')
    .or(button('Back to the marks'))
    .first()
    .waitFor({ timeout: 180_000 });
  await page.screenshot({ path: resolve(work, 'report.png') });
  check(await button('Mark something else').isVisible(), 'the redaction was applied');
  await button('Save').click();
  for (let wait = 0; wait < 60 && !existsSync(saved); wait += 1) await page.waitForTimeout(500);
  check(existsSync(saved), 'the redacted copy was saved');
  for (const [index, sheet] of PAGES.entries()) {
    const over = { x: sheet.x, y: sheet.y - 2, width: sheet.wide, height: SIZE };
    const black = blackIn(saved, index + 1, sheet, over);
    check(
      black > 0.97,
      `page ${index + 1}: the bar is over the word (${Math.round(black * 100)}% black)`
    );
    const beside = blackIn(saved, index + 1, sheet, { ...over, x: over.x - over.width - 12 });
    check(
      beside < 0.02,
      `page ${index + 1}: and not beside it (${Math.round(beside * 100)}% black)`
    );
  }
} catch (error) {
  await page.screenshot({ path: resolve(work, 'stopped.png') }).catch(() => undefined);
  check(false, `stopped: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await closeApp(app);
}
process.stdout.write(`RESULT: ${failures.length === 0 ? 'PASS' : 'FAIL'}\n`);
process.exit(failures.length === 0 ? 0 : 1);
