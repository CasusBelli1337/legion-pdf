/** Request schemas for `export:*`, `comments:*` and `edit:*`. */

import { z } from 'zod';
import type { ChannelsOf, RequestSchemas } from './contract';
import {
  DOC_ONLY,
  color,
  coordinate,
  count,
  docId,
  dpi,
  flag,
  freeText,
  label,
  mintedId,
  page,
  pathToken,
  point,
  rangeSpec,
  rect,
  rects,
} from './primitives';

const format = z.enum(['png', 'jpeg', 'tiff', 'txt', 'docx']);

const exportFields = {
  format,
  pages: rangeSpec.optional(),
  dpi: dpi.optional(),
  color: z.enum(['color', 'grayscale', 'bw']).optional(),
  quality: z.number().min(1).max(100).optional(),
  scanPictures: z.enum(['omit', 'appendix', 'behind']).optional(),
};

/** A run writes to the destination the attorney picked, named by its token. */
const runOptions = z.strictObject({ ...exportFields, outputPath: pathToken });
/** A plan writes nothing, so it may name no destination at all. */
const planOptions = z.strictObject({ ...exportFields, outputPath: z.literal('') });

const note = z.strictObject({ page, at: point, text: freeText, author: label });
const textComment = z.strictObject({
  page,
  quads: rects,
  quote: freeText,
  text: freeText,
  author: label,
});

const summaryOptions = z.strictObject({
  format: z.enum(['docx', 'pdf']),
  filter: label,
  expectedRows: count,
});

/** A paragraph has at most a few hundred lines; this is the ceiling, not the expectation. */
const MAX_LINES = 10_000;

const editLine = z.strictObject({ text: freeText, origin: point, width: coordinate });

const editFont = z.strictObject({
  documentFont: label,
  sizePt: coordinate,
  colorHex: color,
  bold: flag,
  italic: flag,
  designFamily: z.enum(['serif', 'sans-serif', 'monospace']),
  reusable: flag,
});

/** The paragraph main described on `edit:inspect`, handed back with the new text. */
const editBlock = z.strictObject({
  page,
  rect,
  lines: z.array(editLine).max(MAX_LINES),
  text: freeText,
  font: editFont,
  leadingPt: coordinate,
  alignment: z.enum(['left', 'center', 'right', 'justify']),
  measure: z.strictObject({ left: coordinate, right: coordinate }),
  angle: coordinate,
});

const replaceText = z.strictObject({
  page,
  block: editBlock,
  text: freeText,
  dryRun: flag.optional(),
});

/** A bookmark title, destination name or tooltip: never longer than a paragraph. */
const copyText = z.string().max(4000);

const setCopies = z.strictObject({
  changes: z
    .array(
      z.strictObject({
        kind: z.enum(['bookmark', 'destination', 'link', 'field']),
        id: z.string().min(1).max(4000),
        text: copyText,
        proposed: copyText,
      })
    )
    .min(1)
    .max(200),
  joinMark: z.number().int().positive().optional(),
});

export const EXPORT_SCHEMAS = {
  'export:chooseOutput': z.tuple([format, label]),
  'export:plan': z.tuple([docId, planOptions]),
  'export:run': z.tuple([docId, runOptions]),
  'export:cancel': DOC_ONLY,
  'comments:list': DOC_ONLY,
  'comments:add': z.tuple([docId, z.union([textComment, note])]),
  'comments:update': z.tuple([docId, z.strictObject({ id: mintedId, text: freeText })]),
  'comments:remove': z.tuple([docId, z.strictObject({ id: mintedId })]),
  'comments:exportSummary': z.tuple([docId, summaryOptions]),
  'edit:inspect': z.tuple([docId, z.strictObject({ page, at: point })]),
  'edit:blocks': z.tuple([docId, page]),
  'edit:replaceText': z.tuple([docId, replaceText]),
  'edit:setCopies': z.tuple([docId, setCopies]),
} satisfies RequestSchemas<ChannelsOf<'export'> | ChannelsOf<'comments'> | ChannelsOf<'edit'>>;
