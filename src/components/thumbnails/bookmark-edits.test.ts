import { describe, expect, it } from 'vitest';
import type { BookmarkNode } from '@shared/types';
import {
  addBookmark,
  bookmarkAt,
  bookmarkMoves,
  defaultBookmarkTitle,
  moveBookmark,
  nestBookmark,
  removeBookmark,
  renameBookmark,
  samePath,
  unnestBookmark,
} from './bookmark-edits';

function node(title: string, page: number, children: BookmarkNode[] = []): BookmarkNode {
  return { title, page, children };
}

/** Two top-level headings; the first has two sub-headings under it. */
const TREE: BookmarkNode[] = [
  node('Motion', 1, [node('Argument', 4), node('Conclusion', 9)]),
  node('Exhibits', 12),
];

describe('adding a bookmark', () => {
  it('files it at the top level in page order', () => {
    expect(addBookmark(TREE, 'Deposition', 30).map((item) => item.title)).toEqual([
      'Motion',
      'Exhibits',
      'Deposition',
    ]);
    const between = addBookmark(TREE, 'Declaration', 10);
    expect(between.map((item) => item.title)).toEqual(['Motion', 'Declaration', 'Exhibits']);
    expect(between[1]).toEqual({ title: 'Declaration', page: 10, children: [] });
  });

  it('falls back to the page title when the attorney types nothing', () => {
    expect(addBookmark([], '   ', 7)[0]?.title).toBe('Page 7');
    expect(defaultBookmarkTitle(7)).toBe('Page 7');
  });

  it('leaves the tree it was given untouched', () => {
    addBookmark(TREE, 'Deposition', 30);
    expect(TREE).toHaveLength(2);
  });
});

const titlesOf = (tree: readonly BookmarkNode[]): unknown =>
  tree.map((item) =>
    item.children.length === 0 ? item.title : [item.title, titlesOf(item.children)]
  );

describe('reordering bookmarks', () => {
  it('moves one up or down among its siblings, children and all', () => {
    const down = moveBookmark(TREE, [0], 1);
    expect(titlesOf(down.tree)).toEqual(['Exhibits', ['Motion', ['Argument', 'Conclusion']]]);
    expect(down.path).toEqual([1]);
    const up = moveBookmark(TREE, [0, 1], -1);
    expect(titlesOf(up.tree)).toEqual([['Motion', ['Conclusion', 'Argument']], 'Exhibits']);
    expect(up.path).toEqual([0, 0]);
  });

  it('goes nowhere past either end', () => {
    expect(moveBookmark(TREE, [0], -1)).toEqual({ tree: TREE, path: [0] });
    expect(moveBookmark(TREE, [1], 1)).toEqual({ tree: TREE, path: [1] });
  });
});

describe('nesting bookmarks', () => {
  it('files a bookmark under the one above it, as its last child', () => {
    const nested = nestBookmark(TREE, [1]);
    expect(titlesOf(nested.tree)).toEqual([['Motion', ['Argument', 'Conclusion', 'Exhibits']]]);
    expect(nested.path).toEqual([0, 2]);
  });

  it('lifts a bookmark out one level, to sit right after its old parent', () => {
    const lifted = unnestBookmark(TREE, [0, 0]);
    expect(titlesOf(lifted.tree)).toEqual([['Motion', ['Conclusion']], 'Argument', 'Exhibits']);
    expect(lifted.path).toEqual([1]);
  });

  it('round-trips: nest then move out puts the outline back', () => {
    const nested = nestBookmark(TREE, [1]);
    expect(unnestBookmark(nested.tree, nested.path).tree).toEqual(TREE);
  });

  it('refuses what makes no sense, and says which moves do', () => {
    expect(nestBookmark(TREE, [0]).tree).toEqual(TREE);
    expect(unnestBookmark(TREE, [1]).tree).toEqual(TREE);
    expect(bookmarkMoves(TREE, [0])).toEqual({ up: false, down: true, nest: false, unnest: false });
    expect(bookmarkMoves(TREE, [0, 1])).toEqual({
      up: true,
      down: false,
      nest: true,
      unnest: true,
    });
  });
});

describe('renaming a bookmark', () => {
  it('retitles a top-level heading and keeps its children', () => {
    const next = renameBookmark(TREE, [0], 'Notice of Motion');
    expect(next[0]?.title).toBe('Notice of Motion');
    expect(next[0]?.children.map((child) => child.title)).toEqual(['Argument', 'Conclusion']);
    expect(next[0]?.page).toBe(1);
  });

  it('retitles a nested heading without disturbing its siblings', () => {
    const next = renameBookmark(TREE, [0, 1], 'Relief requested');
    expect(next[0]?.children.map((child) => child.title)).toEqual(['Argument', 'Relief requested']);
    expect(next[1]?.title).toBe('Exhibits');
  });

  it('refuses to write a blank heading', () => {
    expect(renameBookmark(TREE, [0], '  ')).toEqual(TREE);
  });

  it('changes nothing when the path points at no bookmark', () => {
    expect(renameBookmark(TREE, [9], 'Ghost')).toEqual(TREE);
    expect(renameBookmark(TREE, [], 'Ghost')).toEqual(TREE);
  });
});

describe('removing a bookmark', () => {
  it('removes a leaf', () => {
    expect(removeBookmark(TREE, [1]).map((item) => item.title)).toEqual(['Motion']);
  });

  // Deleting one heading must not quietly take a branch of the exhibit set with it.
  it('lifts the children of a removed heading into its place', () => {
    const next = removeBookmark(TREE, [0]);
    expect(next.map((item) => item.title)).toEqual(['Argument', 'Conclusion', 'Exhibits']);
    expect(next.map((item) => item.page)).toEqual([4, 9, 12]);
  });

  it('removes a nested heading and leaves the rest of the branch alone', () => {
    const next = removeBookmark(TREE, [0, 0]);
    expect(next[0]?.children.map((child) => child.title)).toEqual(['Conclusion']);
  });

  it('changes nothing when the path points at no bookmark', () => {
    expect(removeBookmark(TREE, [4])).toEqual(TREE);
  });
});

describe('addressing a bookmark', () => {
  it('finds a node by its path', () => {
    expect(bookmarkAt(TREE, [0, 1])?.title).toBe('Conclusion');
    expect(bookmarkAt(TREE, [1])?.title).toBe('Exhibits');
    expect(bookmarkAt(TREE, [0, 5])).toBeUndefined();
  });

  it('compares paths by every step', () => {
    expect(samePath([0, 1], [0, 1])).toBe(true);
    expect(samePath([0, 1], [0, 2])).toBe(false);
    expect(samePath([0], [0, 1])).toBe(false);
  });
});
