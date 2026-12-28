import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC } from '@shared/ipc';
import type { DropClaim } from '@shared/path-grants';
import type { IpcContext } from './context';

/**
 * `file:claimDrops` as the main process runs it, real disk and all. The red
 * team could not reach these rules from a taken-over page (round 6, "not
 * reached"), so they are proven here: how the guessing budget is counted, what
 * happens to a file swapped after it was claimed, and every kind of thing that
 * is not an ordinary PDF.
 */

type Handler = (...args: unknown[]) => Promise<unknown>;
const handlers = new Map<string, Handler>();

vi.mock('electron', () => ({
  app: { getPath: () => tmpdir() },
  dialog: { showMessageBox: vi.fn(async () => ({ response: 1 })) },
  ipcMain: {
    handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
    on: (channel: string, handler: Handler) => handlers.set(channel, handler),
  },
}));

const { registerFileHandlers } = await import('./file');
const { trustSender } = await import('./guard');
const { valueOf } = await import('./guard.testkit');
const { pathGrants } = await import('../services/path-grants');
const { readPdfForOpen } = await import('../services/pdf-intake');
const { writeFileAtomic } = await import('../services/atomic-write');
const { CLAIMS_PER_MINUTE } = await import('../services/drop-claims');

trustSender(() => true);

const sha = (content: string): string => createHash('sha256').update(content).digest('hex');
const PDF = '%PDF-1.7 the exhibit the attorney dropped';
const SECRET = '%PDF-1.7 privileged memo the page never held';

let folder = '';
let claimDrops: (claims: DropClaim[], event?: unknown) => Promise<string[]>;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'file-drops-'));
  pathGrants.reset();
  // No standing allowance: the temp folder is not "the app's own" in these tests.
  pathGrants.enforce([]);
  handlers.clear();
  registerFileHandlers({ store: {}, getWindow: () => null } as unknown as IpcContext);
  const handler = handlers.get(IPC.file.claimDrops);
  if (handler === undefined) throw new Error('file:claimDrops was never registered');
  claimDrops = (claims, event = null) => valueOf<string[]>(handler(event, claims));
});

afterEach(async () => {
  vi.useRealTimers();
  await rm(folder, { recursive: true, force: true });
});

async function fileWith(name: string, content: string): Promise<string> {
  const path = join(folder, name);
  await writeFile(path, content);
  return path;
}

describe('the guessing budget of file:claimDrops', () => {
  it('does not count files that were really dropped, so a large drop arrives whole', async () => {
    const dropped: DropClaim[] = [];
    for (let index = 0; index < 200; index += 1) {
      const content = `${PDF} ${index}`;
      dropped.push({ path: await fileWith(`Exhibit ${index}.pdf`, content), sha256: sha(content) });
    }

    expect(await claimDrops(dropped)).toHaveLength(200);
    // And a second armful straight after is not short-changed either.
    expect(await claimDrops(dropped.slice(0, 50))).toHaveLength(50);
  });

  it('is one budget for the whole run: a reloaded page gets no new guesses', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_000_000);
    const path = await fileWith('Privileged memo.pdf', SECRET);
    const guesses = Array.from({ length: CLAIMS_PER_MINUTE }, (_, guess) => ({
      path,
      sha256: sha(`guess ${guess}`),
    }));
    expect(await claimDrops(guesses, { frameId: 1, processId: 7 })).toEqual([]);

    // A reload is a new frame and a new renderer process; main keeps the same count.
    const afterReload = { frameId: 2, processId: 8 };
    expect(await claimDrops([{ path, sha256: sha(SECRET) }], afterReload)).toEqual([]);
    vi.setSystemTime(1_000_000 + 59_000);
    expect(await claimDrops([{ path, sha256: sha(SECRET) }], afterReload)).toEqual([]);

    // The budget comes back with time, and only with time.
    vi.setSystemTime(1_000_000 + 121_000);
    expect(await claimDrops([{ path, sha256: sha(SECRET) }], afterReload)).toEqual([path]);
  });
});

describe('a file swapped after it was claimed', () => {
  it('opens the file that was dropped', async () => {
    const path = await fileWith('Exhibit A.pdf', PDF);
    expect(await claimDrops([{ path, sha256: sha(PDF) }])).toEqual([path]);

    const read = await readPdfForOpen(path);
    expect(Buffer.from(read.bytes).toString('latin1')).toBe(PDF);
  });

  it('does not open other content written to the same name', async () => {
    const path = await fileWith('Exhibit A.pdf', PDF);
    await claimDrops([{ path, sha256: sha(PDF) }]);

    await writeFile(path, SECRET);

    await expect(readPdfForOpen(path)).rejects.toThrow(/changed after it was dropped/);
  });

  it('does not follow a link put in its place', async () => {
    const path = await fileWith('Exhibit A.pdf', PDF);
    const secret = await fileWith('Privileged memo.pdf', SECRET);
    await claimDrops([{ path, sha256: sha(PDF) }]);

    await rm(path);
    await symlink(secret, path);

    await expect(readPdfForOpen(path)).rejects.toThrow(/changed after it was dropped/);
  });

  it('does not open another file renamed onto it', async () => {
    const path = await fileWith('Exhibit A.pdf', PDF);
    const secret = await fileWith('Privileged memo.pdf', SECRET);
    await claimDrops([{ path, sha256: sha(PDF) }]);

    await rename(secret, path);

    await expect(readPdfForOpen(path)).rejects.toThrow(/changed after it was dropped/);
  });

  it('opens it again once the attorney drops the new version', async () => {
    const path = await fileWith('Exhibit A.pdf', PDF);
    await claimDrops([{ path, sha256: sha(PDF) }]);
    const revised = `${PDF}, revised`;
    await writeFile(path, revised);

    expect(await claimDrops([{ path, sha256: sha(revised) }])).toEqual([path]);
    expect(Buffer.from((await readPdfForOpen(path)).bytes).toString('latin1')).toBe(revised);
  });

  it('opens it again once the attorney picks it in the Open dialog', async () => {
    const path = await fileWith('Exhibit A.pdf', PDF);
    await claimDrops([{ path, sha256: sha(PDF) }]);
    await writeFile(path, SECRET);

    pathGrants.grantSource(path);

    expect(Buffer.from((await readPdfForOpen(path)).bytes).toString('latin1')).toBe(SECRET);
  });

  it('is not vouched for by the recent list, which only remembers names', async () => {
    const path = await fileWith('Exhibit A.pdf', PDF);
    await claimDrops([{ path, sha256: sha(PDF) }]);
    await writeFile(path, SECRET);
    handlers.clear();
    registerFileHandlers({
      store: { recent: () => [{ filePath: path, fileName: 'Exhibit A.pdf', openedAt: '' }] },
      getWindow: () => null,
    } as unknown as IpcContext);

    await handlers.get(IPC.file.recent)?.(null);

    await expect(readPdfForOpen(path)).rejects.toThrow(/changed after it was dropped/);
  });

  it('keeps opening a dropped file the app itself saved over', async () => {
    const path = await fileWith('Exhibit A.pdf', PDF);
    await claimDrops([{ path, sha256: sha(PDF) }]);
    pathGrants.noteDocumentFile(path);
    const edited = `${PDF} with a Bates stamp`;

    await writeFileAtomic(path, Buffer.from(edited, 'latin1'));

    expect(Buffer.from((await readPdfForOpen(path)).bytes).toString('latin1')).toBe(edited);
  });

  it('saves over a link put in its place without writing through it', async () => {
    const path = await fileWith('Exhibit A.pdf', PDF);
    const elsewhere = await fileWith('Someone else.pdf', SECRET);
    await claimDrops([{ path, sha256: sha(PDF) }]);
    pathGrants.noteDocumentFile(path);
    await rm(path);
    await symlink(elsewhere, path);

    await writeFileAtomic(path, Buffer.from(PDF, 'latin1'));

    expect(await readFile(elsewhere, 'latin1')).toBe(SECRET);
    expect(await readFile(path, 'latin1')).toBe(PDF);
  });
});

describe('things that are not an ordinary PDF on a local disk', () => {
  const EMPTY = sha('');

  it('a folder named like a PDF', async () => {
    const path = join(folder, 'Folder.pdf');
    await mkdir(path);
    expect(await claimDrops([{ path, sha256: EMPTY }])).toEqual([]);
  });

  // The nearest thing Linux has to a Windows junction: a link whose target is a folder.
  it('a link to a folder (a junction)', async () => {
    const path = join(folder, 'Junction.pdf');
    await symlink(folder, path);
    expect(await claimDrops([{ path, sha256: EMPTY }])).toEqual([]);
  });

  it('a link that leads nowhere', async () => {
    const path = join(folder, 'Dangling.pdf');
    await symlink(join(folder, 'gone.pdf'), path);
    expect(await claimDrops([{ path, sha256: EMPTY }])).toEqual([]);
  });

  it('a device, without reading it', async () => {
    const path = join(folder, 'Zero.pdf');
    await symlink('/dev/zero', path);
    expect(await claimDrops([{ path, sha256: EMPTY }])).toEqual([]);
  }, 5_000);

  it('a pipe, without waiting on it', async () => {
    const path = join(folder, 'Pipe.pdf');
    execFileSync('mkfifo', [path]);
    expect(await claimDrops([{ path, sha256: EMPTY }])).toEqual([]);
  }, 5_000);

  it('a file too large to open, without hashing it', async () => {
    const path = await fileWith('Huge.pdf', PDF);
    await truncate(path, 2 ** 31); // sparse: no disk is used
    const started = Date.now();
    expect(await claimDrops([{ path, sha256: EMPTY }])).toEqual([]);
    expect(Date.now() - started).toBeLessThan(2_000);
  }, 10_000);

  it('a link to an ordinary PDF is the PDF it leads to, and stays tied to that content', async () => {
    const real = await fileWith('Real.pdf', PDF);
    const link = join(folder, 'Link.pdf');
    await symlink(real, link);
    expect(await claimDrops([{ path: link, sha256: sha(PDF) }])).toEqual([link]);

    await rm(link);
    await symlink(await fileWith('Privileged memo.pdf', SECRET), link);

    await expect(readPdfForOpen(link)).rejects.toThrow(/changed after it was dropped/);
  });

  it('a file the window would not have accepted as a drop', async () => {
    const path = await fileWith('notes.txt', 'notes');
    expect(await claimDrops([{ path, sha256: sha('notes') }])).toEqual([]);
  });
});
