// npm run build, then LP_NUM_THREADS=2 xvfb-run -a -s "-screen 0 1400x1000x24" npm run word:gate
import { mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { closeApp, launchApp } from './release-proof/app.mjs';
import { exportWord, openPdf } from './word-export-proof.mjs';
import { readDocx } from './word-export/gate-docx.mjs';
import { checkScanLines } from './word-export/gate-scan-lines.mjs';
import { checkWords, sourceText } from './word-export/gate-words.mjs';
import {
  checkHidden,
  checkUntouched,
  decodePng,
  fingerprint,
  pictureControls,
} from './word-export/gate-pictures.mjs';

const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'word-export');
const OUTPUT = path.join(import.meta.dirname, 'output', 'word-gate');
// Which pictures go into Word is as in 0.10.2. The next release leaves out what the page hides:
// `npm run word:gate -- --next` checks that rule, and is expected to fail until then.
const NEXT = process.argv.includes('--next');
// Fingerprints of the pictures a released build wrote. Run with `--record` on that build only.
const RELEASED = path.join(import.meta.dirname, 'word-export', 'released-pictures.json');
const recording = process.argv.includes('--record') ? {} : null;
const released = recording ?? JSON.parse(await readFile(RELEASED, 'utf8'));
const EXPECTED_PICTURES = {
  'pleading-distilled.pdf': 0,
  'pleading-scan.pdf': 0,
  'pleading-scan-ocr.pdf': 0,
  'pleading-stamped.pdf': 0,
  'pleading-word.pdf': 0,
  'pleading-word-bookmarks.pdf': 0,
  'pictures-visible.pdf': 4,
  'pictures-hidden.pdf': NEXT ? 2 : 4,
  'scan-lines.pdf': 0,
};

let passed = 0;
let failed = 0;
function check(ok, message) {
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${message.replace(/\s*\n\s*/g, ' ')}\n`);
  if (ok) passed += 1;
  else failed += 1;
}

async function runExport(session, work, file, bytes = null) {
  const name = path.basename(file);
  const output = path.join(work, name.replace(/\.pdf$/, '.docx'));
  await openPdf(session, file);
  try {
    const { message } = await exportWord(session, output);
    check(true, `${name} export (${message})`);
    const docx = await readDocx(session.page, output);
    if (bytes !== null) {
      const source = await sourceText(session, name, bytes, work);
      const count = Number(message.match(/\(([\d,]+) pages?\)$/)[1].replace(/,/g, ''));
      check(count === source.pageCount, `${name} pages (${count}/${source.pageCount})`);
      checkWords(name, source, docx, check);
    }
    return docx;
  } finally {
    const closed =
      name === 'pleading-scan.pdf' ? /^Close pleading-scan(?:-reference)?\.pdf$/ : `Close ${name}`;
    await session.page.getByRole('button', { name: closed, exact: true }).click();
  }
}

async function checkPictures(session, work, name, bytes, docx) {
  if (NEXT && name === 'pictures-hidden.pdf')
    return checkHidden([...docx.media.values()].map(decodePng), check);
  if (recording) recording[name] = docx.placed.map(fingerprint);
  const controls = await pictureControls(bytes, (name) => path.join(work, `control-${name}.pdf`));
  for (const control of controls) {
    const { placed, media } = await runExport(session, work, control.file);
    control.media = placed.length === 1 && media.size === 1 ? placed[0] : null;
    check(
      Boolean(control.media),
      `picture ${control.name} control has one picture (${placed.length} placed, ${media.size} media files)`
    );
  }
  checkUntouched(docx.placed.map(decodePng), controls, released[name], check);
}

async function checkFixture(session, work, name, count) {
  const file = path.join(FIXTURES, name);
  const bytes = await readFile(file);
  const docx = await runExport(session, work, file, bytes);
  check(
    docx.placed.length === count && docx.media.size === count && docx.unused === 0,
    `${name} pictures (${docx.placed.length} placed, ${docx.media.size} media files, ${docx.unused} unused, expected ${count})`
  );

  if (count > 0) await checkPictures(session, work, name, bytes, docx);
  if (name === 'scan-lines.pdf') {
    checkScanLines(docx.parts.find((part) => part.name === 'word/document.xml').xml, check);
  }
}

/** The gate judges a build, so a build older than the source would answer for other code. */
async function refuseStaleBuild() {
  const root = path.resolve(import.meta.dirname, '..');
  // A build that broke off part-way leaves one half newer than the other.
  const halves = ['out/main/index.js', 'out/renderer/index.html'].map((file) =>
    path.join(root, file)
  );
  const built = Math.min(
    ...(await Promise.all(halves.map((file) => stat(file)))).map((f) => f.mtimeMs)
  );
  for (const dir of ['core', 'electron', 'shared', 'src']) {
    for (const entry of await readdir(path.join(root, dir), { recursive: true })) {
      if (!/\.(tsx?|css)$/.test(entry) || /\.test(kit)?\.ts/.test(entry)) continue;
      const { mtimeMs } = await stat(path.join(root, dir, entry));
      if (mtimeMs > built)
        throw new Error(`${dir}/${entry} is newer than the build. Run npm run build first.`);
    }
  }
}

async function main() {
  await refuseStaleBuild();
  const names = await readdir(FIXTURES);
  for (const name of names.filter((name) => /^pleading.*\.pdf$/.test(name))) {
    if (!Object.hasOwn(EXPECTED_PICTURES, name))
      throw new Error(`Missing picture expectation for ${name}`);
  }
  await mkdir(OUTPUT, { recursive: true });
  const work = await mkdtemp(path.join(OUTPUT, 'run-'));
  process.stdout.write(`Exports in ${work}\n`);
  const session = await launchApp(work);
  try {
    for (const [name, count] of Object.entries(EXPECTED_PICTURES)) {
      try {
        await checkFixture(session, work, name, count);
      } catch (error) {
        check(false, `${name} ${error.message}`);
      }
    }
  } finally {
    await closeApp(session.app);
  }
}

await main().catch((error) => check(false, error.message));
if (recording) await writeFile(RELEASED, JSON.stringify(recording, null, 2) + '\n');
process.stdout.write(`RESULT  ${passed} passed, ${failed} failed\n`);
process.exitCode = failed > 0 ? 1 : 0;
