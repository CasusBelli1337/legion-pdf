/** A page that was drawn and whose words cannot be read: boxes yes, old words no. */

import { afterEach, expect, it, vi } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import {
  forgetPage,
  noteLoaded,
  pageShown,
  pagesNow,
  textShown,
} from '../../features/page-moves/pages-now';
import type { PDFDocumentProxy } from '../../lib/pdfjs';

vi.mock('pdfjs-dist', () => ({ TextLayer: vi.fn() }));
vi.mock('../../lib/pdfjs', () => ({ AnnotationMode: {} }));
vi.mock('./annotation-layer-draw', () => ({ drawAnnotationLayer: vi.fn() }));
const { drawTextOrNone, newDrawing } = await import('./use-page-render');

const DOC = 'violet';
const BROKEN = new Error('This page has no readable text.');

function setUp() {
  const bytes = new Uint8Array([1]);
  const facts = { filePath: null, fileName: 'Violet.pdf', pageCount: 1, dirty: false };
  useAppStore.setState({ sessions: [{ id: DOC, bytes, revision: 1, ...facts }] });
  const document = {} as PDFDocumentProxy;
  noteLoaded(DOC, bytes, document);
  const layer = { replaceChildren: vi.fn() };
  const options = { document, docId: DOC, page: 1, textRef: { current: layer } };
  const drawing = newDrawing();
  const draw = (getTextContent: () => Promise<unknown>): Promise<void> => {
    const parts = [options, drawing, { getTextContent }, {}];
    return drawTextOrNone(...(parts as unknown as Parameters<typeof drawTextOrNone>));
  };
  return { drawing, layer, draw };
}

afterEach(() => {
  useAppStore.setState({ sessions: [] });
  forgetPage(DOC, 1);
});

it('takes a drawn box once its text has failed, and not while it is only on its way', async () => {
  const { layer, draw } = setUp();
  let fail = (_error: Error): void => undefined;
  const drawn = draw(() => new Promise((_resolve, reject) => (fail = reject)));
  expect(pageShown(DOC, 1)).toBeNull();
  fail(BROKEN);
  await expect(drawn).rejects.toBe(BROKEN);
  expect(pageShown(DOC, 1)).toEqual(pagesNow(DOC));
  expect(textShown(DOC, 1)).toBeNull();
  // The words of the version before do not stay under the new picture.
  expect(layer.replaceChildren).toHaveBeenCalledWith();
});

it('says nothing for a page that was let go while its text was read', async () => {
  const { drawing, layer, draw } = setUp();
  drawing.cancelled = true;
  await expect(draw(() => Promise.reject(BROKEN))).rejects.toBe(BROKEN);
  expect(pageShown(DOC, 1)).toBeNull();
  expect(layer.replaceChildren).not.toHaveBeenCalled();
});
