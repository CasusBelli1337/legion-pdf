import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDocument } from '../../lib/pdfjs';
import type { PDFDocumentProxy } from '../../lib/pdfjs';
import { noteDrawing, noteSearchable, textOnScreen } from './text-on-screen';

vi.mock('../../lib/pdfjs', () => ({ loadDocument: vi.fn() }));

function fakeDocument(): PDFDocumentProxy {
  return { loadingTask: { destroy: async () => undefined } } as unknown as PDFDocumentProxy;
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
let document: PDFDocumentProxy;
let left: AbortController;
let arrived: ReturnType<typeof vi.fn<() => void>>;

/** Starts waiting for a new version, as the receipt does. */
function wait(): void {
  void textOnScreen(new Uint8Array([1]), left.signal).then(arrived);
}

beforeEach(() => {
  document = fakeDocument();
  left = new AbortController();
  arrived = vi.fn<() => void>();
  vi.mocked(loadDocument).mockResolvedValue(document);
});

describe('textOnScreen', () => {
  it('waits for the load, the search and the text of every page in view, in any order', async () => {
    let loaded: (value: PDFDocumentProxy) => void = () => undefined;
    vi.mocked(loadDocument).mockReturnValue(new Promise((resolve) => (loaded = resolve)));
    wait();
    await settled();
    expect(arrived).not.toHaveBeenCalled();
    loaded(document);
    const [first, second] = [noteDrawing(document), noteDrawing(document)];
    noteSearchable(document);
    first();
    await settled();
    expect(arrived).not.toHaveBeenCalled();
    second();
    await settled();
    expect(arrived).toHaveBeenCalledOnce();
  });

  it('is not satisfied by pages drawn while Find still reads the old version', async () => {
    noteSearchable(fakeDocument());
    noteDrawing(document)();
    wait();
    await settled();
    expect(arrived).not.toHaveBeenCalled();
    noteSearchable(document);
    await settled();
    expect(arrived).toHaveBeenCalledOnce();
  });

  it('stops waiting when the attorney goes to another tab', async () => {
    wait();
    await settled();
    left.abort();
    await settled();
    expect(arrived).toHaveBeenCalledOnce();
  });

  it('does not fail the run when the viewer cannot load the version', async () => {
    vi.mocked(loadDocument).mockRejectedValue(new Error('damaged'));
    wait();
    await settled();
    expect(arrived).toHaveBeenCalledOnce();
  });
});
