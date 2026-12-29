/** Keep pdf-lib's in-place content array changes on the page being edited. */

import { PDFArray, PDFName } from 'pdf-lib';
import type { PDFPage, PDFPageLeaf } from 'pdf-lib';

const privateArrays = new WeakMap<PDFPageLeaf, PDFArray>();

/**
 * pdf-lib inserts graphics-state wrappers and appends ink to the existing array.
 * An indirect /Contents array can belong to several pages. Keep its streams in
 * order but give this page its own array before normalization or drawing.
 */
export function privatizePageContents(page: PDFPage): void {
  const entries = page.node.Contents();
  if (!(entries instanceof PDFArray) || entries === privateArrays.get(page.node)) return;
  const own = entries.clone();
  page.node.set(PDFName.Contents, own);
  privateArrays.set(page.node, own);
}
