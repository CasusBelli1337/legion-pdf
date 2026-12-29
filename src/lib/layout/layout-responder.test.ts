import { afterEach, expect, it, vi } from 'vitest';
import type { LayoutRequest, LayoutResponse } from '@shared/types';
import { acquireDocument } from '@renderer/components/viewer';
import { registerLayoutResponder } from './layout-responder';

vi.mock('pdfjs-dist', () => ({ OPS: {} }));
vi.mock('../pdfjs', () => ({ loadDocument: vi.fn() }));
vi.mock('@renderer/components/viewer', () => ({
  acquireDocument: vi.fn(),
  releaseDocument: vi.fn(),
}));
vi.mock('@renderer/features/select-copy', () => ({
  engineForDocument: () => ({ classifyPage: async () => ({ items: [] }) }),
}));
vi.mock('./extract-page-layout', () => ({ extractPageLayout: async () => ({ page: 1 }) }));

afterEach(() => vi.unstubAllGlobals());

it('declines stale layouts before parsing, then reads the matching tab bytes', async () => {
  const tab = {
    id: 'violet',
    filePath: null,
    fileName: 'Violet.pdf',
    dirty: true,
    pageCount: 1,
    revision: 0,
    bytes: new Uint8Array([1]),
  };
  const onRequest = vi.fn<(_listener: (request: LayoutRequest) => void) => () => void>(() =>
    vi.fn()
  );
  const respond = vi.fn<(answer: LayoutResponse) => void>();
  vi.stubGlobal('window', { librarius: { layout: { onRequest, respond } } });
  const close = registerLayoutResponder(() => tab);
  const ask = (requestId: string) =>
    new Promise<LayoutResponse>((resolve) => {
      respond.mockImplementationOnce(resolve);
      onRequest.mock.calls[0]![0]({ requestId, docId: tab.id, page: 1, revision: 1 });
    });
  expect(await ask('old')).toMatchObject({ layout: null, revisionMismatch: true });
  expect(acquireDocument).not.toHaveBeenCalled();
  tab.revision = 1;
  tab.bytes = new Uint8Array([2]);
  vi.mocked(acquireDocument).mockResolvedValueOnce({ getPage: async () => ({}) } as never);
  expect(await ask('new')).toEqual({ requestId: 'new', layout: { page: 1 } });
  expect(acquireDocument).toHaveBeenCalledExactlyOnceWith(tab.bytes);
  close();
});
