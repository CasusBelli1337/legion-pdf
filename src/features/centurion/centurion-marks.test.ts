/** Text under a pending redaction mark is withheld whichever tab the attorney is on by then. */

import { beforeEach, expect, it, vi } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import type { TextFilters } from '@renderer/lib/extract-text';
import type { DocumentSession, RedactionBox } from '@shared/types';

const extract = vi.fn(async (_bytes: Uint8Array, _pages: unknown, _filters: TextFilters) => {
  throw new Error('Read far enough for this test.');
});
vi.mock('@renderer/lib/extract-text', () => ({ extractDocumentText: extract }));
vi.mock('./redaction-handshake', () => ({ markSuggestedTerms: vi.fn() }));
vi.mock('@renderer/features/esign/anchor-placement', () => ({ applySignatureFields: vi.fn() }));
vi.mock('./centurion-setup-actions', () => ({ openRemedy: vi.fn() }));
const { askCenturion } = await import('./centurion-actions');

const DUNE: DocumentSession = {
  id: 'dune',
  fileName: 'Dune.pdf',
  filePath: null,
  bytes: new Uint8Array([1]),
  pageCount: 2,
  dirty: false,
};
const mark = (id: string, page: number): RedactionBox => ({
  id,
  page,
  rect: { x: page, y: 1, width: 9, height: 9 },
});
const [first, second] = [mark('first', 1), mark('second', 2)];

beforeEach(() => {
  useAppStore.setState({ sessions: [DUNE], activeId: 'dune' });
  useRedactionStore.setState({ docId: 'dune', marks: [first], shelf: {} });
});

it('sends nothing under a mark made, or put on the shelf, while the question was being prepared', async () => {
  const unseenText = async (): Promise<never[]> => {
    useRedactionStore.setState({ docId: 'other', marks: [], shelf: { dune: [first, second] } });
    return [];
  };
  vi.stubGlobal('window', { librarius: { ops: { unseenText } } });
  await askCenturion(DUNE, 1, 'Who signed?');
  const withheld = extract.mock.calls[0]?.[2].withheld;
  expect(withheld?.get(1)).toContainEqual(first.rect);
  expect(withheld?.get(2)).toContainEqual(second.rect);
});
