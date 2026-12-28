/**
 * One resource dictionary per page, holding only what that page draws with.
 *
 * LibreOffice and FPDF give every page the SAME /Resources dictionary. When
 * Delete, Extract, Split, Insert or Redact copy the kept pages into a new
 * document, each kept page brings that whole dictionary along – and with it
 * the pictures, reusable graphics (with their text) and fonts of the pages
 * that were removed or redacted. They are still in the file, still reachable,
 * and the save sweep keeps them. A redacted page's picture was recovered from
 * a "verified" redaction exactly this way.
 *
 * So each page gets a NEW dictionary built from the names its own drawing
 * instructions use (scrub-resources-names.ts), following those instructions
 * into the reusable graphics, patterns, Type 3 fonts and soft masks they draw
 * (scrub-resources-walk.ts). Every name still resolves to the very same
 * object, so nothing renders differently. A page whose instructions cannot be
 * read with certainty gets a private dictionary of every entry a name token in
 * them mentions (scrub-resources-isolate.ts); only a page whose instructions
 * cannot even be decoded is left exactly as it was, and reported.
 */

import { PDFName } from 'pdf-lib';
import type { PDFContext, PDFDocument } from 'pdf-lib';
import { isolatePageResources, unnamedEntries } from './scrub-resources-isolate';
import { settleInheritedResources, trimmedResources, unusedEntries } from './scrub-resources-build';
import {
  ownersReachedFrom,
  scanDocument,
  scanDocumentInTurns,
  type DocumentScan,
  type OwnerScope,
} from './scrub-resources-walk';

export interface TrimResult {
  /** Pages now holding a dictionary of their own built from their drawing instructions. */
  pagesTrimmed: number;
  /** Entries left out, over every page and every reusable graphic, pattern or font trimmed. */
  entriesDropped: number;
  /** 1-based pages whose instructions could not be decoded: their resources are untouched. */
  unparsedPages: number[];
  /**
   * 1-based pages whose instructions could be decoded but not read with
   * certainty: they hold every entry a name in them mentions, and nothing else.
   */
  isolatedPages: number[];
}

function trimOwners(context: PDFContext, owners: readonly OwnerScope[]): number {
  let dropped = 0;
  for (const owner of owners) {
    if (!owner.readable || unusedEntries(context, owner.scope) === 0) continue;
    const trimmed = trimmedResources(context, owner.scope);
    owner.holder.set(PDFName.Resources, trimmed.dict);
    dropped += trimmed.dropped;
  }
  return dropped;
}

function isolate(document: PDFDocument, page: number, result: TrimResult): void {
  const outcome = isolatePageResources(document.context, document.getPage(page - 1).node);
  if (outcome === 'undecodable') result.unparsedPages.push(page);
  if (outcome === 'isolated') result.isolatedPages.push(page);
}

/** Gives every page of `document` its own /Resources holding only what its content uses. */
export function trimPageResources(document: PDFDocument): TrimResult {
  return trimmedBy(document, () => scanDocument(document));
}

/** The same, giving way to other work while the pages are read. */
export async function trimPageResourcesInTurns(document: PDFDocument): Promise<TrimResult> {
  // Encrypted bytes are not read at all, here or in `trimmedBy`.
  const scan = document.isEncrypted
    ? { pages: [], owners: [] }
    : await scanDocumentInTurns(document);
  return trimmedBy(document, () => scan);
}

function trimmedBy(document: PDFDocument, scanned: () => DocumentScan): TrimResult {
  const all = document.getPages().map((_page, index) => index + 1);
  const result: TrimResult = {
    pagesTrimmed: 0,
    entriesDropped: 0,
    unparsedPages: [],
    isolatedPages: [],
  };
  // Encrypted bytes read as instructions would name nothing and lose everything.
  if (document.isEncrypted) return { ...result, unparsedPages: all };
  const { context } = document;
  const scan = scanned();
  for (const page of scan.pages) {
    if (!page.readable) isolate(document, page.page, result);
    if (!page.readable || page.scope === undefined) continue;
    const trimmed = trimmedResources(context, page.scope);
    document.getPage(page.page - 1).node.set(PDFName.Resources, trimmed.dict);
    result.pagesTrimmed += 1;
    result.entriesDropped += trimmed.dropped;
  }
  result.entriesDropped += trimOwners(context, scan.owners);
  settleInheritedResources(document);
  return result;
}

/**
 * Pages with a resource entry their content never uses (the guard), counting
 * the reusable graphics, patterns and fonts they draw. 1-based. A page whose
 * instructions cannot be read is not listed: trimPageResources reports those.
 */
export function pagesWithUnusedResources(document: PDFDocument): number[] {
  if (document.isEncrypted) return [];
  const { context } = document;
  const flagged: number[] = [];
  for (const { page, readable, scope } of scanDocument(document).pages) {
    if (!readable || scope === undefined) continue;
    const scopes = [scope, ...[...ownersReachedFrom(scope)].map((owner) => owner.scope)];
    if (scopes.some((each) => unusedEntries(context, each) > 0)) flagged.push(page);
  }
  return flagged;
}

/**
 * The write guard (pdf-io.ts sealResult): pages holding a resource entry that
 * nothing on them can use. A readable page is held to what its instructions
 * use; a page that cannot be read with certainty to what a name in them
 * mentions. A page whose instructions cannot be decoded cannot be judged and
 * is not listed: the operations that remove pages refuse such a page instead.
 */
export function pagesHoldingUnusedResources(document: PDFDocument): number[] {
  if (document.isEncrypted) return [];
  const readable = new Set(
    scanDocument(document)
      .pages.filter((page) => page.readable)
      .map((page) => page.page)
  );
  const unread = document
    .getPages()
    .map((page, index) => ({ node: page.node, number: index + 1 }))
    .filter(({ number }) => !readable.has(number))
    .filter(({ node }) => unnamedEntries(document.context, node) > 0)
    .map(({ number }) => number);
  return [...pagesWithUnusedResources(document), ...unread].sort((a, b) => a - b);
}
