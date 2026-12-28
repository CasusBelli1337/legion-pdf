// Takes every picture in docs/screenshots from the BUILT app, on the fictional
// documents of make-documents.mjs. Look at each picture before committing it.
//
//   npm run build
//   LP_NUM_THREADS=2 xvfb-run -a -s "-screen 0 1700x1100x24" \
//     node qa/screenshots/take-screenshots.mjs <outdir> [scene ...]
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeApp, launchApp } from '../release-proof/app.mjs';
import { redactTerms } from '../release-proof/flow-steps.mjs';
import { startFakeAnthropic } from './fake-anthropic.mjs';
import { ACCOUNT, NONPARTY } from './declaration.mjs';

/* global document, getSelection */

const [outArg, ...only] = process.argv.slice(2);
if (!outArg) throw new Error('Usage: take-screenshots.mjs <outdir> [scene ...]');
const OUT = path.resolve(outArg);
const WORK = mkdtempSync(path.join(tmpdir(), 'legion-pdf-screenshots-'));
const DOCS = path.join(WORK, 'documents');

const DECLARATION = '2026-12-08 Ashford v Meridian - Whitlock Decl ISO MSA.pdf';
const REVIEW = '2026-12-08 Ashford v Meridian - Whitlock Decl - review copy.pdf';
const PRODUCTION = 'Meridian production - vendor correspondence.pdf';
const EXHIBITS = ['Exhibit 1 - Supply Agreement.pdf', 'Exhibit 2 - Purchase Order 4471.pdf'];
const EMAILS = 'Exhibit 3 - Bexley and Whitlock emails.pdf';
const DESK = [DECLARATION, REVIEW, PRODUCTION, ...EXHIBITS];

const button = (page, name) => page.getByRole('button', { name, exact: true }).first();
const settle = (page, ms = 1200) => page.waitForTimeout(ms);
const inDocs = (names) => names.map((name) => path.join(DOCS, name));

async function open(names, { profile, theme = 'light' } = {}) {
  const work = path.join(WORK, profile ?? `profile-${Math.random().toString(36).slice(2)}`);
  const { app, page } = await launchApp(work, inDocs(names));
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1600, 1000)
  );
  await settle(page, 5000);
  if (theme === 'dark') await page.getByRole('button', { name: /dark/i }).first().click();
  if (names.length > 0) await tab(page, names[0], names);
  const shot = async (name) => {
    await dismissHint(page);
    await page.mouse.move(800, 992);
    await settle(page);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    process.stdout.write(`${name}.png\n`);
  };
  return { app, page, shot };
}

/** Tab names are cut in the middle, so a tab is found by its place. */
async function tab(page, name, names = DESK) {
  await page
    .getByRole('tab')
    .nth(Math.max(0, names.indexOf(name)))
    .click();
  await settle(page);
}

/** The one-time tip above the footer; closing it also leaves a paragraph being edited. */
async function dismissHint(page) {
  const gotIt = button(page, 'Got it');
  if (await gotIt.isVisible()) await gotIt.click();
}

async function goTo(page, number) {
  for (let at = 1; at < number; at += 1) await button(page, 'Next page').click();
  await settle(page);
}

async function tool(page, name) {
  await button(page, 'All tools').click();
  await page.getByText(name, { exact: true }).first().click();
  await settle(page);
}

const marked = (page) =>
  button(page, 'Redact')
    .click()
    .then(async () => {
      const box = page.getByPlaceholder('Find a term to mark');
      for (const term of [ACCOUNT, NONPARTY]) {
        await box.fill(term);
        await box.press('Enter');
        await page
          .getByRole('button', { name: /^Mark all/ })
          .first()
          .click();
        await settle(page);
      }
    });

/** Drags over the text of the page in view, from one phrase's start to another's end. */
async function selectFrom(page, first, last) {
  const [from, to] = await page.evaluate(
    (phrases) =>
      phrases.map((phrase, end) => {
        const spans = [...document.querySelectorAll('.textLayer span')];
        const span = spans.find((each) => each.textContent.includes(phrase));
        const box = span.getBoundingClientRect();
        return { x: end ? box.right - 2 : box.left + 2, y: box.top + box.height / 2 };
      }),
    [first, last]
  );
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  if (await page.evaluate(() => getSelection().isCollapsed)) throw new Error('nothing selected');
}

const SCENES = {
  async home() {
    const first = await open([...DESK, EMAILS], { profile: 'home' });
    await closeApp(first.app);
    const { app, shot } = await open([], { profile: 'home' });
    await shot('home-recent-files');
    return app;
  },
  async pleading() {
    const { app, page, shot } = await open(DESK);
    await shot('pleading-quick-tools');
    await button(page, 'Fit width').click();
    await tool(page, 'About Legion PDF');
    await shot('about');
    await goTo(page, 2);
    await button(page, 'All tools').click();
    await shot('all-tools');
    return app;
  },
  async edit() {
    const { app, page, shot } = await open(DESK);
    await button(page, 'Fit page').click();
    await goTo(page, 2);
    await page.getByRole('button', { name: /^Edit/ }).first().click();
    await settle(page, 2500);
    await dismissHint(page);
    await settle(page);
    const spot = await page
      .locator('.textLayer span', { hasText: 'As of the date of this declaration' })
      .first()
      .boundingBox();
    await page.mouse.click(spot.x + 60, spot.y + spot.height / 2);
    await shot('edit-text-outlines');
    return app;
  },
  async redact() {
    const { app, page, shot } = await open(DESK);
    await button(page, 'Fit width').click();
    await goTo(page, 2);
    await marked(page);
    await shot('redact-marks-pending');
    return app;
  },
  report: () => reportScene('light', DESK, 'redaction-report'),
  darkReport: () => reportScene('dark', [DECLARATION], 'dark-redaction-report'),
  async dark() {
    const { app, shot } = await open([DECLARATION], { theme: 'dark' });
    await shot('dark-pleading-quick-tools');
    return app;
  },
  async hidden() {
    const { app, page, shot } = await open(DESK);
    await tab(page, PRODUCTION);
    await button(page, 'Remove hidden information').click();
    await settle(page, 4000);
    await shot('remove-hidden-information');
    return app;
  },
  async bates() {
    const { app, page, shot } = await open(DESK);
    await tab(page, EXHIBITS[0]);
    await tool(page, 'Bates numbering');
    const prefix = page.getByLabel('Prefix', { exact: true });
    await prefix.fill('ASHFORD');
    await button(page, 'Apply Bates numbers').click();
    await settle(page, 3000);
    await tab(page, EXHIBITS[1]);
    await prefix.fill('ASHFORD');
    await shot('bates-continue-from');
    return app;
  },
  async combine() {
    const files = [DECLARATION, ...EXHIBITS, EMAILS];
    const { app, page, shot } = await open(files);
    await tool(page, 'Combine files');
    await button(page, 'Add open documents').click();
    await settle(page);
    await button(page, 'Combine 4 files').click();
    await settle(page, 4000);
    await button(page, 'Bookmarks').click();
    await settle(page);
    const divider = await page.getByRole('separator').last().boundingBox();
    await page.mouse.move(divider.x + divider.width / 2, 500);
    await page.mouse.down();
    await page.mouse.move(1218, 500, { steps: 8 });
    await page.mouse.up();
    await button(page, 'Fit width').click();
    await shot('combine-bookmarks');
    return app;
  },
  async comments() {
    const { app, page, shot } = await open([REVIEW]);
    await goTo(page, 2);
    await button(page, 'Comments').click();
    await shot('comments-summary');
    return app;
  },
  async cite() {
    const { app, page, shot } = await open(DESK);
    await goTo(page, 2);
    await selectFrom(page, 'testified at deposition', 'and correct copy of the relevant');
    await settle(page);
    await shot('copy-with-cite');
    return app;
  },
  async centurion() {
    const fake = await startFakeAnthropic();
    process.env.LIBRARIUS_DEV = '1';
    process.env.LIBRARIUS_DEV_ANTHROPIC_API_KEY = 'fictional-key';
    process.env.ANTHROPIC_BASE_URL = fake.url;
    const { app, page, shot } = await open([DECLARATION]);
    await button(page, 'Centurion AI assistant').click();
    const ask = async (question) => {
      await page.getByLabel('Ask about this document').fill(question);
      await page.keyboard.press('Enter');
      await settle(page, 2500);
    };
    await ask('How does the Bexley testimony help us?');
    await ask('Bates-number this for production.');
    await shot('centurion-answer');
    fake.close();
    return app;
  },
};

async function reportScene(theme, files, name) {
  const { app, page, shot } = await open(files, { theme });
  await redactTerms(page, [{ text: ACCOUNT }, { text: NONPARTY }], async () => undefined);
  await goTo(page, 2);
  await shot(name);
  return app;
}

mkdirSync(OUT, { recursive: true });
try {
  execFileSync('node', [path.join(import.meta.dirname, 'make-documents.mjs'), DOCS]);
  if (readdirSync(DOCS).length !== 6) throw new Error('Expected six fictional documents');
  const wanted = only.length > 0 ? only : Object.keys(SCENES);
  for (const name of wanted) await closeApp(await SCENES[name]());
} finally {
  rmSync(WORK, { recursive: true, force: true });
}
process.exit(0);
