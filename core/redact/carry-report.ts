/**
 * Everything besides the burned pixels that a redaction keeps, drops, or never
 * carries — decided here and counted for the receipt, so the attorney reads
 * what happened to their comments and file-level information instead of
 * discovering it later.
 */

import { PDFDict, PDFName } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import type { RemovedAnnotation } from '@shared/types';
import { pageAnnotations, removeAnnotations } from '@core/ops';
import { quotes } from './carriers';
import { unsearchablePinnedFiles } from './carrier-attachments';
import { annotationEntries, treeLeaves } from './carrier-walkers';

function catalogHas(document: PDFDocument, ...path: string[]): boolean {
  let at: PDFDict | undefined = document.catalog;
  for (const key of path.slice(0, -1)) at = at?.lookupMaybe(PDFName.of(key), PDFDict);
  return at?.has(PDFName.of(path[path.length - 1] ?? '')) === true;
}

function embeddedFileCount(document: PDFDocument): number {
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const tree = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  return treeLeaves(document, tree, 'Names').length / 2;
}

/**
 * File-level items a rebuilt document does not take with it. Layers go with
 * the pages that are kept (carry-layers.ts), so they are only "not carried"
 * when every page was redacted.
 */
function fileLevel(source: PDFDocument, everyPageBurned: boolean): string[] {
  const attachments = embeddedFileCount(source);
  const items: [boolean, string][] = [
    [catalogHas(source, 'Metadata'), 'XMP metadata'],
    [attachments > 0, `Attached files (${attachments})`],
    [catalogHas(source, 'StructTreeRoot'), 'Accessibility tags'],
    [catalogHas(source, 'Dests') || catalogHas(source, 'Names', 'Dests'), 'Named destinations'],
    [catalogHas(source, 'PageLabels'), 'Page labels'],
    [catalogHas(source, 'OCProperties') && everyPageBurned, 'Layers'],
    [
      catalogHas(source, 'Names', 'JavaScript') || catalogHas(source, 'OpenAction'),
      'Document scripts',
    ],
  ];
  return items.filter(([present]) => present).map(([, label]) => label);
}

/** Sticky notes on the pages that became pictures: removed with the page, one entry each. */
export function notesOnRedactedPages(
  source: PDFDocument,
  burnedPages: readonly number[]
): RemovedAnnotation[] {
  const burned = new Set(burnedPages);
  return pageAnnotations(source)
    .filter((entry) => burned.has(entry.page) && entry.subtype === 'Text')
    .map((entry) => ({ kind: 'comment', page: entry.page, reason: 'on-redacted-page' }));
}

/** What happened to the annotations on the pages that became pictures. */
function onBurnedPages(source: PDFDocument, burned: ReadonlySet<number>): string[] {
  const counts = { link: 0, field: 0, markup: 0 };
  for (const entry of pageAnnotations(source)) {
    if (!burned.has(entry.page) || entry.subtype === 'Text' || entry.subtype === 'Popup') continue;
    if (entry.subtype === 'Link') counts.link += 1;
    else if (entry.subtype === 'Widget') counts.field += 1;
    else counts.markup += 1;
  }
  const lines: string[] = [];
  if (counts.link > 0) lines.push(`Links on the redacted pages (${counts.link})`);
  if (counts.field > 0) {
    lines.push(
      `Form fields on the redacted pages (${counts.field}) – their values are part of the page ` +
        'picture and can no longer be filled in; the fields on the other pages still can'
    );
  }
  if (counts.markup > 0) {
    lines.push(
      `Highlights, stamps and other markup on the redacted pages (${counts.markup}) – drawn into the page picture; their comment text was not kept`
    );
  }
  return lines;
}

export function notCarried(source: PDFDocument, burnedPages: readonly number[]): string[] {
  const burned = new Set(burnedPages);
  const everyPageBurned = burned.size >= source.getPageCount();
  return [...fileLevel(source, everyPageBurned), ...onBurnedPages(source, burned)];
}

/**
 * Removes every comment, link and attached file on the KEPT pages whose text
 * quotes a redacted term — a note on page 9 quoting a name destroyed on page 2.
 * Form fields are left: their value is visible on the page, like page text.
 * Attached files that cannot be searched go too: the term may be inside.
 */
export function removeQuotingAnnotations(
  document: PDFDocument,
  needles: readonly string[],
  keptPages: ReadonlySet<number>
): RemovedAnnotation[] {
  const doomed = new Map<PDFDict, RemovedAnnotation>();
  for (const entry of annotationEntries(document, new Set())) {
    const annotation = entry.annotation;
    if (annotation === undefined || entry.kind === 'form-field') continue;
    if (!keptPages.has(annotation.page) || !needles.some((needle) => quotes(entry, needle)))
      continue;
    // A quoting pop-up takes its note with it: the pop-up is that note's window.
    const owner = annotation.dict.lookupMaybe(PDFName.of('Parent'), PDFDict) ?? annotation.dict;
    doomed.set(owner, { kind: entry.kind, page: annotation.page, reason: 'quotes-term' });
  }
  for (const entry of unsearchablePinnedFiles(document)) {
    if (!keptPages.has(entry.page) || doomed.has(entry.dict)) continue;
    doomed.set(entry.dict, { kind: 'attachment', page: entry.page, reason: 'could-not-search' });
  }
  removeAnnotations(document, (entry) => doomed.has(entry.dict));
  return [...doomed.values()];
}
