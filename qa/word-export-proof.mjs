// Drives the Export panel in the built app. Build first, then run with a display:
// LP_NUM_THREADS=2 xvfb-run -a -s "-screen 0 1400x1000x24" node qa/word-export-proof.mjs [pdf] [out.docx]
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { answer, closeApp, launchApp } from './release-proof/app.mjs';

const say = (line) => process.stdout.write(line + '\n');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const PLAN_TIMEOUT = 5 * 60_000;
const EXPORT_TIMEOUT = 15 * 60_000;

export async function openPdf({ app, page }, file) {
  await answer(app, 'open', [file]);
  await button(page, 'Open').click();
  await page.getByRole('tab', { name: path.basename(file), exact: true, selected: true }).waitFor();
}

async function waitForResult(success, error, timeout) {
  await success.or(error).waitFor({ timeout });
  if (await error.isVisible()) throw new Error(await error.innerText());
}

export async function exportWord({ app, page }, output, beforeExport = async () => {}) {
  const panel = page.getByRole('region', { name: 'Export or convert', exact: true });
  if (!(await panel.isVisible())) await page.locator('[data-toolbar-entry="Convert"]').click();
  await panel.getByRole('radio', { name: /^Word document\b/ }).click();
  await panel.getByText('Looking at the document…', { exact: true }).waitFor({
    state: 'hidden',
    timeout: PLAN_TIMEOUT,
  });
  await beforeExport(panel);

  const error = panel.getByRole('alert');
  await answer(app, 'save', output);
  await button(panel, 'Choose where to save…').click();
  await waitForResult(button(panel, 'Change…'), error, 30_000);
  await panel.getByRole('button', { name: /^Export [\d,]+ pages? as Word document$/ }).click();

  const receipt = panel.getByText(/^Wrote .+ \([\d,]+ pages?\)$/);
  await waitForResult(receipt, error, EXPORT_TIMEOUT);
  const message = await receipt.innerText();
  if (!message.startsWith(`Wrote ${path.basename(output)} (`)) throw new Error(message);
  const { size } = await stat(output);
  if (size === 0) throw new Error(`${output} is empty.`);
  return { message, size };
}

async function main() {
  const [
    ,
    ,
    fixture = 'qa/fixtures/word-export/pleading-word.pdf',
    output = 'qa/output/word-export/app-export.docx',
  ] = process.argv;
  const out = path.resolve(output);
  const root = path.resolve('qa/output/word-export');
  await mkdir(root, { recursive: true });
  const work = await mkdtemp(path.join(root, 'proof-'));
  await mkdir(path.dirname(out), { recursive: true });
  await rm(out, { force: true });

  const session = await launchApp(work, [path.resolve(fixture)]);
  try {
    const started = Date.now();
    const receipt = await exportWord(session, out, async (panel) => {
      say(`Plan ready after ${Date.now() - started} ms`);
      const lines = (await panel.innerText()).split('\n');
      say(
        `Plan lines ${JSON.stringify(lines.filter((line) => /detected|scanned|Bates|numbers/i.test(line)))}`
      );
      await session.page.screenshot({ path: path.join(work, '01-plan.png') });
    });
    say(receipt.message);
    say(`Output ${out} (${receipt.size} bytes)`);
  } finally {
    try {
      await session.page.screenshot({ path: path.join(work, '02-result.png') });
    } finally {
      await closeApp(session.app);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    process.stderr.write(`Export proof failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
