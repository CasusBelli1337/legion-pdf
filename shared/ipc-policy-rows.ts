// #seam:ipc-contract
/** How a row of `./ipc-policy-table.ts` is written: the common shapes, and what each one says. */

import type { ChannelPolicy, PathArg } from './ipc-policy';

const NOTHING = 'nothing';
const NO_NETWORK = 'none';
const NO_PATH = 'no path';
const OK = 'ok';

type Row = Partial<ChannelPolicy>;

export function row(overrides: Row): ChannelPolicy {
  return {
    reads: NOTHING,
    writes: NOTHING,
    network: NO_NETWORK,
    paths: [],
    pathsFrom: NO_PATH,
    checks: 'nothing further needed',
    verdict: OK,
    ...overrides,
  };
}

/** Reads the open document's bytes; changes nothing. */
export const readsDoc = (extra: Row = {}): ChannelPolicy =>
  row({ reads: 'the open document, by id', pathsFrom: 'no path – document id', ...extra });

/** Changes the open document in memory. Disk is touched only by Save. */
export const changesDoc = (extra: Row = {}): ChannelPolicy =>
  readsDoc({ writes: 'the open document in memory (Undo keeps the old bytes)', ...extra });

/** Asks the attorney where to save, in a dialog main shows, then writes one file there. */
export const savesWhereAsked = (what: string, extension: string): ChannelPolicy =>
  readsDoc({
    writes: `${what}, at the place picked in a save dialog`,
    pathsFrom: 'main – save dialog',
    checks:
      `the dialog opens on a bare, cleaned name; extension forced to .${extension}; ` +
      'file-name rules; no overwrite unless picked',
  });

export const source = (at: string): PathArg => ({ at, use: 'source' });

export const SECRET = 'held by safeStorage; never returned, logged or put in an error';
