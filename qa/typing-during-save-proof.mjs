// Built-app proof: type a second digit while Save is waiting for the field write.
//
//   npm run build
//   LP_NUM_THREADS=2 xvfb-run -a node qa/typing-during-save-proof.mjs

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { closeApp, launchApp } from './release-proof/app.mjs';

const FIELD = 'amount';
const output = resolve(import.meta.dirname, 'output');
mkdirSync(output, { recursive: true });
const work = mkdtempSync(resolve(output, 'typing-during-save-'));
const file = resolve(work, 'Fictional form.pdf');

async function makeForm() {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([612, 792]);
  sheet.drawText('Amount', { x: 72, y: 710 });
  const list = pdf.getForm().createDropdown('Color');
  list.addOptions(['red', 'green', 'blue']);
  list.addToPage(sheet, { x: 72, y: 600, width: 180, height: 26 });
  pdf.getForm().createTextField('Note').addToPage(sheet, { x: 72, y: 560, width: 180, height: 26 });
  pdf.getForm().createTextField(FIELD).addToPage(sheet, { x: 72, y: 674, width: 180, height: 26 });
  // A form of some length takes a moment to come back after a save.
  for (let page = 2; page <= 40; page += 1) {
    pdf.addPage([612, 792]).drawText(`Fictional schedule, page ${page}`, { x: 72, y: 710 });
  }
  writeFileSync(file, await pdf.save());
}

async function holdFirstFieldReply(app) {
  await app.evaluate(({ ipcMain }) => {
    const channel = 'ops:fillForm';
    const real = ipcMain._invokeHandlers.get(channel);
    if (real === undefined) throw new Error('The app did not register its form-writing handler.');
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    globalThis.typingProof = { entered: entered.promise, release: release.resolve };
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (event, ...args) => {
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, real);
      const result = await real(event, ...args);
      entered.resolve(args[1].values);
      await release.promise;
      return result;
    });
  });
}

async function diskValue() {
  const pdf = await PDFDocument.load(readFileSync(file));
  return pdf.getForm().getTextField(FIELD).getText();
}

function pass(line) {
  process.stdout.write(`PASS  ${line}\n`);
}

async function prove(app, page) {
  const field = page.locator(`.annotationLayer input[name="${FIELD}"]`);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const unsaved = page.getByRole('tab', { name: /unsaved changes/i });
  await field.press('5');
  await holdFirstFieldReply(app);
  await save.click();
  const values = await app.evaluate(async () => {
    const timeout = AbortSignal.timeout(15_000);
    return Promise.race([
      globalThis.typingProof.entered,
      new Promise((_, reject) =>
        timeout.addEventListener('abort', () => reject(new Error('Save did not write the field.')))
      ),
    ]);
  });
  assert.deepEqual(values, [{ name: FIELD, value: '5' }]);
  const outgoing = await field.elementHandle();
  await field.press('End');
  await field.press('0');
  assert.equal(await field.inputValue(), '50');
  pass('Typed 0 after Save wrote 5 and while the field reply was held.');
  await app.evaluate(() => globalThis.typingProof.release());

  await page.waitForFunction((input) => !input.isConnected, outgoing);
  await page.locator('[data-working]').waitFor({ state: 'detached' });
  assert.equal(await diskValue(), '5');
  pass('The first save put 5 in the file.');
  assert.equal(await field.inputValue(), '50');
  pass('The redrawn field still shows 50.');
  assert.equal(await unsaved.count(), 1);
  pass('The tab still shows unsaved changes.');

  await save.click();
  await unsaved.waitFor({ state: 'detached' });
  assert.equal(await diskValue(), '50');
  pass('The second save put 50 in the file and cleared the unsaved mark.');
}

const RUN = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Save, one more key, save again at once, and take that key back. */
async function proveCorrection(app, page, gap) {
  const field = page.locator(`.annotationLayer input[name="${FIELD}"]`);
  await field.fill('');
  await page.keyboard.type('q60');
  await saveFromMenu(app);
  await page.waitForTimeout(gap);
  await page.keyboard.press('9');
  await saveFromMenu(app);
  await page.keyboard.press('Backspace');
  await page.locator('[data-working]').waitFor({ state: 'detached' });
  await page.waitForTimeout(1500);
  assert.equal(await field.inputValue(), 'q60');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('tab', { name: /unsaved changes/i }).waitFor({ state: 'detached' });
  assert.equal(await diskValue(), 'q60');
  pass(`A correction during a second save, ${gap} ms after the first, stands.`);
}

/** Keys at a steady pace straight through a save; the field is never clicked again. */
async function proveThrough(app, page, delay) {
  const field = page.locator(`.annotationLayer input[name="${FIELD}"]`);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await field.fill('');
  await field.press('S');
  const typing = page.keyboard.type(RUN, { delay });
  await saveFromMenu(app);
  await typing;
  await page.locator('[data-working]').waitFor({ state: 'detached' });
  await page.waitForTimeout(1500);
  assert.equal(await field.inputValue(), `S${RUN}`);
  pass(`A key every ${delay} ms through a save: every one is in the field.`);
  await save.click();
  await page.getByRole('tab', { name: /unsaved changes/i }).waitFor({ state: 'detached' });
  assert.equal(await diskValue(), `S${RUN}`);
  pass('And in the file after the next save.');
}

function saveFromMenu(app) {
  return app.evaluate(({ Menu }) => {
    const items = Menu.getApplicationMenu().items.flatMap((each) => each.submenu?.items ?? []);
    items.find((each) => each.label.replace('&', '') === 'Save').click();
  });
}

/** Saved with the keyboard still in a field: nothing is unsaved after it, and later answers count. */
async function proveInPlace(app, page) {
  const unsaved = page.getByRole('tab', { name: /unsaved changes/i });
  const field = page.locator(`.annotationLayer input[name="${FIELD}"]`);
  const note = page.locator('.annotationLayer input[name="Note"]');
  const list = page.locator('.annotationLayer select[name="Color"]');
  await field.fill('');
  await field.press('7');
  await saveFromMenu(app);
  await unsaved.waitFor({ state: 'detached' });
  await page.waitForTimeout(1500);
  assert.equal(await unsaved.count(), 0);
  assert.equal(await diskValue(), '7');
  pass('Saved from the menu with the cursor in the field: nothing is left unsaved.');

  await list.focus();
  await list.selectOption('green');
  await saveFromMenu(app);
  await unsaved.waitFor({ state: 'detached' });
  await page.waitForTimeout(1500);
  await field.fill('71');
  await note.fill('Fictional');
  await list.selectOption('blue');
  await saveFromMenu(app);
  await unsaved.waitFor({ state: 'detached' });
  await page.waitForTimeout(1500);
  assert.equal(await field.inputValue(), '71');
  assert.equal(await note.inputValue(), 'Fictional');
  const form = (await PDFDocument.load(readFileSync(file))).getForm();
  assert.equal(form.getTextField(FIELD).getText(), '71');
  assert.equal(form.getTextField('Note').getText(), 'Fictional');
  assert.deepEqual(form.getDropdown('Color').getSelected(), ['blue']);
  pass('Answers given after a save made from a list are on screen and in the file.');
}

await makeForm();
const { app, page } = await launchApp(work, [file]);
try {
  await prove(app, page);
  await proveInPlace(app, page);
  for (const gap of [30, 60, 90, 150]) await proveCorrection(app, page, gap);
  for (const delay of [60, 25, 8]) await proveThrough(app, page, delay);
  process.stdout.write('RESULT: PASS\n');
} catch (error) {
  process.stderr.write(`RESULT: FAIL  ${error.stack}\n`);
  process.exitCode = 1;
} finally {
  await app.evaluate(() => globalThis.typingProof?.release());
  await closeApp(app);
}
