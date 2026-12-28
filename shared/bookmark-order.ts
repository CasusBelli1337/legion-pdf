/**
 * Where a new top-level bookmark goes: in page order, after every top-level
 * bookmark that starts on or before its page. Two zones add bookmarks — the
 * rail's "Bookmark this page" (src/) and the exhibit stamp and slip
 * sheet (core/) — and they cannot import each other. An attorney reading the
 * outline of an exhibit set has to see ONE order, however each entry was made,
 * so the rule lives here once.
 */

import type { BookmarkNode } from './types';

export function insertInPageOrder(
  tree: readonly BookmarkNode[],
  node: BookmarkNode
): BookmarkNode[] {
  const after = tree.findIndex((existing) => existing.page > node.page);
  const at = after < 0 ? tree.length : after;
  return [...tree.slice(0, at), node, ...tree.slice(at)];
}
