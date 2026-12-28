import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';

vi.mock('./pdfjs', () => ({ loadDocument: vi.fn() }));

import { loadDocument } from './pdfjs';
import { NoTextLayerError, extractDocumentText, pageBlock, resolveTextPages } from './extract-text';

const BYTES = new Uint8Array([1, 2, 3]);

interface FakeDoc {
  document: PDFDocumentProxy;
  requestedPages: number[];
  destroyed: () => boolean;
}

/** A pdfjs stand-in whose text content is dictated per page. */
function fakeDocument(
  pages: Record<number, string>,
  pageCount = Object.keys(pages).length
): FakeDoc {
  const requestedPages: number[] = [];
  let destroyed = false;
  const document = {
    numPages: pageCount,
    async getPage(page: number) {
      requestedPages.push(page);
      const text = pages[page] ?? '';
      return {
        async getTextContent() {
          return {
            items: text === '' ? [] : [{ str: text, hasEOL: true }, { str: 'not-text' }],
          };
        },
      };
    },
    loadingTask: {
      async destroy() {
        destroyed = true;
      },
    },
  };
  return {
    document: document as unknown as PDFDocumentProxy,
    requestedPages,
    destroyed: () => destroyed,
  };
}

beforeEach(() => {
  vi.mocked(loadDocument).mockReset();
});

describe('resolveTextPages', () => {
  it('reads the whole document when no range is given', () => {
    expect(resolveTextPages(undefined, 4)).toEqual([1, 2, 3, 4]);
  });

  it('normalises a hand-typed range: sorted, de-duplicated', () => {
    expect(resolveTextPages([5, 2, 2, 3], 10)).toEqual([2, 3, 5]);
  });

  it('fails loudly on a page outside the real document', () => {
    expect(() => resolveTextPages([1, 11], 10)).toThrow(/pages 1 through 10/);
    expect(() => resolveTextPages([0], 10)).toThrow(RangeError);
    expect(() => resolveTextPages([2.5], 10)).toThrow(RangeError);
    expect(() => resolveTextPages([-3], 10)).toThrow(RangeError);
  });

  it('fails loudly rather than returning an empty selection', () => {
    expect(() => resolveTextPages([], 10)).toThrow(/No pages selected/);
  });

  it('rejects a document that claims no pages', () => {
    expect(() => resolveTextPages(undefined, 0)).toThrow(RangeError);
  });
});

describe('pageBlock', () => {
  it('labels the page so Centurion can cite it', () => {
    expect(pageBlock(14, 'Some text')).toBe('[Page 14]\nSome text');
  });
});

describe('extractDocumentText', () => {
  it('extracts and labels every page of a whole document', async () => {
    const fake = fakeDocument({ 1: 'First page', 2: 'Second page' });
    vi.mocked(loadDocument).mockResolvedValue(fake.document);

    const result = await extractDocumentText(BYTES);

    expect(result.pages).toEqual([1, 2]);
    expect(result.text).toBe('[Page 1]\nFirst page\n\n[Page 2]\nSecond page');
    expect(result.charsPerPage).toEqual(['First page'.length, 'Second page'.length]);
    expect(fake.destroyed()).toBe(true);
  });

  it('reads only the requested pages when a range is given', async () => {
    const fake = fakeDocument({ 1: 'One', 2: 'Two', 3: 'Three', 4: 'Four' });
    vi.mocked(loadDocument).mockResolvedValue(fake.document);

    const result = await extractDocumentText(BYTES, [2, 3]);

    expect(fake.requestedPages).toEqual([2, 3]);
    expect(result.pages).toEqual([2, 3]);
    expect(result.text).toBe('[Page 2]\nTwo\n\n[Page 3]\nThree');
  });

  it('validates the window before reading anything, so it can never collapse silently', async () => {
    const fake = fakeDocument({ 1: 'One', 2: 'Two' });
    vi.mocked(loadDocument).mockResolvedValue(fake.document);

    await expect(extractDocumentText(BYTES, [3, 9])).rejects.toThrow(/pages 1 through 2/);
    expect(fake.requestedPages).toEqual([]);
    expect(fake.destroyed()).toBe(true);
  });

  it('refuses an empty selection rather than sending an empty prompt', async () => {
    const fake = fakeDocument({ 1: 'One' });
    vi.mocked(loadDocument).mockResolvedValue(fake.document);

    await expect(extractDocumentText(BYTES, [])).rejects.toThrow(/No pages selected/);
    expect(fake.requestedPages).toEqual([]);
  });

  it('reports an image-only selection as needing OCR, not as an empty answer', async () => {
    const fake = fakeDocument({ 1: '', 2: '' });
    vi.mocked(loadDocument).mockResolvedValue(fake.document);

    await expect(extractDocumentText(BYTES)).rejects.toBeInstanceOf(NoTextLayerError);
    await expect(extractDocumentText(BYTES)).rejects.toThrow(/Use Recognize text \(OCR\) first/);
  });

  it('keeps a partially scanned document, and counts the blank pages', async () => {
    const fake = fakeDocument({ 1: 'Readable', 2: '' });
    vi.mocked(loadDocument).mockResolvedValue(fake.document);

    const result = await extractDocumentText(BYTES);

    expect(result.charsPerPage).toEqual([8, 0]);
    expect(result.text).toBe('[Page 1]\nReadable\n\n[Page 2]\n');
  });
});

// Red team round 4 (M): Centurion was sent hidden text unlabelled and the text
// under pending redaction marks.
describe('what Centurion is sent of hidden and marked text', () => {
  function placedDocument(): PDFDocumentProxy {
    const at = (str: string, y: number) => ({
      str,
      hasEOL: true,
      transform: [12, 0, 0, 12, 72, y],
      width: str.length * 6,
      height: 12,
    });
    return {
      numPages: 1,
      getPage: async () => ({
        getTextContent: async () => ({
          items: [at('Visible line', 700), at('ZQX white note', 650), at('Perrin Vale', 600)],
        }),
      }),
      loadingTask: { destroy: async () => undefined },
    } as unknown as PDFDocumentProxy;
  }

  it('labels hidden text and never sends text under a pending mark', async () => {
    vi.mocked(loadDocument).mockResolvedValue(placedDocument());
    const extracted = await extractDocumentText(BYTES, undefined, {
      unseen: new Map([[1, [{ x: 70, y: 647, width: 200, height: 14 }]]]),
      withheld: new Map([[1, [{ x: 70, y: 597, width: 200, height: 14 }]]]),
    });
    expect(extracted.text).toContain('Visible line');
    expect(extracted.text).toContain('[hidden text: ZQX white note]');
    expect(extracted.text).not.toContain('Perrin Vale');
    expect(extracted.text).toContain('[marked for redaction – not sent]');
  });

  // Live QA 2026-12-27: a marked account number inside a longer line was sent,
  // because the line is one piece of text and only a little of it was marked.
  it('withholds a whole line when a mark covers only a number inside it', async () => {
    const line = 'My Social Security number is 987-65-4329 and it is private.';
    const document = {
      numPages: 1,
      getPage: async () => ({
        getTextContent: async () => ({
          items: [
            {
              str: 'Line above stays',
              hasEOL: true,
              transform: [12, 0, 0, 12, 72, 620],
              width: 96,
              height: 12,
            },
            {
              str: line,
              hasEOL: true,
              transform: [12, 0, 0, 12, 72, 600],
              width: line.length * 6,
              height: 12,
            },
            {
              str: 'Line below stays',
              hasEOL: true,
              transform: [12, 0, 0, 12, 72, 580],
              width: 96,
              height: 12,
            },
            {
              str: 'SIDEWAYS 0048221977356',
              hasEOL: true,
              transform: [0, 12, -12, 0, 30, 300],
              width: 132,
              height: 12,
            },
          ],
        }),
      }),
      loadingTask: { destroy: async () => undefined },
    } as unknown as PDFDocumentProxy;
    vi.mocked(loadDocument).mockResolvedValue(document);
    // The mark is only as wide as the number: characters 29 to 40 of the line.
    const extracted = await extractDocumentText(BYTES, undefined, {
      withheld: new Map([[1, [{ x: 72 + 29 * 6, y: 598, width: 11 * 6, height: 14 }]]]),
    });
    expect(extracted.text).not.toContain('987-65-4329');
    expect(extracted.text).not.toContain('Social Security');
    expect(extracted.text).toContain('Line above stays');
    expect(extracted.text).toContain('Line below stays');
    // Turned text on a marked page cannot be placed, so it is held back too.
    expect(extracted.text).not.toContain('0048221977356');
    expect(extracted.text).toContain('[marked for redaction – not sent]');
  });
});
