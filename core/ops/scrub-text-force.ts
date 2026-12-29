/**
 * "Remove this text too": taking out passages the checks could NOT clear –
 * piled letters, text of which only slivers show, something other PDF readers
 * hide but Legion PDF draws – because the attorney, having looked at the
 * spot, said to.
 *
 * This is a different promise from the rest of Remove hidden information, and
 * it is kept apart from it. There, nothing a reader sees may go, and a page
 * whose picture changes is put back. Here the attorney has been told "the
 * page's picture may change slightly here" and chose it: the text is removed,
 * the page is drawn before and after, and the receipt says which of the two
 * happened – the picture is identical, or it changed on page N, with the spot
 * to look at. It is never put back silently and never reported as unchanged
 * without the drawing to show it. Undo takes the whole removal back.
 *
 * Only the page's own drawing instructions are rewritten. Text inside a
 * reusable graphic cannot be taken out from the page: such a place is handed
 * back as "left", for the redaction tool.
 */

import type { PDFDocument } from 'pdf-lib';
import type { PdfRect } from '@shared/types';
import { applyStreamEdits } from '../edit/remove-text-in-rect';
import { editRemoving, type ShowEdit } from '../edit/rewrite-shows';
import { speckAreas } from './scrub-render-atoms';
import { paintCut } from './scrub-render-edits';
import { proveByDrawing, type ChangedPage } from './scrub-render-proof';
import type { PageVerdicts, Verdict } from './scrub-text-classify';
import type { HiddenCheck } from './scrub-text-counts';
import type { Paint } from './scrub-text-paint';
import { proveRemoved } from './scrub-text-proof';
import { readPage, readablePage, type PageReading } from './scrub-text-read';
import { dropUnusedXObjects } from './scrub-text-unlink';

/** A passage the attorney chose: a box on a page (1-based), user space. */
export interface ForcedPlace {
  page: number;
  box: PdfRect;
}

export interface ForcedOutcome {
  /** The places something was taken out of. */
  removed: ForcedPlace[];
  /** The places nothing could be taken out of from the page's own instructions. */
  left: ForcedPlace[];
  /** Pages drawn before and after and found the same. */
  identical: number[];
  /** Pages whose picture changed where the text went. */
  changed: number[];
  /** Pages that could not be drawn: what the removal did to the picture is not known. */
  undrawn: number[];
}

/** A little room around the place: its box was drawn around these very glyphs. */
const ROOM = 0.5;

function centredIn(box: PdfRect, place: PdfRect): boolean {
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  return (
    x >= place.x - ROOM &&
    x <= place.x + place.width + ROOM &&
    y >= place.y - ROOM &&
    y <= place.y + place.height + ROOM
  );
}

/** Plainly visible text and a scan's searchable text are never what a place was about. */
const NEVER: ReadonlySet<Verdict> = new Set<Verdict>(['visible', 'ocr']);

interface Chosen {
  /** `show:item:index` of every glyph to take out. */
  glyphs: Set<string>;
  paints: Paint[];
  /** The places that held at least one of them. */
  hit: Set<ForcedPlace>;
}

function chooseGlyphs(
  verdicts: PageVerdicts,
  places: readonly ForcedPlace[],
  chosen: Chosen
): void {
  verdicts.shows.forEach((entry, show) => {
    entry.show.items.forEach((item, itemIndex) => {
      if (item.kind !== 'glyphs') return;
      item.glyphs.forEach((glyph, index) => {
        if (NEVER.has(entry.glyphs[itemIndex]?.[index] ?? 'visible')) return;
        const place = places.find((candidate) => centredIn(glyph.box, candidate.box));
        if (place === undefined) return;
        chosen.glyphs.add(`${show}:${itemIndex}:${index}`);
        chosen.hit.add(place);
      });
    });
  });
}

/** A picture the reading of the file calls unseen (masked to nothing, say) that drawing showed. */
function choosePaints(
  verdicts: PageVerdicts,
  places: readonly ForcedPlace[],
  chosen: Chosen
): void {
  const doubted = verdicts.paints.filter(
    (paint) => paint.own && paint.removable && paint.unseen && paint.box !== null
  );
  for (const paint of doubted) {
    const place = places.find(
      (candidate) => paint.box !== null && centredIn(paint.box, candidate.box)
    );
    if (place === undefined || chosen.paints.some((other) => other.start === paint.start)) continue;
    chosen.paints.push(paint);
    chosen.hit.add(place);
  }
}

function editsFor(reading: PageReading, chosen: Chosen): ShowEdit[] {
  const text = reading.verdicts.shows
    .map(({ show }, showIndex) =>
      editRemoving(show, (_glyph, item, index) =>
        chosen.glyphs.has(`${showIndex}:${item}:${index}`)
      )
    )
    .filter((edit): edit is ShowEdit => edit !== null);
  const pictures = chosen.paints.map((paint) => ({
    ...paintCut(paint, reading.joined.bytes),
    glyphsRemoved: 0,
    bytesRemoved: 0,
  }));
  return [...text, ...pictures];
}

/** The page's verdicts with exactly the chosen glyphs marked to go: what the proof from the file checks. */
function asChosen(verdicts: PageVerdicts, chosen: Chosen): PageVerdicts {
  return {
    ...verdicts,
    shows: verdicts.shows.map((entry, show) => ({
      ...entry,
      glyphs: entry.glyphs.map((list, item) =>
        list.map((_verdict, index): Verdict =>
          chosen.glyphs.has(`${show}:${item}:${index}`) ? 'hidden' : 'visible'
        )
      ),
    })),
  };
}

async function forcePage(
  document: PDFDocument,
  pageNumber: number,
  places: readonly ForcedPlace[],
  check: HiddenCheck | undefined
): Promise<{
  page: ChangedPage;
  hit: Set<ForcedPlace>;
  names: string[];
  reading: PageReading;
} | null> {
  const reading = await readablePage(document, pageNumber, undefined, check?.book);
  if (reading === null) return null;
  const chosen: Chosen = { glyphs: new Set(), paints: [], hit: new Set() };
  chooseGlyphs(reading.verdicts, places, chosen);
  choosePaints(reading.verdicts, places, chosen);
  const edits = editsFor(reading, chosen);
  if (edits.length === 0) return null;
  applyStreamEdits(reading.page, reading.joined, edits);
  const after = await readPage(document, pageNumber);
  proveRemoved({
    before: asChosen(reading.verdicts, chosen),
    after: after.verdicts,
    removing: new Set<Verdict>(['hidden']),
    pictures: { outside: false, unseen: false },
    content: { before: reading.joined.bytes, after: after.joined.bytes },
    edits,
    pageNumber,
    byGlyph: true,
  });
  const page: ChangedPage = {
    pageNumber,
    original: reading.joined.bytes,
    crop: reading.crop,
    rotation: reading.rotation,
    userUnit: reading.userUnit,
    specks: speckAreas(reading.verdicts),
  };
  const names = chosen.paints.flatMap((paint) => (paint.name === null ? [] : [paint.name]));
  return { page, hit: chosen.hit, names, reading };
}

async function draw(
  document: PDFDocument,
  changed: readonly ChangedPage[],
  check: HiddenCheck | undefined,
  outcome: ForcedOutcome
): Promise<void> {
  if (changed.length === 0) return;
  if (check?.run === undefined) {
    outcome.undrawn = changed.map((page) => page.pageNumber);
    return;
  }
  const proof = await proveByDrawing(document, changed, check.run);
  outcome.identical = proof.proved;
  outcome.undrawn = proof.undrawn;
  outcome.changed = proof.failed.filter((page) => !proof.undrawn.includes(page));
}

/**
 * Takes the chosen passages out of an OPEN document and draws each changed
 * page before and after, when `check.run` can draw. The caller saves.
 */
export async function removeDoubtedText(
  document: PDFDocument,
  places: readonly ForcedPlace[],
  check?: HiddenCheck
): Promise<ForcedOutcome> {
  const outcome: ForcedOutcome = { removed: [], left: [], identical: [], changed: [], undrawn: [] };
  const pages = [...new Set(places.map((place) => place.page))].sort((a, b) => a - b);
  const changed: ChangedPage[] = [];
  const hit = new Set<ForcedPlace>();
  const unlink: (() => void)[] = [];
  for (const pageNumber of pages) {
    if (pageNumber < 1 || pageNumber > document.getPageCount()) continue;
    const mine = places.filter((place) => place.page === pageNumber);
    const forced = await forcePage(document, pageNumber, mine, check);
    if (forced === null) continue;
    changed.push(forced.page);
    for (const place of forced.hit) hit.add(place);
    unlink.push(() => dropUnusedXObjects(document, forced.reading.page, new Set(forced.names)));
  }
  outcome.removed = places.filter((place) => hit.has(place));
  outcome.left = places.filter((place) => !hit.has(place));
  await draw(document, changed, check, outcome);
  // Only now: until the pages are drawn, the "before" must still find its pictures.
  for (const drop of unlink) drop();
  return outcome;
}
