import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { unseenPagesOf } from './unseen-pages';
import { unseenOnPages } from './unseen-reader';

/** `count` pages, each with a line anyone can read and a white one nobody can. */
async function longFile(count: number): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (let page = 1; page <= count; page += 1) {
    const sheet = document.addPage([612, 792]);
    sheet.drawText(`Ashford deposition, page ${page}`, { x: 72, y: 700, size: 12, font });
    sheet.drawText('white', { x: 72, y: 600 - page, size: 12, font, color: rgb(1, 1, 1) });
  }
  return document.save();
}

describe('the unseen glyphs of a page, asked for on its own', () => {
  it('says the same as a reading of the whole file', async () => {
    const bytes = await longFile(3);
    const [first, , third] = await unseenPagesOf(bytes);
    expect(first?.boxes.length).toBeGreaterThan(0);
    expect(await unseenOnPages(bytes, [3, 1])).toEqual([third, first]);
  });

  it('answers for the page on screen before the rest of a long file is read', async () => {
    const bytes = await longFile(400);
    const order: string[] = [];
    const last = unseenOnPages(bytes, [2]).then(() => order.push('page 2'));
    const everything = unseenPagesOf(bytes).then(() => order.push('the whole file'));
    await Promise.all([last, everything]);
    expect(order).toEqual(['page 2', 'the whole file']);
  });

  it('calls a page it cannot judge unreadable, never empty of hidden text', async () => {
    expect(await unseenOnPages(new Uint8Array([1, 2, 3]), [1])).toEqual([
      { page: 1, boxes: [], unreadable: true, doubtful: [] },
    ]);
    const [beyond] = await unseenOnPages(await longFile(1), [9]);
    expect(beyond?.unreadable).toBe(true);
  });
});
