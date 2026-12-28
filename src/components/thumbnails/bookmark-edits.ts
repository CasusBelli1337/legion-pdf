/**
 * Pure edits over a bookmark tree. Nothing here talks to the app: a tree goes
 * in, a new tree comes out, and the caller hands the result to
 * `ops:bookmarksSet` in one round trip.
 *
 * A node is addressed by its PATH — the chain of sibling indexes down to it —
 * because a BookmarkNode carries no id of its own. Children ride along through
 * every edit: renaming keeps them, and removing a node LIFTS them into its
 * place rather than deleting a whole branch because one heading was wrong.
 */

import { insertInPageOrder } from '@shared/bookmark-order';
import type { BookmarkNode } from '@shared/types';

/** Sibling indexes from the root down to one node, e.g. [0, 2] = third child of the first. */
export type BookmarkPath = readonly number[];

/** What a new bookmark is called before the attorney types anything. */
export function defaultBookmarkTitle(page: number): string {
  return `Page ${page}`;
}

export function samePath(left: BookmarkPath, right: BookmarkPath): boolean {
  return left.length === right.length && left.every((step, index) => step === right[index]);
}

/**
 * Replaces the node at `path` with whatever `edit` returns — zero nodes to
 * remove it, one to change it, its children to lift them a level.
 */
function editAt(
  tree: readonly BookmarkNode[],
  path: BookmarkPath,
  edit: (node: BookmarkNode) => BookmarkNode[]
): BookmarkNode[] {
  const [index, ...rest] = path;
  const node = index === undefined ? undefined : tree[index];
  // An unknown path changes nothing: never guess at which bookmark was meant.
  if (index === undefined || node === undefined) return [...tree];

  const replacement =
    rest.length === 0 ? edit(node) : [{ ...node, children: editAt(node.children, rest, edit) }];
  return [...tree.slice(0, index), ...replacement, ...tree.slice(index + 1)];
}

/** The title a new bookmark gets: what was typed, or "Page 12" when nothing was. */
export function newBookmarkTitle(title: string, page: number): string {
  const clean = title.trim();
  return clean.length > 0 ? clean : defaultBookmarkTitle(page);
}

/**
 * Adds a top-level bookmark in page order — the same rule the exhibit stamp
 * files its bookmarks by (shared/bookmark-order) — so an exhibit set marked out
 * of order still reads A, B, C down the rail.
 */
export function addBookmark(
  tree: readonly BookmarkNode[],
  title: string,
  page: number
): BookmarkNode[] {
  return insertInPageOrder(tree, { title: newBookmarkTitle(title, page), page, children: [] });
}

/** The bookmarks sharing a parent with the one at `path` (the top level for a top-level path). */
function siblingsOf(tree: readonly BookmarkNode[], path: BookmarkPath): readonly BookmarkNode[] {
  const parent = path.slice(0, -1);
  return parent.length === 0 ? tree : (bookmarkAt(tree, parent)?.children ?? []);
}

/** The tree with the children of `parent` (the top level when empty) replaced. */
function withSiblings(
  tree: readonly BookmarkNode[],
  parent: BookmarkPath,
  siblings: BookmarkNode[]
): BookmarkNode[] {
  if (parent.length === 0) return siblings;
  return editAt(tree, parent, (node) => [{ ...node, children: siblings }]);
}

/** A tree after a structural edit, and where the edited bookmark now sits. */
export interface MovedBookmark {
  tree: BookmarkNode[];
  path: BookmarkPath;
}

/** The moves that make sense for the bookmark at `path`. */
export function bookmarkMoves(tree: readonly BookmarkNode[], path: BookmarkPath) {
  const index = path.at(-1) ?? 0;
  const count = siblingsOf(tree, path).length;
  return { up: index > 0, down: index < count - 1, nest: index > 0, unnest: path.length > 1 };
}

/** One place up (-1) or down (1) among its siblings, children and all. */
export function moveBookmark(
  tree: readonly BookmarkNode[],
  path: BookmarkPath,
  direction: -1 | 1
): MovedBookmark {
  const siblings = [...siblingsOf(tree, path)];
  const index = path.at(-1) ?? -1;
  const target = index + direction;
  const node = siblings[index];
  const other = siblings[target];
  if (node === undefined || other === undefined) return { tree: [...tree], path };
  siblings[index] = other;
  siblings[target] = node;
  const parent = path.slice(0, -1);
  return { tree: withSiblings(tree, parent, siblings), path: [...parent, target] };
}

/** Files a bookmark as the last child of the one above it — "Exhibit A" under "Exhibits". */
export function nestBookmark(tree: readonly BookmarkNode[], path: BookmarkPath): MovedBookmark {
  const siblings = siblingsOf(tree, path);
  const index = path.at(-1) ?? 0;
  const node = siblings[index];
  const above = siblings[index - 1];
  if (node === undefined || above === undefined) return { tree: [...tree], path };
  const adopted = { ...above, children: [...above.children, node] };
  const parent = path.slice(0, -1);
  const next = [...siblings.slice(0, index - 1), adopted, ...siblings.slice(index + 1)];
  return {
    tree: withSiblings(tree, parent, next),
    path: [...parent, index - 1, above.children.length],
  };
}

/** Lifts a bookmark out of its parent, to sit right after it one level up. */
export function unnestBookmark(tree: readonly BookmarkNode[], path: BookmarkPath): MovedBookmark {
  const parent = path.slice(0, -1);
  const holder = bookmarkAt(tree, parent);
  const node = bookmarkAt(tree, path);
  const parentIndex = parent.at(-1);
  if (
    parent.length === 0 ||
    holder === undefined ||
    node === undefined ||
    parentIndex === undefined
  ) {
    return { tree: [...tree], path };
  }
  const index = path.at(-1) ?? 0;
  const released = { ...holder, children: holder.children.filter((_child, at) => at !== index) };
  const grand = parent.slice(0, -1);
  const uncles = [...siblingsOf(tree, parent)];
  uncles.splice(parentIndex, 1, released, node);
  return { tree: withSiblings(tree, grand, uncles), path: [...grand, parentIndex + 1] };
}

/** Retitles one bookmark. An empty title is a no-op, not a blank heading. */
export function renameBookmark(
  tree: readonly BookmarkNode[],
  path: BookmarkPath,
  title: string
): BookmarkNode[] {
  const clean = title.trim();
  if (clean.length === 0) return [...tree];
  return editAt(tree, path, (node) => [{ ...node, title: clean }]);
}

/** Removes one bookmark, keeping anything filed underneath it. */
export function removeBookmark(tree: readonly BookmarkNode[], path: BookmarkPath): BookmarkNode[] {
  return editAt(tree, path, (node) => [...node.children]);
}

/** The bookmark at a path, or undefined — used for the receipt and the prompt. */
export function bookmarkAt(
  tree: readonly BookmarkNode[],
  path: BookmarkPath
): BookmarkNode | undefined {
  const [index, ...rest] = path;
  const node = index === undefined ? undefined : tree[index];
  if (node === undefined) return undefined;
  return rest.length === 0 ? node : bookmarkAt(node.children, rest);
}

/** What the rail is doing right now: nothing, or one half-finished edit. */
export type BookmarkDraft =
  | { kind: 'idle' }
  | { kind: 'add'; title: string }
  | { kind: 'rename'; path: BookmarkPath; title: string }
  | { kind: 'remove'; path: BookmarkPath };

export const NO_DRAFT: BookmarkDraft = { kind: 'idle' };

/** The sentence the status footer shows after each edit lands. */
export const BOOKMARK_RECEIPTS = {
  added: (title: string, page: number) => `Added the bookmark "${title}" at page ${page}.`,
  renamed: (title: string) => `Renamed the bookmark to "${title}".`,
  removed: (title: string) => `Deleted the bookmark "${title}".`,
  moved: (title: string) => `Moved the bookmark "${title}".`,
  nested: (title: string, under: string) => `Put "${title}" under "${under}".`,
  unnested: (title: string) => `Moved "${title}" out one level.`,
} as const;
