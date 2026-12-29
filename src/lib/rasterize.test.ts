/**
 * Pages of an open tab are drawn from the document the viewer already has: one
 * parse for the run, not one per page, and nothing of the drawing left behind in
 * a document the attorney is still working in.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acquireDocument, releaseDocument } from '../components/viewer/pdf-document-cache';
import { loadDocument } from './pdfjs';
import type { RasterRequest, RasterResponse } from '@shared/types';
import { registerRasterResponder, rasterizePage } from './rasterize';
import { KEEP_MS } from './raster-lender';
import { readingPage } from './shared-page';

vi.mock('./pdfjs', () => ({
  loadDocument: vi.fn(),
  AnnotationMode: { DISABLE: 0, ENABLE: 1, ENABLE_FORMS: 2, ENABLE_STORAGE: 3 },
}));

class FakeCanvas {
  constructor(
    public width: number,
    public height: number
  ) {}
  getContext(): object {
    return {};
  }
  async convertToBlob(): Promise<Blob> {
    return new Blob([new Uint8Array([1, 2, 3])]);
  }
}

/** The parts of pdf.js's AnnotationStorage the draw touches. */
class FakeStorage extends Map<string, unknown> {
  setValue(key: string, value: unknown): void {
    this.set(key, value);
  }
  remove(key: string): void {
    this.delete(key);
  }
}

function fakeDocument() {
  const annotationStorage = new FakeStorage();
  /** What the storage held at the moment each draw began. */
  const seen: Record<string, unknown>[] = [];
  const pdfPage = {
    getViewport: () => ({ width: 10, height: 10 }),
    getAnnotations: async () => [
      { id: 'note', subtype: 'Text' },
      { id: 'mark', subtype: 'Highlight' },
    ],
    render: vi.fn((_parameters: { annotationMode: number }) => {
      seen.push(Object.fromEntries(annotationStorage));
      return { promise: Promise.resolve() };
    }),
    cleanup: vi.fn(() => true),
  };
  const destroy = vi.fn(async () => undefined);
  const document = {
    numPages: 3,
    annotationStorage,
    getPage: async () => pdfPage,
    loadingTask: { destroy },
  };
  return { document, pdfPage, seen, destroy, annotationStorage };
}

const load = vi.mocked(loadDocument);
let fake: ReturnType<typeof fakeDocument>;
let bytes: Uint8Array;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('OffscreenCanvas', FakeCanvas);
  fake = fakeDocument();
  bytes = new Uint8Array([37, 80, 68, 70]);
  load.mockResolvedValue(fake.document as never);
});

afterEach(async () => {
  await vi.advanceTimersByTimeAsync(KEEP_MS);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('drawing pages of an open tab', () => {
  it('borrows the document the viewer has loaded and leaves it open', async () => {
    await acquireDocument(bytes);
    await Promise.all([1, 2, 3].map((page) => rasterizePage(bytes, page, 300)));
    await vi.advanceTimersByTimeAsync(KEEP_MS);

    expect(load).toHaveBeenCalledTimes(1);
    expect(fake.destroy).not.toHaveBeenCalled();
    releaseDocument(bytes);
  });

  it('parses once for a run on a tab that is not on screen, then lets go', async () => {
    for (const page of [1, 2, 3]) {
      await rasterizePage(bytes, page, 300);
      await vi.advanceTimersByTimeAsync(KEEP_MS / 2);
    }
    expect(load).toHaveBeenCalledTimes(1);
    expect(fake.destroy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(KEEP_MS);
    expect(fake.destroy).toHaveBeenCalledTimes(1);
  });

  it('does not keep a document that failed to load', async () => {
    load.mockRejectedValueOnce(new Error('damaged'));
    await expect(rasterizePage(bytes, 1, 300)).rejects.toThrow('damaged');
    await expect(rasterizePage(bytes, 1, 300)).resolves.toMatchObject({ widthPx: 10 });
  });
});

describe('leaving the shared document as it was', () => {
  it('hides the notes for one draw, without the typed answers and without a trace', async () => {
    const answer = { value: 'Daniel R. Ashford' };
    fake.annotationStorage.setValue('field', answer);

    await rasterizePage(bytes, 1, 300, 'no-notes');

    expect(fake.seen).toEqual([{ note: { noView: true } }]);
    expect(Object.fromEntries(fake.annotationStorage)).toEqual({ field: answer });
  });

  it('frees a drawn page, but not under a reader still using it', async () => {
    await readingPage(fake.pdfPage, () => rasterizePage(bytes, 1, 300));
    expect(fake.pdfPage.cleanup).not.toHaveBeenCalled();
    await rasterizePage(bytes, 1, 300);
    expect(fake.pdfPage.cleanup).toHaveBeenCalledTimes(1);
  });
});

it('draws a redaction from the held version and ships the frame with its pixels', async () => {
  const frame = { ref: { num: 7, gen: 1 }, view: [1, 2, 3, 4], rotate: 90, userUnit: 2 };
  Object.assign(fake.pdfPage, frame);
  const read = vi.fn(async () => ({ bytes, pageCount: 3 }));
  let receive: (request: RasterRequest) => void = () => {
    throw new Error('Not registered.');
  };
  let resolve: (response: RasterResponse) => void = () => {
    throw new Error('No receiver.');
  };
  const promise = new Promise<RasterResponse>((accept) => {
    resolve = accept;
  });
  vi.stubGlobal('window', {
    librarius: {
      file: { read },
      raster: {
        onRequest: (handler: typeof receive) => {
          receive = handler;
          return vi.fn();
        },
        respond: resolve,
      },
    },
  });
  const fromTab = vi.fn();
  const close = registerRasterResponder(fromTab);
  const request = { docId: 'source', requestId: 'one', redaction: 'version', page: 1, dpi: 72 };
  receive(request);
  expect((await promise).frame).toEqual({ ...frame, viewport: { width: 10, height: 10 } });
  expect(fromTab).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledExactlyOnceWith('source');
  receive({ ...request, forget: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(fake.destroy).toHaveBeenCalledOnce();
  close();
  vi.restoreAllMocks();
});

it('draws nothing from a tab at a different revision, even when main asks for zero', async () => {
  const tab = {
    id: 'violet',
    filePath: null,
    fileName: 'Violet.pdf',
    dirty: true,
    pageCount: 1,
    revision: 1,
    bytes,
  };
  const onRequest = vi.fn<(_listener: (request: RasterRequest) => void) => () => void>(() =>
    vi.fn()
  );
  const respond = vi.fn<(answer: RasterResponse) => void>();
  vi.stubGlobal('window', { librarius: { raster: { onRequest, respond } } });
  const close = registerRasterResponder(() => tab);
  const ask = (revision: number) =>
    new Promise<RasterResponse>((resolve) => {
      respond.mockImplementationOnce(resolve);
      onRequest.mock.calls[0]![0]({ requestId: 'one', docId: tab.id, page: 1, dpi: 72, revision });
    });
  expect(await ask(0)).toMatchObject({ png: null, revisionMismatch: true });
  expect(await ask(2)).toMatchObject({ png: null, revisionMismatch: true });
  expect(load).not.toHaveBeenCalled();
  expect((await ask(1)).png).toEqual(new Uint8Array([1, 2, 3]));
  expect(load).toHaveBeenCalledExactlyOnceWith(bytes);
  close();
});
