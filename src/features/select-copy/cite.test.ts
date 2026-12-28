import { describe, expect, it } from 'vitest';
import { citeForSelection, formatCite } from './cite';
import { classifyPage } from './page-classifier';
import {
  classifyConfirmed,
  condensedSheet,
  plainPage,
  pleadingPage,
  selectWholePage,
  selectWhere,
} from './synthetic-pages';

const TESTIMONY = [
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  'Q. Did you review the trust instrument before signing?',
  'A. I did not.',
  'Q. Did anyone read it to you?',
  'A. No one did.',
  'Q. And you signed it anyway?',
  'A. I signed where I was told to sign.',
];

function citeFor(pages: Parameters<typeof citeForSelection>[0], prefix?: string): string | null {
  return citeForSelection(pages, prefix).cite?.formatted ?? null;
}

describe('cite formatting', () => {
  it('writes the shapes a brief uses', () => {
    expect(formatCite({ startPage: 5, startLine: 10, endPage: 5, endLine: 15 })).toBe('(5:10-15)');
    expect(formatCite({ startPage: 5, startLine: 10, endPage: 5, endLine: 10 })).toBe('(5:10)');
    expect(formatCite({ startPage: 5, startLine: 10, endPage: 6, endLine: 2 })).toBe('(5:10-6:2)');
    expect(formatCite({ startPage: 12, startLine: null, endPage: 12, endLine: null })).toBe('(12)');
    expect(formatCite({ startPage: 12, startLine: null, endPage: 14, endLine: null })).toBe(
      '(12-14)'
    );
  });

  it('degrades to the page when only one end has a line number', () => {
    expect(formatCite({ startPage: 5, startLine: 10, endPage: 6, endLine: null })).toBe('(5:10-6)');
    expect(formatCite({ startPage: 5, startLine: null, endPage: 5, endLine: 15 })).toBe('(5:15)');
  });

  it('puts the document source label in front when one is set', () => {
    const range = { startPage: 5, startLine: 10, endPage: 5, endLine: 15 };
    expect(formatCite(range, 'Hollis Decl.')).toBe('(Hollis Decl. 5:10-15)');
    expect(formatCite(range, '  Hollis Decl.  ')).toBe('(Hollis Decl. 5:10-15)');
    expect(formatCite(range, '')).toBe('(5:10-15)');
    expect(formatCite({ startPage: 5, startLine: 10, endPage: 6, endLine: 2 }, 'Ex. 4')).toBe(
      '(Ex. 4 5:10-6:2)'
    );
  });
});

describe('cites from a selection', () => {
  it('cites the PRINTED page and the margin lines the selection spans', () => {
    const page = classifyConfirmed(pleadingPage({ page: 12, printed: 10, lines: TESTIMONY }));
    const selection = selectWhere(
      page,
      (text) => text.startsWith('Q. Did you') || text === 'A. No one did.'
    );

    expect(citeFor([selection])).toBe('(10:10-13)');
  });

  it('cites a single line as one number', () => {
    const page = classifyConfirmed(pleadingPage({ page: 12, printed: 10, lines: TESTIMONY }));
    const selection = selectWhere(page, (text) => text === 'A. I did not.');

    expect(citeFor([selection])).toBe('(10:11)');
  });

  it('cites across pages', () => {
    const first = classifyConfirmed(pleadingPage({ page: 12, printed: 10, lines: TESTIMONY }));
    const second = classifyConfirmed(
      pleadingPage({ page: 13, printed: 11, lines: ['', 'A. That is correct.'] })
    );
    const selection = [
      selectWhere(first, (text) => text.startsWith('Q. And you signed')),
      selectWhere(second, (text) => text === 'A. That is correct.'),
    ];

    expect(citeFor(selection)).toBe('(10:14-11:2)');
  });

  it('cites the page alone when the document has no margin numbers', () => {
    const page = classifyConfirmed(plainPage(12, ['A paragraph with no line numbers at all.'], 12));
    expect(citeFor([selectWholePage(page)])).toBe('(12)');
  });

  it('cites the mini-page of a condensed sheet, not the sheet', () => {
    const sheet = classifyPage(
      condensedSheet(3, [
        { number: 41, lines: ['alpha', 'alpha two'] },
        { number: 42, lines: ['bravo'] },
        { number: 43, lines: ['charlie'] },
        { number: 44, lines: ['delta'] },
      ])
    );
    const selection = selectWhere(sheet, (text) => text === 'bravo' || text === 'charlie');

    expect(citeFor([selection])).toBe('(42:1-43:1)');
  });

  // N4 of the 2026-12-27 live QA: a title page with no printed number got "no cite".
  it('counts the PDF pages, and says so, when the page prints no number', () => {
    const page = classifyPage(pleadingPage({ page: 12, lines: TESTIMONY }));
    const result = citeForSelection([selectWholePage(page)]);

    expect(result.cite?.formatted).toBe('(PDF page 12, lines 10-15)');
    expect(result.cite?.basis).toBe('pdf-page');
    expect(result.confidence).toBe('low');
  });

  it('never cites a printed number that no neighbouring page continues', () => {
    const page = classifyPage(plainPage(7, ['A paragraph from volume three.'], 412));
    const result = citeForSelection([selectWholePage(page)]);

    expect(page.classification.printedPageNumber).toBe(412);
    expect(result.cite?.formatted).toBe('(PDF page 7)');
    expect(result.confidence).toBe('low');
  });

  it('cites both ends by the PDF count when only one end has a confirmed number', () => {
    const first = classifyConfirmed(pleadingPage({ page: 12, printed: 10, lines: TESTIMONY }));
    const second = classifyPage(pleadingPage({ page: 13, lines: ['', 'A. That is correct.'] }));
    const selection = [
      selectWhere(first, (text) => text.startsWith('Q. And you signed')),
      selectWhere(second, (text) => text === 'A. That is correct.'),
    ];

    expect(citeFor(selection, 'Chen Depo.')).toBe(
      '(Chen Depo. PDF page 12, line 14 to page 13, line 2)'
    );
  });

  it('names the PDF count for whole pages too', () => {
    const range = { startPage: 3, startLine: null, endPage: 5, endLine: null };
    expect(formatCite(range, '', 'pdf-page')).toBe('(PDF pages 3-5)');
    expect(formatCite({ ...range, endPage: 3 }, '', 'pdf-page')).toBe('(PDF page 3)');
    expect(formatCite({ ...range, endPage: 3, startLine: 4, endLine: 4 }, '', 'pdf-page')).toBe(
      '(PDF page 3, line 4)'
    );
  });

  it('carries the source label into the formatted cite', () => {
    const page = classifyConfirmed(pleadingPage({ page: 12, printed: 10, lines: TESTIMONY }));
    const selection = selectWhere(page, (text) => text === 'A. I did not.');

    expect(citeFor([selection], 'Hollis Decl.')).toBe('(Hollis Decl. 10:11)');
  });
});
