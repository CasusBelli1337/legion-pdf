import { describe, expect, it } from 'vitest';
import { NOTE_ICON_SIZE, iconRect, noteIconOperators, popupRect } from './note-appearance';

const LETTER = { x: 0, y: 0, width: 612, height: 792 };

describe('iconRect', () => {
  it('hangs the icon from the clicked point, as its top-left corner', () => {
    expect(iconRect(LETTER, { x: 100, y: 700 })).toEqual([100, 680, 120, 700]);
  });

  it('pulls the icon back onto the page at each edge', () => {
    expect(iconRect(LETTER, { x: 610, y: 5 })).toEqual([592, 0, 612, 20]);
    expect(iconRect(LETTER, { x: -3, y: 800 })).toEqual([0, 772, 20, 792]);
  });

  it('respects a page box that does not start at the origin', () => {
    const cropped = { x: 50, y: 60, width: 200, height: 300 };
    expect(iconRect(cropped, { x: 50, y: 60 })).toEqual([50, 60, 70, 80]);
  });

  it('is always exactly one icon square', () => {
    const [x1, y1, x2, y2] = iconRect(LETTER, { x: 300, y: 300 });
    expect([x2 - x1, y2 - y1]).toEqual([NOTE_ICON_SIZE, NOTE_ICON_SIZE]);
  });
});

describe('popupRect', () => {
  it('opens to the right of the icon when there is room', () => {
    const [left, , , top] = popupRect(LETTER, [100, 680, 120, 700]);
    expect(left).toBeGreaterThan(120);
    expect(top).toBe(700);
  });

  it('opens to the left near the right edge, and stays on the page', () => {
    const [left, bottom, right, top] = popupRect(LETTER, [592, 0, 612, 20]);
    expect(right).toBeLessThanOrEqual(592);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThanOrEqual(792);
  });
});

describe('noteIconOperators', () => {
  it('fills and strokes the bubble, then strokes the writing lines', () => {
    const names = noteIconOperators().map((operator) =>
      operator.toString().trim().split(' ').pop()
    );
    expect(names).toContain('B');
    expect(names.at(-1)).toBe('S');
  });
});
