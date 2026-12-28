import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compareLatest, readLatestYml } from '../signing/check-latest-yml.mjs';
import { byteRange } from './feed-server.mjs';
import { latestYml } from './make-feed.mjs';

describe('the test feed answers byte ranges as GitHub does', () => {
  it.each([
    ['bytes=0-99', { start: 0, end: 99 }],
    ['bytes=100-', { start: 100, end: 999 }],
    ['bytes=900-5000', { start: 900, end: 999 }],
  ])('%s of a 1000-byte file', (header, range) => {
    expect(byteRange(header, 1000)).toEqual(range);
  });

  it.each([undefined, '', 'bytes=5-2', 'bytes=0-1,5-9', 'items=0-1'])(
    'serves the whole file for %j',
    (header) => {
      expect(byteRange(header, 1000)).toBeNull();
    }
  );
});

describe("a bad feed's latest.yml", () => {
  it('describes the bad file truly, so only the signature check can refuse it', () => {
    const bytes = Buffer.from('MZ unsigned installer');
    const name = 'LegionPDF-0.8.2-Setup.exe';
    const yml = latestYml('0.8.2', name, bytes, '2026-12-14T12:00:00.000Z');
    expect(readLatestYml(yml)).toEqual({
      version: '0.8.2',
      url: name,
      sha512: createHash('sha512').update(bytes).digest('base64'),
      size: bytes.length,
    });
    expect(compareLatest(readLatestYml(yml), name, bytes)).toBeNull();
  });
});
