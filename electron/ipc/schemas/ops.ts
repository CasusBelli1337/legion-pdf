/** Request schemas for `ops:*`: combine, split, page organisation, bookmarks, scrub, forms. */

import { z } from 'zod';
import type { BookmarkNode } from '@shared/types';
import type { ChannelsOf, RequestSchemas } from './contract';
import {
  DOC_ONLY,
  MAX_BOXES,
  MAX_FREE_TEXT,
  docId,
  flag,
  label,
  measure,
  page,
  pages,
  pathToken,
  rangeSpec,
  rect,
} from './primitives';

const MAX_MERGE_SOURCES = 2_000;
const MAX_SPLIT_RANGES = 10_000;
/** core/ops/insert.ts has its own, lower limit; this only stops an absurd count reaching it. */
const MAX_BLANK_COUNT = 100_000;
export const MAX_BOOKMARK_DEPTH = 64;
export const MAX_BOOKMARKS = 100_000;

const mergeSource = z.strictObject({
  docId: docId.optional(),
  filePath: pathToken.optional(),
});

const mergeOptions = z.strictObject({
  sources: z.array(mergeSource).max(MAX_MERGE_SOURCES),
  preserveBookmarks: flag,
  bookmarkEachFile: flag.optional(),
});

const insertBlank = z.strictObject({
  atPage: page,
  count: z.number().int().min(1).max(MAX_BLANK_COUNT),
  size: z.strictObject({ width: measure, height: measure }).optional(),
});

const insertFrom = z.strictObject({
  atPage: page,
  sourceFilePath: pathToken,
  sourcePages: pages.optional(),
});

/**
 * An outline nests as deep as its author liked, so the schema is built one
 * level at a time down to the limit: a node at the last level may have no
 * children, and a tree deeper than that fails instead of recursing.
 */
function bookmarkLevel(depth: number): z.ZodType<BookmarkNode> {
  const children =
    depth >= MAX_BOOKMARK_DEPTH
      ? z.array(z.never()).max(0)
      : z.array(z.lazy(() => bookmarkLevel(depth + 1))).max(MAX_BOOKMARKS);
  return z.strictObject({ title: label, page, noTarget: flag.optional(), children });
}

function countNodes(nodes: readonly BookmarkNode[]): number {
  let total = 0;
  const waiting = [...nodes];
  while (waiting.length > 0 && total <= MAX_BOOKMARKS) {
    const node = waiting.pop();
    if (node === undefined) break;
    total += 1;
    waiting.push(...node.children);
  }
  return total;
}

const bookmarkTree = z
  .array(bookmarkLevel(1))
  .max(MAX_BOOKMARKS)
  .refine((tree) => countNodes(tree) <= MAX_BOOKMARKS);

const hiddenCategory = z.enum([
  'comments',
  'attachments',
  'scripts',
  'hidden-layers',
  'print-layers',
  'screen-layers',
  'hidden-text',
  'outside-page',
  'ocr-text',
  'bookmarks',
  'alt-text',
  'link-addresses',
  'unused-destinations',
  'page-labels',
  'hidden-fields',
  'page-templates',
]);

const scrubOptions = z.strictObject({
  clearInfoDict: flag,
  clearXmp: flag,
  removeAttachments: flag,
  removeComments: flag.optional(),
  remove: z.array(hiddenCategory).max(64).optional(),
  removePassages: z
    .array(z.strictObject({ page, box: rect }))
    .max(MAX_BOXES)
    .optional(),
});

/** A field's fully-qualified name can be long in a deeply nested court form. */
const formValue = z.strictObject({
  name: z.string().max(4096),
  value: z.union([z.string().max(MAX_FREE_TEXT), z.boolean()]),
});

export const OPS_SCHEMAS = {
  'ops:merge': z.tuple([mergeOptions]),
  'ops:split': z.tuple([
    docId,
    z.strictObject({ ranges: z.array(rangeSpec).max(MAX_SPLIT_RANGES) }),
  ]),
  'ops:reorder': z.tuple([docId, z.strictObject({ order: pages })]),
  'ops:rotate': z.tuple([
    docId,
    z.strictObject({ pages, degrees: z.union([z.literal(90), z.literal(180), z.literal(270)]) }),
  ]),
  'ops:delete': z.tuple([docId, z.strictObject({ pages })]),
  'ops:extract': z.tuple([docId, z.strictObject({ pages, removeFromSource: flag })]),
  'ops:insertBlank': z.tuple([docId, insertBlank]),
  'ops:insertFrom': z.tuple([docId, insertFrom]),
  'ops:bookmarksGet': DOC_ONLY,
  'ops:unseenText': z.tuple([docId, pages.optional()]),
  'ops:bookmarksSet': z.tuple([docId, bookmarkTree]),
  'ops:scrubMetadata': z.tuple([docId, scrubOptions]),
  'ops:inspectHidden': DOC_ONLY,
  'ops:cancelHidden': DOC_ONLY,
  'ops:flatten': z.tuple([docId, z.strictObject({ pages: pages.optional() })]),
  'ops:fillForm': z.tuple([docId, z.strictObject({ values: z.array(formValue).max(MAX_BOXES) })]),
} satisfies RequestSchemas<ChannelsOf<'ops'>>;
