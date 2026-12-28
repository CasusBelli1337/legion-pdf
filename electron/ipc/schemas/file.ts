/** Request schemas for `file:*` and `convert:*`. */

import { z } from 'zod';
import type { ChannelsOf, RequestSchemas } from './contract';
import { DOC_ONLY, NO_ARGS, docId, label, pathToken } from './primitives';

/** A dropped file's path is checked against the disk by its hash, so it is text here, not a token. */
const dropClaim = z.strictObject({
  path: z.string().min(1).max(4096),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/**
 * A file beside a web page, by name alone: no folder, no drive, no `..`. Main
 * compares it with the real name of a file directly in the page's folder
 * (`services/convert/page-folder.ts`), so a name is all it can ever be.
 */
const localFileName = z
  .string()
  .min(1)
  .max(255)
  .refine((name) => !/[\\/:\0]/.test(name) && name !== '.' && name !== '..');

const openOptions = z.strictObject({
  includeLocalFiles: z.array(localFileName).max(2000).optional(),
});

export const FILE_SCHEMAS = {
  'file:openDialog': NO_ARGS,
  'file:open': z.tuple([pathToken, openOptions.optional()]),
  'file:read': DOC_ONLY,
  'file:readPart': z.tuple([
    docId,
    z.number().int().positive(),
    z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  ]),
  'file:save': DOC_ONLY,
  'file:saveAs': z.tuple([docId, label.optional()]),
  'file:claimDrops': z.tuple([z.array(dropClaim).max(200)]),
  'file:chooseFolder': NO_ARGS,
  'file:recent': NO_ARGS,
  'file:recentClear': NO_ARGS,
  'file:recentForget': z.tuple([pathToken]),
  'file:close': DOC_ONLY,
  'file:undo': DOC_ONLY,
  'file:redo': DOC_ONLY,
  'file:undoState': DOC_ONLY,
  'file:signatures': DOC_ONLY,
  'file:underway': DOC_ONLY,
  'file:settled': DOC_ONLY,
  'convert:support': NO_ARGS,
} satisfies RequestSchemas<ChannelsOf<'file'> | ChannelsOf<'convert'>>;
