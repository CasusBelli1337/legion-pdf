/**
 * "What paragraph did the attorney click?" — the read half of text editing.
 *
 * A click lands in PDF user space. This reads the page's own drawing
 * instructions, places every glyph, works out which line the click is on and
 * which lines belong with it, and reports the paragraph the way an editor
 * needs it: its text, its lines, its font and colour, its leading and
 * alignment. The same reading is repeated at commit time so an edit can prove
 * it is still rewriting the paragraph the attorney saw.
 *
 * Refusals are loud and in plain English: invisible OCR text over a scan, and
 * text drawn through a reusable form XObject, are both things this cannot
 * honestly rewrite.
 */

import type { PDFDocument, PDFPage } from 'pdf-lib';
import type { PdfPoint, PdfRect, TextEditBlock, TextEditProbe } from '@shared/types';
import { PRODUCT_NAME } from '@shared/product';
import { fontCodecsOf, type FontCodec } from './font-codec';
import { contentStreamsOf, resourcesOf } from './page-resources';
import { joinStreams, type JoinedStreams } from './remove-text-in-rect';
import { paragraphTagsOf } from './structure';
import { inkBoundsOf } from './ink-bounds';
import { lineNumbersOf } from './line-numbers';
import { measureOf } from './measure';
import { alignmentIn, leadingOf } from './paragraph-shape';
import { paragraphAround } from './paragraphs';
import {
  commonest,
  fromFrame,
  groupLines,
  lineAt,
  placedGlyphs,
  toFrame,
  type PlacedGlyph,
  type TextLine,
} from './text-lines';
import { flowText, tokensOfLines, type OldToken } from './words';
import { scanText, type ScanResources, type ScanResult, type ShownGlyph } from './text-runs';

/** Text is there but cannot be edited honestly. The message is for the attorney. */
export class NoEditableTextError extends Error {
  override name = 'NoEditableTextError';
}

export interface PageText {
  page: PDFPage;
  pageNumber: number;
  resources: ScanResources;
  codecs: Map<string, FontCodec>;
  joined: JoinedStreams;
  scan: ScanResult;
  glyphs: PlacedGlyph[];
}

/** Everything the editor needs to know about one page's text, read once. */
export async function readPageText(document: PDFDocument, pageNumber: number): Promise<PageText> {
  const page = document.getPage(pageNumber - 1);
  const resourceDict = page.node.Resources();
  const resources = await resourcesOf(resourceDict);
  const joined = joinStreams(contentStreamsOf(page, pageNumber));
  const scan = scanText(joined.bytes, resources);
  return {
    page,
    pageNumber,
    resources,
    codecs: fontCodecsOf(resourceDict),
    joined,
    scan,
    glyphs: placedGlyphs(scan, paragraphTagsOf(document, page)),
  };
}

const UNKNOWN = '�';

export function decoderFor(codecs: Map<string, FontCodec>): (glyph: PlacedGlyph) => string {
  return (glyph) => codecs.get(glyph.fontName)?.decode(glyph.code) ?? UNKNOWN;
}

function distance(box: PdfRect, at: PdfPoint): number {
  const dx = Math.max(box.x - at.x, 0, at.x - (box.x + box.width));
  const dy = Math.max(box.y - at.y, 0, at.y - (box.y + box.height));
  return Math.hypot(dx, dy);
}

function nearest<T extends ShownGlyph>(glyphs: readonly T[], at: PdfPoint): T | null {
  let best: T | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const glyph of glyphs) {
    const gap = distance(glyph.box, at);
    if (gap < bestDistance) {
      best = glyph;
      bestDistance = gap;
    }
  }
  return best;
}

/** How far from any glyph a click may land and still mean that text. */
const REACH = 1.5;

function refuseFormText(pageText: PageText, at: PdfPoint, hit: PlacedGlyph | null): void {
  const reach = (hit?.size ?? 12) * REACH;
  const inForm = nearest(pageText.scan.nested, at);
  if (inForm === null || distance(inForm.box, at) > reach) return;
  if (hit !== null && distance(hit.box, at) <= distance(inForm.box, at)) return;
  throw new NoEditableTextError(
    `The text here is drawn inside a reusable graphic, which ${PRODUCT_NAME} cannot edit. ` +
      'Use Cover and retype instead.'
  );
}

function refuseInvisibleText(at: PdfPoint, hit: PlacedGlyph | null): void {
  if (hit === null || distance(hit.box, at) > hit.size * REACH) return;
  if (hit.renderMode !== 3 && hit.renderMode !== 7) return;
  throw new NoEditableTextError(
    'The words here are part of a scanned picture. The text underneath comes from text ' +
      'recognition and is invisible, so there is nothing to retype in place. Use Cover and retype.'
  );
}

/** Pleading paper's numbers belong to the page, never to the text beside them. */
function refuseLineNumber(pageLines: readonly TextLine[], index: number): void {
  const line = pageLines[index];
  if (line === undefined || !lineNumbersOf(pageLines).has(line)) return;
  throw new NoEditableTextError(
    "That is one of the pleading paper's line numbers. They are part of the page, so they " +
      'are not edited. Click on a line of text instead.'
  );
}

export interface FoundBlock {
  block: TextEditBlock;
  lines: TextLine[];
  /** The paragraph's words in reading order, each with the glyphs that draw it. */
  tokens: OldToken[];
  /** Every line on the page in this text direction, for column edges. */
  pageLines: TextLine[];
  angle: number;
  fontName: string;
  codec: FontCodec | undefined;
}

/** What an unreadable font reports: nothing known, nothing reusable. */
const NO_CODEC = {
  baseFont: '',
  bold: false,
  italic: false,
  family: 'serif',
  reusable: false,
} as const;

function fontOf(codec: FontCodec | undefined, tokens: readonly OldToken[]): TextEditBlock['font'] {
  const face = codec ?? NO_CODEC;
  // The ink decides: the spaces a writer leaves at a paragraph's end are often another size.
  const styles = tokens.flatMap((token) => token.units.map((unit) => unit.style));
  return {
    documentFont: face.baseFont,
    sizePt: commonest(styles.map((style) => style.size)) ?? 0,
    colorHex: commonest(styles.map((style) => style.color)) ?? '#000000',
    bold: face.bold,
    italic: face.italic,
    designFamily: face.family,
    reusable: face.reusable,
  };
}

function blockOf(found: Omit<FoundBlock, 'block'>, pageNumber: number): TextEditBlock {
  const alignment = alignmentIn(found.lines, found.pageLines);
  const measure = measureOf(found.lines, found.pageLines, alignment);
  return {
    page: pageNumber,
    rect: inkBoundsOf(found.lines),
    lines: found.lines.map((line) => ({
      text: line.text,
      origin: fromFrame({ along: line.start, across: line.baseline }, found.angle),
      width: line.end - line.start,
    })),
    text: flowText(found.tokens),
    font: fontOf(found.codec, found.tokens),
    leadingPt: leadingOf(found.lines),
    alignment,
    measure: { left: measure.left, right: measure.right },
    angle: (found.angle * 180) / Math.PI,
  };
}

/** The paragraph under `at`, or null when the click is not on any text. */
export function findBlock(pageText: PageText, at: PdfPoint): FoundBlock | null {
  const hit = nearest(pageText.glyphs, at);
  refuseFormText(pageText, at, hit);
  refuseInvisibleText(at, hit);
  if (hit === null || distance(hit.box, at) > hit.size * REACH) return null;
  const decode = decoderFor(pageText.codecs);
  const pageLines = groupLines(pageText.glyphs, hit.angle, decode);
  const index = lineAt(pageLines, toFrame(at, hit.angle));
  if (index < 0) return null;
  refuseLineNumber(pageLines, index);
  const lines = paragraphAround(pageLines, index).flatMap((at) => pageLines[at] ?? []);
  const tokens = tokensOfLines(lines, hit.angle);
  const fontName =
    commonest(tokens.flatMap((token) => token.units.map((unit) => unit.style.fontName))) ?? '';
  const partial = {
    lines,
    tokens,
    pageLines,
    angle: hit.angle,
    fontName,
    codec: pageText.codecs.get(fontName),
  };
  return { ...partial, block: blockOf(partial, pageText.pageNumber) };
}

export async function inspectTextAt(
  document: PDFDocument,
  probe: TextEditProbe
): Promise<TextEditBlock | null> {
  const pageCount = document.getPageCount();
  if (!Number.isInteger(probe.page) || probe.page < 1 || probe.page > pageCount) {
    throw new RangeError(
      `This document has pages 1 through ${pageCount}; there is no page ${probe.page}.`
    );
  }
  const pageText = await readPageText(document, probe.page);
  return findBlock(pageText, probe.at)?.block ?? null;
}
