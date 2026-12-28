import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { OWNER_FILE, isOwnedName, makeOwnedTempDir, thisProcess } from './owned-temp';
import { sweepStaleTempFolders } from './temp-sweep';

/**
 * Red team round 4: the start-up sweep removed any temp folder whose name
 * began "legion-pdf-" – a person's own "legion-pdf-exports-for-client", the
 * QA driver's folder – and would have taken a second running copy's live work.
 * It now removes only a folder of exactly the app's shape, holding the owner
 * file the app wrote, whose owner is gone.
 */

let root = '';
const DEAD_PID = 2 ** 22 + 12_345; // above Linux's pid_max: never a running process

afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
});

async function owned(name: string, pid: number, startedAt = 1_700_000_000_000): Promise<void> {
  await mkdir(join(root, name));
  await writeFile(join(root, name, OWNER_FILE), JSON.stringify({ pid, startedAt }));
}

describe('sweeping leftover working folders at start-up', () => {
  it('removes a crashed run’s folder and none of the look-alikes', async () => {
    root = await mkdtemp(join(tmpdir(), 'sweep-test-'));
    await owned('librarius-ocr-Ab3dE9', DEAD_PID);
    await owned('legion-pdf-html-Zx81Qa', DEAD_PID);
    // Look-alikes: a person's folder, the QA driver's, a near-miss tail, no owner file.
    await owned('legion-pdf-exports-for-client', DEAD_PID);
    await mkdir(join(root, 'legion-pdf-driver'));
    await owned('legion-pdf-html-short', DEAD_PID);
    await mkdir(join(root, 'legion-pdf-word-Qw12Er'));
    // A second running copy of the app (this test's own process stands in for it).
    await owned('legion-pdf-excel-Li9vE1', process.pid, thisProcess().startedAt);

    const removed = await sweepStaleTempFolders([root, root]);

    expect(removed).toBe(2);
    expect((await readdir(root)).sort()).toEqual([
      'legion-pdf-driver',
      'legion-pdf-excel-Li9vE1',
      'legion-pdf-exports-for-client',
      'legion-pdf-html-short',
      'legion-pdf-word-Qw12Er',
    ]);
  });

  it('removes a folder of this same process id left by an earlier start', async () => {
    root = await mkdtemp(join(tmpdir(), 'sweep-test-'));
    await owned('librarius-ocr-Pq7Rs2', process.pid, 1_600_000_000_000);
    expect(await sweepStaleTempFolders([root])).toBe(1);
  });

  it('never follows a link, even one with the app’s name', async () => {
    root = await mkdtemp(join(tmpdir(), 'sweep-test-'));
    const elsewhere = await mkdtemp(join(tmpdir(), 'sweep-target-'));
    await writeFile(join(elsewhere, OWNER_FILE), JSON.stringify({ pid: DEAD_PID, startedAt: 1 }));
    await writeFile(join(elsewhere, 'Ashford brief.docx'), 'keep me');
    await symlink(elsewhere, join(root, 'legion-pdf-html-Ln4kQ0'));
    expect(await sweepStaleTempFolders([root])).toBe(0);
    expect(await readdir(elsewhere)).toContain('Ashford brief.docx');
    await rm(elsewhere, { recursive: true, force: true });
  });

  it('copes with a temp folder that does not exist', async () => {
    expect(await sweepStaleTempFolders([join(tmpdir(), 'no-such-folder-xyz')])).toBe(0);
  });
});

describe('the working folders the app makes', () => {
  it('have the exact shape and an owner file naming this process', async () => {
    root = await mkdtemp(join(tmpdir(), 'sweep-test-'));
    const made = await makeOwnedTempDir(root, 'legion-pdf-html-');
    const name = made.slice(root.length + 1);
    expect(isOwnedName(name)).toBe(true);
    expect(await readdir(made)).toEqual([OWNER_FILE]);
    await expect(makeOwnedTempDir(root, 'legion-pdf-exports-')).rejects.toThrow(
      /not a working-folder prefix/
    );
  });
});
