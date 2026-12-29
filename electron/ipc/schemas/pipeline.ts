/** Request schemas for `ocr:*`, `redact:*` and `ai:*`. */

import { z } from 'zod';
import { AI_PROVIDERS, CENTURION_MODELS } from '@shared/centurion-models';
import type { ChannelsOf, RequestSchemas } from './contract';
import {
  DOC_ONLY,
  MAX_BOXES,
  MAX_FREE_TEXT,
  NO_ARGS,
  count,
  docId,
  dpi,
  flag,
  freeText,
  label,
  looseId,
  mintedId,
  page,
  pages,
  pathToken,
  rect,
  rects,
  secret,
} from './primitives';
import { redactReceipt } from './redact-receipt';

const MAX_BULK_FILES = 5_000;
const MAX_MESSAGES = 2_000;
/** An answer can run to a full max_tokens reply, far longer than anything typed. */
const MAX_MESSAGE_TEXT = 2_000_000;
const MAX_DOCUMENT_TEXT = 20_000_000;

/** Tesseract language codes joined with "+". Whether the data is installed is checked in main. */
const ocrLanguage = z
  .string()
  .max(64)
  .regex(/^[a-z_]+(\+[a-z_]+)*$/);

const ocrOptions = z.strictObject({
  pages,
  language: ocrLanguage,
  dpi,
  workers: z.number().int().min(1).max(1_024).optional(),
});

const bulkOptions = z.strictObject({
  outputDir: pathToken.optional(),
  overwrite: flag,
});

const textMatch = z.strictObject({
  page,
  text: freeText,
  index: count,
  quads: rects,
  hidden: flag.optional(),
});

const redactionBox = z.strictObject({
  id: looseId,
  page,
  rect,
  sourceMatch: textMatch.optional(),
  made: z.strictObject({ revision: count, page }),
});

const terms = z.array(freeText).max(MAX_BOXES);

const redactApply = z.strictObject({
  boxes: z.array(redactionBox).max(MAX_BOXES),
  dpi,
  reOcr: flag,
  verifyStrings: terms,
  keepQuotingComments: flag.optional(),
  revision: count,
});

const reportRequest = z.strictObject({
  docId,
  sourceFileName: label,
  receipt: redactReceipt,
  includeTerms: flag,
});

const aiMessage = z.strictObject({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(MAX_MESSAGE_TEXT),
});

const aiAsk = z.strictObject({
  docId,
  messages: z.array(aiMessage).max(MAX_MESSAGES),
  contextPages: pages.optional(),
  maxTokens: z.number().int().min(1).max(1_000_000),
  documentText: z.string().max(MAX_DOCUMENT_TEXT),
  contextLabel: label,
  toolsEnabled: flag.optional(),
});

const toolDecision = z.union([
  z.enum(['approved', 'rejected']),
  z.strictObject({
    verdict: z.enum(['approved', 'rejected']),
    detail: z.string().max(MAX_FREE_TEXT),
  }),
]);

const aiProvider = z.enum(AI_PROVIDERS);
/** Only a model this build lists: the id goes to the provider as-is. */
const aiModelId = z.enum(CENTURION_MODELS.map((model) => model.id));

export const PIPELINE_SCHEMAS = {
  'ocr:detect': DOC_ONLY,
  'ocr:run': z.tuple([docId, ocrOptions]),
  'ocr:cancel': DOC_ONLY,
  'ocr:bulk': z.tuple([z.array(pathToken).max(MAX_BULK_FILES), bulkOptions]),
  'ocr:bulkPages': z.tuple([z.array(pathToken).max(MAX_BULK_FILES)]),
  'ocr:bulkCancel': NO_ARGS,
  'redact:apply': z.tuple([docId, redactApply]),
  'redact:verify': z.tuple([docId, terms]),
  'redact:saveReport': z.tuple([reportRequest]),
  'ai:settings': NO_ARGS,
  'ai:setKey': z.tuple([aiProvider, secret]),
  'ai:clearKey': z.tuple([aiProvider]),
  'ai:setModel': z.tuple([aiModelId]),
  'ai:cancel': NO_ARGS,
  'ai:ask': z.tuple([aiAsk]),
  'ai:toolDecision': z.tuple([mintedId, looseId, toolDecision]),
} satisfies RequestSchemas<ChannelsOf<'ocr'> | ChannelsOf<'redact'> | ChannelsOf<'ai'>>;
