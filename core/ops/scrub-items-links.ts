/**
 * Link addresses: where a document's links lead OUTSIDE the document – a web
 * address, another file on someone's drive, a program to start. The address
 * itself is the hidden information (a client portal, an internal file path,
 * a draft's location), so these links are removed whole. Links that move
 * within the document stay.
 *
 * Also counted and cleared: the web address a Web Capture link remembers
 * after it was turned into an internal one (/PA), and the document's base web
 * address (catalog /URI), which only exists to complete relative addresses.
 */

import { PDFArray, PDFDict, PDFName } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';
import { pageAnnotations, removeAnnotations } from './scrub-comments';
import { nameAt } from './scrub-items-trees';

/** Actions whose whole point is somewhere outside this file. */
const OUTWARD_KINDS: ReadonlySet<string> = new Set(['URI', 'GoToR', 'Launch']);
const MAX_CHAIN = 64;
const LINK = 'Link';
const PREVIOUS_ADDRESS = PDFName.of('PA');

/** An action and every action chained after it through /Next. */
function actionChain(context: PDFContext, starts: readonly PDFObject[]): PDFDict[] {
  const actions: PDFDict[] = [];
  const pending = [...starts];
  const arrays = new Set<PDFArray>();
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const object = context.lookup(next);
    if (object instanceof PDFArray && !arrays.has(object)) {
      arrays.add(object);
      pending.push(...object.asArray());
    }
    if (!(object instanceof PDFDict) || actions.includes(object)) continue;
    if (actions.length >= MAX_CHAIN) break;
    actions.push(object);
    const chained = object.get(PDFName.of('Next'));
    if (chained !== undefined) pending.push(chained);
  }
  return actions;
}

/** A URI, another file, a program – or any action that names a file (/F). */
function leadsOutside(action: PDFDict): boolean {
  return OUTWARD_KINDS.has(nameAt(action, 'S') ?? '') || action.has(PDFName.of('F'));
}

export function linkActions(context: PDFContext, link: PDFDict): PDFDict[] {
  const triggers = link.lookupMaybe(PDFName.of('AA'), PDFDict)?.values() ?? [];
  const starts = [link.get(PDFName.of('A')), ...triggers].filter(
    (value): value is PDFObject => value !== undefined
  );
  return actionChain(context, starts);
}

function isOutwardLink(context: PDFContext, link: PDFDict): boolean {
  return linkActions(context, link).some(leadsOutside);
}

function links(document: PDFDocument): PDFDict[] {
  return pageAnnotations(document)
    .filter((entry) => entry.subtype === LINK)
    .map((entry) => entry.dict);
}

function baseAddress(document: PDFDocument): number {
  return document.catalog.has(PDFName.of('URI')) ? 1 : 0;
}

/** Outward links, remembered addresses on internal links, and the base address. */
export function linkAddressCount(document: PDFDocument): number {
  const context = document.context;
  let count = baseAddress(document);
  for (const link of links(document)) {
    if (isOutwardLink(context, link) || link.has(PREVIOUS_ADDRESS)) count += 1;
  }
  return count;
}

/**
 * Removes every outward link (with every reference to it, so a tagged file's
 * structure tree cannot keep it) and clears remembered and base addresses.
 * Internal links keep working. Returns how many addresses went.
 */
export function removeLinkAddresses(document: PDFDocument): number {
  const context = document.context;
  let removed = removeAnnotations(
    document,
    (entry) => entry.subtype === LINK && isOutwardLink(context, entry.dict)
  );
  for (const link of links(document)) {
    if (!link.has(PREVIOUS_ADDRESS)) continue;
    link.delete(PREVIOUS_ADDRESS);
    removed += 1;
  }
  removed += baseAddress(document);
  document.catalog.delete(PDFName.of('URI'));
  return removed;
}
