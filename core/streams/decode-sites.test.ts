/**
 * Drift guard: nothing in core/ unpacks a PDF stream except through
 * decode-capped.ts. A new `decodePDFRawStream(` or `inflateSync(` elsewhere is a
 * stream a hostile file could make unpack into gigabytes, so it fails here
 * until it goes through decodeCapped / inflateCapped or is listed with a reason.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const CORE = resolve(import.meta.dirname, '..');
const UNPACKS = /\bdecodePDFRawStream\(|\binflate(?:Raw)?Sync\(/;

/** Unpacking that is not a PDF stream from the file, or is the capped decoder itself. */
const ALLOWED: Readonly<Record<string, string>> = {
  'streams/decode-capped.ts': 'the capped decoder itself',
  'ocr/png-blank.ts': 'a page picture the app drew itself, sized by the page',
  'redact/png-decode.ts': 'a page picture the app drew itself, sized by the page',
  'ops/test-fixtures.ts': 'test support, never shipped',
};

/**
 * Owned by other lanes while this guard landed; each becomes decodeCapped (or
 * inflateCapped for residue-scan) and leaves this list. Kept honest below: an
 * entry that no longer unpacks anything fails the test until it is removed.
 */
const PENDING: readonly string[] = [];

function shippedFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return shippedFiles(path);
    return /\.ts$/.test(name) && !/\.test\.ts$|testkit/.test(name) ? [path] : [];
  });
}

function unpackingFiles(): string[] {
  return shippedFiles(CORE)
    .filter((path) => UNPACKS.test(readFileSync(path, 'utf8')))
    .map((path) => relative(CORE, path).split('\\').join('/'));
}

describe('stream unpacking in core/', () => {
  it('goes through the capped decoder everywhere else', () => {
    const unlisted = unpackingFiles().filter(
      (file) => ALLOWED[file] === undefined && !PENDING.includes(file)
    );
    expect(unlisted).toEqual([]);
  });

  it('lists as pending only files that still unpack on their own', () => {
    const unpacking = new Set(unpackingFiles());
    expect(PENDING.filter((file) => !unpacking.has(file))).toEqual([]);
  });

  it('would catch one', () => {
    expect(UNPACKS.test('const bytes = decodePDFRawStream(stream).decode();')).toBe(true);
    expect(UNPACKS.test('inflateSync(buffer)')).toBe(true);
    expect(UNPACKS.test('decodeCapped(stream)')).toBe(false);
  });
});
