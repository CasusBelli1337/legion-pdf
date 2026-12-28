/**
 * LANE C (stamps) — the signature library on disk.
 *
 * Signatures are the attorney's own scanned ink, so they live in userData and
 * nowhere else: `<userData>/signatures/<uuid>.png` plus an `index.json` naming
 * them. Nothing is uploaded, nothing is copied into a document until a
 * placement is applied, and every import is checked to be a real PNG of sane
 * size before it is stored (core/stamps/png-asset.ts).
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SignatureAsset } from '@shared/types';
import { readPngInfo } from '@core/stamps';
import { PRODUCT_NAME } from '@shared/product';

const INDEX_FILE = 'index.json';

interface SignatureIndex {
  version: 1;
  signatures: SignatureAsset[];
}

function isAsset(value: unknown): value is SignatureAsset {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.label === 'string' &&
    typeof record.filePath === 'string' &&
    typeof record.widthPx === 'number' &&
    typeof record.heightPx === 'number' &&
    typeof record.createdAt === 'string'
  );
}

/** A stored PNG as inline bytes — the renderer is not allowed to read files. */
function dataUrlOf(bytes: Buffer): string {
  return `data:image/png;base64,${bytes.toString('base64')}`;
}

/** The ids this library mints. Anything else in the index is not ours to read or delete. */
const SIGNATURE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function parseIndex(text: string, path: string): SignatureAsset[] {
  const parsed: unknown = JSON.parse(text);
  const signatures = (parsed as Partial<SignatureIndex>)?.signatures;
  if (!Array.isArray(signatures)) {
    throw new Error(`The signature list at ${path} is not in a shape ${PRODUCT_NAME} understands.`);
  }
  return signatures.filter(isAsset);
}

export class SignatureLibrary {
  constructor(private readonly root: string) {}

  private get indexPath(): string {
    return join(this.root, INDEX_FILE);
  }

  /** Every stored signature, newest last. An empty library is not an error. */
  async list(): Promise<SignatureAsset[]> {
    try {
      // The image's place is rebuilt from the id, never taken from the index: an
      // edited index must not be able to point a read or a delete at another file.
      return parseIndex(await readFile(this.indexPath, 'utf8'), this.indexPath)
        .filter((asset) => SIGNATURE_ID.test(asset.id))
        .map((asset) => ({ ...asset, filePath: join(this.root, `${asset.id}.png`) }));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      if (error instanceof SyntaxError) {
        throw new Error(
          `The signature list at ${this.indexPath} is damaged. Delete that file to start a fresh library.`,
          { cause: error }
        );
      }
      throw error;
    }
  }

  /**
   * The library as the renderer needs it: every signature carrying its own
   * image inline. A signature whose PNG has gone missing is still listed — its
   * tile falls back to the label — so one lost file never hides the rest.
   */
  async listWithThumbnails(): Promise<SignatureAsset[]> {
    return Promise.all((await this.list()).map((asset) => this.withThumbnail(asset)));
  }

  /**
   * A library entry from PNG bytes – an imported file the page read itself, a
   * pasted image, or the cleaned-up scan the import dialog draws on a canvas.
   * There is no import by path. The bytes pass the PNG-magic and size gate: a
   * caller handing over a JPEG or a truncated buffer is refused, never stored.
   */
  async addBytes(data: Uint8Array, label: string): Promise<SignatureAsset> {
    if (data.byteLength === 0) {
      throw new Error('That signature image came through empty – nothing was imported.');
    }
    return this.store(data, label);
  }

  /** The one write path: validate, copy to userData, index it, hand it back. */
  private async store(bytes: Uint8Array, label: string): Promise<SignatureAsset> {
    const info = readPngInfo(bytes);

    await mkdir(this.root, { recursive: true });
    const id = randomUUID();
    const filePath = join(this.root, `${id}.png`);
    await writeFile(filePath, bytes);

    const asset: SignatureAsset = {
      id,
      label: label.trim().length === 0 ? 'Signature' : label.trim(),
      filePath,
      widthPx: info.width,
      heightPx: info.height,
      createdAt: new Date().toISOString(),
    };
    await this.write([...(await this.list()), asset]);
    return this.withThumbnail(asset);
  }

  /**
   * Deletes a signature from the library: the index entry first, then the PNG.
   * That order matters — a crash in between leaves a stray file behind rather
   * than a library pointing at an image that is no longer on disk.
   */
  async remove(signatureId: string): Promise<SignatureAsset[]> {
    const signatures = await this.list();
    const asset = signatures.find((stored) => stored.id === signatureId);
    if (asset === undefined) {
      throw new Error(
        'That signature is not in your library – it may already have been deleted. Nothing was changed.'
      );
    }
    await this.write(signatures.filter((stored) => stored.id !== signatureId));
    await unlink(asset.filePath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    return this.listWithThumbnails();
  }

  /** The PNG bytes behind a stored signature, refusing loudly when it is gone. */
  async bytesOf(signatureId: string): Promise<Uint8Array> {
    const asset = (await this.list()).find((stored) => stored.id === signatureId);
    if (asset === undefined) {
      throw new Error('That signature is no longer in your library – import it again.');
    }
    try {
      return new Uint8Array(await readFile(asset.filePath));
    } catch (error) {
      throw new Error(
        `The image for "${asset.label}" is missing from ${asset.filePath} – import it again.`,
        { cause: error }
      );
    }
  }

  /** The stored PNG read back at response time, never cached in the index. */
  private async withThumbnail(asset: SignatureAsset): Promise<SignatureAsset> {
    try {
      return { ...asset, dataUrl: dataUrlOf(await readFile(asset.filePath)) };
    } catch {
      return asset;
    }
  }

  /** Atomic index write: a crash mid-save must not leave a half-written list. */
  private async write(signatures: SignatureAsset[]): Promise<void> {
    await mkdir(this.root, { recursive: true });
    const index: SignatureIndex = { version: 1, signatures };
    const temporary = `${this.indexPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(index, null, 2));
      await rename(temporary, this.indexPath);
    } catch (error) {
      await unlink(temporary).catch(() => undefined);
      throw error;
    }
  }
}
