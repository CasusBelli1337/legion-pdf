/**
 * The proof BEFORE the burn: every letter of every marked search hit lies
 * wholly inside a mark.
 *
 * The other proofs ask whether text is left INSIDE a box. None asked whether
 * the box was on the word – so a mark that sat beside "DYNAMICS" burned the
 * words before it, left "ICS, INC." legible, and was reported verified (red
 * team R2-C3). The marks are made from pdfjs' glyph positions in the renderer;
 * here the same hit is located again with this process's own reader
 * (core/edit: the content stream and the fonts' widths, no pdfjs), and each of
 * its letters must be covered. Two engines have to agree before a pixel is
 * painted. A hit this reader cannot find (a font it cannot decode, text inside
 * a reusable graphic) is counted, not guessed at – the ink proof still runs. But
 * when it reads the marked words somewhere else on the page, and other words
 * under the hit's own boxes, the hit is from another page: that is refused.
 */

import { visibleFrame } from '@core/page-frame';
import type { PdfRect, RedactApplyOptions, RedactionBox, TextMatch } from '@shared/types';
import { fold } from '@shared/text-fold';
import { readPageText, type PlacedGlyph } from '@core/edit';
import { decoderFor } from '@core/edit/inspect-text';
import { loadPdf } from '@core/ops';
import { throwIfTooLarge } from '@core/streams/decode-capped';

/** One marked search hit, as the ink proof needs it. */
export interface MarkedInstance {
  page: number;
  text: string;
  /** The hit's own boxes: where its letters are drawn. */
  quads: PdfRect[];
  /** Cells of the page's OTHER letters near it; ink inside them is theirs. Empty when unknown. */
  others: PdfRect[];
  /** True when the second reader found the hit's letters. When false, only the ink can speak. */
  located: boolean;
  /** True when the text runs up or down the page rather than across it. */
  turned: boolean;
}

/** A box this many times taller than wide is a line of text running up or down the page, not one thin letter. */
const TURNED_RATIO = 6;

export interface CoverageProof {
  /** Hits found again by the second reader, with every letter inside a mark. */
  proved: number;
  /** Hits the second reader could not find; only the ink proof speaks for them. */
  unlocated: number;
  instances: MarkedInstance[];
}

interface Shortfall {
  page: number;
  text: string;
  /** Points of the worst letter left outside every mark. */
  outside: number;
  /** True when the mark does not say where its text is and the text was not found on the page. */
  unplaced?: boolean;
  /** True when the hit's boxes do not spell its text, and the text is elsewhere on the page. */
  elsewhere?: boolean;
}

function problemOf(first: Shortfall): string {
  if (first.unplaced === true) {
    return (
      `on page ${first.page} the mark for "${first.text}" does not say where that text is, ` +
      'and the text could not be found on the page to check it'
    );
  }
  if (first.elsewhere === true) {
    return `Legion PDF could not confirm that the mark on page ${first.page} covers "${first.text}"`;
  }
  const points = Math.max(1, Math.round(first.outside));
  return (
    `on page ${first.page} the mark for "${first.text}" does not cover all of that text ` +
    `(about ${points} ${points > 1 ? 'points are' : 'point is'} outside the box)`
  );
}

function messageFor(shortfalls: readonly Shortfall[]): string {
  const [first] = shortfalls;
  const more = shortfalls.length - 1;
  const where = first === undefined ? 'a mark' : problemOf(first);
  const others =
    more > 0 ? `, and ${more} more ${more === 1 ? 'mark has' : 'marks have'} the same problem` : '';
  return (
    `The redaction was NOT applied: ${where}${others}. The original document was not changed. ` +
    (first?.elsewhere === true ? 'Delete the mark' : 'Make the mark larger, or delete it') +
    ' and draw a box over the text by hand, then apply again.'
  );
}

/** Thrown when a marked hit's letters are not all inside the marks. Nothing has been burned. */
export class RedactionCoverageError extends Error {
  readonly code = 'REDACTION_COVERAGE';
  constructor(readonly shortfalls: readonly Shortfall[]) {
    super(messageFor(shortfalls));
    this.name = 'RedactionCoverageError';
  }
}

/** Letters only: blanks are not reliably drawn as glyphs. */
function lettersOf(text: string): string {
  return fold(text).replace(/\s+/g, '');
}

/** How far inside a mark's edge a letter may end and still count as covered (rounding). */
const TOLERANCE = 0.5;
/** The part of a glyph cell that surely holds ink: below the baseline to the top of a capital. */
const BELOW = 0.22;
const ABOVE = 0.7;

/** The box a glyph's ink sits in. An upright glyph is boxed tighter than its font's tall cell. */
function inkBand(glyph: PlacedGlyph): PdfRect {
  if (Math.abs(Math.sin(glyph.angle)) > 0.02) return glyph.box;
  const up = Math.cos(glyph.angle) >= 0 ? 1 : -1;
  const low = glyph.origin.y - (up > 0 ? BELOW : ABOVE) * glyph.size;
  return { x: glyph.box.x, y: low, width: glyph.box.width, height: (BELOW + ABOVE) * glyph.size };
}

function intersects(a: PdfRect, b: PdfRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function centreInside(box: PdfRect, quad: PdfRect): boolean {
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  return x >= quad.x && x <= quad.x + quad.width && y >= quad.y && y <= quad.y + quad.height;
}

/** The parts of `rect` not covered by `mark`. */
function minus(rect: PdfRect, mark: PdfRect): PdfRect[] {
  if (!intersects(rect, mark)) return [rect];
  const right = rect.x + rect.width;
  const top = rect.y + rect.height;
  const markRight = mark.x + mark.width;
  const markTop = mark.y + mark.height;
  const low = Math.max(rect.y, mark.y);
  const high = Math.min(top, markTop);
  return [
    { x: rect.x, y: rect.y, width: rect.width, height: mark.y - rect.y },
    { x: rect.x, y: markTop, width: rect.width, height: top - markTop },
    { x: rect.x, y: low, width: mark.x - rect.x, height: high - low },
    { x: markRight, y: low, width: right - markRight, height: high - low },
  ].filter((piece) => piece.width > 0 && piece.height > 0);
}

/** How many points of `rect` (its longest uncovered side) no mark covers. Zero when covered. */
export function uncovered(rect: PdfRect, marks: readonly PdfRect[]): number {
  const inner = {
    x: rect.x + TOLERANCE,
    y: rect.y + TOLERANCE,
    width: rect.width - TOLERANCE * 2,
    height: rect.height - TOLERANCE * 2,
  };
  if (inner.width <= 0 || inner.height <= 0) return 0;
  let pieces = [inner];
  for (const mark of marks) pieces = pieces.flatMap((piece) => minus(piece, mark));
  return pieces.reduce((worst, piece) => Math.max(worst, piece.width, piece.height), 0);
}

interface PageLetters {
  glyphs: PlacedGlyph[];
  /** Every glyph's letters, concatenated, and which glyph each came from. */
  text: string;
  glyphAt: number[];
  /** The page's visible box; text wholly outside it is not in any picture of the page. */
  crop: PdfRect;
}

function lettersOfPage(
  glyphs: PlacedGlyph[],
  decode: (glyph: PlacedGlyph) => string,
  crop: PdfRect
): PageLetters {
  let text = '';
  const glyphAt: number[] = [];
  glyphs.forEach((glyph, index) => {
    const letters = lettersOf(decode(glyph));
    text += letters;
    for (let at = 0; at < letters.length; at += 1) glyphAt.push(index);
  });
  return { glyphs, text, glyphAt, crop };
}

/**
 * The glyphs of each place the hit's text is drawn that touches the hit's own
 * boxes. A hit that carries NO boxes cannot say which copy it means, so the
 * copies its MARKS touch are the ones held to the proof – and a hit whose marks
 * touch no copy at all is refused: nothing passes for want of a place.
 */
function locate(page: PageLetters, match: TextMatch, marks: readonly PdfRect[]): number[][] {
  const needle = lettersOf(match.text);
  const found: number[][] = [];
  const offPage: number[][] = [];
  if (needle === '') return found;
  for (let at = page.text.indexOf(needle); at !== -1; at = page.text.indexOf(needle, at + 1)) {
    const indices = [...new Set(page.glyphAt.slice(at, at + needle.length))];
    // The same letters a word further along are another hit, with marks of its own.
    const where = match.quads.length > 0 ? match.quads : marks;
    const inside = indices.filter((index) => {
      const glyph = page.glyphs[index];
      return glyph !== undefined && where.some((quad) => centreInside(glyph.box, quad));
    });
    const enough = match.quads.length > 0 ? inside.length * 2 >= indices.length : inside.length > 0;
    if (enough) found.push(indices);
    else if (indices.every((index) => isOffPage(page, index))) offPage.push(indices);
  }
  // Text drawn off the page has no place a mark could cover: rebuilding the page from its
  // picture is what destroys it, and any mark on the page does that.
  return found.length > 0 ? found : offPage;
}

/**
 * The hit's words are on this page, whole and readable, and what is drawn in the
 * hit's own boxes is something else. A hit that is only unreadable to this
 * reader never looks like this: it finds the words nowhere.
 */
function isElsewhere(page: PageLetters, match: TextMatch): boolean {
  const term = plain(lettersOf(match.text));
  if (match.quads.length === 0 || !plain(page.text).includes(term)) return false;
  const lines = match.quads.map((quad) => plain(lettersIn(page, quad)));
  return /[\p{L}\p{N}]{2}/u.test(lines.join('')) && !spells(lines, term);
}

function plain(text: string): string {
  return text.replace(/[^\p{L}\p{N}]/gu, '');
}

/** What is drawn in one of the hit's boxes, from left to right, whatever order the file stores it in. */
function lettersIn({ text, glyphs, glyphAt }: PageLetters, quad: PdfRect): string {
  return glyphAt
    .map((index, at) => ({ glyph: glyphs[index], letter: text[at] ?? '' }))
    .filter(({ glyph }) => glyph !== undefined && centreInside(glyph.box, quad))
    .sort((a, b) =>
      Math.abs(Math.sin(a.glyph?.angle ?? 0)) > 0.02
        ? 0
        : (a.glyph?.box.x ?? 0) - (b.glyph?.box.x ?? 0)
    )
    .map(({ letter }) => letter)
    .join('');
}

/**
 * The boxes of a hit follow the term: read one after the other they spell it,
 * even when the file stores its second line first or breaks it with a hyphen. A
 * box may catch one letter of the word beside it, at either end.
 */
function spells(lines: readonly string[], term: string): boolean {
  let reached = new Set([0]);
  for (const line of lines) {
    const readings = [line, line.slice(1), line.slice(0, -1), line.slice(1, -1)];
    const next = new Set<number>();
    for (const at of reached)
      for (const reading of readings)
        if (term.startsWith(reading, at)) next.add(at + reading.length);
    reached = next;
  }
  return reached.has(term.length);
}

function isOffPageGlyph(page: PageLetters, glyph: PlacedGlyph | undefined): boolean {
  return glyph !== undefined && !intersects(glyph.box, page.crop);
}

function isOffPage(page: PageLetters, index: number): boolean {
  return isOffPageGlyph(page, page.glyphs[index]);
}

function hitsOnPage(boxes: readonly RedactionBox[], page: number): TextMatch[] {
  const hits = new Map<string, TextMatch>();
  for (const box of boxes) {
    const match = box.sourceMatch;
    if (box.page !== page || match === undefined || match.text.trim() === '') continue;
    hits.set(`${match.index}:${match.text}`, match);
  }
  return [...hits.values()];
}

interface PageProof {
  proof: CoverageProof;
  shortfalls: Shortfall[];
}

/** What the second reader found for one hit: its own glyphs, and the instance the ink proof is handed. */
function instanceOf(page: number, letters: PageLetters | null, match: TextMatch, own: number[]) {
  const glyphs = own.flatMap((index) => letters?.glyphs[index] ?? []);
  const located = glyphs.length > 0;
  const mine = new Set(own);
  const others = located
    ? (letters?.glyphs ?? []).filter((_, index) => !mine.has(index)).map((glyph) => glyph.box)
    : [];
  // A hit with no boxes of its own is given the boxes the second reader found for it.
  const quads = match.quads.length > 0 ? match.quads : glyphs.map((glyph) => glyph.box);
  const sideways = glyphs.filter((glyph) => Math.abs(Math.sin(glyph.angle)) > 0.7).length;
  const turned = located
    ? sideways * 2 > glyphs.length
    : quads.every((quad) => quad.height > quad.width * TURNED_RATIO);
  return { glyphs, instance: { page, text: match.text, quads, others, located, turned } };
}

/** Why a hit the second reader did not find may not be left to the ink proof; null when it may. */
function misplacement(letters: PageLetters | null, match: TextMatch): Partial<Shortfall> | null {
  if (match.quads.length === 0) return { unplaced: true };
  return letters !== null && isElsewhere(letters, match) ? { elsewhere: true } : null;
}

function provePage(
  out: PageProof,
  page: number,
  letters: PageLetters | null,
  hits: readonly TextMatch[],
  marks: readonly PdfRect[]
): void {
  for (const match of hits) {
    const places = letters === null ? [] : locate(letters, match, marks);
    const { glyphs, instance } = instanceOf(page, letters, match, [...new Set(places.flat())]);
    const misplaced = instance.located ? null : misplacement(letters, match);
    if (misplaced !== null) {
      out.shortfalls.push({ page, text: match.text, outside: 0, ...misplaced });
      continue;
    }
    const onPage = glyphs.filter((glyph) => letters === null || !isOffPageGlyph(letters, glyph));
    if (instance.located && onPage.length === 0) {
      // Wholly off the page: no picture of the page shows it, so there is no ink to check either.
      out.proof.proved += 1;
      continue;
    }
    out.proof.instances.push(instance);
    if (!instance.located) {
      out.proof.unlocated += 1;
      continue;
    }
    const outside = Math.max(0, ...onPage.map((glyph) => uncovered(inkBand(glyph), marks)));
    if (outside > 0) out.shortfalls.push({ page, text: match.text, outside });
    else out.proof.proved += 1;
  }
}

async function lettersOn(
  document: Awaited<ReturnType<typeof loadPdf>>,
  page: number
): Promise<PageLetters | null> {
  const { crop } = visibleFrame(document.getPage(page - 1));
  try {
    const text = await readPageText(document, page);
    return lettersOfPage(text.glyphs, decoderFor(text.codecs), crop);
  } catch (error) {
    throwIfTooLarge(error);
    // A page this reader cannot parse proves nothing either way; the ink proof still runs.
    return null;
  }
}

/**
 * Prove that every marked search hit is covered by the marks, or throw.
 * Hand-drawn boxes name no text and are not this proof's business.
 */
export async function proveMarksCoverText(
  bytes: Uint8Array,
  options: RedactApplyOptions
): Promise<CoverageProof> {
  const out: PageProof = { proof: { proved: 0, unlocated: 0, instances: [] }, shortfalls: [] };
  const pages = [...new Set(options.boxes.map((box) => box.page))].sort((a, b) => a - b);
  const document = await loadPdf(bytes, 'document being redacted');
  for (const page of pages) {
    const hits = hitsOnPage(options.boxes, page);
    if (hits.length === 0) continue;
    const marks = options.boxes.filter((box) => box.page === page).map((box) => box.rect);
    provePage(out, page, await lettersOn(document, page), hits, marks);
  }
  if (out.shortfalls.length > 0) throw new RedactionCoverageError(out.shortfalls);
  return out.proof;
}
