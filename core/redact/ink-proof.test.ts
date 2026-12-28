import { describe, expect, it } from 'vitest';
import type { PdfRect } from '@shared/types';
import type { MarkedInstance } from './coverage';
import { RedactionInkError, RedactionUnprovenError, assertNoInkOutsideMarks } from './ink-proof';
import type { RgbImage } from './types';

/** A 300 x 100 point page at 144 dpi: two pixels to the point. */
const PAGE = { width: 300, height: 100 };
const DPI = 144;
const SCALE = DPI / 72;
const FRAME = { rotation: 0, crop: { x: 0, y: 0, ...PAGE } };

function blankPage(shade = 255): RgbImage {
  const widthPx = PAGE.width * SCALE;
  const heightPx = PAGE.height * SCALE;
  return { widthPx, heightPx, rgb: new Uint8Array(widthPx * heightPx * 3).fill(shade) };
}

/** Paint a rectangle given in PDF points (origin bottom-left). */
function ink(image: RgbImage, rect: PdfRect, shade = 0): void {
  const top = Math.round((PAGE.height - rect.y - rect.height) * SCALE);
  for (let y = top; y < top + rect.height * SCALE; y += 1) {
    for (let x = rect.x * SCALE; x < (rect.x + rect.width) * SCALE; x += 1) {
      image.rgb.fill(shade, (y * image.widthPx + x) * 3, (y * image.widthPx + x) * 3 + 3);
    }
  }
}

/** A word: six letter-shaped blocks 8 points wide with 2 point gaps, in a cell 12 high. */
const CELL: PdfRect = { x: 100, y: 40, width: 58, height: 12 };
const LETTERS = [0, 1, 2, 3, 4, 5].map((n) => ({ x: 100 + n * 10, y: 43, width: 8, height: 8 }));

function page(): RgbImage {
  const image = blankPage();
  for (const letter of LETTERS) ink(image, letter);
  return image;
}

const hit = (others: PdfRect[] = []): MarkedInstance => ({
  page: 1,
  text: 'SECRET',
  quads: [CELL],
  others,
  located: true,
  turned: false,
});

const pad = (rect: PdfRect, by: number): PdfRect => ({
  x: rect.x - by,
  y: rect.y - by,
  width: rect.width + by * 2,
  height: rect.height + by * 2,
});

function check(image: RgbImage, marks: PdfRect[], instance = hit()): void {
  assertNoInkOutsideMarks(1, image, FRAME, marks, [instance], DPI);
}

describe('assertNoInkOutsideMarks', () => {
  it('passes a mark that covers the word', () => {
    expect(() => check(page(), [pad(CELL, 2)])).not.toThrow();
  });

  it('refuses a mark that slid sideways and cuts through a letter', () => {
    const slid = { ...pad(CELL, 2), x: 75 };
    expect(() => check(page(), [slid])).toThrow(RedactionInkError);
    expect(() => check(page(), [slid])).toThrow(/part of "SECRET" would still be visible/);
  });

  it('refuses a mark that leaves the top of the letters showing', () => {
    expect(() => check(page(), [{ ...pad(CELL, 2), height: 8 }])).toThrow(RedactionInkError);
  });

  it('follows a letter that runs on past the end of the mark', () => {
    const image = page();
    // The last letter is really wider than its cell says: it runs 6 points past the mark.
    ink(image, { x: 150, y: 45, width: 18, height: 4 });
    expect(() => check(image, [pad(CELL, 2)])).toThrow(RedactionInkError);
  });

  it('leaves the next word alone, even when its first letter touches', () => {
    const image = page();
    const neighbour = { x: 158, y: 43, width: 30, height: 8 };
    ink(image, neighbour);
    const itsCell = { x: 158, y: 40, width: 30, height: 12 };
    expect(() => check(image, [{ ...CELL }], hit([itsCell]))).not.toThrow();
  });

  it('is not fooled by an underline below the line or a rule above it', () => {
    const image = page();
    ink(image, { x: 20, y: 41, width: 260, height: 1 });
    ink(image, { x: 20, y: 60, width: 260, height: 1 });
    expect(() => check(image, [pad(CELL, 2)])).not.toThrow();
  });

  it('reads ink against the shading it sits on', () => {
    const image = blankPage(225);
    for (const letter of LETTERS) ink(image, letter);
    expect(() => check(image, [pad(CELL, 2)])).not.toThrow();
    const dark = blankPage(30);
    for (const letter of LETTERS) ink(dark, letter, 250);
    expect(() => check(dark, [{ ...pad(CELL, 2), x: 75 }])).toThrow(RedactionInkError);
  });

  describe('a hit no text reader could find', () => {
    const unlocated = { ...hit(), located: false };

    it('passes on the ink alone when its boxes hold ink and the marks cover it', () => {
      expect(() => check(page(), [pad(CELL, 2)], unlocated)).not.toThrow();
    });

    it('is still refused when ink shows outside the marks', () => {
      expect(() => check(page(), [{ ...pad(CELL, 2), x: 75 }], unlocated)).toThrow(
        RedactionInkError
      );
    });

    it('is refused when there is no ink where it says the text is: nothing vouches for the mark', () => {
      const attempt = (): void => check(blankPage(), [pad(CELL, 2)], unlocated);
      expect(attempt).toThrow(RedactionUnprovenError);
      expect(attempt).toThrow(/nothing could confirm that the mark for "SECRET" sits on that text/);
    });

    it('a hit the reader DID find may be invisible text with no ink at all', () => {
      expect(() => check(blankPage(), [pad(CELL, 2)], hit())).not.toThrow();
    });
  });

  it('has nothing to say about a page with no search hit on it', () => {
    expect(() => assertNoInkOutsideMarks(2, page(), FRAME, [], [hit()], DPI)).not.toThrow();
  });
});
