import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compareLatest, readLatestYml } from './check-latest-yml.mjs';

const BYTES = Buffer.from('MZ pretend installer');
const SHA = createHash('sha512').update(BYTES).digest('base64');
const NAME = 'LegionPDF-0.8.0-Setup.exe';

/** The shape electron-builder writes. */
const LATEST = `version: 0.8.0
files:
  - url: ${NAME}
    sha512: ${SHA}
    size: ${BYTES.length}
path: ${NAME}
sha512: ${SHA}
releaseDate: '2026-12-14T12:00:00.000Z'
`;

describe('latest.yml against the installer beside it', () => {
  it('reads the first file entry', () => {
    expect(readLatestYml(LATEST)).toEqual({
      version: '0.8.0',
      url: NAME,
      sha512: SHA,
      size: BYTES.length,
    });
  });

  it('passes when name, size and hash all match', () => {
    expect(compareLatest(readLatestYml(LATEST), NAME, BYTES)).toBeNull();
  });

  it('catches an installer changed after latest.yml was written (signed too late)', () => {
    const signedLater = Buffer.concat([BYTES, Buffer.from('signature')]);
    expect(compareLatest(readLatestYml(LATEST), NAME, signedLater)).toMatch(/bytes/);
    const sameSize = Buffer.from(BYTES).fill(0x41, 0, 2);
    expect(compareLatest(readLatestYml(LATEST), NAME, sameSize)).toMatch(/would be refused/);
  });

  it('catches latest.yml pointing at another file', () => {
    expect(compareLatest(readLatestYml(LATEST), 'Other.exe', BYTES)).toMatch(/points at/);
  });
});
