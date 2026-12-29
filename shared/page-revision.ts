import type { DocumentSession } from './types';

export class PageNotReadyError extends Error {
  constructor() {
    super('The window is still updating this document. Wait a moment and try again.');
  }
}

/** Only temporary drawings may lack a revision. Never treat an unknown tab as revision zero. */
export function openRevision(session: DocumentSession): number {
  if (session.revision === undefined) throw new PageNotReadyError();
  return session.revision;
}

export function bytesAtRevision(
  session: DocumentSession,
  revision: number | undefined
): Uint8Array {
  if (openRevision(session) !== revision) throw new PageNotReadyError();
  return session.bytes;
}
