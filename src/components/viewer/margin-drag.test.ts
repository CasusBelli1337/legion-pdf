/**
 * A drag down the margin of pleading paper takes the line it is level with
 * when the button comes up, and a condensed sheet's own margins keep to their
 * own mini-page.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { beginMarginDrag, endMarginDrag, marginEndPoint, marginLine } from './margin-drag';
import { runEnd, startTarget } from './text-layer-snap';
import type { SpanBox } from './text-layer-snap';

const box = (left: number, top: number, right: number, bottom: number): SpanBox => ({
  left,
  top,
  right,
  bottom,
});

const LINES: SpanBox[] = [
  box(392, 264, 1022, 282), // 0 line 26
  box(338, 300, 700, 318), // 1 line 27, set in two runs
  box(705, 300, 1037, 318), // 2
  box(338, 336, 1035, 354), // 3 line 28
];

describe('the line a margin drag reaches', () => {
  it('is the one the pointer is level with, whole', () => {
    expect(marginLine(LINES, { x: 305, y: 309 }, true)).toEqual({ first: 1, last: 2 });
    expect(marginLine(LINES, { x: 305, y: 345 }, true)).toEqual({ first: 3, last: 3 });
  });

  it('is the last one passed when the pointer is between two', () => {
    expect(marginLine(LINES, { x: 305, y: 326 }, true)).toEqual({ first: 1, last: 2 });
    expect(marginLine(LINES, { x: 305, y: 326 }, false)).toEqual({ first: 3, last: 3 });
  });

  it('is none over the words, and none above the first line going down', () => {
    expect(marginLine(LINES, { x: 720, y: 309 }, true)).toBeNull();
    expect(marginLine(LINES, { x: 305, y: 200 }, true)).toBeNull();
  });

  it('stops at the next mini-page of a condensed sheet', () => {
    const sheet = [box(100, 0, 300, 10), box(400, 0, 600, 10)];
    const numbers = [box(80, 0, 90, 10), box(380, 0, 390, 10)];
    expect(runEnd(sheet, [0, 1], numbers)).toBe(0);
    expect(runEnd(sheet, [0, 1], [])).toBe(1);
    expect(startTarget(sheet, 85, 5, numbers)).toEqual({ index: 0, edge: 'start', lineEnd: 0 });
  });
});

function spanOf(text: string, at: SpanBox, page = '2') {
  return {
    textContent: text,
    firstChild: { nodeType: 3, textContent: text },
    classList: { contains: () => false },
    getAttribute: (name: string) =>
      name === 'data-item-index' ? '0' : name === 'data-page' ? page : null,
    getBoundingClientRect: () => at,
  };
}

const spans = ['Line 26.', 'Line 27, ', 'set in two.', 'Line 28.'].map((text, index) =>
  spanOf(text, LINES[index] as SpanBox)
);
const layer = {
  querySelectorAll: () => spans,
  contains: (span: unknown) => spans.includes(span as (typeof spans)[number]),
} as unknown as HTMLElement;
const element = (span: unknown) => span as HTMLElement;

afterEach(endMarginDrag);

describe('where a margin drag ends', () => {
  it('takes the last line whole on the way down', () => {
    beginMarginDrag(element(spans[0]), 305, 273);
    expect(marginEndPoint(layer, 306, 345)).toEqual({ node: spans[3]?.firstChild, offset: 8 });
  });

  it('takes the line it reaches from its start on the way up', () => {
    beginMarginDrag(element(spans[3]), 305, 345);
    expect(marginEndPoint(layer, 306, 309)).toEqual({ node: spans[1]?.firstChild, offset: 0 });
  });

  it('goes down onto a later page', () => {
    beginMarginDrag(element(spanOf('Page 1.', LINES[0] as SpanBox, '1')), 305, 700);
    expect(marginEndPoint(layer, 305, 273)).toEqual({ node: spans[0]?.firstChild, offset: 8 });
  });

  it('takes nothing for a press that barely moved', () => {
    beginMarginDrag(element(spans[1]), 305, 309);
    expect(marginEndPoint(layer, 306, 310)).toEqual({ node: spans[1]?.firstChild, offset: 0 });
    expect(marginEndPoint(layer, 305, 316)).toEqual({ node: spans[2]?.firstChild, offset: 11 });
  });

  it('is not one when the drag began on the words', () => {
    expect(marginEndPoint(layer, 305, 345)).toBeNull();
  });
});
