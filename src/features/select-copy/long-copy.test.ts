/**
 * Live QA 2026-12-27, D2. In a 500-page file Ctrl+A then Ctrl+C copied pages
 * 1 to 3, and a drag from page 1 to page 8 copied pages 5 to 8, with no
 * warning: the viewer only keeps the pages near the window in the DOM, and the
 * copy read the DOM. A selection is now two positions in the document and its
 * text is read from the file – and checked against it before it is handed over.
 */

import { describe, expect, it, vi } from 'vitest';
import { wholeDocument } from '../../lib/document-range';
import type { DocumentRange } from '../../lib/document-range';
import { PartialCopyError, selectedLetters, verifyCopy } from './copy-check';
import { pagesOfRange, slicesOnPage } from './document-range';
import { createSelectCopyEngine } from './engine';
import type { PageItemSource } from './engine';
import { classifyPage } from './page-classifier';
import type { PageInput } from './page-classifier';
import { copiedLinesFor } from './smart-text';
import { plainPage, selectWholePage } from './synthetic-pages';

const LINES_PER_PAGE = 30;

function transcript(pageCount: number): PageInput[] {
  return Array.from({ length: pageCount }, (_, index) =>
    plainPage(
      index + 1,
      Array.from({ length: LINES_PER_PAGE }, (__, line) => `${index + 1}:${line + 1} The witness.`)
    )
  );
}

function sourceOf(pages: readonly PageInput[]): PageItemSource {
  return {
    docId: 'doc-1',
    pageCount: pages.length,
    loadPage: (page) => {
      const input = pages[page - 1];
      return input === undefined
        ? Promise.reject(new RangeError(`No page ${page}`))
        : Promise.resolve(input);
    },
  };
}

describe('a selection is read from the file, not from the pages on screen', () => {
  it('copies all 500 pages of a Select All', async () => {
    const engine = createSelectCopyEngine(sourceOf(transcript(500)));
    const copied = await engine.copyText(wholeDocument(500));

    expect(copied).toMatchObject({ pages: 500, firstPage: 1, lastPage: 500 });
    expect(copied?.lines).toBe(500 * LINES_PER_PAGE);
    expect(copied?.text.startsWith('1:1 The witness.')).toBe(true);
    expect(copied?.text.endsWith('500:30 The witness.')).toBe(true);
    for (const page of [1, 4, 250, 500]) expect(copied?.text).toContain(`${page}:17 The witness.`);
  });

  it('copies from page 1 line 28 to page 8 line 2, with pages 1 to 4 in it', async () => {
    const pages = transcript(20);
    const engine = createSelectCopyEngine(sourceOf(pages));
    // Item 27 is line 28; item 1 on page 8 is line 2 (16 characters long).
    const range: DocumentRange = {
      start: { page: 1, itemIndex: 27, offset: 0 },
      end: { page: 8, itemIndex: 1, offset: 16 },
    };
    const copied = await engine.copyText(range);

    expect(copied?.text.startsWith('1:28 The witness. 1:29 The witness.')).toBe(true);
    expect(copied?.text.endsWith('8:1 The witness. 8:2 The witness.')).toBe(true);
    expect(copied).toMatchObject({ pages: 8, firstPage: 1, lastPage: 8 });
    expect(copied?.lines).toBe(3 + 6 * LINES_PER_PAGE + 2);
  });

  it('says which page of the selection it is reading', async () => {
    const engine = createSelectCopyEngine(sourceOf(transcript(40)));
    const onProgress = vi.fn();
    await engine.copyText(wholeDocument(40), onProgress);

    expect(onProgress).toHaveBeenCalledTimes(40);
    expect(onProgress).toHaveBeenLastCalledWith({ page: 40, of: 40 });
  });

  it('gives the menu the same whole text, and holds back marks past the page limit', async () => {
    const engine = createSelectCopyEngine(sourceOf(transcript(60)));
    const payload = await engine.selectionPayload(wholeDocument(60));

    expect(payload?.text.endsWith('60:30 The witness.')).toBe(true);
    expect(payload?.count.pages).toBe(60);
    expect(payload?.marksWithheld).toBe(true);
    expect(payload?.pages).toEqual([]);
  });

  it('counts the pages that have no words on them', async () => {
    const pages = transcript(3);
    pages[1] = plainPage(2, []);
    const copied = await createSelectCopyEngine(sourceOf(pages)).copyText(wholeDocument(3));

    expect(copied?.pagesWithoutText).toEqual([2]);
    expect(copied?.pages).toBe(3);
  });
});

describe('a copy that is not whole is refused', () => {
  it('rejects when a page of the selection cannot be read', async () => {
    const pages = transcript(6);
    const source = sourceOf(pages);
    const broken: PageItemSource = {
      ...source,
      loadPage: (page) =>
        page === 4
          ? Promise.reject(new Error('The page could not be read.'))
          : source.loadPage(page),
    };

    await expect(createSelectCopyEngine(broken).copyText(wholeDocument(6))).rejects.toThrow();
  });

  it('rejects a range that is not inside the document, rather than copying nothing', async () => {
    const engine = createSelectCopyEngine(sourceOf(transcript(3)));
    const outside: DocumentRange = {
      start: { page: 2, itemIndex: 0, offset: 0 },
      end: { page: 9, itemIndex: 0, offset: 5 },
    };

    await expect(engine.copyText(outside)).rejects.toThrow(RangeError);
    expect(() => pagesOfRange({ start: outside.end, end: outside.start }, 9)).toThrow(RangeError);
  });

  it('refuses text that is missing a page it should hold', () => {
    const selections = transcript(3).map((input) => selectWholePage(classifyPage(input)));
    const partial = copiedLinesFor(selections.slice(1));

    expect(() => verifyCopy(selections.slice(1), [1, 2, 3], partial)).toThrow(PartialCopyError);
  });

  it('refuses text that is short of the letters selected', () => {
    const selections = transcript(2).map((input) => selectWholePage(classifyPage(input)));
    const whole = copiedLinesFor(selections);
    const clipped = { ...whole, text: whole.text.slice(0, -20) };

    expect(() => verifyCopy(selections, [1, 2], clipped)).toThrow(/nothing was copied/);
    expect(verifyCopy(selections, [1, 2], whole).lines).toBe(2 * LINES_PER_PAGE);
    expect(selectedLetters(selections)).toBeGreaterThan(0);
  });
});

describe('cutting a range into its pages', () => {
  it('takes the tail of the first page, all of the middle and the head of the last', () => {
    const range: DocumentRange = {
      start: { page: 2, itemIndex: 1, offset: 3 },
      end: { page: 4, itemIndex: 0, offset: 2 },
    };

    expect(slicesOnPage(range, 2, [5, 5, 5])).toEqual([
      { itemIndex: 1, from: 3, to: 5 },
      { itemIndex: 2, from: 0, to: 5 },
    ]);
    expect(slicesOnPage(range, 3, [4, 0, 4])).toEqual([
      { itemIndex: 0, from: 0, to: 4 },
      { itemIndex: 2, from: 0, to: 4 },
    ]);
    expect(slicesOnPage(range, 4, [5, 5])).toEqual([{ itemIndex: 0, from: 0, to: 2 }]);
  });
});
