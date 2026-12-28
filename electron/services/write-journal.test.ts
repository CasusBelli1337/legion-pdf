/**
 * The journal of in-flight temp files and the start-up clean-up that reads it:
 * a killed save's leftover is removed, and nothing that is not provably ours is.
 */

import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeFileAtomic } from './atomic-write';
import { cleanOrphanedWrites } from './orphaned-writes';
import { WriteJournal, configureWriteJournal, isOurTempPath, newTempName } from './write-journal';

let workDir = '';
let journalPath = '';
let matter = '';
let userData = '';

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'librarius-journal-'));
  userData = join(workDir, 'userData');
  matter = join(workDir, 'matter');
  journalPath = join(userData, 'in-flight-writes.json');
  await mkdir(userData);
  await mkdir(matter);
});

afterEach(async () => {
  configureWriteJournal(null);
  vi.restoreAllMocks();
  await rm(workDir, { recursive: true, force: true });
});

const BYTES = new Uint8Array([37, 80, 68, 70]);

async function journalOnDisk(): Promise<string[]> {
  return JSON.parse(await readFile(journalPath, 'utf8')) as string[];
}

async function killedSave(): Promise<string> {
  const orphan = join(matter, newTempName());
  await writeFile(orphan, BYTES);
  return orphan;
}

describe('temp names', () => {
  it('are recognised only in the exact shape the app makes', () => {
    expect(isOurTempPath(join('/x', newTempName()))).toBe(true);
    expect(newTempName()).not.toBe(newTempName());
    const foreign = [
      '.Opposition.pdf.tmp',
      '.lpdf-zz.tmp',
      'lpdf-0123456789abcdef01234567.tmp',
      '.lpdf-0123456789abcdef01234567.tmp.pdf',
      '~$brief.docx',
    ];
    for (const name of foreign) expect(isOurTempPath(join('/x', name))).toBe(false);
  });
});

describe('a save and its journal', () => {
  it('lists the temp file while the write is in flight and clears it after', async () => {
    const journal = configureWriteJournal(journalPath);
    const add = vi.spyOn(journal as WriteJournal, 'add');
    let during: string[] = [];
    const remove = vi.spyOn(journal as WriteJournal, 'remove');
    remove.mockImplementation(async (path) => {
      during = await journalOnDisk();
      remove.mockRestore();
      await (journal as WriteJournal).remove(path);
    });

    await writeFileAtomic(join(matter, 'Opposition.pdf'), BYTES);

    expect(add).toHaveBeenCalledTimes(1);
    expect(during).toHaveLength(1);
    expect(isOurTempPath(during[0] ?? '')).toBe(true);
    expect(during[0]?.startsWith(matter)).toBe(true);
    expect(await readdir(userData)).toEqual([]);
  });

  it('a failed save leaves neither a temp file nor a journal entry', async () => {
    configureWriteJournal(journalPath);
    await mkdir(join(matter, 'Opposition.pdf'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(writeFileAtomic(join(matter, 'Opposition.pdf'), BYTES)).rejects.toThrow();
    expect(await readdir(matter)).toEqual(['Opposition.pdf']);
    expect(await readdir(userData)).toEqual([]);
  });

  it('saves even when the journal cannot be written', async () => {
    configureWriteJournal(join(workDir, 'no-such-folder', 'journal.json'));
    const target = join(matter, 'Opposition.pdf');
    await expect(writeFileAtomic(target, BYTES)).resolves.toBe(BYTES.byteLength);
  });
});

describe('cleanOrphanedWrites', () => {
  it('removes a journalled temp file a killed save left behind', async () => {
    const orphan = await killedSave();
    await writeFile(journalPath, JSON.stringify([orphan]));

    const removed = await cleanOrphanedWrites(new WriteJournal(journalPath));

    expect(removed).toBe(1);
    expect(await readdir(matter)).toEqual([]);
    expect(await readdir(userData)).toEqual([]);
  });

  it('never touches a file that is not journalled, even one with our name shape', async () => {
    await killedSave();
    await writeFile(journalPath, JSON.stringify([]));
    expect(await cleanOrphanedWrites(new WriteJournal(journalPath))).toBe(0);
    expect(await readdir(matter)).toHaveLength(1);
  });

  it('ignores journal entries that are not our temp names, folders and links', async () => {
    const brief = join(matter, 'Opposition.pdf');
    await writeFile(brief, BYTES);
    const folder = join(matter, newTempName());
    await mkdir(folder);
    const link = join(matter, newTempName());
    await symlink(brief, link);
    await writeFile(journalPath, JSON.stringify([brief, folder, link, 42, '../x']));

    expect(await cleanOrphanedWrites(new WriteJournal(journalPath))).toBe(0);
    expect(await readFile(brief)).toHaveLength(BYTES.byteLength);
    expect(await readdir(matter)).toHaveLength(3);
  });

  it('treats a corrupt journal as empty', async () => {
    const orphan = await killedSave();
    await writeFile(journalPath, `["${orphan}`);
    expect(await cleanOrphanedWrites(new WriteJournal(journalPath))).toBe(0);
    expect(await readdir(matter)).toHaveLength(1);
  });

  it('keeps an entry whose drive did not answer, for the next start', async () => {
    const orphan = join(matter, newTempName());
    await writeFile(journalPath, JSON.stringify([orphan]));
    await cleanOrphanedWrites(new WriteJournal(journalPath), {
      stateOf: () => Promise.resolve('unreachable'),
      remove: () => Promise.resolve(),
    });
    expect(await journalOnDisk()).toEqual([orphan]);
  });

  it('the first save of a run does not erase what the last run left', async () => {
    const orphan = await killedSave();
    await writeFile(journalPath, JSON.stringify([orphan]));
    const journal = configureWriteJournal(journalPath) as WriteJournal;
    await writeFileAtomic(join(matter, 'Reply.pdf'), BYTES);
    expect(await journalOnDisk()).toEqual([orphan]);
    expect(await cleanOrphanedWrites(journal)).toBe(1);
  });
});
