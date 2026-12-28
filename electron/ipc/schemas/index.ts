// #seam:ipc-contract
/**
 * Argument validation at the renderer → main boundary: one strict schema per
 * channel, checked before a handler sees anything. The renderer is treated as
 * hostile (a PDF that takes over pdf.js runs there), so a request with an
 * unknown field, an oversized string or array, a number that is not finite, or
 * a raw path where a token belongs is refused whole.
 *
 * `IPC_SCHEMAS` is typed against `shared/ipc-contract.ts`: a channel with no
 * schema, or a schema that parses to a different shape, does not compile.
 */

import type { z } from 'zod';
import type { InvokeChannel, SendChannel } from '@shared/ipc';
import { APP_SCHEMAS } from './app';
import type { RequestSchemas, SendSchemas } from './contract';
import { ESIGN_SCHEMAS } from './esign';
import { EXPORT_SCHEMAS } from './export';
import { FILE_SCHEMAS } from './file';
import { OPS_SCHEMAS } from './ops';
import { PIPELINE_SCHEMAS } from './pipeline';
import { SEND_SCHEMAS as SENDS } from './sends';
import { STAMP_SCHEMAS } from './stamp';

export const IPC_SCHEMAS: RequestSchemas<InvokeChannel> = {
  ...FILE_SCHEMAS,
  ...OPS_SCHEMAS,
  ...STAMP_SCHEMAS,
  ...PIPELINE_SCHEMAS,
  ...ESIGN_SCHEMAS,
  ...APP_SCHEMAS,
  ...EXPORT_SCHEMAS,
};

export const SEND_SCHEMAS: SendSchemas = SENDS;

function schemaFor(channel: string): z.ZodType<unknown[]> | undefined {
  if (Object.hasOwn(IPC_SCHEMAS, channel)) return IPC_SCHEMAS[channel as InvokeChannel];
  if (Object.hasOwn(SEND_SCHEMAS, channel)) return SEND_SCHEMAS[channel as SendChannel];
  return undefined;
}

/**
 * The checked arguments of one request, or a refusal. The message names the
 * channel and nothing else: what was sent may be document text, so it is
 * neither quoted nor logged.
 */
export function parseArgs(channel: string, args: unknown[]): unknown[] {
  const parsed = schemaFor(channel)?.safeParse(args);
  if (parsed?.success !== true) {
    throw new Error(`Legion PDF refused a request it did not understand (${channel}).`);
  }
  return parsed.data;
}
