/**
 * Embedded file attachments — the quiet way a privileged spreadsheet rides
 * along inside a produced PDF. Production hygiene (F-9) always reports what it
 * found; removing them is opt-in, because dropping an exhibit attachment
 * without being asked would be its own kind of data loss.
 */

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import { countOf } from '@shared/plural';
import { unhookAssociatedFiles, unhookedFrom } from './associated-files';
import { removeAnnotations } from './scrub-comments';
import { unlinkEverywhere } from './scrub-reachable';

const MAX_TREE_DEPTH = 32;
const FILE_ATTACHMENT = 'FileAttachment';

function collectNameTree(
  node: PDFDict | undefined,
  depth: number,
  into: PDFObject[],
  seen = new Set<PDFDict>()
): void {
  if (node === undefined || depth > MAX_TREE_DEPTH || seen.has(node)) return;
  seen.add(node);
  const names = node.lookupMaybe(PDFName.of('Names'), PDFArray);
  for (let index = 1; names !== undefined && index < names.size(); index += 2) {
    into.push(names.get(index));
  }
  const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
  for (let index = 0; kids !== undefined && index < kids.size(); index += 1) {
    collectNameTree(kids.lookupMaybe(index, PDFDict), depth + 1, into, seen);
  }
}

function embeddedFileSpecs(document: PDFDocument): PDFObject[] {
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const specs: PDFObject[] = [];
  collectNameTree(names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict), 0, specs);
  return specs;
}

/** File-level attachments are left behind even when all pages are copied. */
export function embeddedFileCount(document: PDFDocument): number {
  return new Set([...embeddedFileSpecs(document), ...unhookedFrom(document)]).size;
}

/** For the document pages are copied out of, whether or not they have been copied yet. */
export function attachmentNotes(document: PDFDocument, name = 'the original document'): string[] {
  unhookAssociatedFiles(document);
  const count = embeddedFileCount(document);
  if (count === 0) return [];
  const verb = count === 1 ? 'was' : 'were';
  return [`The ${countOf(count, 'file')} attached to ${name} ${verb} not carried over.`];
}

function attachmentAnnotations(document: PDFDocument): { page: number; ref: PDFRef }[] {
  const found: { page: number; ref: PDFRef }[] = [];
  document.getPages().forEach((page, index) => {
    const annots = page.node.Annots();
    for (let position = 0; annots !== undefined && position < annots.size(); position += 1) {
      const ref = annots.get(position);
      const annotation = annots.lookupMaybe(position, PDFDict);
      const subtype = annotation?.lookupMaybe(PDFName.of('Subtype'), PDFName);
      if (ref instanceof PDFRef && subtype?.decodeText() === FILE_ATTACHMENT) {
        found.push({ page: index + 1, ref });
      }
    }
  });
  return found;
}

/** How many embedded files the document carries, counted both ways they hide. */
export function countAttachments(document: PDFDocument): number {
  return embeddedFileCount(document) + attachmentAnnotations(document).length;
}

function asDict(object: PDFObject): PDFDict | undefined {
  return object instanceof PDFDict ? object : undefined;
}

/**
 * Removes every embedded file and returns how many went. The name tree, the
 * catalog's and pages' associated-file lists and the page attachments are
 * unhooked, then every remaining reference to a file specification is cut, so
 * the files (and their names) are unreachable and the next save leaves them out.
 */
export function stripAttachments(document: PDFDocument): number {
  const specs = embeddedFileSpecs(document);
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  names?.delete(PDFName.of('EmbeddedFiles'));
  document.catalog.delete(PDFName.of('AF'));
  for (const page of document.getPages()) page.node.delete(PDFName.of('AF'));

  const pinned = removeAnnotations(document, (entry) => entry.subtype === FILE_ATTACHMENT);
  const specRefs = specs.filter((spec): spec is PDFRef => spec instanceof PDFRef);
  unlinkEverywhere(document.context, specRefs);
  return specs.length + pinned;
}

/** Attachment file names, for the plain-English warning the panel shows. */
export function attachmentNames(document: PDFDocument): string[] {
  return embeddedFileSpecs(document).map((spec, index) => {
    const dict =
      spec instanceof PDFRef ? document.context.lookupMaybe(spec, PDFDict) : asDict(spec);
    const name = dict?.lookupMaybe(PDFName.of('F'), PDFString, PDFHexString);
    return name?.decodeText() ?? `Attachment ${index + 1}`;
  });
}
