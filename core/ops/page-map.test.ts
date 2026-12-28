import { describe, expect, it } from 'vitest';
import {
  insertedPagesMap,
  invertPageMap,
  movesNothing,
  removedPagesMap,
  reorderedPagesMap,
} from './page-map';

describe('where each page went', () => {
  it('closes the gap behind deleted pages and marks them gone', () => {
    expect(removedPagesMap(5, [1])).toEqual([null, 1, 2, 3, 4]);
    expect(removedPagesMap(5, [2, 4])).toEqual([1, null, 2, null, 3]);
    expect(removedPagesMap(3, [])).toEqual([1, 2, 3]);
  });

  it('pushes pages down from where new ones went in', () => {
    expect(insertedPagesMap(3, 1, 1)).toEqual([2, 3, 4]);
    expect(insertedPagesMap(3, 2, 2)).toEqual([1, 4, 5]);
    // Appended after the last page: nothing that existed moves.
    expect(insertedPagesMap(3, 4, 1)).toEqual([1, 2, 3]);
  });

  it('follows a reorder by old page', () => {
    // New order: old 3 first, then old 1, then old 2.
    expect(reorderedPagesMap([3, 1, 2])).toEqual([2, 3, 1]);
    expect(reorderedPagesMap([1, 2, 3])).toEqual([1, 2, 3]);
  });

  it('runs a move backwards for Undo', () => {
    const deleted = removedPagesMap(4, [1]);
    // After the delete there are 3 pages; undoing it puts each back one lower down.
    expect(invertPageMap(deleted, 3)).toEqual([2, 3, 4]);
    const inserted = insertedPagesMap(3, 2, 1);
    // The added page (new page 2) was nowhere before.
    expect(invertPageMap(inserted, 4)).toEqual([1, null, 2, 3]);
    const reordered = reorderedPagesMap([3, 1, 2]);
    expect(invertPageMap(reordered, 3)).toEqual([3, 1, 2]);
  });

  it('knows a move that moved nothing', () => {
    expect(movesNothing([1, 2, 3])).toBe(true);
    expect(movesNothing([1, null, 2])).toBe(false);
    expect(movesNothing([2, 1])).toBe(false);
  });
});
