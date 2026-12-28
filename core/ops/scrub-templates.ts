/**
 * Hidden page templates (/Names /Templates): whole pages a form script can
 * stamp into the document, never shown until it does. They are referenced, so
 * an ordinary save keeps them — they are not stray copies — but they are
 * hidden content, so Remove hidden information lists them (ticked).
 */

import { PDFArray, PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';

function templateTree(document: PDFDocument): PDFDict | undefined {
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  return names?.lookupMaybe(PDFName.of('Templates'), PDFDict);
}

/** The template pages' references: every value of the /Templates name tree. */
export function templatePageTags(document: PDFDocument): Set<string> {
  const tags = new Set<string>();
  const seen = new Set<PDFDict>();
  const pending: PDFObject[] = [];
  const root = templateTree(document);
  if (root !== undefined) pending.push(root);
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const node = next instanceof PDFRef ? document.context.lookup(next) : next;
    if (!(node instanceof PDFDict) || seen.has(node)) continue;
    seen.add(node);
    const leaves = node.lookupMaybe(PDFName.of('Names'), PDFArray)?.asArray() ?? [];
    leaves.forEach((value, index) => {
      if (index % 2 === 1 && value instanceof PDFRef) tags.add(value.tag);
    });
    pending.push(...(node.lookupMaybe(PDFName.of('Kids'), PDFArray)?.asArray() ?? []));
  }
  return tags;
}

export function templateCount(document: PDFDocument): number {
  return templatePageTags(document).size;
}

/** Unhooks the whole template tree; the save sweep drops the pages. */
export function removeTemplates(document: PDFDocument): number {
  const count = templateCount(document);
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (count > 0 || templateTree(document) !== undefined) names?.delete(PDFName.of('Templates'));
  return count;
}
