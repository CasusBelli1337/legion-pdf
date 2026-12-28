/**
 * The hidden carriers "Remove hidden information" clears, one function each.
 * Every function unhooks; nothing here deletes an object by number. The objects
 * that become unreachable are dropped by the save (scrub-reachable.ts), which is
 * the one place that can be sure nothing else still points at them.
 */

import { randomBytes } from 'node:crypto';
import { PDFDict, PDFHexString, PDFName, PDFStream } from 'pdf-lib';
import type { PDFDocument, PDFObject, PDFArray } from 'pdf-lib';
import { stripJpegMetadata } from './scrub-jpeg';

/** Every dictionary held directly by an indirect object: catalogs, pages, stream dictionaries. */
function topLevelDicts(document: PDFDocument): PDFDict[] {
  return document.context
    .enumerateIndirectObjects()
    .map(([, object]) => (object instanceof PDFStream ? object.dict : object))
    .filter((object): object is PDFDict => object instanceof PDFDict);
}

function dropKeyEverywhere(document: PDFDocument, key: string): number {
  const name = PDFName.of(key);
  let dropped = 0;
  for (const dict of topLevelDicts(document)) {
    if (!dict.has(name)) continue;
    dict.delete(name);
    dropped += 1;
  }
  return dropped;
}

/** Document information: title, author, dates, producer, and any custom field. */
export function clearInfoDictionary(document: PDFDocument): string[] {
  const info = document.context.lookupMaybe(document.context.trailerInfo.Info, PDFDict);
  document.context.trailerInfo.Info = undefined;
  return info?.keys().map((key) => key.decodeText()) ?? [];
}

/**
 * XMP packets wherever they hang (document, pages, images, fonts), application
 * private data (PieceInfo, LastModified), thumbnails, web-capture records, and
 * the metadata inside embedded JPEG pictures.
 */
export function clearMetadataEverywhere(document: PDFDocument): string[] {
  const cleared: string[] = [];
  const say = (count: number, what: string): void => {
    if (count > 0) cleared.push(`${what} (${count})`);
  };
  say(dropKeyEverywhere(document, 'Metadata'), 'XMP metadata');
  say(dropKeyEverywhere(document, 'PieceInfo'), 'Private application data');
  say(dropKeyEverywhere(document, 'LastModified'), 'Last-modified dates');
  say(dropKeyEverywhere(document, 'Thumb'), 'Page thumbnails');
  say(dropKeyEverywhere(document, 'SpiderInfo'), 'Web capture information');
  for (const page of document.getPages()) {
    // On a page, /ID and /PZ exist only for web capture.
    page.node.delete(PDFName.of('ID'));
    page.node.delete(PDFName.of('PZ'));
  }
  say(stripJpegMetadata(document), 'Picture metadata (camera, editing history)');
  return cleared;
}

/** Action types that run code, open other files, or send data somewhere. */
const ACTIVE_ACTIONS: ReadonlySet<string> = new Set([
  'JavaScript',
  'Launch',
  'SubmitForm',
  'ImportData',
]);

function isActiveAction(value: PDFObject | undefined, document: PDFDocument): boolean {
  const action = value === undefined ? undefined : document.context.lookup(value);
  if (!(action instanceof PDFDict)) return false;
  const kind = action.lookupMaybe(PDFName.of('S'), PDFName)?.decodeText() ?? '';
  return ACTIVE_ACTIONS.has(kind) || action.has(PDFName.of('JS'));
}

/** Scripts and triggers: document-level JavaScript, open actions, additional actions. */
export function clearActiveContent(document: PDFDocument): number {
  let removed = 0;
  const names = document.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (names?.has(PDFName.of('JavaScript')) === true) {
    names.delete(PDFName.of('JavaScript'));
    removed += 1;
  }
  const openAction = PDFName.of('OpenAction');
  if (isActiveAction(document.catalog.get(openAction), document)) {
    document.catalog.delete(openAction);
    removed += 1;
  }
  removed += dropKeyEverywhere(document, 'AA');
  for (const dict of topLevelDicts(document)) {
    if (!isActiveAction(dict.get(PDFName.of('A')), document)) continue;
    dict.delete(PDFName.of('A'));
    removed += 1;
  }
  return removed;
}

/** Default values can hold what a field said before it was filled in. */
export function clearFieldDefaults(document: PDFDocument): number {
  return dropKeyEverywhere(document, 'DV');
}

/** An XFA packet holds the form's answers again, as XML no page shows. True when one went. */
export function clearXfa(document: PDFDocument): boolean {
  const acroForm = document.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (acroForm?.has(PDFName.of('XFA')) !== true) return false;
  acroForm.delete(PDFName.of('XFA'));
  return true;
}

/** A fresh file identifier, so the cleaned copy cannot be matched to the original by it. */
export function renewFileId(document: PDFDocument): void {
  const id = PDFHexString.of(randomBytes(16).toString('hex'));
  document.context.trailerInfo.ID = document.context.obj([id, id]) as PDFArray;
}
