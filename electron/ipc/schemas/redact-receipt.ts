/**
 * The redaction receipt as the renderer hands it BACK for the report. Main
 * wrote it, but it has been through the renderer since, so it is checked like
 * anything else: the report is a document the attorney may serve.
 */

import { z } from 'zod';
import type { RedactVerifyResult } from '@shared/types';
import { MAX_BOXES, count, docId, flag, freeText, pages } from './primitives';

/** Receipt lists are bounded by the document, never by what was typed. */
const MAX_RECEIPT_ROWS = MAX_BOXES;

const carrierKind = z.enum([
  'comment',
  'link',
  'form-field',
  'bookmark',
  'document-info',
  'xmp-metadata',
  'attachment',
  'named-destination',
  'page-label',
  'tags',
  'layer',
  'javascript',
  'other',
]);

const term = z.strictObject({ text: freeText, before: count, remaining: count, marked: count });

const carrierHit = z.strictObject({
  kind: carrierKind,
  term: freeText,
  page: count.optional(),
  where: freeText,
  items: z.array(freeText).max(MAX_RECEIPT_ROWS).optional(),
  unsearchable: flag.optional(),
});

const removedAnnotation = z.strictObject({
  kind: carrierKind,
  page: count,
  reason: z.enum(['quotes-term', 'on-redacted-page', 'could-not-search']),
});

const sentences = z.array(freeText).max(MAX_RECEIPT_ROWS);

const carryOver = z.strictObject({
  annotationsRemoved: z.array(removedAnnotation).max(MAX_RECEIPT_ROWS),
  infoKept: sentences,
  infoDropped: sentences,
  notCarried: sentences,
});

export const redactReceipt: z.ZodType<RedactVerifyResult> = z.strictObject({
  verified: flag,
  pagesRebuilt: pages,
  instancesDestroyed: count,
  survivingStrings: sentences,
  terms: z.array(term).max(MAX_RECEIPT_ROWS),
  docId: docId.optional(),
  pagesStillCarryingText: pages.optional(),
  carriers: z.array(carrierHit).max(MAX_RECEIPT_ROWS).optional(),
  carryOver: carryOver.optional(),
});
