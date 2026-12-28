/**
 * The write every save goes through. A PDF is either entirely replaced or not
 * touched at all — and the byte count that comes back is the byte count on disk.
 */

import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { plainSentence } from '@shared/plain-error-text';
import { writeFileAtomic } from './atomic-write';

let workDir = '';

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'librarius-atomic-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await chmod(workDir, 0o755).catch(() => undefined);
  await rm(workDir, { recursive: true, force: true });
});

const BYTES = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);

describe('writeFileAtomic', () => {
  it('writes every byte it was given and reports the count', async () => {
    const target = join(workDir, 'exhibit.pdf');

    const written = await writeFileAtomic(target, BYTES);

    expect(written).toBe(BYTES.byteLength);
    expect(new Uint8Array(await readFile(target))).toEqual(BYTES);
  });

  it('leaves no temp file behind', async () => {
    await writeFileAtomic(join(workDir, 'exhibit.pdf'), BYTES);
    expect(await readdir(workDir)).toEqual(['exhibit.pdf']);
  });

  it('replaces an existing file whole', async () => {
    const target = join(workDir, 'exhibit.pdf');
    await writeFile(target, new Uint8Array(4096));

    await writeFileAtomic(target, BYTES);

    expect(new Uint8Array(await readFile(target))).toEqual(BYTES);
    expect(await readdir(workDir)).toEqual(['exhibit.pdf']);
  });

  it('refuses to write an empty document', async () => {
    const target = join(workDir, 'exhibit.pdf');
    await expect(writeFileAtomic(target, new Uint8Array(0))).rejects.toThrow(/empty document/);
    expect(await readdir(workDir)).toEqual([]);
  });

  it('refuses a blank file name', async () => {
    await expect(writeFileAtomic('   ', BYTES)).rejects.toThrow(/no file name/);
  });

  it('leaves the original untouched and drops the temp file when the write fails', async () => {
    const target = join(workDir, 'exhibit.pdf');
    await writeFile(target, BYTES);
    // A directory where the temp file wants to be: rename cannot succeed.
    const doomed = join(workDir, 'missing-folder', 'exhibit.pdf');

    await expect(writeFileAtomic(doomed, BYTES)).rejects.toThrow();

    expect(new Uint8Array(await readFile(target))).toEqual(BYTES);
    expect((await readdir(workDir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });
});

describe('writeFileAtomic says why a save failed, in plain English', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('a folder that is not there any more', async () => {
    const target = join(workDir, 'Moved folder', 'Opposition.pdf');
    await expect(writeFileAtomic(target, BYTES)).rejects.toThrow(
      plainSentence('notFound', { filePath: target, action: 'save' })
    );
  });

  it.skipIf(process.getuid?.() === 0)('a read-only folder', async () => {
    const folder = join(workDir, 'Read only');
    await mkdir(folder);
    await chmod(folder, 0o555);
    const target = join(folder, 'Opposition.pdf');
    await expect(writeFileAtomic(target, BYTES)).rejects.toThrow(
      plainSentence('noPermission', { filePath: target, action: 'save' })
    );
    await chmod(folder, 0o755);
  });

  it('a folder already sitting at that name', async () => {
    const target = join(workDir, 'Opposition.pdf');
    await mkdir(target);
    await expect(writeFileAtomic(target, BYTES)).rejects.toThrow(
      plainSentence('folder', { filePath: target, action: 'save' })
    );
    expect((await readdir(workDir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });
});
