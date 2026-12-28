/**
 * `ocr:bulkPages`: how many pages the chosen files hold together, read before
 * a bulk run so a long one says how big it is and can be cancelled first.
 */

import { describe, expect, it, vi } from 'vitest';
import { labelledPages, makeTestPdf } from '@core/ops/test-fixtures';

vi.mock('electron', () => ({
  app: { getAppPath: () => '/app', isPackaged: false },
  ipcMain: { handle: vi.fn(), on: vi.fn() },
}));

const { pagesAcross } = await import('./ocr');

describe('pagesAcross', () => {
  it('adds up the pages of every chosen file', async () => {
    const files = new Map([
      ['a.pdf', await makeTestPdf({ pages: labelledPages(3) })],
      ['b.pdf', await makeTestPdf({ pages: labelledPages(4) })],
    ]);
    const read = async (path: string) => files.get(path) ?? new Uint8Array();
    expect(await pagesAcross(['a.pdf', 'b.pdf', 'a.pdf'], read)).toBe(10);
  });

  it('counts a file that will not open as nothing, leaving the run to report it', async () => {
    const good = await makeTestPdf({ pages: labelledPages(2) });
    const read = async (path: string) => {
      if (path === 'missing.pdf') throw new Error('ENOENT');
      return path === 'junk.pdf' ? new Uint8Array([1, 2, 3]) : good;
    };
    expect(await pagesAcross(['good.pdf', 'missing.pdf', 'junk.pdf'], read)).toBe(2);
  });
});
