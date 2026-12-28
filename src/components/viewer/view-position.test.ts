import { describe, expect, it } from 'vitest';
import { currentPageIn, positionAt, scrollTopFor, type PageRow } from './view-position';

/** Three Letter pages at 100%: 792pt tall plus the 24px gap, stacked. */
const ROWS: PageRow[] = [
  { index: 0, start: 0, size: 816 },
  { index: 1, start: 816, size: 816 },
  { index: 2, start: 1632, size: 816 },
];

describe('positionAt', () => {
  it('reports the page under the top edge and how far into it the reader is', () => {
    expect(positionAt(0, ROWS)).toEqual({ page: 1, offset: 0 });
    expect(positionAt(816 + 408, ROWS)).toEqual({ page: 2, offset: 0.5 });
  });

  it('tolerates the few pixels of gap above a page so a page top files as that page', () => {
    // 5px above page 3's start still means "page 3", not "the end of page 2".
    expect(positionAt(1632 - 5, ROWS)?.page).toBe(3);
  });

  it('answers null before anything is measured', () => {
    expect(positionAt(100, [])).toBeNull();
  });
});

describe('currentPageIn', () => {
  /**
   * Four Letter pages at Fit page in a 700px viewport: the fit leaves room for
   * the gutter, so each row (page + gap) is 668px, a little under the viewport.
   */
  const FOUR: PageRow[] = [0, 1, 2, 3].map((index) => ({ index, start: index * 668, size: 668 }));
  const RUN = 4 * 668;

  it('files the last page when the document is scrolled to its end (the bookmark-on-page-3 bug)', () => {
    // Scrolled to the end, the top edge sits 32px inside page 3: the old
    // top-edge rule said page 3 while page 4 filled the screen.
    const view = { top: RUN - 700, height: 700, scrollHeight: RUN };
    expect(positionAt(view.top, FOUR)?.page).toBe(3);
    expect(currentPageIn(view, FOUR)).toBe(4);
  });

  it('picks the page showing the most of itself, and the earlier one on a tie', () => {
    const scrollHeight = RUN;
    expect(currentPageIn({ top: 668 + 300, height: 700, scrollHeight }, FOUR)).toBe(2);
    expect(currentPageIn({ top: 668 + 400, height: 700, scrollHeight }, FOUR)).toBe(3);
    // Page 2 and page 3 each show 350px.
    expect(currentPageIn({ top: 986, height: 700, scrollHeight }, FOUR)).toBe(2);
  });

  it('reaches a short last page under a tall one at the end of the scroll', () => {
    const rows: PageRow[] = [
      { index: 0, start: 0, size: 1000 },
      { index: 1, start: 1000, size: 200 },
    ];
    expect(currentPageIn({ top: 500, height: 700, scrollHeight: 1200 }, rows)).toBe(2);
    expect(currentPageIn({ top: 0, height: 700, scrollHeight: 1200 }, rows)).toBe(1);
  });

  it('weighs a wide landscape page by its area, not just its height', () => {
    const rows: PageRow[] = [
      { index: 0, start: 0, size: 600 },
      { index: 1, start: 600, size: 600 },
    ];
    const widthOf = (index: number): number => (index === 1 ? 2 : 1);
    const view = { top: 350, height: 500, scrollHeight: 2000 };
    expect(currentPageIn(view, rows)).toBe(1);
    expect(currentPageIn(view, rows, { widthOf })).toBe(2);
  });

  it('keeps a page the attorney went to while it is on screen, even at the end of the scroll', () => {
    const view = { top: RUN - 1400, height: 1400, scrollHeight: RUN };
    expect(currentPageIn(view, FOUR)).toBe(4);
    expect(currentPageIn(view, FOUR, { asked: 3 })).toBe(3);
    expect(currentPageIn(view, FOUR, { asked: 1 })).toBe(4);
  });

  it('answers null when nothing measured is on screen', () => {
    expect(currentPageIn({ top: 0, height: 700, scrollHeight: 0 }, [])).toBeNull();
  });
});

describe('scrollTopFor', () => {
  it('lands the same spot back on the same page, whatever the rows now measure', () => {
    const position = positionAt(816 + 408, ROWS);
    if (position === null) throw new Error('no position');
    // The page grew (zoomed in): the spot is still halfway down it.
    expect(scrollTopFor(position, { index: 1, start: 1000, size: 1200 })).toBe(1600);
  });

  it('never scrolls above the top of the run', () => {
    expect(scrollTopFor({ page: 1, offset: -1 }, ROWS[0]!)).toBe(0);
  });
});
