// #seam:path-grants
/**
 * How a file or folder is named across the renderer → main boundary: never by
 * its path. The main process hands out an opaque token for each path it
 * obtained ITSELF (a native dialog, the command line, the recent list, a file
 * it wrote) and only a token is accepted back. A renderer taken over by a
 * hostile PDF can therefore name no file the attorney did not choose.
 *
 * This file is the wire half shared by the preload (which swaps a path for its
 * token on the way out) and main (which swaps it back and checks the use).
 * The ledger itself is `electron/services/path-grants.ts`.
 */

/** What a granted path may be used for. A token is good for exactly one use. */
export type PathUse =
  /** Read as an input: open, combine, insert, bulk OCR. */
  | 'source'
  /** Written to: a file picked in a save dialog, or a folder picked for output. */
  | 'output'
  /** Handed to the operating system to open or reveal. */
  | 'open';

/** One grant as main announces it to the preload. */
export interface WireGrant {
  use: PathUse;
  path: string;
  token: string;
}

/** Every invoke reply travels in this envelope so new grants arrive WITH the paths they cover. */
export interface InvokeReply<T> {
  value: T;
  grants: WireGrant[];
}

/** A push that announces paths (files the OS handed the app) carries its grants the same way. */
export interface PushWithGrants<T> {
  pushed: T;
  grants: WireGrant[];
}

/** The push channels whose payload is a `PushWithGrants`. */
export const PUSHES_WITH_GRANTS: readonly string[] = ['app:openFiles'];

/**
 * A dropped file: its path, and the SHA-256 (lower-case hex) of its content.
 * Knowing the hash proves the renderer already holds the file, so accepting
 * the path gives it nothing it could not already read.
 */
export interface DropClaim {
  path: string;
  sha256: string;
}

const TOKEN_PREFIX = 'pt_';
/** 24 random bytes, base64url: 32 characters. */
export const PATH_TOKEN_PATTERN = /^pt_[A-Za-z0-9_-]{32}$/;

export function isPathToken(value: unknown): value is string {
  return typeof value === 'string' && PATH_TOKEN_PATTERN.test(value);
}

export function pathTokenFrom(random: string): string {
  return `${TOKEN_PREFIX}${random}`;
}

/** What the attorney reads when a path was never granted, or its grant was used up. */
export const NOT_GRANTED_MESSAGE =
  'That file or folder was not chosen in this session, so it was left alone. ' +
  'Choose it again with Open, Save As or the folder button.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapAt(value: unknown, steps: readonly string[], swap: (text: string) => string): unknown {
  const [head, ...rest] = steps;
  if (head === undefined) return typeof value === 'string' ? swap(value) : value;
  if (head === '[]') {
    return Array.isArray(value) ? value.map((item: unknown) => mapAt(item, rest, swap)) : value;
  }
  if (!isRecord(value) || !(head in value) || value[head] === undefined) return value;
  return { ...value, [head]: mapAt(value[head], rest, swap) };
}

/**
 * Applies `swap` to every string a policy location names, returning new
 * arguments. A location is the argument index, then property names, with `[]`
 * for "each element": `0`, `0[]`, `1.outputDir`, `0.sources[].filePath`.
 * Anything missing or not a string is left for the schema check to judge.
 */
export function mapPathArgs(
  args: readonly unknown[],
  at: string,
  swap: (text: string) => string
): unknown[] {
  const [index, ...steps] = at.replaceAll('[]', '.[]').split('.');
  const position = Number(index);
  return args.map((arg, current) => (current === position ? mapAt(arg, steps, swap) : arg));
}
