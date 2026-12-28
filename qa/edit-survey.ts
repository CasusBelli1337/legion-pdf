/* eslint-disable no-console */
// How much of a document can Edit text really edit? For every paragraph the
// Edit tool outlines, this tries three edits an attorney would make — swap a
// word, add a clause, cut a clause — on a fresh copy of the bytes, and records
// whether the engine did it, refused it (and in which words), or damaged the
// page around it (the page is rasterised before and after with pdftoppm and
// compared OUTSIDE the paragraph).
//
//   bash qa/edit-survey.sh <out.json> <file.pdf> [maxPages]
//
// Never point the output at the repo when surveying real filings.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import type { PdfRect, TextEditBlock } from '@shared/types';
import { findBlock, groupLines, listBlocks, readPageText, replaceText } from '@core/edit';
import { decoderFor } from '@core/edit/inspect-text';

const DPI = 72;
const SCALE = DPI / 72;
/** A pixel moved by more than this many grey levels counts as changed. */
const GREY_STEP = 64;
/** Changed pixels outside the paragraph before it is called damage. */
const DAMAGE_PIXELS = 10;

type Kind = 'swap' | 'longer' | 'shorter';

interface Trial {
  page: number;
  block: number;
  kind: Kind;
  outcome: 'ok' | 'damage' | 'refused' | 'unopened';
  reason: string;
  lines: number;
  linesAfter?: number;
  fontMode?: string;
  inReadingOrder?: boolean;
  damagePixels?: number;
  sample: string;
}

interface Raster {
  width: number;
  height: number;
  data: Uint8Array;
}

const work = mkdtempSync(join(tmpdir(), 'edit-survey-'));

function rasterOf(bytes: Uint8Array, page: number): Raster {
  const file = join(work, 'page.pdf');
  writeFileSync(file, bytes);
  const run = spawnSync(
    'pdftoppm',
    ['-f', String(page), '-l', String(page), '-r', String(DPI), '-gray', file],
    { maxBuffer: 1 << 28 }
  );
  // A second reader's opinion: poppler complains about a stream our own lenient walker forgives.
  const complaint = run.stderr.toString().split('\n')[0] ?? '';
  if (complaint !== '') throw new Error(`poppler: ${complaint}`);
  const pgm = run.stdout;
  // "P5\n<w> <h>\n255\n" then the pixels.
  const header = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(pgm.subarray(0, 40).toString('latin1'));
  if (header === null) throw new Error('pdftoppm did not return a PGM image');
  const width = Number(header[1]);
  const height = Number(header[2]);
  return { width, height, data: pgm.subarray(header[0].length) };
}

/**
 * Ink that was on the page outside `keep` and is gone (or fainter) afterwards:
 * a neighbour that was deleted or moved. New ink is not damage here — what it
 * may have been drawn over is counted by `overprints`.
 */
function inkLostOutside(before: Raster, after: Raster, keep: PdfRect, crop: PdfRect): number {
  if (before.width !== after.width || before.height !== after.height) return Infinity;
  const left = (keep.x - crop.x) * SCALE;
  const right = (keep.x + keep.width - crop.x) * SCALE;
  const top = (crop.y + crop.height - keep.y - keep.height) * SCALE;
  const bottom = (crop.y + crop.height - keep.y) * SCALE;
  const kept = (x: number, y: number): boolean =>
    x >= left && x <= right && y >= top && y <= bottom;
  let lost = 0;
  before.data.forEach((was, at) => {
    const faded = was < 160 && (after.data[at] ?? 255) - was > GREY_STEP;
    if (faded && !kept(at % before.width, Math.floor(at / before.width))) lost += 1;
  });
  return lost;
}

/** How many pairs of text lines on the page print over each other. */
async function overprints(bytes: Uint8Array, page: number): Promise<number> {
  const document = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pageText = await readPageText(document, page);
  const lines = groupLines(pageText.glyphs, 0, decoderFor(pageText.codecs));
  let pairs = 0;
  lines.forEach((line, index) => {
    for (const other of lines.slice(index + 1)) {
      const size = Math.min(line.size, other.size);
      const apart = Math.abs(line.baseline - other.baseline);
      const shared = Math.min(line.end, other.end) - Math.max(line.start, other.start);
      if (apart < size * 0.6 && shared > 1) pairs += 1;
    }
  });
  return pairs;
}

/** The paragraph with one edit made the way a hand in the text box would make it. */
function editedText(text: string, kind: Kind): string {
  const parts = text.split(/(\s+)/);
  const words = parts
    .map((part, index) => ({ part, index }))
    .filter((entry) => entry.index % 2 === 0);
  const count = words.length;
  const middle = words[Math.floor(count / 2)];
  const first = words[0];
  if (middle === undefined || first === undefined) return text;
  if (kind === 'swap') {
    const other = words.find((word) => word.part !== middle.part && word.part.length > 1) ?? first;
    // A lone word is spelled backwards: the same letters, the same width, a different word.
    parts[middle.index] =
      other.part === middle.part ? [...middle.part].reverse().join('') : other.part;
    return parts.join('');
  }
  if (kind === 'longer') {
    const clause = words
      .filter((word) => /[\p{L}\p{N}]/u.test(word.part))
      .slice(0, 6)
      .map((word) => word.part)
      .join(' ');
    parts[middle.index] = `${middle.part} ${clause}`;
    return parts.join('');
  }
  if (count < 2) return text.slice(0, Math.max(1, Math.floor(text.length / 2)));
  const from = Math.floor(count / 3);
  const until = Math.max(from + 1, Math.floor((2 * count) / 3));
  const cut = new Set(words.slice(from, until).map((word) => word.index));
  return parts
    .filter((_, index) => !cut.has(index) && !cut.has(index - 1))
    .join('')
    .trim();
}

const REASONS: [RegExp, string][] = [
  [/more lines? than the paragraph had/, 'no room below'],
  [/run into the text beside/, 'no room beside'],
  [/off the edge of the page/, 'off the page'],
  [/moved or changed/, 'other text moved'],
  [/should now carry/, 'glyph count mismatch'],
  [/does not read back/, 'read-back failed'],
  [/showed \d+ characters/, 'character count mismatch'],
  [/page has changed/, 'could not find the paragraph again'],
  [/cannot be typed/, 'character in no font'],
  [/reusable graphic/, 'text in a form XObject'],
  [/scanned picture/, 'invisible OCR text'],
];

function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return REASONS.find(([pattern]) => pattern.test(message))?.[1] ?? message.slice(0, 90);
}

/** The edited page as poppler draws it; null, with the trial marked, when poppler objects to it. */
function rasterAfter(bytes: Uint8Array, page: number, trial: Trial): Raster | null {
  try {
    return rasterOf(bytes, page);
  } catch (error) {
    trial.outcome = 'damage';
    trial.reason = error instanceof Error ? error.message.slice(0, 60) : 'unreadable';
    return null;
  }
}

/** The paragraph's own box plus a margin: ink inside it is the edit's to change. */
function keepRect(block: TextEditBlock): PdfRect {
  const size = block.font.sizePt || 12;
  if (Math.abs(block.angle) >= 1) return { x: -1e6, y: -1e6, width: 2e6, height: 2e6 };
  return {
    x: block.rect.x - size * 0.5,
    y: block.rect.y - size * 0.4,
    width: block.rect.width + size,
    height: block.rect.height + size * 0.8,
  };
}

interface PageContext {
  bytes: Uint8Array;
  page: number;
  crop: PdfRect;
  before: Raster | null;
  overprints: number;
}

async function tryEdit(
  context: PageContext,
  block: TextEditBlock,
  index: number,
  kind: Kind
): Promise<Trial> {
  const text = editedText(block.text, kind);
  const trial: Trial = {
    page: context.page,
    block: index,
    kind,
    outcome: 'ok',
    reason: '',
    lines: block.lines.length,
    sample: block.text.slice(0, 40).replace(/\s+/g, ' '),
  };
  if (text === block.text) return { ...trial, outcome: 'unopened', reason: 'nothing to change' };
  try {
    const result = await replaceText(context.bytes, { page: context.page, block, text });
    trial.linesAfter = result.detail.linesAfter;
    trial.fontMode = result.detail.fontMode;
    trial.inReadingOrder = result.detail.inReadingOrder;
    if (context.before !== null) {
      const after = rasterAfter(result.bytes, context.page, trial);
      if (after === null) return trial;
      trial.damagePixels = inkLostOutside(context.before, after, keepRect(block), context.crop);
      if (trial.damagePixels > DAMAGE_PIXELS) trial.outcome = 'damage';
    }
    if ((await overprints(result.bytes, context.page)) > context.overprints) {
      trial.outcome = 'damage';
      trial.reason = 'prints over other text';
    }
    // SURVEY_KEEP=<dir> keeps every damaged page for a look.
    const keep = process.env['SURVEY_KEEP'];
    if (trial.outcome === 'damage' && keep !== undefined) {
      writeFileSync(join(keep, `damage-p${context.page}-b${index}-${kind}.pdf`), result.bytes);
    }
  } catch (error) {
    trial.outcome = 'refused';
    trial.reason = reasonOf(error);
  }
  return trial;
}

function pagesToTry(pageCount: number, most: number): number[] {
  if (pageCount <= most) return Array.from({ length: pageCount }, (_, index) => index + 1);
  const step = pageCount / most;
  return Array.from({ length: most }, (_, index) => Math.floor(index * step) + 1);
}

async function surveyPage(
  bytes: Uint8Array,
  page: number
): Promise<{ trials: Trial[]; why: string }> {
  const document = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pdfPage = document.getPage(page - 1);
  const box = pdfPage.getCropBox();
  const pageText = await readPageText(document, page);
  const found = listBlocks(pageText);
  const upright = pdfPage.getRotation().angle === 0;
  const context: PageContext = {
    bytes,
    page,
    crop: box,
    before: upright && found.blocks.length > 0 ? rasterOf(bytes, page) : null,
    overprints: await overprints(bytes, page),
  };
  const trials: Trial[] = [];
  for (const [index, outline] of found.blocks.entries()) {
    let block: TextEditBlock | null = null;
    try {
      block = findBlock(pageText, outline.anchor)?.block ?? null;
    } catch (error) {
      trials.push({
        page,
        block: index,
        kind: 'swap',
        outcome: 'unopened',
        reason: reasonOf(error),
        lines: 0,
        sample: '',
      });
    }
    if (block === null) continue;
    for (const kind of ['swap', 'longer', 'shorter'] as const) {
      trials.push(await tryEdit(context, block, index, kind));
    }
  }
  return { trials, why: found.uneditable };
}

async function main(): Promise<void> {
  const [out, file, most = '6'] = process.argv.slice(2);
  if (out === undefined || file === undefined)
    throw new Error('usage: <out.json> <file.pdf> [maxPages]');
  const bytes = new Uint8Array(readFileSync(file));
  const document = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const trials: Trial[] = [];
  const pages: Record<number, string> = {};
  for (const page of pagesToTry(document.getPageCount(), Number(most))) {
    try {
      const result = await surveyPage(bytes, page);
      trials.push(...result.trials);
      pages[page] = result.why;
    } catch (error) {
      pages[page] = `unreadable: ${reasonOf(error)}`;
    }
  }
  writeFileSync(out, JSON.stringify({ file, pages, trials }, null, 1));
  const tally = new Map<string, number>();
  for (const trial of trials) {
    const key = trial.reason === '' ? trial.outcome : `${trial.outcome}: ${trial.reason}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  console.log(file, trials.length, 'trials', JSON.stringify(Object.fromEntries(tally)));
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => rmSync(work, { recursive: true, force: true }));
