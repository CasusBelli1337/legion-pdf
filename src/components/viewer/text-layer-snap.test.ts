import { describe, expect, it } from 'vitest';
import { endTarget, snapTarget, startTarget } from './text-layer-snap';
import type { SpanBox } from './text-layer-snap';

const box = (left: number, top: number, right: number, bottom: number): SpanBox => ({
  left,
  top,
  right,
  bottom,
});

/**
 * The live-QA page that showed the bug, measured in the running app: a
 * two-column term sheet, ragged right, with a blank line in each column.
 */
const TWO_COLUMNS: SpanBox[] = [
  box(192, 326, 584, 346), // 0 Payment of the settlement amount shall be made
  box(192, 358, 539, 378), // 1 by wire transfer within ten days of closing,
  box(192, 391, 401, 411), // 2 time being of the essence.
  box(192, 455, 523, 475), // 3 No party admits liability by entering into
  box(192, 520, 441, 540), // 4 Each party bears its own costs.
  box(729, 326, 905, 346), // 5 by law or court order.
  box(729, 391, 1109, 411), // 6 Governing law. This agreement is governed by
  box(729, 487, 951, 508), // 7 Counterparts are permitted.
];

describe('snapTarget', () => {
  it('ends a drag past the end of a short line at that line’s end, not the page’s', () => {
    expect(snapTarget(TWO_COLUMNS, 520, 403)).toEqual({ index: 2, edge: 'end' });
  });

  it('keeps a point in the gutter on the column it is closer to', () => {
    expect(snapTarget(TWO_COLUMNS, 640, 370)).toEqual({ index: 1, edge: 'end' });
    expect(snapTarget(TWO_COLUMNS, 700, 336)).toEqual({ index: 5, edge: 'start' });
  });

  it('gives a point between two lines to the nearer one', () => {
    expect(snapTarget(TWO_COLUMNS, 450, 420)).toEqual({ index: 2, edge: 'end' });
    expect(snapTarget(TWO_COLUMNS, 450, 450)).toEqual({ index: 3, edge: 'end' });
  });

  it('ends a drag below all the text on the nearest last line', () => {
    expect(snapTarget(TWO_COLUMNS, 640, 600)).toEqual({ index: 4, edge: 'end' });
  });

  it('starts at the line’s first word when the point is in the left margin', () => {
    // Pleading paper: the margin holds the line numbers, which are not words.
    expect(snapTarget(TWO_COLUMNS, 150, 470)).toEqual({ index: 3, edge: 'start' });
  });

  it('picks the nearer run on a line split into several', () => {
    const line = [box(100, 0, 200, 10), box(300, 0, 400, 10)];
    expect(snapTarget(line, 280, 5)).toEqual({ index: 1, edge: 'start' });
    expect(snapTarget(line, 420, 5)).toEqual({ index: 1, edge: 'end' });
  });

  it('has nothing to snap to on a page with no words', () => {
    expect(snapTarget([], 10, 10)).toBeNull();
  });
});

/**
 * Round 3, the Windows release build with a real mouse: a press just left of
 * a line dropped its first letter, and a press in the line-number column
 * selected ten lines for two. Measured in the running app at a device scale
 * factor of 1.25: pleading paper at 150%, numbers at x 293-311, text from 338.8.
 */
const PLEADING: SpanBox[] = [
  box(392.8, 264.3, 1022.4, 282.3), // 0 line 21, indented: Plaintiff Margaret ... Set One, on
  box(338.8, 300.3, 1037.2, 318.3), // 1 line 22: defendant Halverson ... 2026 with
  box(338.8, 336.3, 1035.1, 354.3), // 2 line 23: objections to every one ... four. The
  box(338.8, 372.3, 1012.9, 390.3), // 3 line 24: responses that were given ...
];

/** A caption: parties on the left, title on the right, a gutter between. */
const CAPTION: SpanBox[] = [
  box(340, 100, 620, 118), // 0 MARGARET OKONKWO-REYES, an
  box(480, 136, 543, 154), // 1 Plaintiff,
  box(372, 172, 392, 190), // 2 vs.
  box(700, 100, 880, 118), // 3 Case No.
  box(700, 136, 990, 154), // 4 PLAINTIFF'S MEMORANDUM OF
  box(700, 154, 1055, 172), // 5 POINTS AND AUTHORITIES IN SUPPORT
];

describe('where a drag that starts on empty paper begins', () => {
  it.each([
    ['two pixels left of the first letter', 336.8, 309.3],
    ['beside the line number', 317.4, 309.3],
    ['on the line number', 302.4, 315.1],
    ['far out in the left margin', 268.4, 309.3],
  ])('starts the line it is level with from %s', (_, x, y) => {
    expect(startTarget(PLEADING, x, y)).toEqual({ index: 1, edge: 'start', lineEnd: 1 });
  });

  it('takes the next line down from between two lines, never the one above', () => {
    expect(startTarget(PLEADING, 308, 291)).toMatchObject({ index: 1, edge: 'start' });
    expect(startTarget(PLEADING, 308, 284)).toMatchObject({ index: 1, edge: 'start' });
  });

  it('starts at a word, not mid-word, when the pointer is above or below one', () => {
    expect(startTarget(PLEADING, 540, 293)).toEqual({ index: 1, edge: 'word' });
  });

  it('starts after the line from the right margin', () => {
    expect(startTarget(PLEADING, 1062, 309.3)).toEqual({ index: 1, edge: 'end' });
  });

  it('starts at the end of the last line from below it', () => {
    expect(startTarget(PLEADING, 440, 430)).toEqual({ index: 3, edge: 'end' });
  });

  it('starts at the title from the gutter of a caption, and at the party line from its left', () => {
    expect(startTarget(CAPTION, 686, 163)).toMatchObject({ index: 5, edge: 'start' });
    // Level with a party line too: the gutter still belongs to the title on its right.
    expect(startTarget(CAPTION, 686, 145)).toEqual({ index: 4, edge: 'start' });
    expect(startTarget(CAPTION, 330, 145)).toEqual({ index: 1, edge: 'start', lineEnd: 4 });
  });

  it('has nowhere to start on a page with no words', () => {
    expect(startTarget([], 300, 300)).toBeNull();
  });
});

describe('where a drag ends in a page’s own margins', () => {
  it('takes none of the page from above its first line', () => {
    expect(endTarget(PLEADING, 700, 120)).toMatchObject({ index: 0, edge: 'start' });
  });

  it('takes all of the page from below its last line', () => {
    expect(endTarget(PLEADING, 400, 520)).toEqual({ index: 3, edge: 'end' });
  });

  it('ends at the end of the line from the right margin, as before', () => {
    expect(endTarget(PLEADING, 1090, 345)).toEqual({ index: 2, edge: 'end' });
  });
});
