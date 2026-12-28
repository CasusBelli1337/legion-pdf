import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cacheDir, cacheKey, dropCached, readCached, writeCached } from './sign-cache.mjs';

describe('the signing cache', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sign-cache-test-'));
  const unsigned = Buffer.from('MZ tesseract as shipped');
  const signed = Buffer.from('MZ tesseract signed');

  it('lives under ~/.cache unless LEGION_SIGN_CACHE names another folder', () => {
    expect(cacheDir({}, '/home/x')).toBe('/home/x/.cache/legion-pdf/signing-cache');
    expect(cacheDir({ LEGION_SIGN_CACHE: ' /srv/c ' }, '/home/x')).toBe('/srv/c');
  });

  it('hands back the signed copy of exactly the bytes it was given', () => {
    expect(readCached(dir, unsigned)).toBeNull();
    writeCached(dir, unsigned, signed);
    expect(readCached(dir, unsigned)?.toString()).toBe('MZ tesseract signed');
    expect(readCached(dir, Buffer.from('MZ another version'))).toBeNull();
  });

  it('keys by SHA-256 and leaves no half-written file behind', () => {
    expect(readdirSync(dir)).toEqual([`${cacheKey(unsigned)}.signed`]);
    expect(cacheKey(unsigned)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never serves an empty entry, and forgets one on request', () => {
    const other = Buffer.from('MZ empty');
    writeFileSync(join(dir, `${cacheKey(other)}.signed`), '');
    expect(readCached(dir, other)).toBeNull();
    dropCached(dir, unsigned);
    expect(readCached(dir, unsigned)).toBeNull();
  });
});
