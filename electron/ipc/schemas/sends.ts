/**
 * Schemas for the renderer → main SENDS: a page picture, a page's layout, the
 * answer to "what is unsaved", and the close signal. These carry the largest
 * payloads in the app, so the ceilings here are sized for a dense page, not
 * for what a person types.
 */

import { z } from 'zod';
import type { SendSchemas } from './contract';
import {
  NO_ARGS,
  bytes,
  color,
  coordinate,
  count,
  docId,
  flag,
  freeText,
  label,
  measure,
  mintedId,
  page,
  rect,
} from './primitives';

const MAX_PICTURE_BYTES = 512 * 1024 * 1024;
const MAX_RUNS = 1_000_000;
const MAX_RULES = 1_000_000;
const MAX_IMAGES = 10_000;
const MAX_FONTS = 10_000;
const MAX_OPEN_DOCUMENTS = 10_000;

/** Why a page could not be drawn or read. Generous: refusing the answer would leave main waiting on it. */
const failure = z.string().max(100_000);

const rasterFrame = z.strictObject({
  ref: z.strictObject({ num: count, gen: count }).nullable(),
  view: z.array(coordinate).length(4),
  rotate: coordinate,
  userUnit: coordinate,
  viewport: z.strictObject({ width: coordinate, height: coordinate }),
});

const rasterResponse = z.strictObject({
  requestId: mintedId,
  png: bytes(MAX_PICTURE_BYTES).nullable(),
  widthPx: count,
  heightPx: count,
  frame: rasterFrame.optional(),
  revisionMismatch: flag.optional(),
  error: failure.optional(),
});

const font = z.strictObject({
  name: label,
  family: label,
  bold: flag,
  italic: flag,
  ascent: coordinate.optional(),
  descent: coordinate.optional(),
});

const block = z.strictObject({
  id: label,
  role: z.enum([
    'paragraph',
    'heading',
    'list-item',
    'cell',
    'caption',
    'toc-entry',
    'note',
    'quote',
  ]),
});

const run = z.strictObject({
  text: freeText,
  x: coordinate,
  y: coordinate,
  width: coordinate,
  sizePt: coordinate,
  fontKey: label,
  colorHex: color.optional(),
  role: z.enum(['body', 'line-number', 'page-number', 'header', 'footer', 'stamp', 'watermark']),
  eol: flag,
  hidden: flag.optional(),
  block: block.optional(),
  ownCell: flag.optional(),
});

const image = z.strictObject({
  rect,
  png: bytes(MAX_PICTURE_BYTES),
  widthPx: count,
  heightPx: count,
});

const fonts = z.record(label, font).refine((entries) => Object.keys(entries).length <= MAX_FONTS);

const layout = z.strictObject({
  page,
  size: z.strictObject({ width: measure, height: measure }),
  rotation: coordinate,
  fonts,
  runs: z.array(run).max(MAX_RUNS),
  images: z.array(image).max(MAX_IMAGES),
  rules: z.array(z.strictObject({ rect })).max(MAX_RULES),
  checkboxes: z
    .array(z.strictObject({ rect, checked: flag }))
    .max(MAX_RULES)
    .optional(),
  inkLeftOut: coordinate.optional(),
  printedPageNumber: coordinate.nullable(),
});

const layoutResponse = z.strictObject({
  requestId: mintedId,
  layout: layout.nullable(),
  revisionMismatch: flag.optional(),
  error: failure.optional(),
});

const rendererWork = z.strictObject({ docId, edits: flag, pendingMarks: count });

const exitResponse = z.discriminatedUnion('kind', [
  z.strictObject({
    requestId: mintedId,
    kind: z.literal('inventory'),
    documents: z.array(rendererWork).max(MAX_OPEN_DOCUMENTS),
  }),
  z.strictObject({ requestId: mintedId, kind: z.literal('save'), saved: flag }),
  z.strictObject({ requestId: mintedId, kind: z.literal('failed'), message: failure }),
]);

export const SEND_SCHEMAS = {
  'raster:response': z.tuple([rasterResponse]),
  'layout:response': z.tuple([layoutResponse]),
  'app:exitResponse': z.tuple([exitResponse]),
  'app:closeWindow': NO_ARGS,
} satisfies SendSchemas;
