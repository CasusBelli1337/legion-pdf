/* global document, window */
// Real-app proof that nothing is marked on a page that has not been redrawn.
//
//   npm run build && xvfb-run -a node qa/redraw-proof.mjs [work-dir]
//
// Two pages so dense that drawing one takes seconds. They are swapped, and then
// Undo puts them back; while the old page still stands on screen the script
// draws boxes on it, and in a second round selects its words and presses Redact.
// No press that began on the old page may make a mark; the first box drawn once
// the page is right must. Exit 0 only when both held AND the old page was
// really caught on screen: a run too fast to catch it proves nothing.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { _electron as electron } from 'playwright-core';

const APP_DIR = resolve(fileURLToPath(import.meta.url), '../..');
const work = resolve(process.argv[2] ?? resolve(APP_DIR, 'qa/output/redraw-proof'));
const LINES = 60_000;

async function densePdf(path) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const word of ['Violet', 'Dune']) {
    const page = doc.addPage([612, 792]);
    page.drawText(`${word} statement of the record`, { x: 72, y: 730, size: 14, font });
    let lines = '0.2 w 0.6 G ';
    for (let i = 0; i < LINES; i += 1) {
      const x = 40 + ((i * 7) % 530);
      const y = 40 + ((i * 13) % 600);
      lines += `${x} ${y} m ${x + 40} ${y + ((i * 3) % 50)} l S `;
    }
    page.node.addContentStream(doc.context.register(doc.context.flateStream(lines)));
  }
  writeFileSync(path, await doc.save());
}

rmSync(resolve(work, 'udata'), { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const file = resolve(work, 'dense.pdf');
await densePdf(file);
const app = await electron.launch({
  executablePath: resolve(APP_DIR, 'node_modules/electron/dist/electron'),
  args: [
    '--no-sandbox',
    '--disable-gpu',
    `--user-data-dir=${resolve(work, 'udata')}`,
    APP_DIR,
    file,
  ],
  timeout: 30_000,
});
const page = await app.firstWindow();
const failures = [];
const check = (held, line) => {
  process.stdout.write(`${held ? 'PASS' : 'FAIL'}  ${line}\n`);
  if (!held) failures.push(line);
};
const button = (name) => page.getByRole('button', { name }).first();
const waitForWord = (word) =>
  page.waitForFunction(
    (want) => document.querySelector('[data-page="1"] .textLayer')?.textContent?.startsWith(want),
    word,
    { timeout: 60_000 }
  );
const marks = async () => {
  const text = await page.locator('body').innerText();
  return text.includes('Nothing is marked yet') ? 0 : (text.match(/Page \d+ –/g) ?? []).length;
};

/** Where page 1's first line is on screen: the same line on both pages. */
async function lineBox() {
  const box = await page.locator('.textLayer span').first().boundingBox();
  if (box === null) throw new Error('No first line on screen.');
  return box;
}

async function swapPages() {
  const thumbs = page.locator('[data-page][draggable=true]');
  const [one, two] = [await thumbs.nth(0).boundingBox(), await thumbs.nth(1).boundingBox()];
  await page.mouse.move(one.x + 40, one.y + 40);
  await page.mouse.down();
  await page.mouse.move(two.x + 40, two.y + 40, { steps: 6 });
  await page.mouse.move(two.x + 40, two.y + two.height - 3, { steps: 4 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await waitForWord('Dune');
}

/** Presses across the first line until one makes a mark; what stood there at each press. */
async function pressUntilMarked(box, afterDrag) {
  const presses = [];
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    await page.mouse.move(box.x + 1, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height - 1, { steps: 3 });
    await page.mouse.up();
    await afterDrag?.();
    const shown = await page.evaluate(() => window.wordAtPress);
    const made = (await marks()) > 0;
    presses.push({ shown, made });
    if (made) return presses;
    await page.waitForTimeout(40);
  }
  return presses;
}

/** Undo the swap and press at once. Page 1 goes from "Dune" back to "Violet". */
async function round(name, prepare, afterDrag) {
  await swapPages();
  await prepare();
  const box = await lineBox();
  await button(/^Undo/).click();
  const presses = await pressUntilMarked(box, afterDrag);
  const old = presses.filter(({ shown }) => shown !== 'Violet');
  check(old.length > 0, `${name}: the old page was caught on screen (${old.length} presses)`);
  check(!old.some(({ made }) => made), `${name}: no press on the old page made a mark`);
  check(presses.at(-1)?.made === true, `${name}: a press on the redrawn page makes one`);
  await page.screenshot({ path: resolve(work, `${name.replaceAll(' ', '-')}.png`) });
}

try {
  await page.waitForLoadState('domcontentloaded');
  await waitForWord('Violet');
  // What page 1 says at the very moment of each press on it, before the app hears of the press.
  await page.evaluate(() => {
    const note = (event) => {
      if (!event.target.closest?.('[data-page="1"]') || event.target.closest('[role=menu]')) return;
      const text = document.querySelector('[data-page="1"] .textLayer')?.textContent ?? '';
      window.wordAtPress = text.split(' ')[0];
    };
    window.addEventListener('pointerdown', note, { capture: true });
  });
  await button(/^Redact/).click();
  if ((await page.locator('[data-page][draggable=true]').count()) === 0)
    await page.mouse.click(await page.evaluate(() => window.innerWidth - 22), 104);
  await page.locator('[data-page][draggable=true]').nth(1).waitFor();

  await round('a drawn box', () => button('Draw a box on the page').click());

  // Clear, stop drawing, and do the same with a text selection and its Redact row.
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => document.body.innerText.includes('Nothing is marked yet'));
  await round(
    'selected words',
    async () => {
      const drawing = page.getByRole('button', { name: /Stop drawing|Drawing/ });
      if ((await drawing.count()) > 0) await drawing.first().click();
    },
    async () => {
      const row = page.locator('[role=menu] button', { hasText: /^Redact$/ }).first();
      const isThere = await row.waitFor({ timeout: 700 }).then(
        () => true,
        () => false
      );
      if (isThere) await row.click({ timeout: 1500 }).catch(() => undefined);
    }
  );
} catch (error) {
  await page.screenshot({ path: resolve(work, 'stopped.png') }).catch(() => undefined);
  check(false, `stopped: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => undefined);
}
process.stdout.write(`RESULT: ${failures.length === 0 ? 'PASS' : 'FAIL'}\n`);
process.exit(failures.length === 0 ? 0 : 1);
