import { describe, expect, it } from 'vitest';
import type { Box } from '@renderer/components/viewer';
import { NOTE_GAP_PX, noteSpot, type NoteRoom } from './note-spot';

const PAGE = { width: 918, height: 1188 };
const NOTE = { width: 380, height: 40 };

/** A line of text on a pleading page at 150%: 36px apart, 20px tall. */
const line = (row: number): Box => ({ left: 162, top: 180 + row * 36, width: 640, height: 20 });

function room(frame: Box, others: readonly Box[], gutter = { left: 0, right: 0 }): NoteRoom {
  return { frame, note: NOTE, others, page: PAGE, gutter };
}

describe('noteSpot', () => {
  it('sits above the paragraph when the band there is empty', () => {
    const frame = line(4);
    expect(noteSpot(room(frame, [line(0), frame]))).toEqual({
      left: frame.left,
      top: frame.top - NOTE_GAP_PX - NOTE.height,
    });
  });

  it('goes below when the band above holds a paragraph and the band below does not', () => {
    const frame = line(4);
    expect(noteSpot(room(frame, [line(3), frame])).top).toBe(
      frame.top + frame.height + NOTE_GAP_PX
    );
  });

  /**
   * Regression (a declaration on pleading paper): the note always sat above
   * the open paragraph, over the paragraph before it. Every line of a pleading
   * page is in use, so it now moves out beside the page.
   */
  it('moves beside the page when every line around the paragraph is in use', () => {
    const lines = Array.from({ length: 20 }, (_, row) => line(row));
    const frame = line(8);
    const spot = noteSpot(room(frame, lines, { left: 500, right: 500 }));
    expect(spot).toEqual({ left: PAGE.width + NOTE_GAP_PX, top: frame.top, width: NOTE.width });
    const covered = lines.filter(
      (other) => spot.left < other.left + other.width && other.left < spot.left + NOTE.width
    );
    expect(covered).toEqual([]);
  });

  it('wraps narrower to fit a gutter slimmer than the note', () => {
    const lines = Array.from({ length: 20 }, (_, row) => line(row));
    const spot = noteSpot(room(line(8), lines, { left: 0, right: 300 }));
    expect(spot.left).toBe(PAGE.width + NOTE_GAP_PX);
    expect(spot.width).toBe(300 - 2 * NOTE_GAP_PX);
  });

  it('uses the left side when only that one has room', () => {
    const lines = Array.from({ length: 20 }, (_, row) => line(row));
    const spot = noteSpot(room(line(8), lines, { left: 300, right: 40 }));
    expect(spot.width).toBe(284);
    expect(spot.left).toBe(-NOTE_GAP_PX - 284);
  });

  /**
   * A side panel open: about 100px of grey either side of a page at 150%, too
   * little alone, but with the pleading's blank right margin it is room enough.
   */
  it('goes past the right end of the words when the grey alone is too narrow', () => {
    const lines = Array.from({ length: 20 }, (_, row) => line(row));
    const frame = line(8);
    const spot = noteSpot(room(frame, lines, { left: 100, right: 100 }));
    const words = frame.left + frame.width;
    expect(spot).toEqual({
      left: words + NOTE_GAP_PX,
      top: frame.top,
      width: PAGE.width + 100 - words - 2 * NOTE_GAP_PX,
    });
  });

  it('falls back to above the paragraph when there is no room anywhere', () => {
    const lines = Array.from({ length: 20 }, (_, row) => ({ ...line(row), width: 740 }));
    const frame = lines[8] ?? line(8);
    const spot = noteSpot(room(frame, lines, { left: 24, right: 24 }));
    expect(spot).toEqual({ left: frame.left, top: frame.top - NOTE_GAP_PX - NOTE.height });
  });

  it('never puts the note off the top of the page', () => {
    const frame = { ...line(0), top: 10 };
    expect(noteSpot(room(frame, [frame])).top).toBe(frame.top + frame.height + NOTE_GAP_PX);
  });
});
