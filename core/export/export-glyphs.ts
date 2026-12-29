import type { PdfPoint, PdfRect } from '@shared/types';
import { spanOverlaps, type TextSpan } from '@shared/unseen-text';

export interface ExportGlyph {
  origin: PdfPoint;
  /** Direction of travel along the baseline, in user space. */
  dx: number;
  dy: number;
  text: string | undefined;
  unseen: boolean;
  colorHex: string;
  renderMode: number;
}

// Main's exporters share the original box list. Pair it with its glyphs without
// changing the box-only answer serialized for the viewer and search.
export const exportGlyphsByBox = new WeakMap<readonly PdfRect[], readonly ExportGlyph[]>();

export interface ExportText {
  text: string;
  leftOut: number;
  /** Style of the first surviving glyph when the run started with hidden ink. */
  style?: Pick<ExportGlyph, 'colorHex' | 'renderMode'>;
}

const POSITION_EPSILON = 0.15;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;

function along(glyph: ExportGlyph, span: TextSpan): number {
  return (glyph.origin.x - span.x) * glyph.dx + (glyph.origin.y - span.y) * glyph.dy;
}

function sameBaseline(glyph: ExportGlyph, span: TextSpan): boolean {
  const across = (glyph.origin.y - span.y) * glyph.dx - (glyph.origin.x - span.x) * glyph.dy;
  return Math.abs(across) <= POSITION_EPSILON;
}

function usesDirection(glyph: ExportGlyph, span: TextSpan): boolean {
  const dx = span.axes?.dx ?? span.width;
  const dy = span.axes?.dy ?? 0;
  const length = Math.hypot(dx, dy);
  return length > 0 && (dx * glyph.dx + dy * glyph.dy) / length > 0.9999;
}

function axesAt(span: TextSpan, glyphs: readonly ExportGlyph[]): TextSpan {
  if (span.axes !== undefined) return span;
  // Word's layout records only the origin and advance. For text turned in the
  // content stream, recover the direction at that pen position.
  const first = glyphs.find(
    ({ origin }) => Math.hypot(origin.x - span.x, origin.y - span.y) <= POSITION_EPSILON
  );
  if (first === undefined) return span;
  return {
    ...span,
    axes: {
      dx: first.dx * span.width,
      dy: first.dy * span.width,
      upX: -first.dy * span.size,
      upY: first.dx * span.size,
    },
  };
}

function placedIn(span: TextSpan, glyphs: readonly ExportGlyph[]): ExportGlyph[] {
  return glyphs.filter((glyph) => {
    if (!usesDirection(glyph, span) || !sameBaseline(glyph, span)) return false;
    const distance = along(glyph, span);
    return distance >= -POSITION_EPSILON && distance < span.width - POSITION_EPSILON;
  });
}

/** Spaces and characters with no width (a zero-width space, a soft hyphen) are not always kept by the reader. */
const keyOf = (text: string): string => text.normalize('NFKD').replace(/[\s\p{Cf}]/gu, '');

interface TextUnit {
  key: string;
  offset: number;
}

interface GlyphUnit {
  key: string;
  glyph: ExportGlyph;
}

function textUnits(text: string): TextUnit[] {
  const units: TextUnit[] = [];
  let offset = 0;
  for (const char of text) {
    for (const key of keyOf(char)) units.push({ key, offset });
    offset += char.length;
  }
  return units;
}

function glyphUnits(glyphs: readonly ExportGlyph[]): GlyphUnit[] {
  return glyphs.flatMap((glyph) =>
    [...keyOf(glyph.text ?? '\uFFFD')].map((key) => ({ key, glyph }))
  );
}

function bind(units: readonly TextUnit[], glyphs: readonly GlyphUnit[]) {
  if (units.length !== glyphs.length) return null;
  const hidden = new Set<number>();
  for (const [index, unit] of units.entries()) {
    const other = glyphs[index];
    if (other?.key !== unit.key || other.glyph.text === undefined) return null;
    if (other.glyph.unseen) hidden.add(unit.offset);
  }
  return hidden;
}

function reverseGroups(units: readonly GlyphUnit[], rtl: boolean): GlyphUnit[] {
  const groups: { reverse: boolean; units: GlyphUnit[] }[] = [];
  for (const unit of units) {
    const reverse = rtl === RTL.test(unit.key);
    const previous = groups.at(-1);
    if (previous?.reverse === reverse) previous.units.push(unit);
    else groups.push({ reverse, units: [unit] });
  }
  return groups.flatMap((group) => (group.reverse ? group.units.reverse() : group.units));
}

function hiddenOffsets(
  text: string,
  words: readonly Word[],
  glyphs: readonly ExportGlyph[]
): ReadonlySet<number> | null {
  const units = textUnits(text);
  const placed = glyphUnits(glyphs);
  const forwards = bind(units, placed);
  if (!RTL.test(text)) return forwards;
  // Reading order may reverse a whole line or a directional stretch within
  // it. A number in a reversed line still reads in its original digit order.
  const reversed = [...placed].reverse();
  const candidates = [
    placed,
    reversed,
    reverseGroups(placed, true),
    reverseGroups(reversed, false),
  ];
  const tied = candidates.map((order) => bind(units, order)).filter((offsets) => offsets !== null);
  const first = tied[0];
  return first === undefined
    ? null
    : tied
        .slice(1)
        .reduce<ReadonlySet<number>>(
          (hidden, next) => resolveAmbiguousWords(words, units, hidden, next),
          first
        );
}

function resolveAmbiguousWords(
  words: readonly Word[],
  units: readonly TextUnit[],
  forwards: ReadonlySet<number>,
  backwards: ReadonlySet<number>
): ReadonlySet<number> {
  const ambiguous = units.filter(({ offset }) => forwards.has(offset) !== backwards.has(offset));
  const whole = words.filter(({ start, end }) =>
    ambiguous.some(({ offset }) => offset >= start && offset < end)
  );
  const hidden = new Set(forwards);
  for (const { start, end } of whole) {
    for (let offset = start; offset < end; offset += 1) hidden.add(offset);
  }
  return hidden;
}

function keptStyle(glyphs: readonly ExportGlyph[]): ExportText['style'] {
  const first = glyphs.find((glyph) => glyph.text?.trim());
  if (first?.unseen !== true) return undefined;
  return glyphs.find((glyph) => !glyph.unseen && glyph.text?.trim());
}

interface Word {
  text: string;
  start: number;
  end: number;
}

function wordsOf(text: string): Word[] {
  return Array.from(text.matchAll(/\S+/gu), ({ 0: word, index }) => ({
    text: word,
    start: index,
    end: index + word.length,
  }));
}

function omitLetters(
  text: string,
  words: readonly Word[],
  hidden: ReadonlySet<number>
): ExportText {
  let kept = '';
  let leftOut = 0;
  let previousEnd = 0;
  let omitting = false;
  let gap: string | undefined;
  for (const word of words) {
    gap ??= text.slice(previousEnd, word.start);
    previousEnd = word.end;
    let offset = word.start;
    let visible = '';
    for (const char of word.text) {
      if (hidden.has(offset)) {
        if (!omitting) leftOut += 1;
        omitting = true;
      } else {
        omitting = false;
        visible += char;
      }
      offset += char.length;
    }
    if (visible === '') continue;
    kept += gap + visible;
    gap = undefined;
  }
  return { text: kept === '' ? kept : kept + text.slice(previousEnd), leftOut };
}

interface PlacedWord {
  key: string;
  visible: boolean;
}

function placedWords(glyphs: readonly ExportGlyph[]): PlacedWord[] {
  const words: PlacedWord[] = [];
  let word: PlacedWord | undefined;
  for (const glyph of glyphs) {
    const key = keyOf(glyph.text ?? '\uFFFD');
    if (key === '') {
      word = undefined;
      continue;
    }
    if (word === undefined) {
      word = { key: '', visible: true };
      words.push(word);
    }
    word.key += key;
    word.visible &&= !glyph.unseen && glyph.text !== undefined;
  }
  return words;
}

/** Only complete words anchored at a run edge are safe when its letters cannot be tied. */
function knownEdge(words: readonly Word[], placed: readonly PlacedWord[]): Word[] {
  const kept: Word[] = [];
  for (const [index, word] of words.entries()) {
    const drawn = placed[index];
    if (drawn?.key !== keyOf(word.text)) break;
    if (drawn.visible) kept.push(word);
  }
  return kept;
}

function omitUncertain(
  text: string,
  words: readonly Word[],
  glyphs: readonly ExportGlyph[]
): ExportText {
  const placed = placedWords(glyphs);
  const kept = new Set<Word>();
  if (!RTL.test(text) && placed.length === words.length && glyphs.some((glyph) => glyph.unseen)) {
    for (const word of knownEdge(words, placed)) kept.add(word);
    for (const word of knownEdge([...words].reverse(), placed.reverse())) kept.add(word);
  }
  const omitted = words.filter((word) => !kept.has(word));
  const offsets = new Set(
    omitted.flatMap(({ start, end }) =>
      Array.from({ length: end - start }, (_value, index) => start + index)
    )
  );
  return { ...omitLetters(text, words, offsets), leftOut: omitted.length };
}

/**
 * A hidden letter starts somewhere on this line. The line's box also touches boxes of
 * its neighbours above and below, which say nothing about its own letters.
 */
function hidesALetter(span: TextSpan, glyphs: readonly ExportGlyph[]): boolean {
  if (span.width <= 0 || span.size <= 0) return true;
  const { dx, dy, upX, upY } = span.axes ?? { dx: span.width, dy: 0, upX: 0, upY: span.size };
  // In the text's own two directions, whatever its matrix does to them: slanted, turned,
  // mirrored and squeezed text has an "up" that is not square to its baseline.
  const area = dx * upY - dy * upX;
  if (area === 0) return true;
  const slack = POSITION_EPSILON / Math.hypot(dx, dy);
  return glyphs.some((glyph) => {
    if (!glyph.unseen) return false;
    const [x, y] = [glyph.origin.x - span.x, glyph.origin.y - span.y];
    const alongLine = (x * upY - y * upX) / area;
    const aboveLine = (dx * y - dy * x) / area;
    return alongLine >= -slack && alongLine <= 1 + slack && Math.abs(aboveLine) <= 0.5;
  });
}

function withoutHidden(text: string, frame: TextSpan, glyphs: readonly ExportGlyph[]): ExportText {
  const placed = placedIn(frame, glyphs);
  if (placed.length > 0 && !hidesALetter(frame, glyphs)) return { text, leftOut: 0 };
  const words = wordsOf(text);
  const offsets = hiddenOffsets(text, words, placed);
  if (offsets?.size === 0) return { text, leftOut: 0 };
  const filtered =
    offsets === null ? omitUncertain(text, words, placed) : omitLetters(text, words, offsets);
  const style = keptStyle(placed);
  return style === undefined ? filtered : { ...filtered, style };
}

/** Keep the exporter's own text order and normalization, using the stream only for placement. */
export function exportTextFilter(unseen: readonly PdfRect[]) {
  const glyphs = exportGlyphsByBox.get(unseen) ?? [];
  return (text: string, span: TextSpan): ExportText => {
    if (unseen.length === 0 || text.trim() === '') return { text, leftOut: 0 };
    const frame = axesAt(span, glyphs);
    if (frame.width > 0 && !spanOverlaps(frame, unseen)) return { text, leftOut: 0 };
    return withoutHidden(text, frame, glyphs);
  };
}
