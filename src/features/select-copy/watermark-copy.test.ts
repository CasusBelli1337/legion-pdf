import { describe, expect, it } from 'vitest';
import type { DocumentRange } from './contract';
import { createSelectCopyEngine } from './engine';
import type { PageInput } from './page-classifier';
import { pleadingPage } from './synthetic-pages';

/** CONFIDENTIAL from corner to corner, written after the page's own text as the app writes it. */
const MARK = {
  str: 'CONFIDENTIAL',
  transform: [50.9, 50.9, -50.9, 50.9, 130, 170],
  width: 520,
  height: 72,
};

function pages(mark: typeof MARK | null): PageInput[] {
  return [1, 2, 3, 4].map((page) => {
    const input = pleadingPage({
      page,
      printed: page,
      lines: Array.from({ length: 28 }, (_unused, line) => `${page}.${line + 1} the orchard gate`),
    });
    return mark === null ? input : { ...input, items: [...input.items, mark] };
  });
}

/** "Select all": past the end of the last page means to its end. */
const EVERYTHING: DocumentRange = {
  start: { page: 1, itemIndex: 0, offset: 0 },
  end: { page: 4, itemIndex: 10_000, offset: 0 },
};

function engineFor(mark: typeof MARK | null) {
  const inputs = pages(mark);
  const loadPage = (page: number): Promise<PageInput> => {
    const input = inputs[page - 1];
    return input === undefined ? Promise.reject(new RangeError('no page')) : Promise.resolve(input);
  };
  return createSelectCopyEngine({ docId: 'doc', pageCount: inputs.length, loadPage });
}

describe('copying from a watermarked pleading', () => {
  it('copies and cites exactly what the page says without the watermark', async () => {
    const copied = await engineFor(MARK).selectionPayload(EVERYTHING);
    const expected = await engineFor(null).selectionPayload(EVERYTHING);

    expect(copied?.text).toContain('1.1 the orchard gate');
    expect(copied?.text).toContain('4.28 the orchard gate');
    expect(copied?.text).not.toContain('CONFIDENTIAL');
    expect(copied?.text).toBe(expected?.text);
    expect(copied?.cite?.formatted).toBe('(1:1-4:28)');
  });

  it('tells the viewer which run it is, so a drag can start on the words beneath it', async () => {
    const { items } = await engineFor(MARK).classifyPage(2);
    expect(items.filter((item) => item.role === 'watermark')).toHaveLength(1);
    expect(items.at(-1)?.role).toBe('watermark');
  });
});
