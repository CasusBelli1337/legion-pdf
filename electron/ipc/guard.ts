// #seam:ipc-contract
/**
 * The one way a handler is registered. Every request passes four gates before
 * the handler sees it, in this order:
 *
 *   1. it came from the app's own window (not a conversion window, not a frame);
 *   2. its arguments fit the channel's schema (`./schemas`) – unknown fields,
 *      over-long strings and over-size lists are refused;
 *   3. every position the policy (`shared/ipc-policy.ts`) marks as a path holds
 *      a token main issued for that use, and is swapped for the real path;
 *   4. the channel HAS a policy row – registering one without is a start-up error.
 *
 * It then runs in its turn on the document it is about (`./turn-table.ts`), and
 * is known to be running while it does, if it is a big one (`heavy-work.ts`).
 *
 * So a new handler cannot forget the rule: it never receives a path the
 * renderer typed, only one the ledger already holds. The reply goes back in an
 * envelope with any grants made while it ran, so the preload learns the token
 * for each path in the same message that first shows the path.
 */

import { ipcMain } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import type {
  InvokeChannel,
  InvokeRequest,
  InvokeResponse,
  IpcRendererToMainContract,
  SendChannel,
} from '@shared/ipc';
import { policyOf } from '@shared/ipc-policy';
import type { ChannelPolicy } from '@shared/ipc-policy';
import { mapPathArgs } from '@shared/path-grants';
import type { InvokeReply, PushWithGrants } from '@shared/path-grants';
import { heavyWork } from '../services/heavy-work';
import { pathGrants } from '../services/path-grants';
import { toPlainToolError } from '../services/plain-file-error';
import { parseArgs } from './schemas';
import { inTurn } from './turn-table';

type AnyEvent = IpcMainInvokeEvent | IpcMainEvent;

/** Closed until main says which window is the app's: nothing is trusted by default. */
let isAppWindow: (event: AnyEvent) => boolean = () => false;

/** Called once at start-up with the test for "this message is from our own page". */
export function trustSender(check: (event: AnyEvent) => boolean): void {
  isAppWindow = check;
}

function policyFor(channel: string): ChannelPolicy {
  const policy = policyOf(channel);
  if (policy === undefined) {
    throw new Error(`IPC channel ${channel} has no row in shared/ipc-policy-table.ts.`);
  }
  return policy;
}

/** Tokens in, real paths out; also the tokens seen, so a one-time grant can be spent. */
function redeemPaths(
  policy: ChannelPolicy,
  args: unknown[]
): { args: unknown[]; tokens: string[] } {
  const tokens: string[] = [];
  let resolved = args;
  for (const { at, use } of policy.paths) {
    resolved = mapPathArgs(resolved, at, (token) => {
      tokens.push(token);
      return pathGrants.redeem(token, use);
    });
  }
  return { args: resolved, tokens };
}

/** The open document a request is about, for an error that should name it. */
let fileNameOf: (docId: string) => string | null = () => null;

/** Called once at start-up: how to turn a document id into the name the attorney knows. */
export function nameDocumentsWith(lookup: (docId: string) => string | null): void {
  fileNameOf = lookup;
}

/**
 * Runs the handler; a failure thrown from inside the PDF engine leaves as the
 * house sentence about a damaged file rather than the engine's own words. Done
 * here because the stack that identifies such a failure does not cross IPC.
 */
async function run<C extends InvokeChannel>(
  handler: Handler<C>,
  event: IpcMainInvokeEvent,
  args: InvokeRequest<C>
): Promise<InvokeResponse<C>> {
  try {
    return await handler(event, ...args);
  } catch (error) {
    const [first] = args as unknown[];
    const name = typeof first === 'string' ? fileNameOf(first) : null;
    throw toPlainToolError(error, name === null ? {} : { filePath: name });
  }
}

type Handler<C extends InvokeChannel> = (
  event: IpcMainInvokeEvent,
  ...args: InvokeRequest<C>
) => InvokeResponse<C> | Promise<InvokeResponse<C>>;

/** Registers an invoke handler behind the four gates. */
export function handle<C extends InvokeChannel>(channel: C, handler: Handler<C>): void {
  const policy = policyFor(channel);
  ipcMain.handle(
    channel,
    async (event, ...raw: unknown[]): Promise<InvokeReply<InvokeResponse<C>>> => {
      if (!isAppWindow(event)) throw new Error('Legion PDF refused a request from another page.');
      const { args, tokens } = redeemPaths(policy, parseArgs(channel, raw));
      const value = await inTurn(channel, args, () =>
        heavyWork.run(channel, () => run(handler, event, args as InvokeRequest<C>))
      );
      // Only a request that succeeded uses its save grant up: a failed export can be retried.
      for (const token of tokens) pathGrants.spend(token);
      return { value, grants: pathGrants.drainOutbox() };
    }
  );
}

/** Registers a fire-and-forget listener; a message that fails a gate is dropped. */
export function listen<C extends SendChannel>(
  channel: C,
  listener: (payload: IpcRendererToMainContract[C]) => void
): void {
  policyFor(channel);
  ipcMain.on(channel, (event, ...raw: unknown[]) => {
    if (!isAppWindow(event)) return;
    let args: unknown[];
    try {
      args = parseArgs(channel, raw);
    } catch {
      return;
    }
    listener(args[0] as IpcRendererToMainContract[C]);
  });
}

/** A push that announces paths: its grants ride along, as they do on a reply. */
export function withGrants<T>(pushed: T): PushWithGrants<T> {
  return { pushed, grants: pathGrants.drainOutbox() };
}
