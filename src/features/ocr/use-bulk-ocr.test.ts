/**
 * Bulk OCR's heads-up: with no document open there is no strip to ask in, so
 * the chosen files' pages are counted first and a run past the long-job
 * threshold gets the same sentence in the panel before anything starts.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const bulkPages = vi.fn(async (_paths: string[]) => ({ pages: 0 }));
const bulk = vi.fn();
vi.stubGlobal('window', { librarius: { ocr: { bulkPages, bulk } } });

const { bulkHeadsUp } = await import('./use-bulk-ocr');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('bulkHeadsUp', () => {
  it('asks before a run through 2,000 pages or more, saying how many', async () => {
    bulkPages.mockResolvedValueOnce({ pages: 4_812 });
    expect(await bulkHeadsUp(['C:\\Scans\\a.pdf', 'C:\\Scans\\b.pdf'])).toBe(
      'Recognizing text will go through 4,812 pages, so it may take a while.'
    );
    expect(bulkPages).toHaveBeenCalledWith(['C:\\Scans\\a.pdf', 'C:\\Scans\\b.pdf']);
  });

  it('lets a smaller run start without a question', async () => {
    bulkPages.mockResolvedValueOnce({ pages: 1_999 });
    expect(await bulkHeadsUp(['C:\\Scans\\a.pdf'])).toBeNull();
  });

  it('only counts: it never starts the run itself', async () => {
    bulkPages.mockResolvedValueOnce({ pages: 9_000 });
    await bulkHeadsUp(['C:\\Scans\\a.pdf']);
    expect(bulk).not.toHaveBeenCalled();
  });
});
