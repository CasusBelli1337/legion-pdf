import { describe, expect, it } from 'vitest';
import type { BookmarkNode, ExhibitOptions } from '@shared/types';
import { getBookmarks, setBookmarks } from '../ops/bookmarks';
import { labelledPages, makeTestPdf } from '../ops/test-fixtures';
import { applyExhibitStamp } from './exhibit';
import { insertSlipSheet } from './slip-sheet';

const leaf = (title: string, page: number): BookmarkNode => ({ title, page, children: [] });

function stamp(overrides: Partial<ExhibitOptions>): ExhibitOptions {
  return {
    label: 'EXHIBIT B',
    pages: [3, 4],
    position: 'bottom-right',
    fontSize: 14,
    margin: 24,
    bordered: false,
    ...overrides,
  };
}

async function withOutline(tree: BookmarkNode[]): Promise<Uint8Array> {
  const bytes = await makeTestPdf({ pages: labelledPages(8, 'P', 300) });
  return (await setBookmarks(bytes, tree)).bytes;
}

describe('bookmarking an exhibit as it is stamped (CRC 3.1110(f))', () => {
  it('files the bookmark at the first stamped page, in page order among the others', async () => {
    const bytes = await withOutline([leaf('EXHIBIT A', 1), leaf('EXHIBIT C', 6)]);
    const result = await applyExhibitStamp(
      bytes,
      stamp({ bookmarkTitle: 'EXHIBIT B – Purchase agreement' })
    );

    expect(await getBookmarks(result.bytes)).toEqual([
      leaf('EXHIBIT A', 1),
      leaf('EXHIBIT B – Purchase agreement', 3),
      leaf('EXHIBIT C', 6),
    ]);
    expect(result.pagesOut).toBe(8);
  });

  it('keeps nested bookmarks that were already there', async () => {
    const nested = { title: 'Motion', page: 1, children: [leaf('Facts', 2)] };
    const bytes = await withOutline([nested]);
    const result = await applyExhibitStamp(bytes, stamp({ bookmarkTitle: 'EXHIBIT B' }));
    expect(await getBookmarks(result.bytes)).toEqual([nested, leaf('EXHIBIT B', 3)]);
  });

  it('does not add a second copy when the same exhibit is stamped again', async () => {
    const bytes = await withOutline([]);
    const once = await applyExhibitStamp(bytes, stamp({ bookmarkTitle: 'EXHIBIT B' }));
    const twice = await applyExhibitStamp(once.bytes, stamp({ bookmarkTitle: 'EXHIBIT B' }));
    expect(await getBookmarks(twice.bytes)).toEqual([leaf('EXHIBIT B', 3)]);
  });

  it('adds no bookmark unless asked', async () => {
    const bytes = await withOutline([leaf('EXHIBIT A', 1)]);
    const result = await applyExhibitStamp(bytes, stamp({}));
    expect(await getBookmarks(result.bytes)).toEqual([leaf('EXHIBIT A', 1)]);
  });
});

describe('bookmarking a slip sheet', () => {
  it('points the bookmark at the new sheet, and moves the later bookmarks with their pages', async () => {
    const bytes = await withOutline([leaf('EXHIBIT A', 1), leaf('Later', 5)]);
    const result = await insertSlipSheet(bytes, {
      label: 'EXHIBIT B',
      atPage: 3,
      bookmarkTitle: 'EXHIBIT B – Invoice',
    });

    expect(result.pagesOut).toBe(9);
    expect(await getBookmarks(result.bytes)).toEqual([
      leaf('EXHIBIT A', 1),
      leaf('EXHIBIT B – Invoice', 3),
      leaf('Later', 6),
    ]);
  });
});
