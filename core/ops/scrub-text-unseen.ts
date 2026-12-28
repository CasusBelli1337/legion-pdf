/**
 * Where on each page there is text no reader can see, for anything that must
 * not carry it out of the file (Export to Word or text above all).
 *
 * It is the same rule "Remove hidden information" works by, read from the
 * same verdicts (scrub-text-read.ts), plus two kinds that rule leaves to
 * other tools because it cannot delete them from a page's own instructions:
 * text on a layer that is switched off when the file opens, and hidden text
 * inside a reusable graphic. Only text judged unseen for certain is listed.
 * Text that could not be judged is left out, so an export keeps it.
 *
 * A scan's text-recognition layer is NOT unseen: it says what the picture
 * shows, and exporting a scan's text is the point.
 *
 * Reads only. Changes nothing.
 */

import type { PDFDocument } from 'pdf-lib';
import type { PdfRect } from '@shared/types';
import { readLayerState, type LayerState } from './scrub-layers-state';
import type { RenderBook } from './scrub-render-book';
import type { ShowVerdicts, Verdict } from './scrub-text-classify';
import { isDoubt } from './scrub-text-show';
import { readablePage } from './scrub-text-read';
import { Turn } from '../streams/turn';

export interface UnseenGlyphs {
  /** 1-based page number. */
  page: number;
  /** Upright boxes, PDF user space of the page (as ShownGlyph.box), of every glyph nobody can see. */
  boxes: PdfRect[];
  /** How many show instructions those glyphs belong to (the receipt's unit). */
  runs: number;
  /** The page could not be read: nothing on it was judged, and `boxes` is empty. */
  unreadable: boolean;
  /** Boxes of the glyphs that could not be judged: they may or may not show. An export keeps them. */
  doubtful: PdfRect[];
  /** How many show instructions those doubtful glyphs belong to. */
  doubtRuns: number;
}

const UNSEEN: ReadonlySet<Verdict> = new Set<Verdict>(['hidden', 'outside']);

/** The text-recognition layer of a scan stays even on a layer: see the file comment. */
function isUnseen(verdict: Verdict, layerOff: boolean): boolean {
  return UNSEEN.has(verdict) || (layerOff && verdict !== 'ocr');
}

/** The boxes of one show's glyphs whose verdict passes `wanted`. */
function boxesIn(
  entry: ShowVerdicts,
  wanted: (verdict: Verdict, layerOff: boolean) => boolean
): PdfRect[] {
  return entry.show.items.flatMap((item, index) =>
    item.kind === 'glyphs'
      ? item.glyphs
          .filter((_glyph, at) => wanted(entry.glyphs[index]?.[at] ?? 'visible', entry.layerOff))
          .map((glyph) => glyph.box)
      : []
  );
}

/** Could not be judged, and not already unseen for being on a switched-off layer. */
function isDoubtful(verdict: Verdict, layerOff: boolean): boolean {
  return isDoubt(verdict) && !isUnseen(verdict, layerOff);
}

/** A file whose layer list cannot be read is treated as having no switched-off layers. */
function layersOf(document: PDFDocument): LayerState | undefined {
  try {
    return readLayerState(document);
  } catch {
    return undefined;
  }
}

/** One page's unseen glyphs, given what the document's layers say. */
async function unseenOnPage(
  document: PDFDocument,
  page: number,
  layers: LayerState | undefined,
  book: RenderBook | undefined
): Promise<UnseenGlyphs> {
  const reading = await readablePage(document, page, layers, book);
  const shows = reading === null ? [] : [...reading.verdicts.shows, ...reading.verdicts.formShows];
  const found = shows.map((show) => boxesIn(show, isUnseen)).filter((boxes) => boxes.length > 0);
  const open = shows.map((show) => boxesIn(show, isDoubtful)).filter((boxes) => boxes.length > 0);
  return {
    page,
    boxes: found.flat(),
    runs: found.length,
    unreadable: reading === null,
    doubtful: open.flat(),
    doubtRuns: open.length,
  };
}

/** Reads one page at a time, in whatever order the pages are asked for. */
export function unseenPageReader(
  document: PDFDocument,
  book?: RenderBook
): (page: number) => Promise<UnseenGlyphs> {
  const layers = layersOf(document);
  return (page) => unseenOnPage(document, page, layers, book);
}

/** Every page's unseen glyphs. A scan's text-recognition (OCR) layer is NOT unseen: exporting a scan's text is the point. */
export async function unseenGlyphs(
  document: PDFDocument,
  book?: RenderBook
): Promise<UnseenGlyphs[]> {
  const readOne = unseenPageReader(document, book);
  const pages: UnseenGlyphs[] = [];
  const turn = new Turn();
  for (let page = 1; page <= document.getPageCount(); page += 1) {
    await turn.giveWay();
    pages.push(await readOne(page));
  }
  return pages;
}
