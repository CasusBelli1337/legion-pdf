/**
 * Deleting the chosen kinds of unseen text and pictures from an open
 * document, and proving it twice.
 *
 * FROM THE FILE: each rewritten page is read again and must hold every glyph
 * that was to stay, in the same place, and none that was to go
 * (scrub-text-proof.ts).
 *
 * FROM THE PICTURE, when pages can be drawn: every changed page is drawn as it
 * was and as it is (scrub-render-proof.ts). A page whose picture changed is
 * put back exactly as it was, object for object, and reported – so the tool
 * cannot take out anything that shows in the app's drawing of the page. The
 * resources of a page (a removed picture's entry) are only dropped once its
 * picture is proved unchanged: until then the "before" must still draw.
 */

import { PDFName } from 'pdf-lib';
import type { PDFDocument, PDFObject, PDFRef } from 'pdf-lib';
import { applyStreamEdits } from '../edit/remove-text-in-rect';
import { editRemoving, type ShowEdit } from '../edit/rewrite-shows';
import { speckAreas } from './scrub-render-atoms';
import { paintCut } from './scrub-render-edits';
import { proveByDrawing, type ChangedPage, type DrawnProof } from './scrub-render-proof';
import type { PageVerdicts, Verdict } from './scrub-text-classify';
import {
  CHOICES,
  NOTHING,
  countsOf,
  faintOf,
  type HiddenCheck,
  type HiddenTextChoice,
  type HiddenTextCounts,
} from './scrub-text-counts';
import type { Paint } from './scrub-text-paint';
import { proveRemoved } from './scrub-text-proof';
import { readPage, readablePage, type PageReading } from './scrub-text-read';
import { dropUnusedXObjects } from './scrub-text-unlink';

export interface RemovalOutcome {
  /** What went, in the scan's unit. Pages that were put back are not counted. */
  removed: HiddenTextCounts;
  /** Of `removed.hiddenText`, the text that was only too faint to see. */
  faint: number;
  /** Pages (1-based) whose drawing instructions were changed and stayed changed. */
  changed: number[];
  /** Pages put back because their picture changed or could not be drawn. */
  putBack: number[];
  /** The drawn proof of the changed pages; null when pages could not be drawn at all. */
  proof: DrawnProof | null;
}

function chosenVerdicts(which: HiddenTextChoice): Set<Verdict> {
  return new Set(CHOICES.filter(([choice]) => which[choice]).map(([, verdict]) => verdict));
}

/** The pictures, reusable graphics and shapes whose instruction the choice deletes. */
function placementsFor(verdicts: PageVerdicts, which: HiddenTextChoice): Paint[] {
  return [
    ...(which.outsidePage ? verdicts.outsidePaints : []),
    ...(which.hiddenText ? verdicts.unseenPaints : []),
  ];
}

function editsFor(reading: PageReading, which: HiddenTextChoice): ShowEdit[] {
  const { verdicts, joined } = reading;
  const removing = chosenVerdicts(which);
  const text = verdicts.shows
    .map(({ show, glyphs }) =>
      editRemoving(show, (_glyph, item, index) => removing.has(glyphs[item]?.[index] ?? 'visible'))
    )
    .filter((edit): edit is ShowEdit => edit !== null);
  const pictures = placementsFor(verdicts, which).map((paint) => ({
    ...paintCut(paint, joined.bytes),
    glyphsRemoved: 0,
    bytesRemoved: 0,
  }));
  return [...text, ...pictures];
}

function removedNames(verdicts: PageVerdicts, which: HiddenTextChoice): Set<string> {
  return new Set(
    placementsFor(verdicts, which).flatMap((paint) => (paint.name === null ? [] : [paint.name]))
  );
}

/** One page after its rewrite, with what is needed to prove it or to put it back. */
interface Cleaned {
  pageNumber: number;
  before: PageReading;
  counts: HiddenTextCounts;
  faint: number;
  names: Set<string>;
  /** The page's stream objects as they were, to put back exactly. */
  originals: { ref: PDFRef; object: PDFObject | undefined }[];
  /** The page's own list of them: a page that shared its streams was given copies. */
  contents: PDFObject | undefined;
}

async function cleanPage(
  document: PDFDocument,
  pageNumber: number,
  which: HiddenTextChoice,
  check: HiddenCheck | undefined
): Promise<Cleaned | null> {
  const before = await readablePage(document, pageNumber, undefined, check?.book);
  if (before === null) return null;
  const edits = editsFor(before, which);
  if (edits.length === 0) return null;
  const { context } = document;
  const originals = before.joined.spans.map(({ stream }) => ({
    ref: stream.ref,
    object: context.lookup(stream.ref),
  }));
  const contents = before.page.node.get(PDFName.Contents);
  applyStreamEdits(before.page, before.joined, edits);
  const after = await readPage(document, pageNumber);
  proveRemoved({
    before: before.verdicts,
    after: after.verdicts,
    removing: chosenVerdicts(which),
    pictures: { outside: which.outsidePage, unseen: which.hiddenText },
    content: { before: before.joined.bytes, after: after.joined.bytes },
    edits,
    pageNumber,
    // A finding from drawing the page is not the rewritten page's: compare glyph for glyph.
    byGlyph: check?.book.get(pageNumber, before.joined.bytes) != null,
  });
  const found = countsOf(before.verdicts);
  const counts = {
    hiddenText: which.hiddenText ? found.hiddenText : 0,
    outsidePage: which.outsidePage ? found.outsidePage : 0,
    ocrText: which.ocrText ? found.ocrText : 0,
  };
  const faint = which.hiddenText ? faintOf(before.verdicts) : 0;
  const names = removedNames(before.verdicts, which);
  return { pageNumber, before, counts, faint, names, originals, contents };
}

function putBack(document: PDFDocument, cleaned: Cleaned): void {
  for (const { ref, object } of cleaned.originals) {
    if (object !== undefined) document.context.assign(ref, object);
  }
  if (cleaned.contents !== undefined)
    cleaned.before.page.node.set(PDFName.Contents, cleaned.contents);
}

function changedPage(cleaned: Cleaned): ChangedPage {
  const { before, pageNumber } = cleaned;
  return {
    pageNumber,
    original: before.joined.bytes,
    crop: before.crop,
    rotation: before.rotation,
    userUnit: before.userUnit,
    specks: speckAreas(before.verdicts),
  };
}

/**
 * Deletes the chosen kinds of unseen text (and the pictures that go with
 * them) from an OPEN document, proving each page from the file, and from its
 * picture when `check.run` can draw. Returns what went and what was put back.
 * The caller saves.
 */
export async function removeHiddenTextProved(
  document: PDFDocument,
  which: HiddenTextChoice,
  check?: HiddenCheck
): Promise<RemovalOutcome> {
  const outcome: RemovalOutcome = {
    removed: { ...NOTHING },
    faint: 0,
    changed: [],
    putBack: [],
    proof: null,
  };
  if (chosenVerdicts(which).size === 0) return outcome;
  const cleaned: Cleaned[] = [];
  for (let pageNumber = 1; pageNumber <= document.getPageCount(); pageNumber += 1) {
    const page = await cleanPage(document, pageNumber, which, check);
    if (page !== null) cleaned.push(page);
  }
  if (check?.run !== undefined && cleaned.length > 0) {
    outcome.proof = await proveByDrawing(document, cleaned.map(changedPage), check.run);
  }
  settle(document, cleaned, outcome);
  return outcome;
}

/** Puts back the pages whose picture changed; counts, and tidies the resources of, the rest. */
function settle(document: PDFDocument, cleaned: readonly Cleaned[], outcome: RemovalOutcome): void {
  const failed = new Set(outcome.proof?.failed ?? []);
  for (const page of cleaned) {
    if (failed.has(page.pageNumber)) {
      putBack(document, page);
      outcome.putBack.push(page.pageNumber);
      continue;
    }
    dropUnusedXObjects(document, page.before.page, page.names);
    outcome.changed.push(page.pageNumber);
    for (const [choice] of CHOICES) outcome.removed[choice] += page.counts[choice];
    outcome.faint += page.faint;
  }
}

/** `removeHiddenTextProved` without drawing: what went, in the scan's unit. */
export async function removeHiddenText(
  document: PDFDocument,
  which: HiddenTextChoice
): Promise<HiddenTextCounts> {
  return (await removeHiddenTextProved(document, which)).removed;
}
