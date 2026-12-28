/**
 * The shapes a page draws: building a path, painting it, and clipping to it.
 *
 * Each painted shape is recorded with the colours it lays down and whether it
 * hides what is under it. Only one kind of shape is ever CERTAIN to hide: an
 * upright rectangle, filled in a colour that can be read, fully opaque, with
 * no mask, blend mode, overprint or layer, under a clip this code follows.
 * That is the box a careless "redaction" draws over text. Any other fill that
 * may hide is 'possible' (reported, never acted on), and paint that plainly
 * lets text show through (an outline, a see-through highlight) hides nothing.
 */

import type { PdfPoint, PdfRect } from '@shared/types';
import type { StreamToken } from '../edit/content-lexer';
import { apply } from '../edit/matrix';
import { numbersOf } from '../edit/text-state';
import { isExact, showing } from './scrub-text-clip';
import { pointsOf } from './scrub-text-geometry';
import { UNREADABLE, toneOf, type Colour } from './scrub-text-ink';
import { INVISIBLE_ALPHA, type Cover } from './scrub-text-paint';
import { closeSubpath, curveTo, filledBoxes, lineTo, startSubpath } from './scrub-text-path';
import { isThick, penOf, strokeBands, strokeReach } from './scrub-text-strokes';
import {
  addPaint,
  finishPath,
  isLayered,
  type Channel,
  type Range,
  type Walk,
} from './scrub-text-walk-state';

export type PaintHandler = (walk: Walk, operands: StreamToken[], operator: StreamToken) => void;

/** Below this a fill is a tint: what is under it still shows. */
const NEARLY_OPAQUE = 0.9;

function placed(walk: Walk, points: readonly PdfPoint[]): PdfPoint[] {
  return points.map((point) => apply(walk.state.ctm, point));
}

/** The four corners of `x y w h re`, in drawing order, and back to the first: it is closed. */
function rectangleCorners(operands: readonly StreamToken[]): PdfPoint[] {
  const [x = 0, y = 0, width = 0, height = 0] = numbersOf(operands).slice(-4);
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
    { x, y },
  ];
}

/** Whether paint in one channel hides what is under it, given whether its exact boxes are known. */
function coverOf(walk: Walk, channel: Channel, boxed: boolean): Cover {
  const { ink } = walk;
  const fills = channel === 'fill';
  const alpha = fills ? ink.fillAlpha : ink.strokeAlpha;
  if (ink.blended || alpha < NEARLY_OPAQUE) return 'none';
  const certain = [
    boxed,
    alpha >= 1,
    !ink.softMask,
    !(fills ? ink.overprint : ink.strokeOverprint),
    !isLayered(walk),
    isExact(walk.clip),
    toneOf(fills ? ink.fill : ink.stroke) !== 'unknown',
  ].every(Boolean);
  return certain ? 'certain' : 'possible';
}

function coloursOf(walk: Walk, painted: readonly Channel[]): Colour[] {
  const { ink } = walk;
  if (ink.softMask || ink.blended || isLayered(walk)) return [UNREADABLE];
  return painted.map((channel) => (channel === 'fill' ? ink.fill : ink.stroke));
}

interface Painting {
  channels: readonly Channel[];
  evenOdd: boolean;
}

/** Where a shape lays its paint, piece by piece, and whether those pieces hide what is under them. */
interface Laid {
  pieces: PdfRect[];
  cover: Cover;
}

/**
 * A fill whose exact boxes are known is laid box by box, so the text between
 * two table rules drawn as one path is not taken to be under them. Any other
 * fill is one piece: the box around it.
 */
function laidFill(walk: Walk, bounds: PdfRect, evenOdd: boolean): Laid {
  const boxes = filledBoxes(walk.path, evenOdd);
  return { pieces: boxes ?? [bounds], cover: coverOf(walk, 'fill', boxes !== null) };
}

/**
 * A thin stroke is a rule or a border and hides nothing. A stroke from a pen
 * thick enough to hide text is laid band by band when its bands are sure, and
 * otherwise as the box around everything it could have inked.
 */
function laidStroke(walk: Walk, bounds: PdfRect): Laid {
  const { ink, path, state } = walk;
  const pen = penOf(state.ctm, ink.lineWidth);
  if (!isThick(pen)) return { pieces: [bounds], cover: 'none' };
  // A dashed line leaves gaps: where it inks is not followed.
  const bands = ink.dashed ? null : strokeBands(path, state.ctm, pen);
  return {
    pieces: bands ?? [strokeReach(bounds, pen)],
    cover: coverOf(walk, 'stroke', bands !== null),
  };
}

function paintShape(walk: Walk, painting: Painting, range: Range): void {
  const { ink, path } = walk;
  const painted = painting.channels.filter(
    (channel) => (channel === 'fill' ? ink.fillAlpha : ink.strokeAlpha) > INVISIBLE_ALPHA
  );
  if (path.bounds !== null && painted.length > 0) {
    const { pieces, cover } = painted.includes('fill')
      ? laidFill(walk, path.bounds, painting.evenOdd)
      : laidStroke(walk, path.bounds);
    const colours = coloursOf(walk, painted);
    for (const piece of pieces) {
      const drawn = { kind: 'shape' as const, placed: piece, colours, cover, unseen: false };
      addPaint(walk, { ...drawn, box: showing(piece, walk.clip) }, range, null);
    }
  }
  finishPath(walk);
}

function rangeOf(operands: readonly StreamToken[], operator: StreamToken): Range {
  return { start: operands[0]?.start ?? operator.start, end: operator.end };
}

function shapeHandler(channels: readonly Channel[], evenOdd = false): PaintHandler {
  return (walk, operands, operator) =>
    paintShape(walk, { channels, evenOdd }, rangeOf(operands, operator));
}

const line: PaintHandler = (walk, operands) => lineTo(walk.path, placed(walk, pointsOf(operands)));
const curve: PaintHandler = (walk, operands) =>
  curveTo(walk.path, placed(walk, pointsOf(operands)));

/** A smooth shading fills the whole clip in colours that are not read. */
const shading: PaintHandler = (walk, operands, operator) => {
  const { ink } = walk;
  const tint = ink.blended || ink.fillAlpha < NEARLY_OPAQUE;
  const drawn = {
    kind: 'shape' as const,
    box: showing(null, walk.clip),
    placed: null,
    colours: [UNREADABLE],
    cover: tint ? ('none' as const) : ('possible' as const),
    unseen: false,
  };
  if (ink.fillAlpha > INVISIBLE_ALPHA) addPaint(walk, drawn, rangeOf(operands, operator), null);
};

const FILL = ['fill'] as const;
const STROKE = ['stroke'] as const;
const BOTH = ['fill', 'stroke'] as const;

export const SHAPE_HANDLERS: Record<string, PaintHandler> = {
  m: (walk, operands) => startSubpath(walk.path, placed(walk, pointsOf(operands))),
  re: (walk, operands) => startSubpath(walk.path, placed(walk, rectangleCorners(operands))),
  h: (walk) => closeSubpath(walk.path),
  l: line,
  c: curve,
  v: curve,
  y: curve,
  W: (walk) => {
    walk.clipPending = 'nonzero';
  },
  'W*': (walk) => {
    walk.clipPending = 'evenodd';
  },
  n: finishPath,
  sh: shading,
  f: shapeHandler(FILL),
  F: shapeHandler(FILL),
  'f*': shapeHandler(FILL, true),
  S: shapeHandler(STROKE),
  s: (walk, operands, operator) => {
    closeSubpath(walk.path);
    shapeHandler(STROKE)(walk, operands, operator);
  },
  B: shapeHandler(BOTH),
  b: shapeHandler(BOTH),
  'B*': shapeHandler(BOTH, true),
  'b*': shapeHandler(BOTH, true),
};
