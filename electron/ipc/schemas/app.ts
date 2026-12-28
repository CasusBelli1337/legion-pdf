/** Request schemas for `app:*`, `update:*`, `feedback:*` and `leave:*`. */

import { z } from 'zod';
import { GATED_EXITS } from '@shared/document-exits';
import { FEEDBACK_TOPIC_IDS } from '@shared/options-feedback';
import type { ChannelsOf, RequestSchemas } from './contract';
import {
  DOC_ONLY,
  NO_ARGS,
  count,
  docId,
  emailAddress,
  flag,
  freeText,
  label,
  measure,
  pathToken,
  url,
} from './primitives';

const unsavedWork = z.strictObject({ edits: flag, pendingMarks: count });

const rating = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);
const topic = z.enum(FEEDBACK_TOPIC_IDS);

/** The feedback service trims and cuts the words itself; this only bounds what reaches it. */
const draft = z.strictObject({
  rating: rating.nullable(),
  topic: topic.nullable(),
  words: freeText,
  contactEmail: emailAddress.nullable(),
});

const context = z.strictObject({
  windowWidth: measure,
  windowHeight: measure,
  theme: z.enum(['light', 'dark']),
  tool: label.nullable(),
  panel: label.nullable(),
});

const feedbackRequest = z.tuple([draft, context]);

const gatedExit = z.enum(GATED_EXITS);

export const APP_SCHEMAS = {
  'app:print': DOC_ONLY,
  'app:openPath': z.tuple([pathToken]),
  'app:showInFolder': z.tuple([pathToken]),
  'app:openExternal': z.tuple([url]),
  'app:version': NO_ARGS,
  'app:confirmClose': z.tuple([label, unsavedWork.optional()]),
  'update:getState': NO_ARGS,
  'update:check': NO_ARGS,
  'update:download': NO_ARGS,
  'update:install': NO_ARGS,
  'feedback:preview': feedbackRequest,
  'feedback:send': feedbackRequest,
  'feedback:status': NO_ARGS,
  'leave:survey': z.tuple([docId, gatedExit]),
  'leave:allow': z.tuple([docId, gatedExit, flag]),
} satisfies RequestSchemas<
  ChannelsOf<'app'> | ChannelsOf<'update'> | ChannelsOf<'feedback'> | ChannelsOf<'leave'>
>;
