import { nodeRenderPort } from '@core/ops/scrub-render.testkit';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import type { PdfRect, RedactionBox } from '@shared/types';
import { applyRedactions } from './apply';
import { RedactionCoverageError, proveMarksCoverText, uncovered } from './coverage';

const LINE = 'HALVERSON DYNAMICS, INC.';
const SIZE = 12;
const X = 72;
const Y = 700;

interface Fixture {
  bytes: Uint8Array;
  /** The tight box of a stretch of LINE, the way a glyph cell is boxed. */
  boxOf(text: string): PdfRect;
}

async function fixture(): Promise<Fixture> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([612, 792]);
  page.drawText(LINE, { x: X, y: Y, size: SIZE, font });
  page.drawText('Second line with DYNAMICS again', { x: X, y: Y - 40, size: SIZE, font });
  const boxOf = (text: string): PdfRect => ({
    x: X + font.widthOfTextAtSize(LINE.slice(0, LINE.indexOf(text)), SIZE),
    y: Y - 0.25 * SIZE,
    width: font.widthOfTextAtSize(text, SIZE),
    height: 1.15 * SIZE,
  });
  return { bytes: await document.save(), boxOf };
}

const pad = (rect: PdfRect, by = 2): PdfRect => ({
  x: rect.x - by,
  y: rect.y - by,
  width: rect.width + by * 2,
  height: rect.height + by * 2,
});

function searchMark(text: string, quad: PdfRect, rect: PdfRect): RedactionBox {
  return { id: 'find-0-0', page: 1, rect, sourceMatch: { page: 1, text, index: 0, quads: [quad] } };
}

const options = (boxes: RedactionBox[]) => ({ boxes, dpi: 72, reOcr: false, verifyStrings: [] });

describe('uncovered', () => {
  const rect = { x: 10, y: 10, width: 20, height: 10 };

  it('is zero when one mark, or several together, cover the box', () => {
    expect(uncovered(rect, [pad(rect)])).toBe(0);
    const left = { x: 0, y: 0, width: 20, height: 30 };
    const right = { x: 20, y: 0, width: 20, height: 30 };
    expect(uncovered(rect, [left, right])).toBe(0);
  });

  it('measures what sticks out', () => {
    expect(uncovered(rect, [{ x: 0, y: 0, width: 22, height: 30 }])).toBeCloseTo(9);
    expect(uncovered(rect, [])).toBeCloseTo(19);
  });
});

describe('proveMarksCoverText', () => {
  it('passes a mark that covers every letter of its hit', async () => {
    const { bytes, boxOf } = await fixture();
    const quad = boxOf('DYNAMICS');
    const proof = await proveMarksCoverText(
      bytes,
      options([searchMark('DYNAMICS', quad, pad(quad))])
    );
    expect(proof).toMatchObject({ proved: 1, unlocated: 0 });
    expect(proof.instances[0]?.others.length).toBeGreaterThan(20);
  });

  it('refuses the round 2 failure: a mark that slid off its word', async () => {
    const { bytes, boxOf } = await fixture();
    const quad = boxOf('DYNAMICS');
    // The mark sits 25 points left: it blacks out "ON DYNA" and leaves "MICS" to read.
    const slid = { ...pad(quad), x: quad.x - 27 };
    const attempt = proveMarksCoverText(bytes, options([searchMark('DYNAMICS', quad, slid)]));
    await expect(attempt).rejects.toBeInstanceOf(RedactionCoverageError);
    await expect(attempt).rejects.toThrow(
      /NOT applied: on page 1 the mark for "DYNAMICS" does not cover all of that text/
    );
  });

  it('refuses a mark cut short at the bottom, where the descenders are', async () => {
    const { bytes, boxOf } = await fixture();
    const quad = boxOf('DYNAMICS');
    const baselineUp = { ...quad, y: Y + 1, height: SIZE };
    await expect(
      proveMarksCoverText(bytes, options([searchMark('DYNAMICS', quad, baselineUp)]))
    ).rejects.toBeInstanceOf(RedactionCoverageError);
  });

  it('holds only the marked copy to the proof, not the same word elsewhere', async () => {
    const { bytes, boxOf } = await fixture();
    const quad = boxOf('DYNAMICS');
    const proof = await proveMarksCoverText(
      bytes,
      options([searchMark('DYNAMICS', quad, pad(quad))])
    );
    expect(proof.proved).toBe(1);
  });

  it('counts a hit it cannot find rather than guessing, and leaves drawn boxes alone', async () => {
    const { bytes, boxOf } = await fixture();
    const quad = boxOf('INC.');
    const drawn: RedactionBox = {
      id: 'mark-1',
      page: 1,
      rect: { x: 5, y: 5, width: 9, height: 9 },
    };
    const proof = await proveMarksCoverText(
      bytes,
      options([drawn, searchMark('NOT ON THE PAGE', quad, pad(quad))])
    );
    expect(proof).toMatchObject({ proved: 0, unlocated: 1 });
    expect((await proveMarksCoverText(bytes, options([drawn]))).instances).toEqual([]);
  });

  describe('a hit that carries no boxes of its own', () => {
    const boxless = (text: string, rect: PdfRect): RedactionBox => ({
      id: 'ai-0',
      page: 1,
      rect,
      sourceMatch: { page: 1, text, index: 0, quads: [] },
    });

    it("is held to the copy its mark touches, and handed that copy's boxes for the ink proof", async () => {
      const { bytes, boxOf } = await fixture();
      const proof = await proveMarksCoverText(
        bytes,
        options([boxless('DYNAMICS', pad(boxOf('DYNAMICS')))])
      );
      expect(proof).toMatchObject({ proved: 1, unlocated: 0 });
      expect(proof.instances[0]?.located).toBe(true);
      expect(proof.instances[0]?.quads.length).toBe('DYNAMICS'.length);
    });

    it('is refused when its mark covers only part of that copy', async () => {
      const { bytes, boxOf } = await fixture();
      const half = { ...pad(boxOf('DYNAMICS')), width: 30 };
      await expect(
        proveMarksCoverText(bytes, options([boxless('DYNAMICS', half)]))
      ).rejects.toThrow(/does not cover all of that text/);
    });

    it('is refused, never passed in silence, when its mark touches no copy of the text', async () => {
      const { bytes } = await fixture();
      const elsewhere = { x: 300, y: 300, width: 80, height: 20 };
      const attempt = proveMarksCoverText(bytes, options([boxless('DYNAMICS', elsewhere)]));
      await expect(attempt).rejects.toBeInstanceOf(RedactionCoverageError);
      await expect(attempt).rejects.toThrow(
        /the mark for "DYNAMICS" does not say where that text is, and the text could not be found/
      );
    });
  });

  it('accepts a mark on the page for text drawn off the page: the rebuilt picture cannot hold it', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([612, 792]);
    page.drawText('Seen by everyone', { x: 72, y: 700, size: 12, font });
    page.drawText('Off the page Ashford', { x: -400, y: 580, size: 12, font });
    const bytes = await document.save();
    const edge = { x: 0, y: 577, width: 12, height: 12 };
    const hit: RedactionBox = {
      id: 'find-0-0',
      page: 1,
      rect: pad(edge),
      sourceMatch: { page: 1, text: 'Ashford', index: 0, quads: [edge], hidden: true },
    };
    const proof = await proveMarksCoverText(bytes, options([hit]));
    expect(proof).toMatchObject({ proved: 1, unlocated: 0, instances: [] });
  });

  it('stops the redaction before a single page is rasterized', async () => {
    const { bytes, boxOf } = await fixture();
    const quad = boxOf('DYNAMICS');
    const rasterize = vi.fn();
    await expect(
      applyRedactions(
        bytes,
        options([searchMark('DYNAMICS', quad, { ...pad(quad), x: quad.x - 27 })]),
        { render: nodeRenderPort, rasterize }
      )
    ).rejects.toBeInstanceOf(RedactionCoverageError);
    expect(rasterize).not.toHaveBeenCalled();
  });

  // The words are on this page, but not where the hit says: it was found on another page.
  it('refuses a hit whose boxes lie over other words', async () => {
    const { bytes, boxOf } = await fixture();
    const quad = boxOf('HALVERSON');
    const hit = searchMark('Second line', quad, pad(quad));
    await expect(proveMarksCoverText(bytes, options([hit]))).rejects.toThrow(
      /could not confirm that the mark on page 1 covers/
    );
  });

  it('still leaves a hit it can find nowhere to the ink proof', async () => {
    const { bytes, boxOf } = await fixture();
    const quad = boxOf('HALVERSON');
    const proof = await proveMarksCoverText(
      bytes,
      options([searchMark('Unreadable here', quad, pad(quad))])
    );
    expect(proof).toMatchObject({ proved: 0, unlocated: 1 });
  });

  it('leaves a name whose second line the file stores first to the ink proof', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([612, 792]);
    page.drawText('Pike', { x: X, y: 600, size: SIZE, font });
    page.drawText('Halvorsen', { x: 400, y: 620, size: SIZE, font });
    page.drawText('Halvorsen Pike', { x: X, y: 300, size: SIZE, font });
    const quads = [
      { x: 400, y: 617, width: 60, height: 14 },
      { x: X, y: 597, width: 30, height: 14 },
    ];
    const hit = { page: 1, text: 'Halvorsen Pike', index: 0, quads };
    const boxes = quads.map((quad, i) => ({
      id: `m${i}`,
      page: 1,
      rect: pad(quad),
      sourceMatch: hit,
    }));
    expect(await proveMarksCoverText(await document.save(), options(boxes))).toMatchObject({
      unlocated: 1,
    });
  });

  it.each([
    ['Lee', 'Eel'],
    ['Lee', 'feel'],
    ['112-23', '213-21'],
  ])('refuses a hit for %s that lies over %s', async (term, other) => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([612, 792]);
    page.drawText(other, { x: X, y: 600, size: SIZE, font });
    page.drawText(term, { x: X, y: 300, size: SIZE, font });
    const quad = { x: X, y: 597, width: font.widthOfTextAtSize(other, SIZE), height: 14 };
    const hit = searchMark(term, quad, pad(quad));
    await expect(proveMarksCoverText(await document.save(), options([hit]))).rejects.toThrow(
      /could not confirm that the mark on page 1 covers/
    );
  });

  /** Text drawn at a height, in the order given, and a hit whose boxes are the first rows. */
  async function reads(rows: [string, number, number][], term: string, boxes: [string, number][]) {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([612, 792]);
    for (const [text, x, y] of rows) page.drawText(text, { x, y, size: SIZE, font });
    const quads = boxes.map(([text, index]) => {
      const [row, left, y] = rows[index] ?? ['', 0, 0];
      const x = left + font.widthOfTextAtSize(row.slice(0, row.indexOf(text)), SIZE);
      return { x, y: y - 3, width: font.widthOfTextAtSize(text, SIZE), height: 14 };
    });
    const sourceMatch = { page: 1, text: term, index: 0, quads };
    const marks = quads.map((quad, i) => ({ id: `m${i}`, page: 1, rect: pad(quad), sourceMatch }));
    return proveMarksCoverText(await document.save(), options(marks));
  }

  it('accepts a name broken by a hyphen whose second line the file stores first', async () => {
    const proof = await reads(
      [
        ['feather went home', X, 600],
        ['Quill-', 500, 620],
        ['Quillfeather', X, 300],
      ],
      'Quillfeather',
      [
        ['Quill-', 1],
        ['feather', 0],
      ]
    );
    expect(proof.unlocated).toBe(1);
  });

  it('accepts two lines out of order when a box catches a letter of the next word', async () => {
    const proof = await reads(
      [
        ['Pike of Marrow Lane', X, 600],
        ['Mr. Halvorsen', 380, 620],
        ['Halvorsen Pike', X, 300],
      ],
      'Halvorsen Pike',
      [
        ['Halvorsen', 1],
        ['Pike o', 0],
      ]
    );
    expect(proof.unlocated).toBe(1);
  });

  it.each([
    ['Ann Lee', 'Lee Ann'],
    ['art he', 'heart'],
    ['123-45-6789', '6789-45-123'],
  ])('refuses %s over %s: the same pieces in another order', async (term, other) => {
    const rows: [string, number, number][] = [
      [other, X, 600],
      [term, X, 300],
    ];
    await expect(reads(rows, term, [[other, 0]])).rejects.toThrow(/could not confirm/);
  });
});
