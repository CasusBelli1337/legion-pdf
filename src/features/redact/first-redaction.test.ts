import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RedactionBox } from '@shared/types';
import { readTabView } from '@renderer/components/viewer/tab-view-state';

const openNewDocuments = vi.fn(async (): Promise<void> => undefined);
const loadDocument = vi.fn();
vi.mock('../organize/new-documents', () => ({ openNewDocuments }));
vi.mock('@renderer/lib/pdfjs', () => ({ loadDocument }));

const { firstRedactionIn, offsetFor } = await import('./first-redaction');
const { openRedactedDocument } = await import('./redacted-document');

const box = (page: number, y: number): RedactionBox => ({
  id: `m-${page}-${y}`,
  page,
  rect: { x: 72, y, width: 90, height: 12 },
});

/** A Letter page, upright: the viewport's y runs down from the top. */
const LETTER = { height: 792, transform: [1, 0, 0, -1, 0, 792] };

beforeEach(() => {
  loadDocument.mockResolvedValue({
    getPage: async () => ({ getViewport: () => LETTER }),
    loadingTask: { destroy: async () => undefined },
  });
});

describe('where the redacted copy opens', () => {
  it('is the first redacted page, whatever order the marks were made in', () => {
    expect(firstRedactionIn([box(7, 10), box(3, 400), box(3, 700)])).toMatchObject({ page: 3 });
    expect(firstRedactionIn([])).toBeNull();
  });

  it('keeps the page top in view for a high box, and leaves room above a low one', () => {
    expect(offsetFor(0.1)).toBe(0);
    expect(offsetFor(0.7)).toBeCloseTo(0.5);
  });

  it('is filed before the tab opens, so the first page drawn is that one', async () => {
    openNewDocuments.mockImplementationOnce(async () => {
      expect(readTabView('copy-1')).toMatchObject({ page: 2, current: 2 });
      expect(readTabView('copy-1').offset).toBeCloseTo(0.5 - 0.2);
    });
    await openRedactedDocument(
      'copy-1',
      new Uint8Array([1]),
      [box(5, 700), box(2, 384)],
      'original'
    );
    expect(openNewDocuments).toHaveBeenCalledWith(['copy-1'], 'original');
  });

  it('opens at the top of that page when the page cannot be measured', async () => {
    loadDocument.mockRejectedValueOnce(new Error('unreadable'));
    await openRedactedDocument('copy-2', new Uint8Array([1]), [box(4, 50)], 'original');
    expect(readTabView('copy-2')).toMatchObject({ page: 4, offset: 0, current: 4 });
  });
});
