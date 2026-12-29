import { answer } from '../release-proof/app.mjs';
import { readWithPdfjs } from '../release-proof/pdfjs-read.mjs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const WORD = /[\p{L}\p{N}]+/gu;
const WORD_PARTS = /^word\/(document|footnotes|endnotes)\.xml$/;
const LINE_NUMBERS = Array.from({ length: 28 }, (_, index) => String(index + 1)).join(' ');

function words(text) {
  return text.normalize('NFKC').match(WORD) ?? [];
}

function frequencies(items) {
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

function differences(expected, actual) {
  return [...new Set([...expected.keys(), ...actual.keys()])].flatMap((word) => {
    const wanted = expected.get(word) ?? 0;
    const recorded = actual.get(word) ?? 0;
    return recorded === wanted ? [] : [`${word}=${recorded}/${wanted}`];
  });
}

/** The scanned PDF has no text layer to read. Recognize a reference copy using the OCR panel. */
async function recognizeSource({ app, page }, output) {
  await button(page, 'All tools').click();
  await button(page, 'Recognize text (OCR)').click();
  const panel = page.getByRole('region', { name: 'Recognize text (OCR)', exact: true });
  await panel.getByRole('button', { name: /^Recognize text on [\d,]+ pages?$/ }).click();
  const done = button(panel, 'Check again');
  const problem = panel.getByRole('alert');
  await done.or(problem).waitFor({ timeout: 240_000 });
  if (await problem.isVisible()) throw new Error(await problem.innerText());
  await answer(app, 'save', output);
  await button(page, 'Save As').click();
  await page
    .getByRole('tab', { name: path.basename(output), exact: true, selected: true })
    .waitFor();
  return readFile(output);
}

function isStamp({ text, y, height }) {
  return (y > 0.95 && /^MERIDIAN\d{6}$/.test(text)) || (height > 0.08 && text === 'CONFIDENTIAL');
}

// The pleading fixtures put their line grid and running furniture in fixed bands.
// The stamped fixture intentionally drops its Bates stamp and diagonal watermark.
function sourceRole(run, stamped) {
  const { x, y } = run;
  if (stamped && isStamp(run)) return 'decoration';
  if (y > 0.91) {
    if (!stamped && y < 0.94 && x > 0.5 && x < 0.6) return 'folio';
    return 'footer';
  }
  if (x < (stamped ? 0.1 : 0.16)) return 'grid';
  return 'body';
}

function footerWords(text) {
  return words(text.replace(/\bPage \d+ of\b/g, 'Page [PAGE] of')).join(' ');
}

function checkFurniture(name, parts, source, check) {
  const headers = parts.filter((part) => part.name.startsWith('word/header'));
  const grids = headers
    .flatMap((part) => part.paragraphs.map((text) => words(text).join(' ')))
    .filter(Boolean);
  check(
    grids.length > 0 && grids.every((grid) => grid === LINE_NUMBERS),
    `${name} pleading line-number grid`
  );
  const footers = parts.filter((part) => part.name.startsWith('word/footer'));
  const lines = footers.map((part) =>
    part.paragraphs.map(footerWords).filter((text) => text && text !== 'PAGE')
  );
  const expected = new Set(source.map(footerWords).filter(Boolean));
  const actual = new Set(lines.flat());
  const matches = differences(frequencies(expected), frequencies(actual));
  const noDuplicates = lines.every((part) => part.length === new Set(part).size);
  check(
    expected.size > 0 && matches.length === 0 && noDuplicates,
    `${name} running footer words (${matches.length} differences)`
  );
}

export function checkWords(name, { pages }, docx, check) {
  const pleading = name.startsWith('pleading-');
  const stamped = name === 'pleading-stamped.pdf';
  const classified = pages.map((page) =>
    page.runs.map((run) => ({ ...run, role: pleading ? sourceRole(run, stamped) : 'body' }))
  );
  const sourcePages = classified.map((runs) =>
    words(
      runs
        .filter((run) => run.role === 'body')
        .map((run) => run.text)
        .join(' ')
    )
  );
  const actual = docx.parts
    .filter((part) => WORD_PARTS.test(part.name))
    .flatMap((part) => part.paragraphs.flatMap(words));
  const expected = sourcePages.flat();
  const mismatch = differences(frequencies(expected), frequencies(actual));
  const details = mismatch.length ? `: ${mismatch.slice(0, 12).join(', ')}` : '';
  check(
    sourcePages.length > 0 && sourcePages.every((page) => page.length > 0) && mismatch.length === 0,
    `${name} body words (${actual.length}/${expected.length} across ${sourcePages.length} source pages, ${mismatch.length} differences${details})`
  );
  if (pleading)
    checkFurniture(
      name,
      docx.parts,
      classified
        .flat()
        .filter((run) => run.role === 'footer')
        .map((run) => run.text),
      check
    );
}

export async function sourceText(session, name, bytes, work) {
  const source = await readWithPdfjs(bytes);
  if (name !== 'pleading-scan.pdf') return source;
  if (source.pages.some((page) => page.runs.length > 0)) {
    throw new Error('The bare scan fixture has a text layer.');
  }
  const output = path.join(work, 'pleading-scan-reference.pdf');
  const reference = await recognizeSource(session, output);
  const recognized = await readWithPdfjs(reference);
  if (recognized.pageCount !== source.pageCount) {
    throw new Error(
      `The OCR reference has ${recognized.pageCount} pages for a ${source.pageCount}-page scan.`
    );
  }
  return recognized;
}
