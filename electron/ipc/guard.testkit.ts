/**
 * What a handler test needs now that every handler sits behind
 * `./guard.ts`: a way to get the TOKEN for a path (the wire never carries a
 * path), and a way to read the value out of the reply envelope. Tests still
 * drive the real guard – schema, token swap and all – so nothing here loosens
 * a gate; the only allowance a test makes is `trustSender(() => true)`.
 */

import type { InvokeReply, PathUse } from '@shared/path-grants';
import { pathGrants } from '../services/path-grants';

type Grant = (path: string) => void;

const GRANT: Record<'source' | 'folder' | 'saveFile' | 'written' | 'shipped', Grant> = {
  source: (path) => pathGrants.grantSource(path),
  folder: (path) => pathGrants.grantFolder(path),
  saveFile: (path) => pathGrants.grantSaveFile(path),
  written: (path) => pathGrants.noteWritten(path),
  shipped: (path) => pathGrants.grantShipped(path),
};

/**
 * Grants `path` the way main would and hands back the token the preload would
 * have learned for `use`, or null when that kind of grant makes no such token
 * (a runnable file that was written gets no `open` token, for one).
 */
export function tokenAfter(how: keyof typeof GRANT, path: string, use: PathUse): string | null {
  pathGrants.drainOutbox();
  GRANT[how](path);
  const made = pathGrants.drainOutbox().find((grant) => grant.use === use && grant.path === path);
  return made?.token ?? null;
}

/** As `tokenAfter`, for the cases where a token must exist. */
export function tokenFor(how: keyof typeof GRANT, path: string, use: PathUse): string {
  const token = tokenAfter(how, path, use);
  if (token === null) throw new Error(`No ${use} token was made for ${path}.`);
  return token;
}

/** The handler's own answer, out of the envelope every reply travels in. */
export async function valueOf<T>(reply: Promise<unknown>): Promise<T> {
  return ((await reply) as InvokeReply<T>).value;
}
