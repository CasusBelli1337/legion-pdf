import { describe, expect, it } from 'vitest';
import { watermarkItems } from './watermark';
import type { WatermarkItem, WatermarkPage } from './watermark';

const LETTER = { width: 612, height: 792 };

/** A run as pdf.js reports it, turned about its own start. */
function run(str: string, x: number, y: number, size = 12, degrees = 0): WatermarkItem {
  const radians = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians) * size, Math.sin(radians) * size];
  return { str, transform: [cos, sin, -sin, cos, x, y], width: str.length * size * 0.5 };
}

function bodyLines(page: number, count = 28): WatermarkItem[] {
  return Array.from({ length: count }, (_unused, line) =>
    run(`Page ${page} line ${line + 1} of the declaration of Daniel Ashford`, 90, 720 - line * 24)
  );
}

function pagesWith(mark: (page: number) => WatermarkItem | null, count = 4): WatermarkPage[] {
  return Array.from({ length: count }, (_unused, index) => {
    const extra = mark(index + 1);
    const items = [...bodyLines(index + 1), ...(extra === null ? [] : [extra])];
    return { page: index + 1, items, size: LETTER };
  });
}

function found(pages: WatermarkPage[], at = 0): string[] {
  const page = pages[at];
  if (page === undefined) return [];
  return [...watermarkItems(page, pages)].map((index) => page.items[index]?.str ?? '?');
}

describe('a watermark', () => {
  it('is a diagonal word across the lines of every page', () => {
    expect(found(pagesWith(() => run('CONFIDENTIAL ', 130, 170, 72, 45)))).toEqual([
      'CONFIDENTIAL ',
    ]);
  });

  it('is a large level word across the lines of several pages', () => {
    expect(found(pagesWith(() => run('DRAFT', 180, 380, 96)))).toEqual(['DRAFT']);
  });

  it('is found on the few pages that carry it', () => {
    const pages = pagesWith((page) => (page <= 3 ? run('DRAFT', 180, 380, 96) : null), 12);
    expect(found(pages, 1)).toEqual(['DRAFT']);
    expect(found(pages, 8)).toEqual([]);
  });

  it('is found on a page too short to reach under it', () => {
    for (const mark of [run('CONFIDENTIAL', 130, 170, 72, 45), run('DRAFT', 180, 380, 96)]) {
      const pages = pagesWith(() => mark);
      pages[2] = { page: 3, items: [...bodyLines(3, 4), mark], size: LETTER };
      expect(found(pages, 2)).toEqual([mark.str]);
    }
  });

  it('is found on a one-page letter when it is large, turned and across several lines', () => {
    expect(found(pagesWith(() => run('PRIVILEGED', 130, 170, 72, 45), 1))).toEqual(['PRIVILEGED']);
  });

  it('is found on a sideways page, where the body itself is turned', () => {
    const page = (number: number): WatermarkPage => ({
      page: number,
      size: LETTER,
      items: [
        ...Array.from({ length: 20 }, (_unused, line) =>
          run(`Sheet ${number} row ${line} of the ledger`, 100 + line * 24, 90, 12, 90)
        ),
        run('CONFIDENTIAL', 130, 170, 72, 45),
      ],
    });
    expect(found([page(1), page(2), page(3)])).toEqual(['CONFIDENTIAL']);
  });
});

describe('real text is never taken for a watermark', () => {
  it('a sideways exhibit page, whatever the pages around it look like', () => {
    const sideways: WatermarkPage = {
      page: 3,
      size: LETTER,
      items: Array.from({ length: 20 }, (_unused, line) =>
        run(`Row ${line} of the harvest ledger`, 100 + line * 24, 90, 12, 90)
      ),
    };
    expect(watermarkItems(sideways, [...pagesWith(() => null, 2), sideways])).toEqual(new Set());
  });

  it('a landscape table with turned column headings', () => {
    const table = (page: number): WatermarkPage => ({
      page,
      size: { width: 792, height: 612 },
      items: [
        ...['January', 'February', 'March'].map((month, at) =>
          run(month, 200 + at * 80, 500, 12, 90)
        ),
        ...bodyLines(page, 15).map((item) => ({
          ...item,
          transform: [...item.transform.slice(0, 5), (item.transform[5] ?? 0) - 260],
        })),
      ],
    });
    expect(watermarkItems(table(1), [table(1), table(2), table(3)])).toEqual(new Set());
  });

  it.each([
    ['a heading above the text of every page', run('EXHIBIT', 200, 750, 36)],
    ['a turned legend down the margin of every page', run('FILED BY E-DELIVERY', 40, 200, 10, 90)],
    ['a heading leaning like the scan it is on', run('LEASE', 200, 750, 36, 2)],
    ['a line of ordinary type that repeats', run('Continued on the next page', 90, 60, 12)],
  ])('%s', (_what, item) => {
    expect(found(pagesWith(() => item))).toEqual([]);
  });

  it('a large level word across the lines of one page only', () => {
    expect(found(pagesWith((page) => (page === 1 ? run('SOLD', 180, 380, 96) : null)))).toEqual([]);
  });

  it('a diagonal label on one page of a drawing', () => {
    const label = run('GATE ROAD', 200, 300, 14, 40);
    expect(found(pagesWith((page) => (page === 1 ? label : null)))).toEqual([]);
  });

  it('a drop capital beside its paragraph', () => {
    const pages = pagesWith(() => run('T', 60, 672, 60));
    expect(found(pages)).toEqual([]);
  });
});
