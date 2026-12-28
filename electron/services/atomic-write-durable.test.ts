/**
 * The order of a save on the disk: bytes flushed, THEN the rename, then the
 * folder. A rename that lands before the data is how a power cut turns an
 * exhibit into an empty file (red team round 5).
 */

import type * as FsPromises from 'node:fs/promises';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const events: string[] = [];
let failRename = false;
let seenAtRename: string[] = [];

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    open: async (...args: Parameters<typeof real.open>) => {
      const handle = await real.open(...args);
      const kind = args[1] === 'r' ? 'folder' : 'file';
      const sync = handle.sync.bind(handle);
      handle.sync = async () => {
        await sync();
        events.push(`sync:${kind}`);
      };
      return handle;
    },
    rename: async (...args: Parameters<typeof real.rename>) => {
      events.push('rename');
      if (failRename) {
        seenAtRename = await real.readdir(workDir);
        throw Object.assign(new Error('stop'), { code: 'EIO' });
      }
      return real.rename(...args);
    },
  };
});

const { writeFileAtomic } = await import('./atomic-write');
const { isOurTempPath } = await import('./write-journal');

let workDir = '';
const BYTES = new Uint8Array([37, 80, 68, 70]);

beforeEach(async () => {
  events.length = 0;
  failRename = false;
  seenAtRename = [];
  workDir = await mkdtemp(join(tmpdir(), 'librarius-durable-'));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(workDir, { recursive: true, force: true });
});

describe('writeFileAtomic durability', () => {
  it.skipIf(process.platform === 'win32')(
    'flushes the bytes before the rename and the folder after it',
    async () => {
      await writeFileAtomic(join(workDir, 'Ashford declaration.pdf'), BYTES);
      expect(events).toEqual(['sync:file', 'rename', 'sync:folder']);
    }
  );

  it('uses a short random temp name that carries nothing of the file name', async () => {
    failRename = true;
    await expect(
      writeFileAtomic(join(workDir, 'Ashford declaration.pdf'), BYTES)
    ).rejects.toThrow();

    expect(seenAtRename).toHaveLength(1);
    const name = seenAtRename[0] ?? '';
    expect(isOurTempPath(join(workDir, name))).toBe(true);
    expect(name).not.toContain('Ashford');
    expect(name.length).toBeLessThanOrEqual(34);
    expect(await readdir(workDir)).toEqual([]);
  });
});
