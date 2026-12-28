import { describe, expect, it } from 'vitest';
import { insertInPageOrder } from './bookmark-order';
import type { BookmarkNode } from './types';

const mark = (title: string, page: number): BookmarkNode => ({ title, page, children: [] });
const titles = (tree: readonly BookmarkNode[]) => tree.map((node) => node.title);

describe('insertInPageOrder', () => {
  const tree = [mark('A', 1), mark('B', 4), mark('C', 9)];

  it('files a bookmark between the ones around its page', () => {
    expect(titles(insertInPageOrder(tree, mark('new', 6)))).toEqual(['A', 'B', 'new', 'C']);
  });

  it('puts it after a bookmark on the same page, so earlier entries keep their place', () => {
    expect(titles(insertInPageOrder(tree, mark('new', 4)))).toEqual(['A', 'B', 'new', 'C']);
  });

  it('handles both ends and an empty outline', () => {
    expect(titles(insertInPageOrder(tree, mark('first', 1)))).toEqual(['A', 'first', 'B', 'C']);
    expect(titles(insertInPageOrder(tree, mark('last', 20)))).toEqual(['A', 'B', 'C', 'last']);
    expect(titles(insertInPageOrder([], mark('only', 3)))).toEqual(['only']);
  });

  it('leaves the tree it was given alone', () => {
    insertInPageOrder(tree, mark('new', 6));
    expect(titles(tree)).toEqual(['A', 'B', 'C']);
  });
});
