/**
 * Stowaway pages: the leak hidden in every "copy these pages into a new file".
 *
 * pdf-lib's copier follows every reference it meets. A link whose destination
 * is page 5, a form field whose other half sits on page 5, an annotation's /P —
 * each is a reference to a PAGE object, and the copier copies that page whole:
 * content stream, fonts, annotations. The copy is not in the new page tree, so
 * no reader shows it, but it is in the file. When page 5 was the page just
 * redacted or deleted, the original text is back.
 *
 * So the source pages are stamped with their number before copying, and after
 * assembly every page object outside the new page tree is found by its stamp:
 * references to it are re-pointed at the real new page made from the same
 * source page (so links keep working), or cut when that page is gone. The
 * stowaways are then unreachable and the save leaves them out.
 */

import { PDFArray, PDFDict, PDFName, PDFNumber } from 'pdf-lib';
import type { PDFDocument, PDFRef } from 'pdf-lib';
import { unhookAssociatedFiles } from './associated-files';
import { nameAt } from './scrub-items-trees';
import { rewriteRefsEverywhere } from './scrub-reachable';
import { templatePageTags } from './scrub-templates';

const SOURCE_PAGE = PDFName.of('LibrariusSourcePage');

/**
 * Stamps each page of a throwaway source document with its 1-based number, and
 * unhooks the files that hang on its pages: every copy of pages starts here.
 */
export function tagSourcePages(source: PDFDocument): void {
  unhookAssociatedFiles(source);
  source.getPages().forEach((page, index) => {
    page.node.set(SOURCE_PAGE, PDFNumber.of(index + 1));
  });
}

function sourcePageOf(object: unknown): number | undefined {
  if (!(object instanceof PDFDict)) return undefined;
  return object.lookupMaybe(SOURCE_PAGE, PDFNumber)?.asNumber();
}

function linkedSourcePage(link: PDFDict): number | undefined {
  const action = link.lookup(PDFName.of('A'));
  const dest =
    action instanceof PDFDict && nameAt(action, 'S') === 'GoTo'
      ? action.lookup(PDFName.of('D'))
      : link.lookup(PDFName.of('Dest'));
  return dest instanceof PDFArray ? sourcePageOf(dest.lookup(0)) : undefined;
}

// Removing the target reference alone leaves a broken link and its tooltip.
// Only copied pages carry stamps. The host's own links stay untouched.
function cutMissingLinks(document: PDFDocument, realPage: ReadonlyMap<number, PDFRef>): void {
  for (const { node } of document.getPages()) {
    if (sourcePageOf(node) === undefined) continue;
    const entries = node.Annots();
    if (!entries) continue;
    for (let index = entries.size() - 1; index >= 0; index -= 1) {
      const link = entries.lookup(index);
      if (!(link instanceof PDFDict) || nameAt(link, 'Subtype') !== 'Link') continue;
      const target = linkedSourcePage(link);
      if (target !== undefined && !realPage.has(target)) entries.remove(index);
    }
  }
}

/**
 * Re-points or cuts every reference to a stowaway page and removes the stamps.
 * `rebuiltPages` names the new page standing in for a source page that was
 * rebuilt rather than copied (a redacted page); copied pages are found by their
 * stamp. Returns how many stowaways were found.
 */
export function settleStowawayPages(
  document: PDFDocument,
  rebuiltPages: ReadonlyMap<number, PDFRef> = new Map()
): number {
  const realPage = new Map<number, PDFRef>(rebuiltPages);
  const realTags = new Set<string>();
  for (const page of document.getPages()) {
    realTags.add(page.ref.tag);
    const source = sourcePageOf(page.node);
    if (source !== undefined) realPage.set(source, page.ref);
  }

  const stowaways = new Map<string, number>();
  for (const [ref, object] of document.context.enumerateIndirectObjects()) {
    const source = sourcePageOf(object);
    if (source !== undefined && !realTags.has(ref.tag)) stowaways.set(ref.tag, source);
  }

  if (stowaways.size > 0) cutMissingLinks(document, realPage);
  rewriteRefsEverywhere(document.context, (ref) => {
    const source = stowaways.get(ref.tag);
    if (source === undefined) return undefined;
    return realPage.get(source) ?? null;
  });
  for (const page of document.getPages()) page.node.delete(SOURCE_PAGE);
  return stowaways.size;
}

function strayPageTags(document: PDFDocument): Set<string> {
  // A hidden page template is referenced on purpose, not a stray copy: it is
  // listed (and removed) by Remove hidden information instead.
  const real = new Set([
    ...document.getPages().map((page) => page.ref.tag),
    ...templatePageTags(document),
  ]);
  const strays = document.context.enumerateIndirectObjects().filter(([ref, object]) => {
    if (real.has(ref.tag) || !(object instanceof PDFDict)) return false;
    return object.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText() === 'Page';
  });
  return new Set(strays.map(([ref]) => ref.tag));
}

/** Page objects in the file that are not pages of the document: stowaways. */
export function strayPageCount(document: PDFDocument): number {
  return strayPageTags(document).size;
}

/**
 * Cuts every reference to a page object that is not a page of the document,
 * so the save leaves it out. A file made by an older tool can carry such a
 * copy behind a link; it is no page anyone can see, and it may be a page that
 * was deleted. Returns how many were cut loose.
 */
export function cutStrayPages(document: PDFDocument): number {
  const strays = strayPageTags(document);
  if (strays.size > 0) {
    rewriteRefsEverywhere(document.context, (ref) => (strays.has(ref.tag) ? null : undefined));
  }
  return strays.size;
}
