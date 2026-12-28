import { describe, expect, it } from 'vitest';
import type { PdfRect } from '@shared/types';
import {
  NOTE_ICON_PX,
  commentCount,
  countLabel,
  iconBoxAt,
  notePreview,
  placeBelow,
  placeBeside,
  unionBox,
} from './note-format';

describe('notePreview', () => {
  it('keeps the first two non-blank lines', () => {
    expect(notePreview('First point.\n\n  Second point.\nThird point.')).toBe(
      'First point. Second point.'
    );
  });

  it('cuts a long note with an ellipsis', () => {
    const preview = notePreview('word '.repeat(60), 2, 40);
    expect(preview.length).toBeLessThanOrEqual(40);
    expect(preview.endsWith('…')).toBe(true);
  });

  it('says so when a note has no text', () => {
    expect(notePreview('  \n ')).toBe('(empty note)');
  });
});

describe('commentCount', () => {
  it('counts in words', () => {
    expect(commentCount(0)).toBe('0 comments');
    expect(commentCount(1)).toBe('1 comment');
    expect(commentCount(7)).toBe('7 comments');
  });
});

describe('placeBeside', () => {
  const page = { width: 612, height: 792 };
  const card = { width: 264, height: 196 };

  it('opens to the right of the icon and level with it', () => {
    expect(placeBeside({ left: 100, top: 100, width: 20, height: 20 }, card, page)).toEqual({
      left: 126,
      top: 100,
    });
  });

  it('flips left near the right edge and up near the bottom', () => {
    const placed = placeBeside({ left: 580, top: 700, width: 20, height: 20 }, card, page);
    expect(placed.left + card.width).toBeLessThanOrEqual(580);
    expect(placed.top + card.height).toBeLessThanOrEqual(page.height);
  });

  it('never goes off the top-left even on a tiny page', () => {
    const placed = placeBeside({ left: 10, top: 10, width: 20, height: 20 }, card, {
      width: 100,
      height: 100,
    });
    expect(placed.left).toBeGreaterThanOrEqual(0);
    expect(placed.top).toBeGreaterThanOrEqual(0);
  });
});

describe('iconBoxAt', () => {
  it('puts the icon’s top-left at the note’s point, one fixed size at any zoom', () => {
    const toLocalBox = (rect: PdfRect) => ({
      left: rect.x * 2,
      top: (792 - rect.y) * 2,
      width: rect.width * 2,
      height: rect.height * 2,
    });
    expect(iconBoxAt({ toLocalBox }, { x: 100, y: 700 })).toEqual({
      left: 200,
      top: 184,
      width: NOTE_ICON_PX,
      height: NOTE_ICON_PX,
    });
  });
});

describe('placeBelow', () => {
  const card = { width: 264, height: 236 };
  const page = { width: 816, height: 1056 };

  it('opens just under the marked words, at their left edge', () => {
    const words = { left: 100, top: 300, width: 500, height: 40 };
    expect(placeBelow(words, card, page)).toEqual({ left: 100, top: 346 });
  });

  it('goes above the words near the foot of the page, and stays on the page', () => {
    const words = { left: 700, top: 950, width: 100, height: 20 };
    const placed = placeBelow(words, card, page);
    expect(placed.top + card.height).toBeLessThanOrEqual(950);
    expect(placed.left + card.width).toBeLessThanOrEqual(page.width);
  });
});

describe('unionBox', () => {
  it('spans every marked line', () => {
    const lines = [
      { left: 300, top: 100, width: 200, height: 20 },
      { left: 90, top: 124, width: 150, height: 20 },
    ];
    expect(unionBox(lines)).toEqual({ left: 90, top: 100, width: 410, height: 44 });
    expect(unionBox([])).toEqual({ left: 0, top: 0, width: 0, height: 0 });
  });
});

describe('countLabel', () => {
  it('says how many are shown when the filter hides some', () => {
    expect(countLabel(12, 12)).toBe('12 comments');
    expect(countLabel(3, 12)).toBe('3 of 12 comments');
    expect(countLabel(1, 1)).toBe('1 comment');
  });
});
