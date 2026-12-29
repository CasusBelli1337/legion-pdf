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
import { fontCodecsOf, type FontCodec } from '../edit/font-codec';
import type { ShownGlyph } from '../edit/text-runs';
import { exportGlyphsByBox, type ExportGlyph } from '../export/export-glyphs';
import { readLayerState, type LayerState } from './scrub-layers-state';
import type { RenderBook } from './scrub-render-book';
import type { ShowVerdicts, Verdict } from './scrub-text-classify';
import { isDoubt } from './scrub-text-show';
import { readablePage, type PageReading } from './scrub-text-read';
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

function placedIn(
  entry: ShowVerdicts,
  decode: (glyph: ShownGlyph) => string | undefined
): ExportGlyph[] {
  const { show } = entry;
  const [a, b] = show.matrix;
  const scale = (Math.hypot(a, b) || 1) * (Math.sign(show.before.horizontal * show.size) || 1);
  return show.items.flatMap((item, index) =>
    item.kind === 'glyphs'
      ? item.glyphs.map((glyph, at) => ({
          origin: glyph.origin,
          dx: a / scale,
          dy: b / scale,
          text: decode(glyph),
          unseen: isUnseen(entry.glyphs[index]?.[at] ?? 'visible', entry.layerOff),
          colorHex: show.fillColor,
          renderMode: show.renderMode,
        }))
      : []
  );
}

function rememberExportGlyphs(boxes: readonly PdfRect[], reading: PageReading): void {
  const codecs = exportCodecs(reading);
  const { shows, formShows } = reading.verdicts;
  const own = shows.flatMap((entry) => {
    const codec = codecs.get(entry.show.fontName);
    return placedIn(entry, (glyph) => codec?.decode(glyph.code));
  });
  exportGlyphsByBox.set(boxes, [
    ...own,
    ...formShows.flatMap((entry) => placedIn(entry, () => undefined)),
  ]);
}

function exportCodecs(reading: PageReading): ReadonlyMap<string, FontCodec> {
  try {
    return fontCodecsOf(reading.page.node.Resources());
  } catch {
    // A bad Unicode map makes the text alignment uncertain. The unseen boxes
    // are already known and must still reach the exporters.
    return new Map();
  }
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
  book: RenderBook | undefined,
  forExport: boolean
): Promise<UnseenGlyphs> {
  const reading = await readablePage(document, page, layers, book);
  const shows = reading === null ? [] : [...reading.verdicts.shows, ...reading.verdicts.formShows];
  const found = shows.map((show) => boxesIn(show, isUnseen)).filter((boxes) => boxes.length > 0);
  const open = shows.map((show) => boxesIn(show, isDoubtful)).filter((boxes) => boxes.length > 0);
  const boxes = found.flat();
  if (forExport && reading !== null && boxes.length > 0) rememberExportGlyphs(boxes, reading);
  return {
    page,
    boxes,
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
  return (page) => unseenOnPage(document, page, layers, book, false);
}

/** Every page's unseen glyphs. A scan's text-recognition (OCR) layer is NOT unseen: exporting a scan's text is the point. */
export async function unseenGlyphs(
  document: PDFDocument,
  book?: RenderBook
): Promise<UnseenGlyphs[]> {
  const layers = layersOf(document);
  const pages: UnseenGlyphs[] = [];
  const turn = new Turn();
  for (let page = 1; page <= document.getPageCount(); page += 1) {
    await turn.giveWay();
    pages.push(await unseenOnPage(document, page, layers, book, true));
  }
  return pages;
}
