// The picture checks. Four questions, each answered page by page:
//   1. Does the app show the reopened file exactly as it showed it before Save?
//   2. Does each other reader draw the saved file exactly as it draws the
//      document the app held just before Save?
//   3. Do the readers agree with the app, and with each other, about the page?
//   4. Apart from the black boxes and the Bates number, is every page what it
//      was when it was opened – nothing a reader saw taken away, nothing added?
// Method and tolerances are explained in docs/references/release-proof.md.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { exactDiff, perceptualDiff, toPng } from './pixels.mjs';

/** Two renderings by ONE engine of content that should be the same: any real change of ink shows. */
export const SAME_ENGINE = { cell: 8, levels: 6, slack: 0 };
/** Two different engines, or a vector page against its 300 dpi picture: only missing or extra ink shows. */
export const ACROSS_ENGINES = { cell: 8, levels: 40, slack: 2 };
const BEFORE_AFTER_DPI = 100;
export const APP = 'Legion PDF (pdf.js)';

const row = (check, status, detail, evidence = []) => ({ check, status, detail, evidence });

function save(outDir, name, image) {
  const file = path.join(outDir, `${name}.png`);
  writeFileSync(file, toPng(image));
  return file;
}

/** 1 – the app's own picture, before Save against after reopening. Bit-exact. */
export function reopenedCheck(record, outDir) {
  const bad = [];
  record.shownBeforeSave.forEach((before, index) => {
    const after = record.shownAfterReopen[index];
    const diff = after === undefined ? { sameSize: false, pixels: -1 } : exactDiff(before, after);
    if (diff.pixels !== 0)
      bad.push(
        `page ${index + 1}: ${diff.sameSize ? `${diff.pixels} pixels differ` : 'a different size'}`
      );
  });
  const name = 'pictures: reopened file = what the app showed before Save (pdf.js, bit-exact)';
  if (bad.length > 0) return [row(name, 'FAIL', `${bad.join('; ')} – see ${outDir}/../app`)];
  return [row(name, 'PASS', `${record.shownBeforeSave.length} pages identical`)];
}

/** 2 – each other reader, the document just before Save against the saved file. Bit-exact. */
export function savedCheck(record, readers, sameBytes) {
  return readers.map((reader) => {
    const name = `pictures: saved file = document before Save (${reader.name}, bit-exact)`;
    if (sameBytes)
      return row(name, 'PASS', 'Save wrote the very bytes the app held – nothing to differ');
    const bad = [];
    for (let number = 1; number <= record.pagesOut; number += 1) {
      const before = reader.draw(record.beforePath, number, { dpi: BEFORE_AFTER_DPI });
      const after = reader.draw(record.savedPath, number, { dpi: BEFORE_AFTER_DPI });
      const diff = before === null || after === null ? null : exactDiff(before, after);
      if (diff === null) bad.push(`page ${number}: could not be drawn`);
      else if (diff.pixels !== 0) bad.push(`page ${number}: ${diff.pixels} pixels differ`);
    }
    return bad.length > 0
      ? row(name, 'FAIL', bad.join('; '))
      : row(name, 'PASS', `${record.pagesOut} pages identical`);
  });
}

/** Every pair of readers on one page; a difference comes back with its picture. */
function pagePairs(pictures, number, expected, outDir) {
  const findings = [];
  const names = Object.keys(pictures);
  for (let a = 0; a < names.length; a += 1) {
    for (let b = a + 1; b < names.length; b += 1) {
      const [left, right] = [pictures[names[a]], pictures[names[b]]];
      if (left === null || right === null) continue;
      const diff = perceptualDiff(left, right, ACROSS_ENGINES);
      if (diff.sameSize && diff.cells === 0) continue;
      const file =
        diff.image === null
          ? null
          : save(
              outDir,
              `readers-p${number}-${names[a]}-vs-${names[b]}`.replace(/[^\w.-]+/g, '_'),
              diff.image
            );
      findings.push({
        page: number,
        pair: `${names[a]} vs ${names[b]}`,
        pixels: diff.pixels,
        cells: diff.cells,
        expected: expected(number, names[a], names[b]),
        evidence: file,
      });
    }
  }
  return findings;
}

/**
 * 3 – the readers against the app and against each other, at the size the
 * app showed the page. `expected(page, a, b)` returns a reason when a
 * difference between those two readers on that page is a known one.
 */
export function readersCheck(record, readers, expected, outDir) {
  const findings = [];
  const undrawn = [];
  record.shownAfterReopen.forEach((shown, index) => {
    const pictures = { [APP]: shown };
    for (const reader of readers) {
      pictures[reader.name] = reader.draw(record.savedPath, index + 1, {
        width: shown.width,
        height: shown.height,
      });
      if (pictures[reader.name] === null) undrawn.push(`${reader.name} page ${index + 1}`);
      else if (pictures[reader.name].width !== shown.width)
        undrawn.push(`${reader.name} page ${index + 1} (wrong size)`);
      else save(outDir, `reader-${reader.name}-p${index + 1}`, pictures[reader.name]);
    }
    findings.push(...pagePairs(pictures, index + 1, expected, outDir));
  });
  const real = findings.filter((finding) => finding.expected === null);
  const name = `pictures: every reader draws the saved pages alike (${[APP, ...readers.map((r) => r.name)].join(', ')})`;
  const detail = (list) =>
    list
      .map(
        (f) =>
          `page ${f.page} ${f.pair}: ${f.pixels} pixels in ${f.cells} cells${f.expected ? ` [${f.expected}]` : ''} – ${f.evidence}`
      )
      .join('; ');
  const rows = [];
  if (undrawn.length > 0) rows.push(row(name, 'FAIL', `could not be drawn: ${undrawn.join(', ')}`));
  else if (real.length > 0)
    rows.push(
      row(
        name,
        'FAIL',
        detail(real),
        real.map((f) => f.evidence)
      )
    );
  else
    rows.push(
      row(name, 'PASS', `${record.shownAfterReopen.length} pages, no difference a reader could see`)
    );
  const known = findings.filter((finding) => finding.expected !== null);
  if (known.length > 0)
    rows.push(row('pictures: known differences between readers', 'NOTE', detail(known)));
  return { rows, findings };
}

/** Pixel rectangles for boxes given as fractions of the page (a Bates number, a removed comment's icon). */
function masksFor(image, boxes) {
  const pad = Math.ceil(image.width / 100);
  return boxes.map((run) => ({
    x: Math.floor(run.x * image.width) - pad,
    y: Math.floor(run.y * image.height) - pad,
    width: Math.ceil(run.width * image.width) + 2 * pad,
    height: Math.ceil(run.height * image.height) + 2 * pad,
  }));
}

/** Cells the redaction blacked out, grown by one cell: what was under a box is meant to differ. */
function blackBoxMasks(image, cell) {
  const masks = [];
  for (let y = 0; y < image.height; y += cell) {
    for (let x = 0; x < image.width; x += cell) {
      let dark = 0;
      let total = 0;
      for (let yy = y; yy < Math.min(y + cell, image.height); yy += 2) {
        for (let xx = x; xx < Math.min(x + cell, image.width); xx += 2) {
          total += 1;
          if (image.rgb[(yy * image.width + xx) * 3] < 40) dark += 1;
        }
      }
      if (dark / total > 0.6)
        masks.push({ x: x - cell, y: y - cell, width: 3 * cell, height: 3 * cell });
    }
  }
  return masks;
}

/**
 * 4 – one page as it was opened against the same page at the end, in one
 * reader. On a page that was not redacted only the Bates number may differ
 * (and the icon of a comment the app reported removing); on a redacted page
 * the black boxes may too, and the page is now a picture, so the looser
 * tolerance applies.
 */
export function contentDiff(opened, final, { redacted, allowed }) {
  const tolerance = redacted ? ACROSS_ENGINES : SAME_ENGINE;
  const masks = masksFor(final, allowed);
  if (redacted) masks.push(...blackBoxMasks(final, tolerance.cell));
  return perceptualDiff(opened, final, { ...tolerance, masks });
}

/** 4, for every page, in the app (pages not redacted) and in poppler (every page). */
export function contentCheck(record, doc, poppler, facts, outDir) {
  const bad = [];
  const judge = (who, number, opened, final, redacted) => {
    if (opened === null || final === null)
      return bad.push(`page ${number} in ${who}: could not be drawn`);
    const batesRuns = facts.pages[number - 1].runs.filter((run) =>
      facts.bates.includes(run.text.trim())
    );
    const allowed = [...batesRuns, ...(facts.goneComments[number - 1] ?? [])];
    const diff = contentDiff(opened, final, { redacted, allowed });
    if (!diff.sameSize) return bad.push(`page ${number} in ${who}: the page changed size`);
    if (diff.cells === 0) return null;
    const file = save(outDir, `content-p${number}-${who}`.replace(/[^\w.-]+/g, '_'), diff.image);
    return bad.push(
      `page ${number} in ${who}${redacted ? ' (redacted page)' : ''}: ${diff.pixels} pixels in ${diff.cells} cells changed outside the black boxes and the Bates number – ${file}`
    );
  };
  for (let number = 1; number <= record.pagesOut; number += 1) {
    const redacted = facts.redactedPages.has(number);
    if (!redacted)
      judge(
        'the app',
        number,
        record.shownAtOpen[number - 1],
        record.shownBeforeSave[number - 1],
        false
      );
    const opened = poppler.draw(doc.file, number, { dpi: BEFORE_AFTER_DPI });
    judge(
      'poppler',
      number,
      opened,
      poppler.draw(record.savedPath, number, { dpi: BEFORE_AFTER_DPI }),
      redacted
    );
  }
  const name =
    'pictures: nothing a reader saw was taken or added (opened vs saved; black boxes and Bates number apart)';
  if (bad.length > 0) return [row(name, 'FAIL', bad.join('; '))];
  return [row(name, 'PASS', `${record.pagesOut} pages`)];
}
