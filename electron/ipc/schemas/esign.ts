/** Request schemas for `esign:*`. Who may be emailed, and where, is decided in main, not here. */

import { z } from 'zod';
import type { ChannelsOf, RequestSchemas } from './contract';
import {
  MAX_BOXES,
  NO_ARGS,
  docId,
  emailAddress,
  flag,
  freeText,
  label,
  looseId,
  page,
  rect,
  secret,
  url,
} from './primitives';

const MAX_SIGNERS = 200;

const signer = z.strictObject({ id: looseId, name: label, email: emailAddress });

const field = z.strictObject({
  id: looseId,
  kind: z.enum(['signature', 'initials', 'name', 'date', 'text']),
  signerId: looseId,
  page,
  rect,
  label: label.optional(),
  required: flag,
});

const signers = z.array(signer).max(MAX_SIGNERS);
const fields = z.array(field).max(MAX_BOXES);

const requestOptions = z.strictObject({
  title: label,
  message: freeText,
  requesterName: label,
  requesterEmail: emailAddress,
  signers,
  fields,
  delivery: z.enum(['service', 'outreach', 'links']),
});

/** The signing service mints the envelope id, so its alphabet is not ours to narrow. */
const envelopeId = looseId;

export const ESIGN_SCHEMAS = {
  'esign:createRequest': z.tuple([docId, requestOptions]),
  'esign:emailRequests': z.tuple([envelopeId]),
  'esign:status': z.tuple([envelopeId]),
  'esign:exportFillable': z.tuple([docId, z.strictObject({ signers, fields })]),
  'esign:serviceStatus': NO_ARGS,
  'esign:setService': z.tuple([url, secret]),
  'esign:clearService': NO_ARGS,
  'esign:mailStatus': NO_ARGS,
  'esign:setMail': z.tuple([url, secret, emailAddress]),
  'esign:clearMail': NO_ARGS,
} satisfies RequestSchemas<ChannelsOf<'esign'>>;
