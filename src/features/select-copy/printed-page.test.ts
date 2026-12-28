/**
 * Live QA 2026-12-27, D1 and D3. A deposition numbered "Page 2" at the top
 * right, with the court reporter's phone number in the footer, was cited
 * "(408:1)": the area code was read as the page number. A transcript numbered
 * at the top right alone got "no cite". Both are pinned here, along with the
 * rule that replaced the guess: a number is cited only when the pages around it
 * continue it, and otherwise the cite counts PDF pages and says so.
 */

import { describe, expect, it } from 'vitest';
import { createSelectCopyEngine } from './engine';
import type { PageItemSource } from './engine';
import type { SelectedRun } from './dom-selection';
import { positionItems } from './item-geometry';
import { classifyPage } from './page-classifier';
import type { PageInput } from './page-classifier';
import { pageNumberCandidates } from './margin-numbers';
import { settlePrintedNumber } from './printed-page';
import { LETTER, pageOf, transcriptPage } from './synthetic-pages';
import type { Placed } from './synthetic-pages';

const REPORTER = ['BAY', 'AREA', 'COURT', 'REPORTERS', '(408)', '555-0199'];

function testimony(page: number): string[] {
  return Array.from(
    { length: 25 },
    (_, index) => `Page ${page} line ${index + 1} of the testimony`
  );
}

function deposition(topRight: (page: number) => string | undefined): PageInput[] {
  return [1, 2, 3].map((page) => {
    const label = topRight(page);
    return transcriptPage({
      page,
      lines: testimony(page),
      footerWords: REPORTER,
      ...(label === undefined ? {} : { topRight: label }),
    });
  });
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

function runsFor(page: PageInput, matching: (text: string) => boolean): SelectedRun[] {
  return page.items.flatMap((item, itemIndex) =>
    matching(item.str) ? [{ page: page.page, itemIndex, from: 0, to: item.str.length }] : []
  );
}

async function citeOf(pages: readonly PageInput[], runs: SelectedRun[]) {
  const payload = await createSelectCopyEngine(sourceOf(pages)).selectionPayload(runs);
  return { cite: payload?.cite?.formatted, basis: payload?.cite?.basis };
}

function marginValues(placed: readonly Placed[], page = 2): number[] {
  const input = pageOf(page, placed);
  return pageNumberCandidates(positionItems(input.items), LETTER, page, []).map(
    (candidate) => candidate.value
  );
}

describe('D1: the reporter’s area code is not the page number', () => {
  it('cites the page printed at the top right, never (408:1)', async () => {
    const pages = deposition((page) => `Page ${page}`);
    const second = pages[1] as PageInput;
    const result = await citeOf(
      pages,
      runsFor(second, (text) => text === 'Page 2 line 1 of the testimony')
    );

    expect(result).toEqual({ cite: '(2:1)', basis: 'printed' });
  });

  it('cites a selection that runs from page 1 into page 2', async () => {
    const pages = deposition((page) => `Page ${page}`);
    const [first, second] = pages as [PageInput, PageInput];
    const runs = [
      ...runsFor(first, (text) => /^Page 1 line 2[45] /.test(text)),
      ...runsFor(second, (text) => /^Page 2 line [123] /.test(text)),
    ];

    expect((await citeOf(pages, runs)).cite).toBe('(1:24-2:3)');
  });

  it('offers no candidate from a phone number, with or without the page number above', () => {
    const page = classifyPage(deposition(() => undefined)[1] as PageInput);

    expect(page.numberCandidates).toEqual([]);
    expect(page.classification.printedPageNumber).toBeNull();
  });

  it('counts PDF pages, in words, when the page prints no number of its own', async () => {
    const pages = deposition(() => undefined);
    const second = pages[1] as PageInput;
    const result = await citeOf(
      pages,
      runsFor(second, (text) => /^Page 2 line [34] /.test(text))
    );

    expect(result).toEqual({ cite: '(PDF page 2, lines 3-4)', basis: 'pdf-page' });
  });
});

describe('D3: a transcript numbered at the top right gets page:line', () => {
  it('reads a bare number above line 1', async () => {
    const pages = deposition((page) => String(40 + page));
    const first = pages[0] as PageInput;
    const result = await citeOf(
      pages,
      runsFor(first, (text) => /^Page 1 line [34] /.test(text))
    );

    expect(result).toEqual({ cite: '(41:3-4)', basis: 'printed' });
  });

  it('keeps the top number out of the copied text', () => {
    const page = classifyPage(deposition((each) => String(40 + each))[0] as PageInput);
    const number = page.positioned.find((item) => item.item.str === '41');

    expect(page.roles.get(number?.itemIndex ?? -1)).toBe('header');
    expect(page.classification.printedNumberBand).toBe('top');
  });
});

describe('numbers in a margin that are part of something else', () => {
  const FOOT = 30;
  const words = (texts: readonly string[], y = FOOT): Placed[] =>
    texts.map((text, index) => ({ text, x: 100 + index * 60, y, size: 10 }));

  it.each([
    ['a phone number', ['(408)', '555-0199']],
    ['a date', ['December', '27,', '2026']],
    ['a case number', ['Case', 'No.', '5']],
    ['a Bates number', ['NAK', '0201']],
    ['a zero-padded Bates number standing alone', ['0201']],
    ['a street address', ['1200', 'Cannery', 'Row']],
    ['a firm document id', ['4871-2233-9981.1']],
    ['a document id that ends in a short number', ['12345-0001']],
    ['a number range', ['10', '-', '12']],
  ])('does not read %s as a page number', (_, texts) => {
    // 55 pt apart at 10 pt type: one stretch of text, as the words of a footer are.
    const placed = texts.map((text, index) => ({ text, x: 100 + index * 14, y: FOOT, size: 10 }));
    expect(marginValues(placed)).toEqual([]);
  });

  it('still reads the forms a page number takes', () => {
    expect(marginValues(words(['2']))).toEqual([2]);
    expect(marginValues([{ text: 'Page 2 of 14', x: 280, y: FOOT }])).toEqual([2]);
    expect(marginValues([{ text: 'OPPOSITION TO MOTION TO STRIKE - 2', x: 150, y: FOOT }])).toEqual(
      [2]
    );
    expect(marginValues([{ text: 'Deposition of A. Nakashima Page 2', x: 150, y: 760 }])).toEqual([
      2,
    ]);
  });

  it('reads a number between dashes of any length', () => {
    expect(marginValues(words(['- 2 -']))).toEqual([2]);
    expect(marginValues(words(['\u2013 2 \u2013']))).toEqual([2]);
    expect(marginValues(words(['\u2014 2 \u2014']))).toEqual([2]);
  });

  it('reads a number set apart from the title beside it by a wide blank', () => {
    const placed: Placed[] = [
      { text: 'NAKASHIMA v. BRIGHTWATER', x: 72, y: 760, size: 10 },
      { text: '2', x: 530, y: 760, size: 10 },
    ];
    expect(marginValues(placed)).toEqual([2]);
  });
});

describe('a number is trusted only when the numbering runs on', () => {
  const candidate = (value: number, band: 'top' | 'bottom' = 'bottom') => ({
    value,
    band,
    labelled: false,
    itemIndices: [],
    score: 0,
  });

  it('is not confirmed by a neighbour that prints the next number in the OTHER margin', () => {
    const nearby = new Map([
      [4, [candidate(4, 'top')]],
      [5, [candidate(5, 'bottom')]],
    ]);
    expect(settlePrintedNumber(4, nearby).confidence).toBe('low');
  });

  it('picks the candidate the neighbours continue over a likelier-looking stray', () => {
    const stray = { ...candidate(9), score: -5 };
    const nearby = new Map([
      [4, [stray, candidate(112, 'top')]],
      [5, [candidate(113, 'top')]],
    ]);
    expect(settlePrintedNumber(4, nearby)).toMatchObject({ value: 112, confidence: 'high' });
  });

  it('believes a one-page file only when the page calls the number a page number', () => {
    const labelled = { ...candidate(41, 'top'), labelled: true };
    expect(settlePrintedNumber(1, new Map([[1, [labelled]]])).confidence).toBe('high');
    expect(settlePrintedNumber(1, new Map([[1, [candidate(41, 'top')]]])).confidence).toBe('low');
  });
});
