// #seam:path-grants
/**
 * The main process's ledger of every file and folder it may touch for the
 * renderer. A path gets in only when MAIN obtained it: from a native dialog it
 * showed, the command line or a file association, its own recent list, a file
 * it wrote, or a drop whose content the renderer proved it holds. Each entry
 * has a token; the renderer can name a path only by handing a token back
 * (`electron/ipc/guard.ts`), and the two doors to the disk – `pdf-intake` for
 * reads, `atomic-write` for writes – ask this ledger before they act, so a
 * handler that forgets the rule still cannot reach a path nobody chose.
 *
 * Network paths (`\\server\share`) are ordinary entries: an attorney who picks
 * a file on a share gets a grant like any other. What cannot happen is a
 * renderer or a document NAMING one, because neither can mint a token.
 */

import { createHash, randomBytes } from 'node:crypto';
import { basename, dirname, resolve } from 'node:path';
import { NOT_GRANTED_MESSAGE, isPathToken, pathTokenFrom } from '@shared/path-grants';
import type { PathUse, WireGrant } from '@shared/path-grants';
import {
  OPENABLE_EXTENSIONS,
  WRITABLE_EXTENSIONS,
  assertWritableName,
  extensionOf,
  isDevicePath,
} from './safe-file-names';

/** What a grant covers. `saveFile` is one file from a save dialog; it works once. */
export type GrantKind = 'source' | 'saveFile' | 'folder' | 'open';

interface Grant {
  token: string;
  kind: GrantKind;
  path: string;
}

const USE_OF: Record<GrantKind, PathUse> = {
  source: 'source',
  saveFile: 'output',
  folder: 'output',
  open: 'open',
};

/** Windows paths compare without case; both slashes reach the same file. */
function keyOf(path: string): string {
  const absolute = resolve(path);
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute;
}

export class NotGrantedError extends Error {
  constructor() {
    super(NOT_GRANTED_MESSAGE);
    this.name = 'NotGrantedError';
  }
}

/** A dropped file whose content is no longer what the page proved it held. */
export class DroppedFileChangedError extends Error {
  constructor(path: string) {
    super(
      `"${basename(path)}" changed after it was dropped here, so it was not opened. ` +
        'Drop it again, or choose it with Open.'
    );
    this.name = 'Error';
  }
}

function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export class PathGrants {
  private readonly byToken = new Map<string, Grant>();
  private readonly tokenOf = new Map<string, string>();
  /** Files a document was opened from or saved to: Save may write them again. */
  private readonly documentFiles = new Set<string>();
  /**
   * Dropped files: the SHA-256 the page proved it held. The path was named by
   * the page, so the grant is for THAT content only; a read checks the bytes
   * it actually got (`assertDroppedContent`), which leaves no gap between the
   * check and the use for a swapped file or a link to slip into.
   */
  private readonly droppedContent = new Map<string, string>();
  /** userData and the temp folder: the app's own working space. */
  private readonly ownRoots: string[] = [];
  private outbox: WireGrant[] = [];
  private enforcing = false;

  private grant(kind: GrantKind, path: string): string {
    if (isDevicePath(path)) throw new NotGrantedError();
    const slot = `${kind}\n${keyOf(path)}`;
    const existing = this.tokenOf.get(slot);
    if (existing !== undefined) return existing;
    const token = pathTokenFrom(randomBytes(24).toString('base64url'));
    this.byToken.set(token, { token, kind, path });
    this.tokenOf.set(slot, token);
    this.outbox.push({ use: USE_OF[kind], path, token });
    return token;
  }

  private has(kind: GrantKind, path: string): boolean {
    return this.tokenOf.has(`${kind}\n${keyOf(path)}`);
  }

  /**
   * A file the attorney chose where main could see it: a native dialog, the
   * command line, a file association. Whatever it holds now may be read.
   */
  grantSource(path: string): void {
    this.droppedContent.delete(keyOf(path));
    this.grant('source', path);
  }

  /**
   * A file on main's own recent list. The list remembers names, not content,
   * so it does not lift the tie a drop put on the file.
   */
  grantListed(path: string): void {
    this.grant('source', path);
  }

  /**
   * A dropped PDF the page proved it holds. A file the attorney already chose
   * another way stays as it was; otherwise the path is tied to that content,
   * and dropping the file again moves the tie to its new content.
   */
  grantDropped(path: string, sha256: string): void {
    if (extensionOf(path) !== 'pdf') throw new NotGrantedError();
    const key = keyOf(path);
    if (this.droppedContent.has(key) || !this.has('source', path)) {
      this.droppedContent.set(key, sha256);
    }
    this.grant('source', path);
  }

  /** Throws when `path` came from a drop and `bytes`, just read from it, are other content. */
  assertDroppedContent(path: string, bytes: Uint8Array): void {
    const proven = this.droppedContent.get(keyOf(path));
    if (proven !== undefined && sha256Of(bytes) !== proven) throw new DroppedFileChangedError(path);
  }

  /** The app's own save over a dropped file: what it wrote is what the file now holds. */
  noteSavedContent(path: string, bytes: Uint8Array): void {
    const key = keyOf(path);
    if (this.droppedContent.has(key)) this.droppedContent.set(key, sha256Of(bytes));
  }

  /** The file a save dialog returned (already through `checkedSaveTarget`). */
  grantSaveFile(path: string): void {
    this.grant('saveFile', path);
  }

  /** A folder a dialog returned: files may be written inside it and it may be shown. */
  grantFolder(path: string): void {
    this.grant('folder', path);
    this.grant('open', path);
  }

  /**
   * A file main wrote where the attorney asked (a save, an export). It may be
   * opened again as a source and, if it is a document or picture, handed to the
   * OS – never a type the OS would run.
   */
  noteWritten(path: string): void {
    this.grant('source', path);
    if (OPENABLE_EXTENSIONS.includes(extensionOf(path))) this.grant('open', path);
  }

  /** A file the app ships and may show (the licence notices). */
  grantShipped(path: string): void {
    if (OPENABLE_EXTENSIONS.includes(extensionOf(path))) this.grant('open', path);
  }

  /**
   * The file an open document lives at; Save writes it without a new dialog,
   * and Document properties may show it selected in its folder (never open it).
   */
  noteDocumentFile(path: string): void {
    this.documentFiles.add(keyOf(path));
    this.grant('source', path);
    if (OPENABLE_EXTENSIONS.includes(extensionOf(path))) this.grant('open', path);
  }

  /** The path behind a token, when the token was issued for this use. */
  redeem(token: unknown, use: PathUse): string {
    const grant = isPathToken(token) ? this.byToken.get(token) : undefined;
    if (grant === undefined || USE_OF[grant.kind] !== use) throw new NotGrantedError();
    return grant.path;
  }

  /** A save-dialog grant is spent by the write it allowed. Other kinds last the session. */
  spend(token: unknown): void {
    const grant = isPathToken(token) ? this.byToken.get(token) : undefined;
    if (grant === undefined || grant.kind !== 'saveFile') return;
    this.byToken.delete(grant.token);
    this.tokenOf.delete(`saveFile\n${keyOf(grant.path)}`);
  }

  kindsOf(path: string): GrantKind[] {
    const kinds: GrantKind[] = ['source', 'saveFile', 'folder', 'open'];
    return kinds.filter((kind) => this.has(kind, path));
  }

  /** Grants made since the last call, for the reply that carries their paths. */
  drainOutbox(): WireGrant[] {
    const grants = this.outbox;
    this.outbox = [];
    return grants;
  }

  /** From here on the disk doors refuse what the ledger does not hold. */
  enforce(ownRoots: readonly string[]): void {
    this.ownRoots.push(...ownRoots.map(keyOf));
    this.enforcing = true;
  }

  private isOwn(path: string): boolean {
    const key = keyOf(path);
    return this.ownRoots.some((root) => key.startsWith(`${root}/`) || key.startsWith(`${root}\\`));
  }

  /** Throws unless `path` is a granted source, or a file in the app's own folders. */
  assertMayRead(path: string): void {
    if (!this.enforcing || this.isOwn(path) || this.has('source', path)) return;
    throw new NotGrantedError();
  }

  /**
   * Throws unless `path` is somewhere the attorney agreed to: the file a save
   * dialog returned, a document's own file, a file inside a folder they chose,
   * or a PDF beside a source they chose (bulk OCR's "beside the original").
   * Outside the app's own folders the file type must be one the app produces.
   */
  assertMayWrite(path: string): void {
    const outside = this.enforcing && !this.isOwn(path);
    assertWritableName(path, outside ? WRITABLE_EXTENSIONS : null);
    if (!this.enforcing || this.isOwn(path)) return;
    if (this.has('saveFile', path) || this.documentFiles.has(keyOf(path))) return;
    const folder = dirname(resolve(path));
    if (this.has('folder', folder)) return;
    if (extensionOf(path) === 'pdf' && this.besideSource(folder)) return;
    throw new NotGrantedError();
  }

  private besideSource(folder: string): boolean {
    const key = keyOf(folder);
    for (const grant of this.byToken.values()) {
      if (grant.kind === 'source' && keyOf(dirname(resolve(grant.path))) === key) return true;
    }
    return false;
  }

  /** Test seam: an empty ledger that enforces nothing. */
  reset(): void {
    this.byToken.clear();
    this.tokenOf.clear();
    this.documentFiles.clear();
    this.droppedContent.clear();
    this.ownRoots.length = 0;
    this.outbox = [];
    this.enforcing = false;
  }
}

/** One ledger per process: there is one window and one set of open documents. */
export const pathGrants = new PathGrants();
