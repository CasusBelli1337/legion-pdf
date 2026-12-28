import { describe, expect, it } from 'vitest';
import { markSlivers } from './scrub-render-legible';
import type { Atom } from './scrub-render-atoms';
import {
  PictureMismatchError,
  SHARED,
  UNSEEABLE_LEVELS,
  difference,
  inkOf,
  marksIn,
  ownership,
  pixelsOf,
  type PagePicture,
} from './scrub-render-pixels';

/** A white RGBA picture with the given pixels set to a gray level. */
function picture(width: number, height: number, set: [x: number, y: number, level: number][] = []) {
  const samples = new Uint8Array(width * height * 4).fill(255);
  for (const [x, y, level] of set)
    samples.fill(level, (y * width + x) * 4, (y * width + x) * 4 + 3);
  return { widthPx: width, heightPx: height, channels: 4, samples } satisfies PagePicture;
}

describe('the threshold between "the same" and "a visible mark"', () => {
  it('is two of 255 levels', () => {
    expect(UNSEEABLE_LEVELS).toBe(2);
  });

  it('does not mark a pixel that differs by the threshold or less, but reports the size', () => {
    const found = difference(picture(4, 4), picture(4, 4, [[1, 1, 253]]));
    expect(found.count).toBe(0);
    expect(found.largest).toBe(2);
  });

  it('marks a pixel one level past the threshold', () => {
    const found = difference(picture(4, 4), picture(4, 4, [[1, 1, 252]]));
    expect(found.count).toBe(1);
    expect(found.marks[1 * 4 + 1]).toBe(1);
  });

  it('marks a faint grey watermark: thirty levels off white is plainly a mark', () => {
    expect(difference(picture(2, 2), picture(2, 2, [[0, 0, 225]])).count).toBe(1);
  });

  it('marks a difference in one colour channel alone', () => {
    const tinted = picture(2, 2);
    tinted.samples[2] = 200;
    expect(difference(picture(2, 2), tinted).count).toBe(1);
  });

  it('reports identical pictures as identical', () => {
    expect(difference(picture(3, 3), picture(3, 3))).toMatchObject({ count: 0, largest: 0 });
  });

  it('refuses to compare pictures of different sizes', () => {
    expect(() => difference(picture(3, 3), picture(3, 4))).toThrow(PictureMismatchError);
  });

  it('refuses a picture that is cut short', () => {
    const short = { ...picture(3, 3), samples: new Uint8Array(8) };
    expect(() => difference(picture(3, 3), short)).toThrow(/cut short/);
  });
});

describe('marks in a box', () => {
  const found = difference(
    picture(6, 6),
    picture(6, 6, [
      [1, 1, 0],
      [4, 4, 0],
    ])
  );

  it('counts only the marks inside it', () => {
    expect(marksIn(found, { left: 0, top: 0, right: 3, bottom: 3 })).toBe(1);
    expect(marksIn(found, { left: 2, top: 2, right: 4, bottom: 4 })).toBe(0);
  });

  it('leaves out a place where a change is allowed: not marked, not measured', () => {
    const changed = picture(6, 6, [
      [1, 1, 0],
      [4, 4, 254],
    ]);
    const allowed = [{ left: 0, top: 0, right: 3, bottom: 3 }];
    expect(difference(picture(6, 6), changed, UNSEEABLE_LEVELS, allowed)).toMatchObject({
      count: 0,
      largest: 1,
    });
  });
});

describe('a place on the page as pixels', () => {
  const crop = { x: 0, y: 0, width: 612, height: 792 };
  const upright = { crop, rotation: 0, widthPx: 1275, heightPx: 1650 };
  const box = { x: 72, y: 600, width: 144, height: 12 };

  it('puts the top of the page at row 0', () => {
    expect(pixelsOf(upright, box)).toEqual({ left: 150, top: 375, right: 450, bottom: 400 });
  });

  it('follows a page turned a quarter, half and three quarters', () => {
    const sideways = { crop, rotation: 90, widthPx: 1650, heightPx: 1275 };
    expect(pixelsOf(sideways, box)).toEqual({ left: 1250, top: 150, right: 1275, bottom: 450 });
    expect(pixelsOf({ ...upright, rotation: 180 }, box)).toEqual({
      left: 825,
      top: 1250,
      right: 1125,
      bottom: 1275,
    });
    expect(pixelsOf({ ...sideways, rotation: 270 }, box)).toEqual({
      left: 375,
      top: 825,
      right: 400,
      bottom: 1125,
    });
  });

  it('measures from the visible corner of a cropped page', () => {
    const cropped = { ...upright, crop: { x: 72, y: 0, width: 540, height: 792 }, widthPx: 1125 };
    expect(pixelsOf(cropped, box)?.left).toBe(0);
  });

  it('cuts a box to the picture, and gives null for one wholly off it', () => {
    expect(pixelsOf(upright, { x: -50, y: 780, width: 100, height: 50 })).toEqual({
      left: 0,
      top: 0,
      right: 105,
      bottom: 25,
    });
    expect(pixelsOf(upright, { x: 700, y: 100, width: 10, height: 10 })).toBeNull();
  });
});

describe('whose ink a mark is', () => {
  const frame = { widthPx: 6, heightPx: 2 };
  const first = [{ left: 0, top: 0, right: 4, bottom: 2 }];
  const second = [{ left: 3, top: 0, right: 6, bottom: 2 }];
  const owned = ownership(frame, [first, second]);

  it('gives a pixel to the one owner whose box holds it, and to nobody alone where two meet', () => {
    expect(owned[0]).toBe(1);
    expect(owned[5]).toBe(2);
    expect(owned[3]).toBe(SHARED);
  });

  it('counts a mark as an owner’s own only off the shared ground', () => {
    const found = difference(
      picture(6, 2),
      picture(6, 2, [
        [0, 0, 0],
        [3, 0, 0],
      ])
    );
    expect(inkOf(found, owned, 1, first[0] ?? first[0]!)).toEqual({ marked: 2, own: 1 });
    expect(inkOf(found, owned, 2, second[0] ?? second[0]!)).toEqual({ marked: 1, own: 0 });
  });
});

describe('seen is not the same as readable', () => {
  function glyph(show: number, left: number): Atom {
    return {
      owner: show + 1,
      show,
      item: 0,
      index: left,
      paint: null,
      areas: [],
      boxes: [{ left, top: 0, right: left + 10, bottom: 10 }],
      meaning: 'text',
      code: 65,
      state: 'seen',
      alone: false,
      doubted: true,
    };
  }

  /** The text alone: every glyph a solid 10x10 block; `rows` of each block show on the page. */
  function shares(rows: number[]): { alone: PagePicture; marks: Uint8Array } {
    const width = rows.length * 10;
    const alone = picture(width, 10);
    alone.samples.fill(0);
    const marks = new Uint8Array(width * 10);
    rows.forEach((showing, glyphIndex) => {
      for (let y = 0; y < showing; y += 1)
        marks.fill(1, y * width + glyphIndex * 10, y * width + glyphIndex * 10 + 10);
    });
    return { alone, marks };
  }

  it('keeps "seen" where most of the ink shows', () => {
    const atoms = [glyph(0, 0), glyph(0, 10)];
    const { alone, marks } = shares([9, 8]);
    markSlivers(atoms, alone, marks);
    expect(atoms.map((atom) => atom.state)).toEqual(['seen', 'seen']);
  });

  it('calls a run slivers when under half of its ink shows', () => {
    const atoms = [glyph(0, 0), glyph(0, 10), glyph(0, 20)];
    const { alone, marks } = shares([3, 4, 4]);
    markSlivers(atoms, alone, marks);
    expect(atoms.map((atom) => atom.state)).toEqual(['slivers', 'slivers', 'slivers']);
  });

  it('calls one glyph slivers when under a fifth of it shows, in a run that mostly does', () => {
    const atoms = [glyph(0, 0), glyph(0, 10), glyph(0, 20)];
    const { alone, marks } = shares([10, 10, 1]);
    markSlivers(atoms, alone, marks);
    expect(atoms.map((atom) => atom.state)).toEqual(['seen', 'seen', 'slivers']);
  });

  it('leaves one or two half-covered characters as seen: a fragment, not a passage', () => {
    const atoms = [glyph(0, 0), glyph(0, 10)];
    const { alone, marks } = shares([1, 1]);
    markSlivers(atoms, alone, marks);
    expect(atoms.map((atom) => atom.state)).toEqual(['seen', 'seen']);
  });

  it('never asks about text the reading of the file did not doubt', () => {
    const sure = { ...glyph(0, 0), doubted: false };
    const { alone, marks } = shares([1]);
    markSlivers([sure], alone, marks);
    expect(sure.state).toBe('seen');
  });
});
