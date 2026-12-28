/**
 * Bulk text recognition read its input files raw, so a court form with only an
 * owner password (most Judicial Council forms) failed inside the run although
 * the same file opens and recognizes fine one at a time. It now goes through
 * the same intake as opening a file, which decrypts it.
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { QPDF_INPUT, QPDF_OUTPUT, isEncrypted, runQpdf } from '@core/decrypt/qpdf';
import { countPages } from '@core/pdf-meta';
import { labelledPages, makeTestPdf } from '@core/ops/test-fixtures';
import type * as OcrServices from '../services/ocr';
import type { BulkOcrDeps } from '../services/ocr/bulk-ocr';
import type { IpcContext } from './context';

vi.mock('electron', () => ({
  app: { getAppPath: () => '/app', isPackaged: false },
  ipcMain: { handle: vi.fn(), on: vi.fn() },
}));

const captured: { deps: BulkOcrDeps | null } = { deps: null };
vi.mock('../services/ocr', async (original) => ({
  ...(await original<typeof OcrServices>()),
  BulkOcrRunner: class {
    constructor(deps: BulkOcrDeps) {
      captured.deps = deps;
    }
  },
}));

const { createBulkRunner } = await import('./ocr');
const require = createRequire(import.meta.url);
let folder = '';

afterAll(async () => {
  if (folder !== '') await rm(folder, { recursive: true, force: true });
});

async function lockedForm(): Promise<string> {
  const wasm = new Uint8Array(await readFile(require.resolve('@jspawn/qpdf-wasm/qpdf.wasm')));
  const plain = await makeTestPdf({ pages: labelledPages(2) });
  const args = ['--encrypt', '', 'owner-secret', '256', '--', QPDF_INPUT, QPDF_OUTPUT];
  const { exitCode, output } = await runQpdf(wasm, args, plain);
  if (exitCode !== 0 || output === null) throw new Error('could not encrypt the fixture');
  folder = await mkdtemp(join(tmpdir(), 'librarius-bulk-intake-'));
  const path = join(folder, 'Ashford court form.pdf');
  await writeFile(path, output);
  return path;
}

describe('bulk text recognition', () => {
  it('reads a password-protected court form through the same intake as opening it', async () => {
    createBulkRunner({ store: {}, emitProgress: vi.fn() } as unknown as IpcContext, {} as never);
    const path = await lockedForm();
    expect(isEncrypted(new Uint8Array(await readFile(path)))).toBe(true);
    const bytes = await captured.deps?.readFile(path);
    if (bytes === undefined) throw new Error('the bulk runner was never built');
    expect(isEncrypted(bytes)).toBe(false);
    expect(await countPages(bytes)).toBe(2);
  }, 30_000);
});
