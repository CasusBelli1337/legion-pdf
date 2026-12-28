// #seam:path-grants
/**
 * Files dropped on the window. A drop is the one place a path reaches main
 * FROM the renderer – Electron tells the main process nothing about a drop –
 * so the path is not taken on trust. The renderer must also send the SHA-256 of
 * the file's content, which only a page that was really handed the file can
 * compute. Main hashes the file itself and grants the path only on a match,
 * and only for that content (`PathGrants.grantDropped`): the file is hashed
 * again, on the bytes actually read, when it is opened.
 *
 * What that leaves a hostile page able to do: confirm that a PDF it names has
 * content it already knows. It learns nothing it did not have, and a wrong
 * guess, a missing file and a refused type all look the same (left out).
 *
 * A network path is never touched on the page's word alone – reaching it would
 * make Windows log in to whatever server the page named. The attorney is asked
 * once per share; "no" refuses the drop without a single packet sent.
 */

import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { posix, win32 } from 'node:path';
import { isPdfPath } from '@shared/convert-inputs';
import type { DropClaim } from '@shared/path-grants';
import { RateLimit } from './rate-limit';
import { isDevicePath, isNetworkPath, isPlainWindowsPath, networkShareOf } from './safe-file-names';

/**
 * Wrong or refused claims allowed in a minute. Claims that prove true are not
 * counted, so a real drop of any size arrives whole; this bounds only how fast
 * a page can ask "does this file hold what I think it holds?".
 */
export const CLAIMS_PER_MINUTE = 120;

/** New "open from this server?" questions in a minute: a page must not be able to nag. */
export const SHARE_QUESTIONS_PER_MINUTE = 3;

/** The largest file the app can read in one piece (Node's own ceiling); more is never hashed. */
export const MAX_DROP_BYTES = 2 ** 31 - 1;

const MINUTE_MS = 60_000;

export interface DropClaimDeps {
  /** The SHA-256 of an ordinary file small enough to open; null for anything else. */
  contentHash(path: string): Promise<string | null>;
  /** Native question, asked by main: "open files from \\server\share?". */
  confirmShare(share: string): Promise<boolean>;
  /** Records the path as granted for the content with this hash. */
  grant(path: string, sha256: string): void;
  now(): number;
  /** Whose path grammar the claims are written in; the machine's own unless a test says. */
  platform?: NodeJS.Platform;
}

/**
 * The kind, the size and the content all come from ONE open handle, so a
 * folder, a pipe or a device swapped in after the first look is still seen for
 * what it is; opened without blocking, so a pipe with no writer answers at
 * once instead of hanging the app.
 */
export async function hashThroughOneHandle(path: string, maxBytes: number): Promise<string | null> {
  const nonBlocking = (constants.O_NONBLOCK as number | undefined) ?? 0;
  const handle = await open(path, constants.O_RDONLY | nonBlocking);
  try {
    const facts = await handle.stat();
    if (!facts.isFile() || facts.size > maxBytes) return null;
    const hash = createHash('sha256');
    let seen = 0;
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      seen += (chunk as Buffer).byteLength;
      // The file grew while it was being read.
      if (seen > maxBytes) return null;
      hash.update(chunk as Buffer);
    }
    return hash.digest('hex');
  } finally {
    await handle.close();
  }
}

/** Hashes `path` when it is an ordinary file of at most `maxBytes`; null when it is anything else. */
export async function hashOrdinaryFile(
  path: string,
  maxBytes: number = MAX_DROP_BYTES
): Promise<string | null> {
  // By name first: a device is never even opened (opening some has effects of its own).
  if (!(await stat(path)).isFile()) return null;
  return hashThroughOneHandle(path, maxBytes);
}

export const NODE_CLAIM_DEPS: Pick<DropClaimDeps, 'contentHash' | 'now'> = {
  contentHash: (path) => hashOrdinaryFile(path),
  now: () => Date.now(),
};

/**
 * True for a path that can only be a PDF in a folder: a full path, the type
 * the window takes as a drop, and on Windows no stream (`a.txt:x.pdf`), no
 * device name (`NUL.pdf`), no device path and no wildcard.
 */
export function isDroppablePath(path: string, platform: NodeJS.Platform): boolean {
  const flavor = platform === 'win32' ? win32 : posix;
  if (!flavor.isAbsolute(path) || isDevicePath(path) || !isPdfPath(path)) return false;
  return platform !== 'win32' || isPlainWindowsPath(path);
}

export class DropClaims {
  private readonly limit: RateLimit;
  private readonly questions: RateLimit;
  private readonly platform: NodeJS.Platform;
  /** Shares the attorney has answered about this session: true = allowed. */
  private readonly shares = new Map<string, boolean>();

  constructor(private readonly deps: DropClaimDeps) {
    this.limit = new RateLimit(CLAIMS_PER_MINUTE, MINUTE_MS, deps.now);
    this.questions = new RateLimit(SHARE_QUESTIONS_PER_MINUTE, MINUTE_MS, deps.now);
    this.platform = deps.platform ?? process.platform;
  }

  /** The claimed paths that were proven and granted, in the order given. */
  async accept(claims: readonly DropClaim[]): Promise<string[]> {
    const accepted: string[] = [];
    for (const claim of claims) {
      if (await this.proven(claim)) {
        this.deps.grant(claim.path, claim.sha256);
        accepted.push(claim.path);
      }
    }
    return accepted;
  }

  private async shareAllowed(path: string): Promise<boolean> {
    if (!isNetworkPath(path)) return true;
    const share = networkShareOf(path);
    const known = this.shares.get(share);
    if (known !== undefined) return known;
    // Not remembered as a "no": the attorney was never asked about this one.
    if (!this.questions.take()) return false;
    const answer = await this.deps.confirmShare(share);
    this.shares.set(share, answer);
    return answer;
  }

  private async proven({ path, sha256 }: DropClaim): Promise<boolean> {
    // Counted before anything is looked at, and given back only for a claim that proves true.
    if (!this.limit.take()) return false;
    // Shape first: nothing below may run for a path that is not plainly a document file.
    if (!isDroppablePath(path, this.platform)) return false;
    if (!(await this.shareAllowed(path))) return false;
    const found = await this.deps.contentHash(path).catch(() => null);
    if (found !== sha256) return false;
    this.limit.refund();
    return true;
  }
}
