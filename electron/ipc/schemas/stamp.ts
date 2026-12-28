/** Request schemas for `stamp:*`: Bates, exhibits, watermarks, numbers, signatures, text, highlights. */

import { z } from 'zod';
import type { ChannelsOf, RequestSchemas } from './contract';
import {
  MAX_FREE_TEXT,
  NO_ARGS,
  bytes,
  color,
  coordinate,
  docId,
  flag,
  label,
  measure,
  mintedId,
  page,
  pages,
  point,
  rect,
  rects,
} from './primitives';

const MAX_SIGNATURE_BYTES = 50 * 1024 * 1024;

const corner = z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
const exhibitPosition = z.enum([...corner.options, 'bottom-center']);
const slipSheetPosition = z.enum([...exhibitPosition.options, 'center']);

/** The first number of a run. core refuses negatives itself; this stops what is not a whole number at all. */
const startNumber = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const bates = z.strictObject({
  prefix: label,
  startNumber,
  padWidth: z.number().int().min(0).max(1_000),
  suffix: label.optional(),
  pages,
  position: corner,
  fontSize: measure,
  margin: measure,
  whiteBackingBox: flag,
});

const exhibit = z.strictObject({
  label,
  pages,
  position: exhibitPosition,
  fontSize: measure,
  margin: measure,
  bordered: flag,
  bookmarkTitle: label.optional(),
});

const slipSheet = z.strictObject({
  label,
  atPage: page,
  fontSize: measure.optional(),
  bordered: flag.optional(),
  position: slipSheetPosition.optional(),
  bookmarkTitle: label.optional(),
});

const watermark = z.strictObject({
  text: z.string().max(MAX_FREE_TEXT),
  pages,
  orientation: z.enum(['diagonal', 'horizontal']),
  opacity: z.number().min(0).max(1),
  fontSize: measure,
  color,
});

const pageNumbers = z.strictObject({
  template: label,
  pages,
  placement: z.enum(['header', 'footer']),
  alignment: z.enum(['left', 'center', 'right']),
  fontSize: measure,
  margin: measure,
  startNumber,
});

const signaturePlacement = z.strictObject({
  signatureId: mintedId,
  page,
  at: point,
  widthPt: measure,
  heightPt: measure,
  withDate: flag,
  dateFormat: z.string().max(64).optional(),
});

export const fontChoice = z.strictObject({
  family: z.enum(['helvetica', 'times', 'courier']),
  bold: flag.optional(),
  italic: flag.optional(),
});

const textBox = z.strictObject({
  page,
  at: point,
  text: z.string().max(MAX_FREE_TEXT),
  fontSize: measure,
  color,
  maxWidthPt: coordinate.optional(),
  font: fontChoice.optional(),
  underline: flag.optional(),
});

const whiteout = z.strictObject({
  page,
  rect,
  color: color.optional(),
  removeCoveredText: flag.optional(),
});

const highlight = z.strictObject({ page, rects, color: color.optional() });

export const STAMP_SCHEMAS = {
  'stamp:bates': z.tuple([docId, bates]),
  'stamp:exhibit': z.tuple([docId, exhibit]),
  'stamp:slipSheet': z.tuple([docId, slipSheet]),
  'stamp:watermark': z.tuple([docId, watermark]),
  'stamp:pageNumbers': z.tuple([docId, pageNumbers]),
  'stamp:signatureList': NO_ARGS,
  'stamp:signatureAddBytes': z.tuple([bytes(MAX_SIGNATURE_BYTES), label]),
  'stamp:signatureRemove': z.tuple([mintedId]),
  'stamp:signaturePlace': z.tuple([docId, signaturePlacement]),
  'stamp:textBox': z.tuple([docId, textBox]),
  'stamp:whiteout': z.tuple([docId, whiteout]),
  'stamp:highlight': z.tuple([docId, highlight]),
} satisfies RequestSchemas<ChannelsOf<'stamp'>>;
