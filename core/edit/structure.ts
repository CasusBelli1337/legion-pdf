/**
 * What a tagged PDF says about its own paragraphs.
 *
 * A tagged writer wraps each piece of text in marked content with an id
 * (`/P <</MCID 7>> BDC … EMC`) and files that id under a structure element: a
 * paragraph, a heading, a table cell, a list item. Which ids make one paragraph
 * differs by writer — Word gives a paragraph one id, LibreOffice gives every
 * LINE its own and hangs them all on one `/P` — so the id alone decides
 * nothing. The structure element does: this maps each id on a page to the
 * block-level element it belongs to.
 *
 * Never throws. A file with no structure tree, or a broken one, simply has no
 * tags, and the geometric rules in paragraphs.ts decide alone.
 */

import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFPage } from 'pdf-lib';

/** Elements that sit INSIDE a paragraph: the paragraph is their parent's business. */
const INLINE = new Set([
  'Span',
  'Link',
  'Reference',
  'Quote',
  'Code',
  'Annot',
  'Em',
  'Strong',
  'Sub',
  'Ruby',
  'Warichu',
]);
const MAX_CLIMB = 16;
const MAX_TREE_DEPTH = 32;

/** The value beside `key` in a leaf's `[key value key value …]` array. */
function inNums(nums: PDFArray, key: number): unknown {
  for (let index = 0; index + 1 < nums.size(); index += 2) {
    const entry = nums.lookup(index);
    if (entry instanceof PDFNumber && entry.asNumber() === key) return nums.lookup(index + 1);
  }
  return undefined;
}

/** Whether a kid's `/Limits [low high]` admit `key`; a kid without limits is searched anyway. */
function admits(kid: PDFDict, key: number): boolean {
  const limits = kid.lookupMaybe(PDFName.of('Limits'), PDFArray);
  const low = limits?.lookupMaybe(0, PDFNumber)?.asNumber() ?? -Infinity;
  const high = limits?.lookupMaybe(1, PDFNumber)?.asNumber() ?? Infinity;
  return key >= low && key <= high;
}

/** The value filed under `key` in a number tree, walking `/Kids` by their `/Limits`. */
export function numberTreeValue(node: PDFDict, key: number, depth = 0): unknown {
  const nums = node.lookupMaybe(PDFName.of('Nums'), PDFArray);
  if (nums !== undefined) return inNums(nums, key);
  const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
  if (kids === undefined || depth > MAX_TREE_DEPTH) return undefined;
  for (let index = 0; index < kids.size(); index += 1) {
    const kid = kids.lookupMaybe(index, PDFDict);
    const found =
      kid !== undefined && admits(kid, key) ? numberTreeValue(kid, key, depth + 1) : undefined;
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The block-level element at or above `ref`, by object number. */
function blockOf(document: PDFDocument, ref: PDFRef): number {
  let current = ref;
  for (let climbed = 0; climbed < MAX_CLIMB; climbed += 1) {
    const element = document.context.lookupMaybe(current, PDFDict);
    const type = element?.lookupMaybe(PDFName.of('S'), PDFName)?.decodeText() ?? '';
    const parent = element?.get(PDFName.of('P'));
    if (!INLINE.has(type) || !(parent instanceof PDFRef)) break;
    current = parent;
  }
  return current.objectNumber;
}

function read(document: PDFDocument, page: PDFPage): Map<number, number> {
  const tags = new Map<number, number>();
  const root = document.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict);
  const parentTree = root?.lookupMaybe(PDFName.of('ParentTree'), PDFDict);
  const key = page.node.lookupMaybe(PDFName.of('StructParents'), PDFNumber)?.asNumber();
  if (parentTree === undefined || key === undefined) return tags;
  const elements = numberTreeValue(parentTree, key);
  if (!(elements instanceof PDFArray)) return tags;
  for (let mcid = 0; mcid < elements.size(); mcid += 1) {
    const ref = elements.get(mcid);
    if (ref instanceof PDFRef) tags.set(mcid, blockOf(document, ref));
  }
  return tags;
}

/**
 * For each marked-content id on the page, the paragraph-level structure element
 * it is filed under. Empty when the file is not tagged.
 */
export function paragraphTagsOf(document: PDFDocument, page: PDFPage): Map<number, number> {
  try {
    return read(document, page);
  } catch {
    return new Map();
  }
}
