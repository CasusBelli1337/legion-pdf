/**
 * Where every glyph of a page sits: the box each letter is drawn in, in PDF
 * user space, read from the same operator list pdfjs paints the page from.
 *
 * pdfjs' text content gives one width for a whole run and nothing per letter.
 * Dividing that width evenly among the letters is how a redaction mark ended up
 * over "…AMICS" while "ICS, INC." stayed legible (red team R2-C3). Here each
 * glyph is placed with the advance width its own font gives it, plus character
 * spacing, word spacing, horizontal scaling, kerning and rise – the arithmetic
 * of pdfjs' `showText`, without the canvas.
 *
 * Pure: hand it an operator list, pdfjs' OPS table and a way to look a font up.
 */

import type { PdfPoint, PdfRect } from '@shared/types';
import { IDENTITY, STATE_OPS, applyTo, initialState, matrixOf, multiply } from './glyph-state';
import type { FontLike, FontLookup, Matrix, TextState } from './glyph-state';

export interface PageGlyph {
  /** The letters this glyph stands for. A ligature is ONE glyph and several letters. */
  unicode: string;
  /** Upright box around the whole glyph cell (advance wide, ascender to descender). */
  box: PdfRect;
  /** The pen position on the baseline where the glyph starts. */
  origin: PdfPoint;
  /** Direction the text runs in, radians; 0 is left to right. */
  angle: number;
  /** Height of the face as drawn on the page, in points. */
  size: number;
  /** Drawn in render mode 3 or 7: no ink. Over a scan's picture this is its text-recognition layer. */
  invisible: boolean;
  /**
   * Text a reader of the page does not see and has no picture of either:
   * invisible text with no picture under it, text painted white, text drawn off
   * the page, or text covered by a picture drawn after it. Search still finds it
   * – it is in the file. (Set once the whole page is walked.)
   */
  hidden: boolean;
  /** Drawn wholly outside the page. pdfjs leaves such text out of what it reports as the page's text. */
  offPage: boolean;
  /**
   * True when the position is not to be trusted: vertical writing, whose metrics
   * this module does not follow. Callers refuse rather than guess.
   */
  uncertain: boolean;
}

export interface OperatorList {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}

export type OpsTable = Readonly<Record<string, number>>;

/** A glyph entry of pdfjs' `showText` argument; numbers between them are kerning. */
interface GlyphEntry {
  unicode?: unknown;
  width?: unknown;
  isSpace?: unknown;
}

/** Used when a face does not say how tall it is. Generous on purpose: a mark must cover. */
const DEFAULT_ASCENT = 0.9;
const DEFAULT_DESCENT = -0.25;
/** A face's own numbers are believed only inside these bounds (ems). */
const ASCENT_RANGE = [0.75, 1.2] as const;
const DESCENT_RANGE = [-0.4, -0.2] as const;
const INVISIBLE_MODES = new Set([3, 7]);

function clamp(value: number, [low, high]: readonly [number, number]): number {
  return Math.min(high, Math.max(low, value));
}

/** Top and bottom of the glyph cell in ems, for the face in force. */
function statedExtent(font: FontLike): { ascent: number; descent: number } {
  if (font.isType3Font !== true || font.bbox === undefined || font.fontMatrix === undefined) {
    return { ascent: font.ascent ?? 0, descent: font.descent ?? 0 };
  }
  // A Type 3 face states its box in glyph units; its matrix turns them into ems.
  const scale = font.fontMatrix[3] ?? 0.001;
  return { ascent: (font.bbox[3] ?? 0) * scale, descent: (font.bbox[1] ?? 0) * scale };
}

function verticalExtent(font: FontLike): { ascent: number; descent: number } {
  const { ascent, descent } = statedExtent(font);
  return {
    ascent: clamp(ascent > 0 ? ascent : DEFAULT_ASCENT, ASCENT_RANGE),
    descent: clamp(descent < 0 ? descent : DEFAULT_DESCENT, DESCENT_RANGE),
  };
}

/** "#ffffff" and the near-whites a producer rounds to. White on a dark band is rare; white on paper is hiding. */
function isWhite(fill: string): boolean {
  const channels = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(fill);
  return channels !== null && channels.slice(1).every((channel) => parseInt(channel, 16) >= 0xf5);
}

function boundsOf(points: readonly PdfPoint[]): PdfRect {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const bottom = Math.min(...ys);
  return { x: left, y: bottom, width: Math.max(...xs) - left, height: Math.max(...ys) - bottom };
}

interface Show {
  /** Text space (pen at the origin, horizontal scale applied) to user space. */
  render: Matrix;
  font: FontLike;
  state: TextState;
  /** Points of advance per glyph-width unit. */
  advanceScale: number;
}

function showOf(state: TextState, font: FontLike): Show {
  const pen: Matrix = [1, 0, 0, 1, state.x, state.y + state.rise];
  const flip: Matrix = [state.hScale * state.fontDirection, 0, 0, state.fontDirection, 0, 0];
  const render = multiply(multiply(multiply(state.ctm, state.textMatrix), pen), flip);
  const unit = font.fontMatrix?.[0] ?? 0.001;
  return { render, font, state, advanceScale: state.fontSize * unit };
}

function glyphAt(show: Show, entry: GlyphEntry, x: number, width: number): PageGlyph {
  const { render, font, state } = show;
  const { ascent, descent } = verticalExtent(font);
  const top = ascent * state.fontSize;
  const bottom = descent * state.fontSize;
  const corners = [
    applyTo(render, x, bottom),
    applyTo(render, x + width, bottom),
    applyTo(render, x + width, top),
    applyTo(render, x, top),
  ];
  const origin = applyTo(render, x, 0);
  const ahead = applyTo(render, x + 1, 0);
  const up = applyTo(render, x, 1);
  return {
    unicode: typeof entry.unicode === 'string' ? entry.unicode : '',
    box: boundsOf(corners),
    origin,
    angle: Math.atan2(ahead.y - origin.y, ahead.x - origin.x),
    size: Math.hypot(up.x - origin.x, up.y - origin.y) * state.fontSize,
    invisible: INVISIBLE_MODES.has(state.renderMode),
    hidden: isWhite(state.fill),
    offPage: false,
    uncertain: font.vertical === true,
  };
}

/** One `showText`: place every glyph, then leave the pen where the canvas leaves it. */
function showText(state: TextState, glyphs: unknown, out: PageGlyph[]): void {
  const font = state.font;
  if (font === null || state.fontSize === 0 || !Array.isArray(glyphs)) return;
  const show = showOf(state, font);
  let x = 0;
  for (const entry of glyphs as (GlyphEntry | number | null)[]) {
    if (typeof entry === 'number') {
      x -= (entry * state.fontSize) / 1000;
      continue;
    }
    if (entry === null || typeof entry.width !== 'number') continue;
    const width = entry.width * show.advanceScale;
    const spacing = (entry.isSpace === true ? state.wordSpacing : 0) + state.charSpacing;
    out.push(glyphAt(show, entry, x, width));
    x += width + spacing * state.fontDirection;
  }
  // Vertical faces advance down the page instead; their glyphs are already marked uncertain.
  if (font.vertical === true) state.y -= x;
  else state.x += x * state.hScale * state.fontDirection;
}

interface Walk {
  state: TextState;
  stack: TextState[];
  out: PageGlyph[];
  /** Pictures drawn so far: where, and how many glyphs had been drawn before each. */
  pictures: { box: PdfRect; after: number }[];
}

/** A picture fills the unit square of the transform in force. */
function notePicture(walk: Walk): void {
  const { ctm } = walk.state;
  const corners = [applyTo(ctm, 0, 0), applyTo(ctm, 1, 0), applyTo(ctm, 1, 1), applyTo(ctm, 0, 1)];
  walk.pictures.push({ box: boundsOf(corners), after: walk.out.length });
}

function centreIn(glyph: PageGlyph, box: PdfRect): boolean {
  const x = glyph.box.x + glyph.box.width / 2;
  const y = glyph.box.y + glyph.box.height / 2;
  return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
}

/**
 * Decide what a reader cannot see. The recognized words of a scan are invisible
 * text OVER the scan's picture – those are the page's ordinary words, not hidden.
 */
function markHidden(walk: Walk, view: readonly number[] | undefined): void {
  const page =
    view === undefined || view.length < 4
      ? null
      : {
          x: view[0] ?? 0,
          y: view[1] ?? 0,
          width: (view[2] ?? 0) - (view[0] ?? 0),
          height: (view[3] ?? 0) - (view[1] ?? 0),
        };
  walk.out.forEach((glyph, index) => {
    const over = walk.pictures.filter((picture) => centreIn(glyph, picture.box));
    const unseen = glyph.invisible
      ? over.length === 0
      : over.some((picture) => index < picture.after);
    glyph.offPage = page !== null && !centreIn(glyph, page);
    if (unseen || glyph.offPage) glyph.hidden = true;
  });
}

function save(walk: Walk): void {
  walk.stack.push({ ...walk.state });
}

function restore(walk: Walk): void {
  const previous = walk.stack.pop();
  if (previous !== undefined) walk.state = previous;
}

type WalkHandler = (walk: Walk, args: readonly unknown[], fontOf: FontLookup) => void;

/** Operators that touch the stack or draw text; everything else is in STATE_OPS. */
const WALK_OPS: Readonly<Record<string, WalkHandler>> = {
  save,
  restore,
  beginGroup: save,
  endGroup: restore,
  // Text inside a reusable graphic (a form XObject) is drawn under the form's own matrix.
  paintFormXObjectBegin: (walk, [matrix]) => {
    save(walk);
    const parsed = matrixOf(matrix);
    if (parsed !== null) walk.state.ctm = multiply(walk.state.ctm, parsed);
  },
  paintFormXObjectEnd: restore,
  paintImageXObject: notePicture,
  paintInlineImageXObject: notePicture,
  showText: (walk, [glyphs]) => showText(walk.state, glyphs, walk.out),
};

function handlersByCode(ops: OpsTable): Map<number, WalkHandler> {
  const handlers = new Map<number, WalkHandler>();
  for (const [name, handler] of Object.entries(WALK_OPS)) {
    const code = ops[name];
    if (code !== undefined) handlers.set(code, handler);
  }
  for (const [name, handler] of Object.entries(STATE_OPS)) {
    const code = ops[name];
    if (code !== undefined)
      handlers.set(code, (walk, args, fontOf) => handler(walk.state, args, fontOf));
  }
  return handlers;
}

function argsOf(value: unknown): readonly unknown[] {
  if (Array.isArray(value)) return value as unknown[];
  return value !== null && typeof value === 'object' ? Array.from(value as ArrayLike<unknown>) : [];
}

/** Every glyph the page draws, in the order the content stream draws them. */
export function walkGlyphs(
  list: OperatorList,
  ops: OpsTable,
  fontOf: FontLookup,
  view?: readonly number[]
): PageGlyph[] {
  const handlers = handlersByCode(ops);
  const walk: Walk = {
    state: { ...initialState(), ctm: IDENTITY },
    stack: [],
    out: [],
    pictures: [],
  };
  for (let index = 0; index < list.fnArray.length; index += 1) {
    const handler = handlers.get(list.fnArray[index] ?? -1);
    if (handler !== undefined) handler(walk, argsOf(list.argsArray[index]), fontOf);
  }
  markHidden(walk, view);
  return walk.out;
}
