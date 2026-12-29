/** The page on screen can lag the document by a moment: nothing read off it then may be marked. */
import { afterEach, expect, it } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import type { PDFDocumentProxy } from '@renderer/lib/pdfjs';
import {
  forgetPage,
  FOUND_BEFORE_CHANGE,
  noteLoaded,
  notePageShown,
  PAGE_WITHOUT_WORDS,
  pageShown,
  pagesLoaded,
  pagesNow,
  textShown,
  whyNotMarked,
} from './pages-now';
import { applyPageMove } from './subscribe';

const DOC = 'violet';
const proxy = (): PDFDocumentProxy => ({}) as PDFDocumentProxy;

function openAt(revision: number): Uint8Array {
  const bytes = new Uint8Array([revision]);
  const facts = { filePath: null, fileName: 'Violet.pdf', pageCount: 2, dirty: true };
  useAppStore.setState({ sessions: [{ id: DOC, bytes, revision, ...facts }] });
  return bytes;
}

afterEach(() => {
  useAppStore.setState({ sessions: [] });
  for (const page of [1, 2, 3]) forgetPage(DOC, page);
});

it('follows one change: heard of, new bytes, loaded, and at last drawn', () => {
  const first = proxy();
  const unload = noteLoaded(DOC, openAt(1), first);
  const unshow = notePageShown(DOC, 1, first);
  expect(pagesLoaded(DOC)).toEqual(pagesNow(DOC));
  expect(pageShown(DOC, 1)).toEqual(pagesNow(DOC));
  expect(pageShown(DOC, 2)).toBeNull();

  applyPageMove(DOC, { map: [2, 1] });
  expect([pagesLoaded(DOC), pageShown(DOC, 1)]).toEqual([null, null]);

  const bytes = openAt(2);
  expect([pagesLoaded(DOC), pageShown(DOC, 1)]).toEqual([null, null]);

  // Loaded: a search reads the new pages, and the old one is still on screen.
  const second = proxy();
  unload();
  noteLoaded(DOC, bytes, second);
  expect(pagesLoaded(DOC)).toEqual(pagesNow(DOC));
  expect(pageShown(DOC, 1)).toBeNull();

  unshow();
  expect(pageShown(DOC, 1)).toBeNull();
  notePageShown(DOC, 1, second);
  expect(pageShown(DOC, 1)).toEqual(pagesNow(DOC));
});

it('the word of an older draw does not take away a newer one', () => {
  const bytes = openAt(9);
  const document = proxy();
  noteLoaded(DOC, bytes, document);
  const older = notePageShown(DOC, 1, proxy());
  notePageShown(DOC, 1, document);
  older();
  expect(pageShown(DOC, 1)).toEqual(pagesNow(DOC));
});

it('a page whose text failed takes a drawn box, and no mark from a selection', () => {
  const document = proxy();
  noteLoaded(DOC, openAt(20), document);
  notePageShown(DOC, 1, document);
  notePageShown(DOC, 2, document, false);
  expect(pageShown(DOC, 2)).toEqual(pagesNow(DOC));
  expect(textShown(DOC, 2)).toBeNull();
  expect(whyNotMarked(DOC, 1, 1)).toBeNull();
  expect(whyNotMarked(DOC, 1, 2)).toBe(PAGE_WITHOUT_WORDS);
});

it('one page still showing its old words holds back a selection over it, a page out of the window does not', () => {
  const first = proxy();
  const unload = noteLoaded(DOC, openAt(30), first);
  notePageShown(DOC, 1, first);
  const unshowSecond = notePageShown(DOC, 2, first);
  const bytes = openAt(31);
  const second = proxy();
  unload();
  noteLoaded(DOC, bytes, second);
  notePageShown(DOC, 1, second);
  unshowSecond();
  expect(whyNotMarked(DOC, 1, 1)).toBeNull();
  expect(whyNotMarked(DOC, 1, 3)).toBe(FOUND_BEFORE_CHANGE);
  forgetPage(DOC, 2);
  expect(whyNotMarked(DOC, 1, 3)).toBeNull();
});

/** A large document as main sends it: no bytes, and the version they stand for. */
function large(revision: number, version: number) {
  const facts = { id: DOC, filePath: null, fileName: 'Violet.pdf', pageCount: 2, dirty: true };
  const inParts = { version, byteLength: 300_000_000 };
  return { ...facts, bytes: new Uint8Array(0), inParts, revision };
}

it('Undo then Redo of a large document, answered by one refresh, leaves its pages markable', () => {
  useAppStore.setState({ sessions: [large(47, 1)] });
  const [open] = useAppStore.getState().sessions;
  const document = proxy();
  noteLoaded(DOC, open?.bytes ?? new Uint8Array(0), document);
  notePageShown(DOC, 1, document);

  applyPageMove(DOC, { map: [2, 1] });
  applyPageMove(DOC, { map: [2, 1] });
  expect([pagesLoaded(DOC), pageShown(DOC, 1)]).toEqual([null, null]);

  useAppStore.getState().replaceSession(large(49, 1));
  expect(useAppStore.getState().sessions[0]?.bytes).toBe(open?.bytes);
  expect(pagesLoaded(DOC)).toMatchObject({ revision: 49 });
  expect(pageShown(DOC, 1)).toEqual(pagesNow(DOC));
});

it('Undo alone does not: the pages on screen are of another version', () => {
  useAppStore.setState({ sessions: [large(57, 1)] });
  const document = proxy();
  noteLoaded(DOC, useAppStore.getState().sessions[0]?.bytes ?? new Uint8Array(0), document);
  notePageShown(DOC, 1, document);
  applyPageMove(DOC, { map: [2, 1] });
  useAppStore.getState().replaceSession(large(58, 2));
  expect([pagesLoaded(DOC), pageShown(DOC, 1)]).toEqual([null, null]);
});
