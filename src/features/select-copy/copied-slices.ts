/**
 * Which of the selected stretches of a page are actually copied.
 *
 * Body text only – and, where the page has two side-by-side blocks, two more
 * things are left out on purpose:
 *
 *   1. The marks between the blocks. The ")" column of a caption is how the box
 *      is drawn, not something the attorney is quoting.
 *   2. The other block, when the viewer says the drag was kept to ONE block
 *      (`PageSelection.only`). A file that writes its caption row by row puts
 *      the right block's words between the left block's lines, so the stretch
 *      from the first party to the last runs through the title too. The viewer
 *      knows the drag never entered the title; the file's order does not.
 *
 * Copy, the cite, the copy check and the Highlight/Redact rectangles all go
 * through here, so they cannot disagree about what was selected.
 */

import type { ClassifiedPage } from './page-classifier';
import { regionOf } from './page-classifier';
import type { PageSelection, TextSlice } from './smart-text';
import { findBlocks } from './text-columns';
import type { BlockTag } from './text-columns';

const layouts = new WeakMap<ClassifiedPage, Map<number, BlockTag>>();

/** The page's side-by-side blocks, by item index. Found once per classified page. */
export function blocksOf(page: ClassifiedPage): Map<number, BlockTag> {
  const cached = layouts.get(page);
  if (cached !== undefined) return cached;
  const body = page.positioned.filter((item) => page.roles.get(item.itemIndex) === 'body');
  const tags = new Map<number, BlockTag>();
  // Each mini-page of a condensed sheet is laid out on its own, and numbered on its own.
  const regions = [...new Set(body.map((item) => regionOf(page, item)))];
  regions.forEach((region, order) => {
    const found = findBlocks(body.filter((item) => regionOf(page, item) === region));
    for (const [itemIndex, tag] of found) {
      tags.set(itemIndex, { block: tag.block + order * BLOCKS_PER_REGION, side: tag.side });
    }
  });
  layouts.set(page, tags);
  return tags;
}

/** Keeps block numbers of different mini-pages apart. */
const BLOCKS_PER_REGION = 1000;

function hasWords(page: ClassifiedPage, slice: TextSlice): boolean {
  const text = page.positioned[slice.itemIndex]?.item.str ?? '';
  return text.slice(slice.from, slice.to).trim() !== '';
}

export function copiedSlices(selection: PageSelection): TextSlice[] {
  const { page, only } = selection;
  const tags = blocksOf(page);
  return selection.slices.filter((slice) => {
    if (page.roles.get(slice.itemIndex) !== 'body') return false;
    const tag = tags.get(slice.itemIndex);
    if (tag === undefined || !hasWords(page, slice)) return true;
    if (tag.side === 'mark') return false;
    return only === undefined || tag.block !== only.block || tag.side === only.side;
  });
}
