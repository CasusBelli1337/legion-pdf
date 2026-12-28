/**
 * The file doors with REAL failures: files that are missing, empty, folders,
 * not PDFs, damaged, unreadable, too large or too long to name. Each must come
 * out as the plain-error table's sentence about that file, and nothing of
 * Node's wording may reach the attorney.
 */

import { chmod, mkdir, mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { labelledPages, makeTestPdf } from '@core/ops/test-fixtures';
import { plainSentence } from '@shared/plain-error-text';
import type { PlainErrorKind } from '@shared/plain-errors';
import { DocStore } from './doc-store';
import { readPdfFile } from './pdf-intake';
import { PlainFileError } from './plain-file-error';
import { openFilePlainly } from './plain-open';

let workDir = '';

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'plain-errors-'));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await chmod(workDir, 0o755).catch(() => undefined);
  await rm(workDir, { recursive: true, force: true });
});

async function seed(name: string, bytes: Uint8Array | string): Promise<string> {
  const filePath = join(workDir, name);
  await writeFile(filePath, bytes);
  return filePath;
}

async function failureOf(work: Promise<unknown>): Promise<PlainFileError> {
  const error: unknown = await work.then(
    () => null,
    (caught: unknown) => caught
  );
  if (!(error instanceof PlainFileError)) throw new Error(`Not a plain failure: ${String(error)}`);
  expect(error.message).not.toMatch(/\bE[A-Z]{2,}\b|ERR_|Failed to parse|TypeError/);
  return error;
}

async function expectPlain(work: Promise<unknown>, kind: PlainErrorKind, filePath: string) {
  const error = await failureOf(work);
  expect(error.kind).toBe(kind);
  expect(error.message).toBe(plainSentence(kind, { filePath, action: 'open' }));
}

const isRoot = process.getuid?.() === 0;

describe('readPdfFile, the door every PDF comes in by', () => {
  it('a file that is not there', async () => {
    const filePath = join(workDir, 'Exhibit 4.pdf');
    await expectPlain(readPdfFile(filePath), 'notFound', filePath);
  });

  it('a folder whose name ends in .pdf', async () => {
    const filePath = join(workDir, 'Exhibits.pdf');
    await mkdir(filePath);
    await expectPlain(readPdfFile(filePath), 'folder', filePath);
  });

  it('a zero-byte file', async () => {
    const filePath = await seed('Unfinished download.pdf', new Uint8Array(0));
    await expectPlain(readPdfFile(filePath), 'emptyFile', filePath);
  });

  it('a text file renamed .pdf', async () => {
    const filePath = await seed('Letter.pdf', 'Dear counsel,\nPlease find enclosed.\n');
    await expectPlain(readPdfFile(filePath), 'notPdf', filePath);
  });

  it.skipIf(isRoot)('a file this account may not read', async () => {
    const filePath = await seed('Sealed.pdf', await makeTestPdf({ pages: labelledPages(1) }));
    await chmod(filePath, 0o000);
    await expectPlain(readPdfFile(filePath), 'noPermission', filePath);
  });

  it('a file over 2 GB (sparse, so the test writes nothing)', async () => {
    const filePath = join(workDir, 'Whole production.pdf');
    const handle = await open(filePath, 'w');
    await handle.truncate(2_200_000_000);
    await handle.close();
    await expectPlain(readPdfFile(filePath), 'tooLarge', filePath);
  });

  it('a name longer than the file system allows', async () => {
    const filePath = join(workDir, `${'Ashford v Northwind '.repeat(14)}.pdf`);
    await expectPlain(readPdfFile(filePath), 'pathTooLong', filePath);
  });

  it('still hands a good PDF straight through', async () => {
    const good = await makeTestPdf({ pages: labelledPages(2) });
    expect(await readPdfFile(await seed('Good.pdf', good))).toEqual(good);
  });
});

describe('file:open, as the attorney meets it', () => {
  let store: DocStore;

  beforeEach(() => {
    store = new DocStore({ recentFilePath: join(workDir, 'state', 'recent.json') });
  });

  it('a PDF cut off part-way through is damaged, by name', async () => {
    const whole = await makeTestPdf({ pages: labelledPages(3) });
    const filePath = await seed('Truncated.pdf', whole.slice(0, 300));
    await expectPlain(openFilePlainly(store, filePath), 'damaged', filePath);
  });

  it('a PDF header over garbage is damaged, not a TypeError', async () => {
    const filePath = await seed('Garbage.pdf', `%PDF-1.7\n${'not a pdf body\n'.repeat(40)}%%EOF\n`);
    await expectPlain(openFilePlainly(store, filePath), 'damaged', filePath);
  });

  it('a file that has gone leaves the recent list', async () => {
    const filePath = await seed('Moved.pdf', await makeTestPdf({ pages: labelledPages(1) }));
    await store.openFile(filePath);
    await rm(filePath);
    await expectPlain(openFilePlainly(store, filePath), 'notFound', filePath);
    expect(store.recent().map((file) => file.filePath)).not.toContain(filePath);
  });

  it('a file open in another program stays on the recent list', async () => {
    const filePath = join(workDir, 'In Word.pdf');
    const busy = {
      openFile: () =>
        Promise.reject(
          Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
        ),
      forgetRecent: vi.fn(),
    };
    await expectPlain(openFilePlainly(busy, filePath), 'busy', filePath);
    expect(busy.forgetRecent).not.toHaveBeenCalled();
  });

  it('leaves a failure the table does not know exactly as it was', async () => {
    const own = new Error(
      'Legion PDF cannot tell what kind of file that is – it has no file extension.'
    );
    const odd = { openFile: () => Promise.reject(own), forgetRecent: vi.fn() };
    await expect(openFilePlainly(odd, join(workDir, 'README'))).rejects.toBe(own);
  });
});
