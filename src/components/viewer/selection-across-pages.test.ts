/**
 * After an Undo that moves pages, one page can be redrawn while the next still shows
 * its old words. A selection over both holds positions in a text that is gone, so
 * however it was made it must never become a redaction mark. Found in review, 2026-12-28.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAppStore } from '@renderer/app/store';
import {
  forgetPage,
  noteLoaded,
  notePageShown,
  pagesLoaded,
  pagesNow,
  textShown,
} from '../../features/page-moves/pages-now';
import { wholeDocument } from '../../lib/document-range';
import type { PDFDocumentProxy } from '../../lib/pdfjs';
import {
  documentSelection,
  holdSelection,
  releaseSelection,
  selectionReadOn,
} from './selection-model';
import { onSelectionChange, settle, type Tracker } from './use-document-selection';

const DOC = 'violet';
const PAGES = 4;
const LENGTH = 12;

/** One line of text per page, as the text layer leaves it. */
const lines = Array.from({ length: PAGES }, (_, index) => {
  const text = { nodeType: 3, page: index + 1, textContent: 'x'.repeat(LENGTH) };
  const span = {
    nodeType: 1,
    firstChild: text,
    textContent: text.textContent,
    getAttribute: (name: string) => (name === 'data-page' ? String(index + 1) : '0'),
    classList: { contains: () => false },
    contains: (node: unknown) => node === text,
    closest: () => span,
  };
  return { span, text: Object.assign(text, { parentElement: span }) };
});

/** The browser's selection, from inside page `from`'s line to inside page `to`'s. */
function select(from: number, to: number): void {
  const [first, last] = [lines[from - 1]?.text, lines[to - 1]?.text];
  const range = {
    startContainer: first,
    startOffset: 2,
    endContainer: last,
    endOffset: 6,
    intersectsNode: ({ firstChild }: { firstChild: { page: number } }) =>
      firstChild.page >= from && firstChild.page <= to,
  };
  vi.stubGlobal('getSelection', () => ({
    isCollapsed: false,
    rangeCount: 1,
    anchorNode: first,
    anchorOffset: 2,
    focusNode: last,
    focusOffset: 6,
    getRangeAt: () => range,
  }));
}

function tracker(): Tracker {
  const container = {
    contains: () => true,
    querySelectorAll: () => lines.map(({ span }) => span),
  } as unknown as HTMLElement;
  return { container, docId: DOC, pageCount: PAGES, gesture: null, keyUntil: 0 };
}

/** Presses on `from` and lets the button go on `to`. */
function drag(from: number, to: number): void {
  const at = tracker();
  const gesture = { onPages: true, anchor: null, extending: null, read: textShown(DOC, from) };
  at.gesture = gesture;
  select(from, to);
  onSelectionChange(at);
  settle(at, gesture);
}

function shiftArrow(from: number, to: number): void {
  select(from, to);
  onSelectionChange({ ...tracker(), keyUntil: performance.now() + 60_000 });
}

/** Undo has moved the pages; those in `redrawn` show it, the others their old words. */
function undone(redrawn: readonly number[]): void {
  const old = {} as PDFDocumentProxy;
  const today = {} as PDFDocumentProxy;
  const bytes = new Uint8Array([2]);
  const facts = { filePath: null, fileName: 'Violet.pdf', pageCount: PAGES, dirty: true };
  useAppStore.setState({ sessions: [{ id: DOC, bytes, revision: 2, ...facts }] });
  noteLoaded(DOC, bytes, today);
  for (let page = 1; page <= PAGES; page += 1)
    notePageShown(DOC, page, redrawn.includes(page) ? today : old);
}

beforeEach(() => releaseSelection(DOC));
afterEach(() => {
  vi.unstubAllGlobals();
  useAppStore.setState({ sessions: [] });
  for (let page = 1; page <= PAGES; page += 1) forgetPage(DOC, page);
});

const WAYS: [string, (from: number, to: number) => void][] = [
  ['a drag', drag],
  ['Shift and an arrow', shiftArrow],
];

it.each(WAYS)('%s over pages that are all redrawn can be marked', (_name, make) => {
  undone([1, 2, 3, 4]);
  make(1, 3);
  expect(documentSelection(DOC)).toMatchObject({ start: { page: 1 }, end: { page: 3 } });
  expect(selectionReadOn(DOC)).toEqual(pagesNow(DOC));
});

it.each(WAYS)('%s cannot, when any page it touches still shows its old words', (_name, make) => {
  for (const redrawn of [
    [1, 2],
    [2, 3],
    [1, 3],
  ]) {
    undone(redrawn);
    make(1, 3);
    // Held all the same: it can be copied.
    expect(documentSelection(DOC)).toMatchObject({ start: { page: 1 }, end: { page: 3 } });
    expect(selectionReadOn(DOC)).toBeNull();
  }
});

it.each(WAYS)('%s is not held back by an old page it does not touch', (_name, make) => {
  undone([1, 2, 3]);
  make(1, 3);
  expect(selectionReadOn(DOC)).toEqual(pagesNow(DOC));
});

it('Select All of a long document can be marked, though most of its pages were never drawn', () => {
  undone([1, 2, 3, 4]);
  holdSelection(DOC, wholeDocument(60), pagesLoaded(DOC));
  expect(selectionReadOn(DOC)).toEqual(pagesNow(DOC));
  undone([1, 2, 4]);
  holdSelection(DOC, wholeDocument(60), pagesLoaded(DOC));
  expect(selectionReadOn(DOC)).toBeNull();
});

it.each(WAYS)('%s cannot, when an end is on a page not known to be drawn', (_name, make) => {
  undone([1, 2, 3, 4]);
  forgetPage(DOC, 3);
  make(1, 3);
  expect(selectionReadOn(DOC)).toBeNull();
});
