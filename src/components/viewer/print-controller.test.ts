import { afterEach, expect, it, vi } from 'vitest';
import { acquireDocument } from './pdf-document-cache';
import { preparePrint } from './print-controller';

const tab = { id: 'violet', revision: 1, bytes: new Uint8Array([1]) };

vi.mock('../../app/store', () => ({
  useAppStore: { getState: () => ({ sessions: [tab] }) },
}));
vi.mock('./pdf-document-cache', () => ({ acquireDocument: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([1, 2])('prints the version main holds at revision %i', async (revision) => {
  const source = { ...tab, revision, bytes: new Uint8Array([revision]), pageCount: 1 };
  const read = vi.fn(async () => source);
  vi.stubGlobal('window', { librarius: { file: { read } } });
  vi.mocked(acquireDocument).mockRejectedValueOnce(new Error('Stopped before drawing'));
  await expect(preparePrint(tab.id)).rejects.toThrow('Stopped before drawing');
  expect(read).toHaveBeenCalledExactlyOnceWith(tab.id);
  expect(vi.mocked(acquireDocument).mock.calls[0]?.[0]).toBe(
    revision === tab.revision ? tab.bytes : source.bytes
  );
});
