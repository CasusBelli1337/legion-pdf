/**
 * The types that tie a schema to the contract. A group file declares its
 * schemas with `satisfies RequestSchemas<…>`, so a schema whose parsed shape
 * drifts from `shared/ipc-contract.ts` stops compiling in the file that owns
 * it, and `./index.ts` stops compiling when a whole channel has none.
 */

import type { z } from 'zod';
import type {
  InvokeChannel,
  InvokeRequest,
  IpcRendererToMainContract,
  SendChannel,
} from '@shared/ipc';

export type RequestSchemas<K extends InvokeChannel> = {
  readonly [C in K]: z.ZodType<InvokeRequest<C>>;
};

/** The invoke channels of one group, e.g. `ChannelsOf<'file'>`. */
export type ChannelsOf<Group extends string> = Extract<InvokeChannel, `${Group}:${string}`>;

/** `ipcRenderer.send(channel, payload)`, or no payload at all for a bare signal. */
export type SendArgs<C extends SendChannel> = undefined extends IpcRendererToMainContract[C]
  ? []
  : [IpcRendererToMainContract[C]];

export type SendSchemas = { readonly [C in SendChannel]: z.ZodType<SendArgs<C>> };
