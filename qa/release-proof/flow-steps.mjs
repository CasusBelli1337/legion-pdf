// The three jobs in the middle of the flow – Redact, Remove hidden
// information, Bates numbering – each done through its own panel, and each
// returning the words the app put on screen so the report can hold the app to
// them.

// The functions handed to page.evaluate run inside the app's window.
/* global document */

/** An attorney told "copies left – search again" searches again; not for ever. */
const MAX_ROUNDS = 3;
export const BATES_PREFIX = 'LGN';

const button = (page, name) => page.getByRole('button', { name, exact: true }).first();
const SEARCHABLE = 'Keep the redacted pages searchable';
const SEARCH_BOX = 'input[type=search][placeholder="Find a term to mark"]';

async function searchAndMark(page, term) {
  await page.locator(SEARCH_BOX).fill(term);
  await page.locator(SEARCH_BOX).press('Enter');
  await page.waitForTimeout(400);
  await page
    .getByRole('button', { name: 'Searching', exact: true })
    .waitFor({ state: 'detached', timeout: 120000 });
  const said = await page.evaluate((selector) => {
    const section = document.querySelector(selector).parentElement.parentElement;
    return section.innerText;
  }, SEARCH_BOX);
  const match = /([\d,]+) instances? on [\d,]+ pages?\./.exec(said);
  const found = match === null ? 0 : Number(match[1].replace(/,/g, ''));
  if (found > 0)
    await page
      .getByRole('button', { name: /^Mark all [\d,]+ instances?$/ })
      .first()
      .click();
  return { term, found, said: said.replace(/\n+/g, ' | ') };
}

/** Presses the destroy button and answers the app's own "are you sure" – recording what it disclosed. */
async function applyMarks(page) {
  await page
    .getByRole('button', { name: /^Redact and destroy [\d,]+ marks?$/ })
    .first()
    .click();
  const dialog = page.locator(
    '[role=dialog][aria-label="Permanently destroy the marked content?"]'
  );
  await dialog.waitFor({ timeout: 60000 });
  // The "also in this file" list is filled in a moment after the question appears.
  await page.waitForTimeout(1500);
  const consent = await dialog.evaluate((element) => ({
    text: element.innerText,
    ticks: [...element.querySelectorAll('input[type=checkbox]')].map((box) => ({
      label: box.closest('label')?.innerText ?? '',
      checked: box.checked,
    })),
  }));
  await dialog.getByRole('button', { name: 'Destroy and redact', exact: true }).click();
  return consent;
}

async function redactionReport(page) {
  const done = button(page, 'Mark something else');
  const failed = button(page, 'Back to the marks');
  await done.or(failed).waitFor({ timeout: 600000 });
  const applied = await done.isVisible();
  // The whole pane (PanelBody): the button is pinned under the report, not inside it.
  const text = await (applied ? done : failed).evaluate(
    (element) => element.closest('.min-h-full').innerText
  );
  if (applied && !/redact/i.test(text)) throw new Error('The redaction report was not read.');
  let left = 0;
  for (const match of text.matchAll(/: ([\d,]+) cop(?:y|ies) left that you did not mark/g)) {
    left += Number(match[1].replace(/,/g, ''));
  }
  return { applied, text, left };
}

/**
 * On a machine where the app cannot run text recognition, it refuses the
 * redaction and tells the attorney to try again with "Keep the redacted pages
 * searchable" turned off. The proof does as it is told, once, and says so.
 */
async function applyAsPicturesIfToldTo(page, report) {
  if (report.applied || !report.text.includes(SEARCHABLE)) return report;
  await button(page, 'Back to the marks').click();
  await page.getByLabel(SEARCHABLE).uncheck();
  await applyMarks(page);
  return { ...(await redactionReport(page)), searchableOff: report.text.split('\n')[1] ?? '' };
}

const FIELD_REFUSAL = /form fields? .*no mark covers/s;

/** The field names the refusal puts in curly quotes. */
function refusedFields(text) {
  return [...text.matchAll(/“([^”]+)”/g)].map((match) => match[1]);
}

/**
 * A filled-in field that shows a marked term stops the redaction, and the app
 * names the field. The proof does what the app says: back to the marks, the
 * whole page in view, "Draw a box on the page", and a box dragged over each
 * named field with the mouse. Then it applies again.
 */
async function coverFieldsIfToldTo(page, report) {
  if (report.applied || !FIELD_REFUSAL.test(report.text)) return report;
  const names = refusedFields(report.text.split('no mark covers')[0] ?? '');
  await button(page, 'Back to the marks').click();
  await button(page, 'Fit page').click();
  await page.waitForTimeout(800);
  await button(page, 'Draw a box on the page').click();
  const drawn = [];
  for (const name of names) {
    const field = page.locator(`.annotationLayer [name="${name}"]`).first();
    if ((await field.count()) === 0) continue;
    await field.scrollIntoViewIfNeeded();
    const box = await field.boundingBox();
    if (box === null) continue;
    await page.mouse.move(box.x - 3, box.y - 3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    await page.mouse.move(box.x + box.width + 3, box.y + box.height + 3, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    drawn.push(name);
  }
  await button(page, 'Stop drawing boxes').click();
  await applyMarks(page);
  return { ...(await redactionReport(page)), fieldsCovered: drawn, fieldRefusal: report.text };
}

/**
 * Search each term, mark every instance, destroy. When the report says copies
 * were left unmarked (words that only became searchable once the page was a
 * picture – a filled-in form field), search again in the redacted copy.
 */
export async function redactTerms(page, terms, shot) {
  const rounds = [];
  await button(page, 'Redact').click();
  await page.locator(SEARCH_BOX).waitFor({ timeout: 15000 });
  for (let round = 1; round <= MAX_ROUNDS; round += 1) {
    const gotIt = button(page, 'Got it');
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
    const searches = [];
    for (const term of terms) searches.push(await searchAndMark(page, term.text));
    await shot(`2-marked-round-${round}`);
    if (searches.every((search) => search.found === 0)) {
      rounds.push({ round, searches, applied: false, left: 0, nothingFound: true });
      break;
    }
    const consent = await applyMarks(page);
    const first = await applyAsPicturesIfToldTo(page, await redactionReport(page));
    const report = await coverFieldsIfToldTo(page, first);
    await shot(`3-redacted-round-${round}`);
    rounds.push({ round, searches, consent, ...report });
    if (!report.applied || report.left === 0) break;
    await button(page, 'Mark something else').click();
    await page.locator(SEARCH_BOX).waitFor({ timeout: 15000 });
  }
  return rounds;
}

/** One tick box of the checklist, as the attorney reads it. */
function readChecklist(strip) {
  return [...strip.querySelectorAll('li label')].map((label) => {
    const [name, note] = label.querySelector(':scope > span').children;
    return {
      label: name.childNodes[0]?.textContent ?? '',
      aside: name.querySelector('span')?.textContent ?? '',
      note: note?.textContent ?? '',
      checked: label.querySelector('input').checked,
    };
  });
}

/**
 * Remove hidden information, leaving every tick exactly as the app set it.
 * When there is nothing to choose (only properties to clear) the app removes
 * them and shows the receipt at once, with no checklist.
 */
export async function removeHiddenInformation(page, shot) {
  await button(page, 'Remove hidden information').click();
  const strip = page.locator('[role=status]', {
    has: page.getByRole('button', { name: 'Remove', exact: true }),
  });
  const receipt = page.locator('[role=status]', {
    hasText: 'Remove hidden information: what changed',
  });
  await strip.or(receipt).first().waitFor({ timeout: 600000 });
  const asked = await strip.isVisible();
  const offered = asked ? await strip.evaluate((element) => element.innerText) : '';
  const checklist = asked ? await strip.evaluate(readChecklist) : [];
  if (asked) {
    await shot('4-hidden-checklist');
    await strip.getByRole('button', { name: 'Remove', exact: true }).click();
  }
  await receipt.waitFor({ timeout: 600000 });
  const said = await receipt.evaluate((element) => element.innerText);
  await shot('4-hidden-receipt');
  await receipt.getByRole('button', { name: 'Close', exact: true }).click();
  return { offered, checklist, receipt: said };
}

/** Bates numbers on every page, with the panel's own defaults and one prefix. */
export async function applyBates(page, shot) {
  await button(page, 'All tools').click();
  await button(page, 'Bates numbering').click();
  await page.getByLabel('Prefix', { exact: true }).fill(BATES_PREFIX);
  await button(page, 'Apply Bates numbers').click();
  const status = page.locator('[role=status]', { hasText: /^Stamped / }).first();
  await status.waitFor({ timeout: 300000 });
  const said = await status.evaluate((element) => element.innerText.split('\n')[0]);
  await shot('5-bates');
  await button(page, 'Close the tools pane').click();
  const pages = /on ([\d,]+) pages?/.exec(said);
  return { said, pages: pages === null ? 0 : Number(pages[1].replace(/,/g, '')) };
}
