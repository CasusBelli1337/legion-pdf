/**
 * Everything a page paints besides the glyphs themselves, in drawing order.
 *
 * core/edit/text-runs.ts already places every glyph. Whether a glyph can be
 * SEEN needs the rest of the page: the pictures and filled boxes drawn after
 * it (a later opaque one hides it), what was drawn before it (white text on a
 * dark box shows, on bare paper it does not; yellow text on a yellow page does
 * not either), the clipping path it was drawn under, and the colour, colour
 * space and transparency it was set in. This walks the same bytes with the
 * same lexer, so every offset it records lines up with a `ShowOperation`'s.
 *
 * The transform, render mode and `q`/`Q` stack come from the text walker's own
 * state handlers (text-state.ts), so the two walkers cannot disagree about
 * where anything is. The clip is followed here (scrub-text-clip.ts says why).
 *
 * Reusable graphics (form XObjects) are walked too, with the colour, clip and
 * transparency they inherit at their `Do`: what they paint is recorded against
 * that `Do`'s byte range, and the text inside them is placed for the caller to
 * judge. None of it can be rewritten from here – the page's own stream holds
 * only the `Do`.
 */

import type { PdfPoint, PdfRect } from '@shared/types';
import { tokenize, type StreamToken } from '../edit/content-lexer';
import { IDENTITY, apply, multiply, type Matrix } from '../edit/matrix';
import { STATE_HANDLERS, initialState } from '../edit/text-state';
import { scanText } from '../edit/text-runs';
import { clippedAway, isExact, narrowToCorners, showing } from './scrub-text-clip';
import { placeBox, upright } from './scrub-text-geometry';
import { INK_HANDLERS, UNREADABLE } from './scrub-text-ink';
import { INVISIBLE_ALPHA, type PaintWalk, type TextInk } from './scrub-text-paint';
import type { FormObject, ImageObject, PaintResources } from './scrub-text-resources';
import { SHAPE_HANDLERS, type PaintHandler } from './scrub-text-shapes';
import {
  addPaint,
  freshWalk,
  isLayered,
  isLayerOff,
  markPaint,
  nextSeq,
  type Range,
  type Walk,
} from './scrub-text-walk-state';

const UNIT: PdfRect = { x: 0, y: 0, width: 1, height: 1 };
const NO_FONTS = new Map();

/** A picture placed smaller than this both ways is a speck no reader makes out. */
const SPECK = 0.5;
/** Thinner than this either way, it is finer than any screen or printer draws. */
const HAIRLINE = 0.05;

/**
 * Deliberately narrower than "under half a point either way": a picture
 * stretched into a thin rule is a line the reader sees, and it stays.
 */
function isSpeck(placed: PdfRect): boolean {
  const { width, height } = placed;
  return (width < SPECK && height < SPECK) || width < HAIRLINE || height < HAIRLINE;
}

/** An inline picture's mask settings are not read, so it is never trusted to hide text. */
const INLINE_PICTURE: ImageObject = { kind: 'image', seeThrough: true, maskedAway: false };

function paintImage(walk: Walk, image: ImageObject, range: Range, name: string | null): void {
  const { state, ink } = walk;
  const placed = placeBox(state.ctm, UNIT);
  const unseen =
    image.maskedAway ||
    ink.fillAlpha <= INVISIBLE_ALPHA ||
    isSpeck(placed) ||
    clippedAway(placed, walk.clip);
  const opaque = [
    !image.seeThrough,
    ink.fillAlpha >= 1,
    !ink.softMask,
    !ink.blended,
    !isLayered(walk),
    upright(state.ctm),
    isExact(walk.clip),
  ].every(Boolean);
  const drawn = {
    kind: 'image' as const,
    box: showing(placed, walk.clip),
    placed,
    colours: [UNREADABLE],
    // A picture nobody sees hides nothing, and nothing is judged against it.
    cover: unseen ? ('none' as const) : opaque ? ('certain' as const) : ('possible' as const),
    unseen,
  };
  addPaint(walk, drawn, range, name);
}

function cornersOf(matrix: Matrix, box: PdfRect): PdfPoint[] {
  const { x, y, width, height } = box;
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ].map((corner) => apply(matrix, corner));
}

function enterForm(walk: Walk, form: FormObject, range: Range, name: string): void {
  const ctm = multiply(form.matrix, walk.state.ctm);
  const placed = form.bbox === null ? null : placeBox(ctm, form.bbox);
  const box = showing(placed, walk.clip);
  const drawn = { kind: 'form' as const, box, placed, colours: [UNREADABLE], unseen: false };
  // What the form paints is recorded piece by piece; the form itself hides nothing.
  addPaint(walk, { ...drawn, cover: 'none' }, range, name);
  const host = walk.host ?? range;
  const inner = freshWalk(initialState(ctm), form.paint, host, walk.out);
  // A form draws only inside its own box, wherever the transform has turned it.
  inner.clip =
    form.bbox === null ? walk.clip : narrowToCorners(walk.clip, cornersOf(ctm, form.bbox));
  inner.ink = { ...walk.ink };
  inner.order = walk.order;
  inner.layered = isLayered(walk) || form.layered;
  inner.layerOff = isLayerOff(walk) || form.layerOff;
  run(inner, form.content);
  walk.out.formTexts.push({
    ...host,
    scan: scanText(form.content, form.text, ctm),
    inks: inner.inks,
    fonts: new Set(form.text.fonts.keys()),
    faces: form.faces,
  });
}

function drawXObject(walk: Walk, operands: readonly StreamToken[], operator: StreamToken): void {
  const name = operands.filter((token) => token.kind === 'name').at(-1)?.text ?? '';
  const object = walk.resources.xobjects.get(name);
  const range = { start: operands[0]?.start ?? operator.start, end: operator.end };
  if (object === undefined) walk.out.unreadable = true;
  else if (object.kind === 'image') paintImage(walk, object, range, name);
  else enterForm(walk, object, range, name);
}

function showText(walk: Walk, operator: StreamToken): void {
  const { ink, state } = walk;
  const text: TextInk = {
    seq: nextSeq(walk),
    fill: ink.fill,
    stroke: ink.stroke,
    fillAlpha: ink.fillAlpha,
    strokeAlpha: ink.strokeAlpha,
    effects: ink.softMask || ink.blended,
    clipsLaterPaint: false,
    clip: walk.clip,
    layerOff: isLayerOff(walk),
    layered: isLayered(walk),
    ctm: state.ctm,
    renderMode: state.renderMode,
  };
  walk.inks.set(operator.end, text);
  if (state.renderMode % 4 !== 3) markPaint(walk);
  if (state.renderMode >= 4) {
    walk.openClips.push({ depth: state.stack.length, ink: text });
    walk.textClipPending = true;
  }
}

const show: PaintHandler = (walk, _operands, operator) => showText(walk, operator);

const PAINT_HANDLERS: Record<string, PaintHandler> = {
  ...SHAPE_HANDLERS,
  q: (walk) => {
    walk.saved.push({ ink: { ...walk.ink }, clip: walk.clip });
  },
  Q: (walk) => {
    const saved = walk.saved.pop();
    walk.ink = saved?.ink ?? walk.ink;
    walk.clip = saved?.clip ?? walk.clip;
    // A text clip is lifted by the `Q` that restores a state saved before it was made.
    const depth = Math.max(0, walk.state.stack.length - 1);
    walk.openClips = walk.openClips.filter((open) => open.depth <= depth);
  },
  Do: drawXObject,
  BI: (walk, _operands, operator) => {
    walk.inline = 'dict';
    walk.inlineStart = operator.start;
  },
  Tj: show,
  TJ: show,
  "'": show,
  '"': show,
  ET: (walk) => {
    // From here on only what falls inside the letters shows: a clip this cannot follow.
    if (walk.textClipPending) walk.clip = { ...walk.clip, followed: false };
    walk.textClipPending = false;
  },
  BDC: (walk, operands) => {
    const [tag, property] = operands.filter((token) => token.kind === 'name');
    const off = walk.resources.layersOff.has(property?.text ?? '');
    walk.marked.push(tag?.text !== 'OC' ? 'plain' : off ? 'off' : 'layer');
  },
  BMC: (walk) => {
    walk.marked.push('plain');
  },
  EMC: (walk) => {
    walk.marked.pop();
  },
};

/** Inside `BI … ID … EI` the bytes are picture data, not instructions. */
function inlineToken(walk: Walk, token: StreamToken): void {
  if (token.kind !== 'operator') return;
  if (walk.inline === 'dict' && token.text === 'ID') walk.inline = 'data';
  else if (walk.inline === 'data' && token.text === 'EI') {
    walk.inline = 'none';
    paintImage(walk, INLINE_PICTURE, { start: walk.inlineStart, end: token.end }, null);
  }
}

function run(walk: Walk, content: Uint8Array): void {
  let operands: StreamToken[] = [];
  for (const token of tokenize(content)) {
    if (walk.inline !== 'none') inlineToken(walk, token);
    else if (token.kind !== 'operator') operands.push(token);
    else {
      INK_HANDLERS[token.text]?.(walk.ink, operands, walk.resources);
      PAINT_HANDLERS[token.text]?.(walk, operands, token);
      STATE_HANDLERS[token.text]?.(walk.state, operands, NO_FONTS);
      operands = [];
    }
  }
  if (walk.inline !== 'none') walk.out.unreadable = true;
}

/** Every paint on one page, with how each piece of text on it was inked. */
export function walkPaint(content: Uint8Array, resources: PaintResources): PaintWalk {
  const out: PaintWalk = { paints: [], inks: new Map(), formTexts: [], unreadable: false };
  const walk = freshWalk(initialState(IDENTITY), resources, null, out);
  walk.inks = out.inks;
  run(walk, content);
  return out;
}
