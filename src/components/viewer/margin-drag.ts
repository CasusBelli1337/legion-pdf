/**
 * A drag down the margin: press beside one line, let go beside another. Every
 * line it passes is meant whole, the way a word processor's own margin works –
 * the one the pointer is level with when the button comes up included. Taken
 * as an ordinary end over empty paper it stopped at the START of that line, so
 * a drag from beside line 27 to beside line 2 left line 2 out.
 */

import { isHeldOut } from './caption-drag';
import type { SpanBox } from './text-layer-snap';
import { runEnd } from './text-layer-snap';
import { PAGE_ATTRIBUTE } from './text-layer-roles';
import { TEXT_NODE, dividerBoxes, wordSpans } from './word-spans';

/** A hand resting on the button moves this far (client pixels) without meaning a drag. */
const JITTER = 4;

interface MarginPress {
  /** The first run of the line pressed beside. */
  span: HTMLElement;
  page: number;
  x: number;
  y: number;
}

let press: MarginPress | null = null;

export function beginMarginDrag(span: HTMLElement, x: number, y: number): void {
  press = { span, page: pageOf(span), x, y };
}

export function endMarginDrag(): void {
  press = null;
}

function pageOf(element: Element | undefined): number {
  return Number.parseInt(element?.getAttribute(PAGE_ATTRIBUTE) ?? '', 10);
}

/** How far into a line's height the pointer may miss it and still be level: numbers sit a little off. */
const slack = (box: SpanBox): number => (box.bottom - box.top) / 4;

/** First and last box of the line a margin drag reaches at height `y`, or null when it reaches none. */
export function marginLine(
  boxes: readonly SpanBox[],
  at: { x: number; y: number },
  goesDown: boolean,
  dividers: readonly SpanBox[] = []
): { first: number; last: number } | null {
  const reached = boxes.filter((box) =>
    goesDown ? box.top <= at.y + slack(box) : box.bottom >= at.y - slack(box)
  );
  if (reached.length === 0) return null;
  const reference = reached.reduce((best, box) =>
    (goesDown ? box.top > best.top : box.bottom < best.bottom) ? box : best
  );
  const line = boxes
    .map((box, index) => ({ box, index }))
    .filter(({ box }) => {
      const middle = (box.top + box.bottom) / 2;
      return middle >= reference.top && middle <= reference.bottom;
    })
    .sort((a, b) => a.box.left - b.box.left);
  const first = line[0];
  // Past the start of the line it is an ordinary drag over the page, not one down the margin.
  if (first === undefined || at.x >= first.box.left) return null;
  const indexes = line.map(({ index }) => index);
  return { first: first.index, last: runEnd(boxes, indexes, dividers) };
}

function goesDownFrom(from: MarginPress, layer: HTMLElement, spans: HTMLElement[], y: number) {
  if (layer.contains(from.span)) {
    const box = from.span.getBoundingClientRect();
    return y >= box.top - slack(box);
  }
  return pageOf(spans[0]) > from.page;
}

function edgeOf(
  span: HTMLElement | undefined,
  edge: 'start' | 'end'
): { node: Node; offset: number } | null {
  const node = span?.firstChild ?? null;
  if (node === null || node.nodeType !== TEXT_NODE) return null;
  return { node, offset: edge === 'end' ? (node.textContent ?? '').length : 0 };
}

/** Where a drag that began in the margin ends at (x, y), or null when it is not one. */
export function marginEndPoint(
  layer: HTMLElement,
  x: number,
  y: number
): { node: Node; offset: number } | null {
  if (press === null) return null;
  const spans = wordSpans(layer).filter((span) => !isHeldOut(span));
  const goesDown = goesDownFrom(press, layer, spans, y);
  const boxes = spans.map((span) => span.getBoundingClientRect());
  const line = marginLine(boxes, { x, y }, goesDown, dividerBoxes(layer));
  if (line === null) return null;
  const first = spans[line.first];
  const isJitter = first === press.span && Math.hypot(x - press.x, y - press.y) < JITTER;
  return goesDown && !isJitter ? edgeOf(spans[line.last], 'end') : edgeOf(first, 'start');
}
