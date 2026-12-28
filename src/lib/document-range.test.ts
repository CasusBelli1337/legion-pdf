import { describe, expect, it } from 'vitest';
import {
  END_OF_PAGE,
  coversRange,
  extendRange,
  rangeFromDrag,
  wholeDocument,
} from './document-range';
import type { DocumentPosition, DocumentRange } from './document-range';

const at = (page: number, itemIndex = 0, offset = 0): DocumentPosition => ({
  page,
  itemIndex,
  offset,
});

/**
 * Live QA 2026-12-27, D2b: a drag from page 1 line 28, scrolled with the wheel
 * to page 8 line 2, copied text that started at page 5. Page 1 had left the DOM
 * mid-drag and the browser's selection restarted at the first page still there.
 */
describe('a drag keeps its start when the page it started on leaves the DOM', () => {
  it('puts the start back in front of what the screen still shows', () => {
    const start = at(1, 27, 0);
    const onScreen: DocumentRange = { start: at(5, 0, 0), end: at(8, 1, 16) };

    expect(rangeFromDrag(start, onScreen)).toEqual({ start, end: at(8, 1, 16) });
  });

  it('does the same for a drag made upwards', () => {
    const start = at(8, 1, 16);
    const onScreen: DocumentRange = { start: at(1, 27, 0), end: at(4, 29, 40) };

    expect(rangeFromDrag(start, onScreen)).toEqual({ start: at(1, 27, 0), end: start });
  });

  it('leaves a drag alone while both its ends are on screen', () => {
    const onScreen: DocumentRange = { start: at(2, 3, 4), end: at(3, 1, 9) };

    expect(rangeFromDrag(at(2, 3, 4), onScreen)).toBe(onScreen);
    expect(rangeFromDrag(at(3, 1, 9), onScreen)).toBe(onScreen);
  });
});

describe('the whole document', () => {
  it('runs from the first character to past the end of the last page', () => {
    expect(wholeDocument(500)).toEqual({
      start: at(1, 0, 0),
      end: at(500, END_OF_PAGE, END_OF_PAGE),
    });
  });

  it('is not covered by the few pages the screen shows of it', () => {
    const onScreen: DocumentRange = { start: at(1, 0, 0), end: at(3, 31, 95) };

    expect(coversRange(onScreen, wholeDocument(500))).toBe(false);
    expect(coversRange(null, wholeDocument(500))).toBe(false);
    expect(coversRange(wholeDocument(500), onScreen)).toBe(true);
  });
});

// Round 3: select on page 1, jump to page 60, Shift+click – nothing was selected.
describe('a Shift+click far from where the selection began', () => {
  const held: DocumentRange = { start: at(1, 2, 0), end: at(1, 11, 40) };

  it('runs the selection on to the click', () => {
    expect(extendRange(held, at(60, 4, 12))).toEqual({ start: at(1, 2, 0), end: at(60, 4, 12) });
  });

  it('runs it back to a click before its start, keeping its end', () => {
    const later: DocumentRange = { start: at(60, 2, 0), end: at(60, 11, 40) };
    expect(extendRange(later, at(3, 0, 5))).toEqual({ start: at(3, 0, 5), end: at(60, 11, 40) });
  });
});
