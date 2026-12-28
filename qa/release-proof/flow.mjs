// The attorney's flow on one document, in the BUILT app, by real clicks:
// open, (make a scan searchable), search-and-redact two terms, apply, Remove
// hidden information with the ticks the app chose, Bates number, Save, close,
// reopen. Nothing here calls a core function; the only things answered from
// outside the window are the operating system's Open and Save As dialogs.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { answer, asked, closeApp, launchApp } from './app.mjs';
import { capturePages, inMemoryBytes, shownPageCount } from './capture.mjs';
import { applyBates, redactTerms, removeHiddenInformation } from './flow-steps.mjs';

// The functions handed to page.evaluate run inside the app's window.
/* global document */

const button = (page, name) => page.getByRole('button', { name, exact: true }).first();

async function waitForDocument(page) {
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-page]')].some(
        (element) =>
          element.offsetParent !== null && element.querySelector(':scope > canvas') !== null
      ),
    null,
    { timeout: 60000 }
  );
  await page.waitForTimeout(800);
}

/** A hint bar the app shows once per profile; an attorney reads it and presses Got it. */
export async function dismissHints(page) {
  const gotIt = button(page, 'Got it');
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
}

/** Recognize text through the app's own panel. False when the app cannot run it here. */
async function recognizeText(page, shot) {
  await button(page, 'All tools').click();
  await button(page, 'Recognize text (OCR)').click();
  const start = page.getByRole('button', { name: /^Recognize text on [\d,]+ pages?$/ }).first();
  try {
    await start.click({ timeout: 15000 });
    const done = button(page, 'Check again');
    // "Try again" is what the panel offers when recognition failed (no Tesseract on this machine).
    await done.or(button(page, 'Try again')).waitFor({ timeout: 240000 });
    if (!(await done.isVisible())) throw new Error('Text recognition failed.');
  } catch {
    await shot('ocr-could-not-run');
    return false;
  }
  await shot('ocr-done');
  await button(page, 'Close the tools pane').click();
  return true;
}

/** Opens the document; a scan is made searchable first, by the app or from the fallback file. */
async function openDocument(doc, workDir, record) {
  let session = await launchApp(workDir, [doc.file]);
  await waitForDocument(session.page);
  if (doc.ocr === undefined) return session;
  const shot = (name) =>
    session.page.screenshot({ path: path.join(workDir, 'shots', `${name}.png`) });
  if (await recognizeText(session.page, shot)) {
    record.ocr = "the app's own text recognition (Tesseract), run in this proof";
    return session;
  }
  await closeApp(session.app);
  record.ocr =
    'committed fixture with a text layer made earlier – the app could not run Tesseract here';
  session = await launchApp(workDir, [doc.ocr.fallback]);
  await waitForDocument(session.page);
  return session;
}

async function saveDocument(session, savedPath, record) {
  const { app, page } = session;
  await answer(app, 'save', savedPath);
  await button(page, 'Save').click();
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline && !existsSync(savedPath)) await page.waitForTimeout(250);
  await page.waitForFunction(() => /·\s*SAVED\s*$/im.test(document.body.innerText), null, {
    timeout: 30000,
  });
  record.questionsAtSave = await asked(app);
}

/** Close, launch again on the saved file, and take the pictures the app shows now. */
async function reopen(savedPath, workDir, record) {
  const session = await launchApp(workDir, [savedPath]);
  try {
    await waitForDocument(session.page);
    await dismissHints(session.page);
    record.pagesOut = await shownPageCount(session.page);
    const appDir = path.join(workDir, 'app');
    record.shownAfterReopen = await capturePages(session, record.pagesOut, appDir, 'reopened');
    await session.page.screenshot({ path: path.join(workDir, 'shots', '7-reopened.png') });
  } finally {
    await closeApp(session.app);
  }
}

/**
 * Runs the whole flow. Returns the record the attack and the report read:
 * what the app said at each step, the pictures it showed, and the file paths.
 */
export async function runFlow(doc, workDir) {
  mkdirSync(path.join(workDir, 'shots'), { recursive: true });
  const record = { id: doc.id, rounds: [] };
  const savedPath = path.join(workDir, `${doc.id}-saved.pdf`);
  const beforePath = path.join(workDir, `${doc.id}-before-save.pdf`);
  const appDir = path.join(workDir, 'app');
  const session = await openDocument(doc, workDir, record);
  const { page } = session;
  const shot = (name) => page.screenshot({ path: path.join(workDir, 'shots', `${name}.png`) });
  try {
    await dismissHints(page);
    record.pagesIn = await shownPageCount(page);
    record.shownAtOpen = await capturePages(session, record.pagesIn, appDir, 'opened');
    await shot('1-opened');
    record.rounds = await redactTerms(page, doc.terms, shot);
    const last = record.rounds.at(-1);
    if (!last.applied) {
      const said = last.nothingFound
        ? 'Search found neither term.'
        : last.text.replace(/\s+/g, ' ');
      throw new Error(
        `The redaction was not applied, so the flow stops here. The app said: ${said}`
      );
    }
    record.hidden = await removeHiddenInformation(page, shot);
    record.bates = await applyBates(page, shot);
    record.pagesBeforeSave = await shownPageCount(page);
    record.shownBeforeSave = await capturePages(
      session,
      record.pagesBeforeSave,
      appDir,
      'before-save'
    );
    writeFileSync(beforePath, await inMemoryBytes(page));
    await saveDocument(session, savedPath, record);
    await shot('6-saved');
  } catch (error) {
    // What the window looked like when the flow stopped: the first thing to read on a failure.
    await shot('failed-here').catch(() => undefined);
    throw error;
  } finally {
    await closeApp(session.app);
  }
  await reopen(savedPath, workDir, record);
  return { ...record, savedPath, beforePath };
}
