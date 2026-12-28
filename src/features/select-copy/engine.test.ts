import { describe, expect, it } from 'vitest';
import { createSelectCopyEngine } from './engine';
import type { PageItemSource, SelectionPayload } from './engine';
import type { SelectedRun } from './dom-selection';
import { condensedSheet, pleadingPage, plainPage } from './synthetic-pages';
import type { PageInput } from './page-classifier';

const HEADER = 'ASHFORD v. ASHFORD — DEPOSITION OF DANIEL ASHFORD';

const TESTIMONY = [
  'Q. Did you review the trust instrument before signing it?',
  'A. I did not read the whole document, only the signa-',
  'ture page that Mr. Pemberton put in front of me.',
  'Q. And no one read the rest of it to you?',
  'A. No one did.',
];

/** Cover, index, then six pleading pages printed 1-6. */
function depositionPages(): PageInput[] {
  return [
    plainPage(1, ['DEPOSITION OF DANIEL ASHFORD']),
    plainPage(2, ['INDEX OF EXAMINATION']),
    ...[3, 4, 5, 6, 7, 8].map((page) =>
      pleadingPage({
        page,
        printed: page - 2,
        lines: TESTIMONY.map((line) => `${line} (sheet ${page})`),
        header: HEADER,
        bates: `ASHFORD00012${page}`,
      })
    ),
  ];
}

function sourceOf(pages: readonly PageInput[]): PageItemSource & { reads: number } {
  const source = {
    docId: 'doc-1',
    pageCount: pages.length,
    reads: 0,
    loadPage(page: number): Promise<PageInput> {
      source.reads += 1;
      const input = pages[page - 1];
      if (input === undefined) throw new RangeError(`No page ${page}`);
      return Promise.resolve(input);
    },
  };
  return source;
}

function runsForLines(page: PageInput, matching: (text: string) => boolean): SelectedRun[] {
  return page.items
    .map((item, itemIndex) => ({ item, itemIndex }))
    .filter((entry) => matching(entry.item.str))
    .map((entry) => ({
      page: page.page,
      itemIndex: entry.itemIndex,
      from: 0,
      to: entry.item.str.length,
    }));
}

/** A pdf.js text transform: a b c d e f. */
type Matrix = [number, number, number, number, number, number];

/**
 * A pleading line with pdf.js's spacer between the margin number and the
 * words, and a drag that runs through both, as one does down the page.
 */
function withSpacerBeside(page: PageInput | undefined, startsWith: string) {
  const lineIndex = page?.items.findIndex((item) => item.str.startsWith(startsWith)) ?? -1;
  const line = page?.items[lineIndex];
  if (page === undefined || line === undefined) throw new Error('fixture');
  const [size, , , , left, baseline] = line.transform as Matrix;
  const blank = {
    str: ' ',
    transform: [size, 0, 0, size, left - 20, baseline],
    width: 18,
    height: size,
  };
  const runs: SelectedRun[] = [
    { page: page.page, itemIndex: lineIndex, from: 0, to: line.str.length },
    { page: page.page, itemIndex: page.items.length, from: 0, to: 1 },
  ];
  return { page: { ...page, items: [...page.items, blank] }, runs, left };
}

async function payloadFor(
  pages: readonly PageInput[],
  runs: SelectedRun[],
  prefix = ''
): Promise<SelectionPayload | null> {
  const engine = createSelectCopyEngine(sourceOf(pages));
  engine.setCitePrefix(prefix);
  return engine.selectionPayload(runs);
}

describe('the engine end to end', () => {
  it('classifies a page and reports the printed number, not the PDF index', async () => {
    const engine = createSelectCopyEngine(sourceOf(depositionPages()));
    const classification = await engine.classifyPage(5);

    expect(classification.page).toBe(5);
    expect(classification.printedPageNumber).toBe(3);
    expect(classification.printedNumberConfidence).toBe('high');
    expect(classification.lineNumberColumns).toHaveLength(1);
  });

  it('copies flowing body text and leaves the furniture behind', async () => {
    const pages = depositionPages();
    const page = pages[4];
    if (page === undefined) throw new Error('fixture');
    const payload = await payloadFor(
      pages,
      runsForLines(page, (text) => text.startsWith('Q. Did you') || text.startsWith('A. I did not'))
    );

    expect(payload?.text).toBe(
      'Q. Did you review the trust instrument before signing it? (sheet 5)\n' +
        'A. I did not read the whole document, only the signa- (sheet 5)'
    );
    expect(payload?.text).not.toContain(HEADER);
    expect(payload?.text).not.toContain('ASHFORD00012');
  });

  it('cites the printed page and the margin lines', async () => {
    const pages = depositionPages();
    const page = pages[4];
    if (page === undefined) throw new Error('fixture');
    const payload = await payloadFor(
      pages,
      runsForLines(page, (text) => text.startsWith('Q.') || text.startsWith('A.'))
    );

    expect(payload?.cite?.formatted).toBe('(3:1-5)');
    expect(payload?.citeConfidence).toBe('high');
  });

  it('puts the document source label in the cite it hands the clipboard', async () => {
    const pages = depositionPages();
    const page = pages[4];
    if (page === undefined) throw new Error('fixture');
    const payload = await payloadFor(
      pages,
      runsForLines(page, (text) => text.startsWith('A. No one did')),
      'Ashford Depo.'
    );

    expect(payload?.cite?.formatted).toBe('(Ashford Depo. 3:5)');
  });

  it('hands back one merged rectangle per line for highlight and redact', async () => {
    const pages = depositionPages();
    const page = pages[4];
    if (page === undefined) throw new Error('fixture');
    const payload = await payloadFor(
      pages,
      runsForLines(page, (text) => text.startsWith('Q. Did you') || text.startsWith('A. I did not'))
    );

    expect(payload?.pages).toHaveLength(1);
    expect(payload?.pages[0]?.page).toBe(5);
    expect(payload?.pages[0]?.quads).toHaveLength(2);
  });

  it('starts a line’s box at its words, not at the blank beside the line number', async () => {
    const pages = depositionPages();
    const { page, runs, left } = withSpacerBeside(pages[4], 'A. I did not');
    const payload = await payloadFor([...pages.slice(0, 4), page, ...pages.slice(5)], runs);

    expect(payload?.pages[0]?.quads).toHaveLength(1);
    expect(payload?.pages[0]?.quads[0]?.x).toBeCloseTo(left);
  });

  it('reads each page once however many times it is classified', async () => {
    const source = sourceOf(depositionPages());
    const engine = createSelectCopyEngine(source);
    await engine.classifyPage(5);
    const after = source.reads;
    await engine.classifyPage(5);
    await engine.classifyPage(5);

    expect(source.reads).toBe(after);
  });

  it('refuses a page outside the document rather than returning an empty one', async () => {
    const engine = createSelectCopyEngine(sourceOf(depositionPages()));
    await expect(engine.classifyPage(99)).rejects.toThrow(/outside this document/);
  });

  it('returns nothing for a selection that touched no body text', async () => {
    const pages = depositionPages();
    const page = pages[4];
    if (page === undefined) throw new Error('fixture');
    const payload = await payloadFor(
      pages,
      runsForLines(page, (text) => text === HEADER)
    );

    expect(payload).toBeNull();
  });

  // The 2026-08-20 Ashford bug: a drag across a page break sweeps up every span
  // between anchor and focus in document order — page 2's footer title
  // included — and the footer's first line rode into the clipboard because it
  // sat just above the strict footer band.
  it('drops the footer a cross-page drag swept up, and cites the real lines', async () => {
    const footer = [
      'DECLARATION OF MARGARET C. VANCE IN SUPPORT OF',
      'MOTION FOR DETERMINATION OF CLAIM OF PRIVILEGE',
    ];
    const pages = [1, 2, 3].map((page) =>
      pleadingPage({
        page,
        printed: page,
        lines: Array.from({ length: 28 }, (_, index) => `line ${index + 1} on page ${page}`),
        footer,
      })
    );
    const [, second, third] = pages;
    if (second === undefined || third === undefined) throw new Error('fixture');
    const runs = [
      ...runsForLines(
        second,
        (text) => /^line 2[5-8] on page 2$/.test(text) || footer.includes(text)
      ),
      ...runsForLines(third, (text) => /^line [12] on page 3$/.test(text)),
    ];
    const payload = await payloadFor(pages, runs);

    expect(payload?.text).toBe(
      'line 25 on page 2 line 26 on page 2 line 27 on page 2 line 28 on page 2 ' +
        'line 1 on page 3 line 2 on page 3'
    );
    expect(payload?.text).not.toContain('DECLARATION');
    expect(payload?.cite?.formatted).toBe('(2:25-3:2)');
  });

  it('cites a condensed sheet by its mini-page number', async () => {
    const sheets = [1, 2].map((sheet) =>
      condensedSheet(sheet, [
        { number: (sheet - 1) * 4 + 41, lines: ['alpha line'] },
        { number: (sheet - 1) * 4 + 42, lines: ['bravo line'] },
        { number: (sheet - 1) * 4 + 43, lines: ['charlie line'] },
        { number: (sheet - 1) * 4 + 44, lines: ['delta line'] },
      ])
    );
    const sheet = sheets[1];
    if (sheet === undefined) throw new Error('fixture');
    const payload = await payloadFor(
      sheets,
      runsForLines(sheet, (text) => text === 'bravo line')
    );

    expect(payload?.text).toBe('bravo line');
    expect(payload?.cite?.formatted).toBe('(46:1)');
    expect(payload?.citeConfidence).toBe('high');
  });
});
