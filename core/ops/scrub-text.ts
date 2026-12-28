/**
 * "Remove hidden information": text nobody can see.
 *
 * Text a reader cannot see is still text: it copies out, it is found by a
 * search, and it feeds an opponent's extraction or an AI prompt. This finds
 * three kinds and, when asked, deletes exactly their glyphs from the page's
 * own drawing instructions (scrub-text-clean.ts):
 *
 *   hidden text   invisible (render mode 3/7) with no picture under it, in
 *                 the colour of what is behind it (white on bare paper,
 *                 yellow on a yellow page), fully transparent, 1pt or
 *                 smaller, clipped away entirely, or wholly under an opaque
 *                 picture or filled box drawn after it. Pictures no reader
 *                 shows (masked to nothing, fully transparent, clipped away,
 *                 or placed as a speck) go with it;
 *   outside page  text, pictures and reusable graphics placed wholly outside
 *                 the visible page (the crop box, within the media box);
 *   OCR text      the invisible text-recognition layer over a picture. It
 *                 matches what the picture shows, so it goes only when asked.
 *
 * Two readings decide what is hidden. The reading of the FILE (scrub-text-
 * show.ts) judges each glyph from the drawing instructions. The reading of
 * the PICTURE (scrub-render-test.ts), when the pages can be drawn, takes the
 * text out and looks at whether the page changed: it settles what the first
 * could not tell, catches what it missed whatever the trick, and names what
 * shows only as slivers. Its findings are laid over the first reading's.
 *
 * COUNT UNIT: one text show instruction (`Tj`, `TJ`, `'` or `"`) counts once
 * in every category any of its glyphs fall in; each picture, reusable graphic
 * or drawn shape placed outside the page or shown by no reader counts once.
 * Scan and removal use the same unit, so a removal reports exactly what the
 * scan offered. What could not be judged is counted in passages – a line or a
 * block a person would point at (scrub-text-passages.ts).
 *
 * Anything that cannot be judged honestly is listed in `couldNotCheck` with a
 * plain reason and is never removed. A page that could not be read at all is
 * listed and left exactly as it was.
 */

import type { PDFDocument } from 'pdf-lib';
import { PRODUCT_NAME } from '@shared/product';
import type { PdfRect } from '@shared/types';
import type { RenderBook } from './scrub-render-book';
import { renderTest } from './scrub-render-test';
import type { Doubt, PageVerdicts } from './scrub-text-classify';
import {
  CHOICES,
  countsOf,
  faintOf,
  type HiddenCheck,
  type HiddenTextCounts,
} from './scrub-text-counts';
import { passagesOf } from './scrub-text-passages';
import { readablePage } from './scrub-text-read';

/** A spot on a page, user space: what "Show me" jumps to and outlines. */
export interface UncheckedPlace {
  page: number;
  box: PdfRect;
}

/** One passage (a line or a block) that could not be checked, and why. */
export interface UncheckedPassage extends UncheckedPlace {
  reason: string;
  /** The doubt it comes from. */
  kind: Doubt;
}

export interface HiddenTextScan {
  /** Text runs and pictures nobody can see (see the file comment for the unit). */
  hiddenText: { count: number; pages: number[] };
  /** Of `hiddenText`, the runs that are only too faint to see, and their pages. */
  faint: { count: number; pages: number[] };
  /** Text runs and pictures lying wholly outside the page's crop box. */
  outsidePage: { count: number; pages: number[] };
  /** The invisible text-recognition layer over a scanned picture. */
  ocrText: { count: number; pages: number[] };
  couldNotCheck: { pages: number[]; reason: string }[];
  /** The same doubts as places on the page, where they have one: a line or a block each. */
  passages: UncheckedPassage[];
}

/** One line per doubt, in the order the receipt lists them. */
const REASONS: Record<Doubt, string> = {
  'white-over-picture': 'white text over a picture – could not tell if it shows',
  'matches-background':
    'text in the same color as what is behind it, next to a picture or an effect – could not tell if it shows',
  'see-through-cover': 'text under a see-through picture – could not tell if it shows',
  'partly-covered':
    'text mostly under a shape or picture that may not hide all of it – could not tell if it shows',
  'clip-unknown': 'text that a clipping shape may cut away – could not tell if it shows',
  'under-glyphs': 'text under larger letters or symbols drawn over it – could not tell if it shows',
  'piled-letters':
    'letters piled on top of one another – they cannot be read on the page, but the text is in the file',
  'barely-shows':
    'text of which only slivers show on the page – it cannot be read there, but the text is in the file',
  'unknown-ink': `text in a color or effect ${PRODUCT_NAME} cannot read – could not tell if it shows`,
  'too-faint':
    'text almost the color of what is behind it – too faint to tell from the file alone if it shows',
  'faint-shows':
    'very faint text that does show on the page – it is nearly the color of what is behind it, so it was not removed',
  'shows-when-drawn': `something other PDF readers will not show, but ${PRODUCT_NAME} draws – it is in the file, and it was left in place`,
  'render-unsure':
    'text that shares its place with other text or drawing – could not tell which of it shows',
  'in-form':
    'text or a picture inside a reusable graphic that may not show – it could not be removed',
  unreadable: 'the drawing instructions on the page could not be read – nothing on it was changed',
};

function emptyScan(): HiddenTextScan {
  return {
    hiddenText: { count: 0, pages: [] },
    faint: { count: 0, pages: [] },
    outsidePage: { count: 0, pages: [] },
    ocrText: { count: 0, pages: [] },
    couldNotCheck: [],
    passages: [],
  };
}

function addPage(scan: HiddenTextScan, verdicts: PageVerdicts, pageNumber: number): void {
  const counts: HiddenTextCounts = countsOf(verdicts);
  const faint = faintOf(verdicts);
  if (faint > 0) {
    scan.faint.count += faint;
    scan.faint.pages.push(pageNumber);
  }
  for (const [choice] of CHOICES) {
    if (counts[choice] === 0) continue;
    scan[choice].count += counts[choice];
    scan[choice].pages.push(pageNumber);
  }
}

type Doubtful = Map<Doubt, { pages: number[]; places: UncheckedPlace[] }>;

function addDoubts(doubtful: Doubtful, verdicts: PageVerdicts | null, page: number): void {
  const doubts = verdicts?.doubts ?? new Set<Doubt>(['unreadable']);
  const passages = verdicts === null ? null : passagesOf(verdicts);
  for (const doubt of doubts) {
    const entry = doubtful.get(doubt) ?? { pages: [], places: [] };
    entry.pages.push(page);
    entry.places.push(...(passages?.get(doubt) ?? []).map((box) => ({ page, box })));
    doubtful.set(doubt, entry);
  }
}

const FILE_ALONE = "judged from the file's own instructions alone";

/** What the drawing itself could not do, said so the reading of the file is not taken for more. */
function drawingGaps(book: RenderBook | undefined): { pages: number[]; reason: string }[] {
  if (book === undefined) return [];
  const none =
    book.unavailable === null
      ? []
      : [`the pages could not be drawn to double-check them – ${FILE_ALONE}`];
  const some =
    book.notDrawn.length === 0
      ? []
      : [`a page could not be drawn to double-check it – ${FILE_ALONE}`];
  return [
    ...none.map((reason) => ({ pages: [], reason })),
    ...some.map((reason) => ({ pages: [...book.notDrawn], reason })),
  ];
}

/**
 * What text nobody can see the document holds, page by page. Changes nothing.
 * With a `check` that can draw, every page is first put through the render
 * test (scrub-render-test.ts), so what is reported is what drawing confirmed.
 */
export async function scanHiddenText(
  document: PDFDocument,
  check?: HiddenCheck
): Promise<HiddenTextScan> {
  if (check?.run !== undefined) await renderTest(document, check.book, check.run, check.scope);
  const scan = emptyScan();
  const doubtful: Doubtful = new Map();
  for (let pageNumber = 1; pageNumber <= document.getPageCount(); pageNumber += 1) {
    const reading = await readablePage(document, pageNumber, undefined, check?.book);
    if (reading !== null) addPage(scan, reading.verdicts, pageNumber);
    addDoubts(doubtful, reading?.verdicts ?? null, pageNumber);
  }
  const found = (Object.keys(REASONS) as Doubt[]).flatMap((doubt) => {
    const entry = doubtful.get(doubt);
    return entry === undefined ? [] : [{ ...entry, reason: REASONS[doubt], kind: doubt }];
  });
  scan.couldNotCheck = [
    ...found.map(({ pages, reason }) => ({ pages, reason })),
    ...drawingGaps(check?.book),
  ];
  scan.passages = found.flatMap(({ places, reason, kind }) =>
    places.map((place) => ({ ...place, reason, kind }))
  );
  return scan;
}

export { removeHiddenText, removeHiddenTextProved } from './scrub-text-clean';
export type { RemovalOutcome } from './scrub-text-clean';
export type { HiddenCheck, HiddenTextChoice, HiddenTextCounts } from './scrub-text-counts';
