/**
 * THE RENDER TEST: the last line of defence of "Remove hidden information".
 *
 * A thing on a page is visible if, and only if, taking it out changes the
 * picture of the page. The reading of the file (scrub-text-show.ts and its
 * neighbours) answers that from the drawing instructions, trick by trick; this
 * answers it by drawing the page, whatever the trick. Each page is drawn as it
 * is and without its text; where the two pictures agree, the text there left
 * no ink (scrub-render-trial.ts follows up until the answer is sure or is
 * honestly "could not tell").
 *
 * This file is the driver: it reads the pages, writes each batch out once with
 * the changed copies appended (scrub-render-sheet.ts), has both versions of
 * every page drawn, and files the findings in the book the rest of the scrub
 * reads from. It changes nothing in the document.
 *
 * What it cannot judge is listed in scrub-render-atoms.ts and in
 * docs/references/render-test.md.
 */

import type { PDFDocument } from 'pdf-lib';
import { throwIfTooLarge } from '../streams/decode-capped';
import { atomsOf, speckAreas } from './scrub-render-atoms';
import { cutsRemoving, splice, textAlone } from './scrub-render-edits';
import type { RenderBook } from './scrub-render-book';
import {
  RenderCancelledError,
  SCREEN_DPI,
  throwIfCancelled,
  type DrawnFile,
  type RenderRun,
} from './scrub-render-port';
import { SheetError, sheetOf, sheetPages } from './scrub-render-sheet';
import { judge, judgeAlone, nextRemoval, startTrial, type Trial } from './scrub-render-trial';
import { findingOf } from './scrub-render-verdicts';
import type { PageVerdicts } from './scrub-text-classify';
import { readablePage } from './scrub-text-read';
import { isDoubt } from './scrub-text-show';

/** 'all' draws every page that has anything to judge; 'doubtful' only pages the reading left a doubt on. */
export type RenderScope = 'all' | 'doubtful';

export const RENDER_PHASE = 'Checking pages by drawing them';

/**
 * One batch is cut out and opened once: this many pages, or this many glyphs,
 * at most. The batch is the window the test holds in memory: its pages'
 * readings and, one page at a time, two pictures. Nothing of a page is kept
 * once its finding is filed.
 */
const BATCH_PAGES = 12;
const BATCH_ATOMS = 24_000;

interface Pending {
  pageNumber: number;
  content: Uint8Array;
  verdicts: PageVerdicts;
  trial: Trial;
}

function hasGlyphDoubt(verdicts: PageVerdicts): boolean {
  return verdicts.shows.some((entry) => entry.glyphs.some((list) => list.some(isDoubt)));
}

async function pendingFor(
  document: PDFDocument,
  pageNumber: number,
  book: RenderBook,
  scope: RenderScope
): Promise<Pending | null> {
  const reading = await readablePage(document, pageNumber);
  if (reading === null) return null;
  const content = reading.joined.bytes;
  if (book.has(pageNumber, content)) return null;
  if (scope === 'doubtful' && !hasGlyphDoubt(reading.verdicts)) return null;
  const atoms = atomsOf(reading.verdicts, reading.faces, reading.crop);
  if (atoms.length === 0) {
    book.set(pageNumber, content, null);
    return null;
  }
  const rotation = reading.rotation;
  const trial = startTrial(atoms, reading.crop, rotation, speckAreas(reading.verdicts));
  trial.scale = (SCREEN_DPI / 72) * reading.userUnit;
  return { pageNumber, content, verdicts: reading.verdicts, trial };
}

interface Round {
  pending: Pending;
  content: Uint8Array;
  /** The extra page is the page's text alone, not the page with something taken out. */
  alone: boolean;
}

function roundOf(batch: readonly Pending[]): Round[] {
  return batch.flatMap((pending): Round[] => {
    if (pending.trial.wantsAlone) {
      return [{ pending, content: textAlone(pending.content), alone: true }];
    }
    const removing = nextRemoval(pending.trial);
    if (removing.length === 0) return [];
    const cuts = cutsRemoving(pending.verdicts, pending.content, removing);
    return [{ pending, content: splice(pending.content, cuts), alone: false }];
  });
}

/** Draws one page both ways and judges it. A page that cannot be drawn keeps its reading. */
async function drawOne(
  file: DrawnFile,
  round: Round,
  index: number,
  failed: Set<Pending>
): Promise<void> {
  const { pending } = round;
  const { asIs, changed } = sheetPages(index);
  try {
    const variant = await file.picture(changed, SCREEN_DPI, 'none');
    if (round.alone) judgeAlone(pending.trial, variant);
    else judge(pending.trial, await file.picture(asIs, SCREEN_DPI, 'none'), variant);
  } catch (error) {
    if (error instanceof RenderCancelledError) throw error;
    throwIfTooLarge(error);
    failed.add(pending);
  }
}

async function drawRound(
  document: PDFDocument,
  round: readonly Round[],
  run: RenderRun,
  failed: Set<Pending>
): Promise<void> {
  const variants = round.map(({ pending, content }) => ({
    pageNumber: pending.pageNumber,
    content,
  }));
  const file = await run.port.open(await sheetOf(document, variants));
  try {
    for (const [index, entry] of round.entries()) {
      throwIfCancelled(run);
      await drawOne(file, entry, index, failed);
    }
  } finally {
    await file.close();
  }
}

interface Tally {
  done: number;
  total: number;
}

function step(tally: Tally, run: RenderRun): void {
  tally.done += 1;
  run.onProgress?.(tally.done, tally.total, RENDER_PHASE);
}

async function runBatch(
  document: PDFDocument,
  batch: readonly Pending[],
  book: RenderBook,
  run: RenderRun,
  tally: Tally
): Promise<void> {
  const failed = new Set<Pending>();
  let open = [...batch];
  while (open.length > 0) {
    const round = roundOf(open);
    if (round.length > 0) await drawRound(document, round, run, failed);
    const over = open.filter((pending) => pending.trial.finished || failed.has(pending));
    for (const pending of over) {
      const drawn = !failed.has(pending);
      const finding = drawn ? findingOf(pending.verdicts, pending.trial) : null;
      book.set(pending.pageNumber, pending.content, finding);
      if (!drawn) book.notDrawn.push(pending.pageNumber);
      step(tally, run);
    }
    open = open.filter((pending) => !over.includes(pending));
  }
}

/**
 * Runs the render test over the document and files what it finds in `book`.
 * Pages already in the book (with the same drawing instructions) are not drawn
 * again. Throws only when cancelled; a file whose pages cannot be drawn at all
 * is noted in the book and judged from its reading alone.
 */
export async function renderTest(
  document: PDFDocument,
  book: RenderBook,
  run: RenderRun,
  scope: RenderScope = 'all'
): Promise<void> {
  if (book.unavailable !== null) return;
  const tally: Tally = { done: 0, total: document.getPageCount() };
  let batch: Pending[] = [];
  const flush = async (): Promise<void> => {
    const ready = batch;
    batch = [];
    if (ready.length > 0) await runBatch(document, ready, book, run, tally);
  };
  try {
    for (let pageNumber = 1; pageNumber <= tally.total; pageNumber += 1) {
      throwIfCancelled(run);
      const pending = await pendingFor(document, pageNumber, book, scope);
      if (pending === null) step(tally, run);
      else batch.push(pending);
      const atoms = batch.reduce((sum, entry) => sum + entry.trial.atoms.length, 0);
      if (batch.length >= BATCH_PAGES || atoms >= BATCH_ATOMS) await flush();
    }
    await flush();
    if (scope === 'all') book.thorough = true;
  } catch (error) {
    if (!(error instanceof SheetError)) throw error;
    book.unavailable = error.message;
  }
}
