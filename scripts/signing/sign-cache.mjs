// The signing service's memory of the third-party files it has signed (Electron's libraries,
// the bundled Tesseract, NSIS's plugins). Those bytes are the same build after build, and every
// signature counts against the Artifact Signing month, so each one is signed once and the signed
// copy is handed out again, keyed by the SHA-256 of the file as it arrived. A cached copy is
// always proven again before it leaves (sign-server.mjs), so a cache entry signed under an old
// identity, or damaged on disk, is signed afresh instead of shipped. Our own programs (the app,
// the uninstaller, the installer) change every build and are never cached.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const CACHE_VARIABLE = 'LEGION_SIGN_CACHE';
export const DEFAULT_CACHE = '.cache/legion-pdf/signing-cache';

/** @param {Record<string, string | undefined>} env @param {string} home */
export function cacheDir(env, home) {
  return env[CACHE_VARIABLE]?.trim() || join(home, DEFAULT_CACHE);
}

/** @param {Uint8Array} bytes */
export function cacheKey(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The signed copy of these exact bytes, or null. @param {string} dir @param {Uint8Array} bytes */
export function readCached(dir, bytes) {
  try {
    const signed = readFileSync(join(dir, `${cacheKey(bytes)}.signed`));
    return signed.length > 0 ? signed : null;
  } catch {
    return null;
  }
}

/** @param {string} dir @param {Uint8Array} bytes @param {Uint8Array} signed */
export function writeCached(dir, bytes, signed) {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${cacheKey(bytes)}.signed`);
  // Whole file or nothing, as everywhere else in signing.
  writeFileSync(`${path}.part`, signed);
  renameSync(`${path}.part`, path);
}

/** @param {string} dir @param {Uint8Array} bytes */
export function dropCached(dir, bytes) {
  rmSync(join(dir, `${cacheKey(bytes)}.signed`), { force: true });
}
