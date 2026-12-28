/**
 * A bulk run over a file with a page too large to draw: the file's searchable
 * copy is still saved, the page left out is named in that file's row, and a
 * page that simply went missing still fails the file.
 */

import { describe, expect, it, vi } from 'vitest';
import type { OcrDetectResult, OcrRunDetail, OpResult } from '@shared/types';
import { BulkOcrRunner } from './bulk-ocr';
import type { BulkOcrDeps } from './bulk-ocr';

const NEEDING_ALL: OcrDetectResult = {
  pageCount: 3,
  pagesWithText: [],
  pagesNeedingOcr: [1, 2, 3],
};

function result(detail: Partial<OcrRunDetail> & Pick<OcrRunDetail, 'pagesOcred'>) {
  const pages = detail.pagesOcred;
  const done: OpResult<OcrRunDetail> = {
    bytes: new Uint8Array([1, 2, 3]),
    pagesIn: 3,
    pagesOut: 3,
    detail: { charsPerPage: pages.map(() => 40), wordsPerPage: pages.map(() => 7), ...detail },
  };
  return done;
}

function runner(run: OpResult<OcrRunDetail>): BulkOcrRunner {
  const deps: BulkOcrDeps = {
    readFile: vi.fn(async () => new Uint8Array([1])),
    adopt: vi.fn(async () => 'doc-1'),
    closeDoc: vi.fn(),
    detect: vi.fn(async () => NEEDING_ALL),
    runOcr: vi.fn(async () => run),
    writeOutput: vi.fn(async () => undefined),
    exists: vi.fn(async () => false),
    emitProgress: vi.fn(),
  };
  return new BulkOcrRunner(deps);
}

describe('BulkOcrRunner with a page too large to draw', () => {
  it('saves the copy and names the page left out in the file row', async () => {
    const run = result({ pagesOcred: [1, 3], pagesLeftOut: [2] });
    const { files } = await runner(run).run(['C:\\Scans\\Exhibit 4.pdf'], { overwrite: false });
    expect(files[0]?.status).toBe('done');
    expect(files[0]?.pages).toBe(2);
    expect(files[0]?.pagesLeftOut).toEqual([2]);
  });

  it('still fails a file whose missing page is not accounted for', async () => {
    const { files } = await runner(result({ pagesOcred: [1, 3] })).run(['C:\\Scans\\A.pdf'], {
      overwrite: false,
    });
    expect(files[0]?.status).toBe('failed');
    expect(files[0]?.error).toContain('covered 2 of 3 pages');
  });
});
