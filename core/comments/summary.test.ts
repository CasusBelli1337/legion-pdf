import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { CommentNote } from '@shared/types';
import { makeTestPdf } from '../ops/test-fixtures';
import { documentXmlOf } from '../export/verify';
import { acrobatCommentedPdf } from './acrobat-fixture.testkit';
import { addTextComment, buildCommentSummary } from './index';
import { docxSummaryRows, summaryDocx } from './summary-docx';
import { countLine, noteCell, summaryOf } from './summary-model';
import { summaryPdf } from './summary-pdf';

const NOW = new Date('2026-12-14T20:05:00Z');

function note(overrides: Partial<CommentNote>): CommentNote {
  return {
    id: '1-0',
    page: 1,
    at: { x: 72, y: 700 },
    kind: 'note',
    subtype: 'Text',
    boxes: [],
    text: 'A note',
    quote: null,
    author: 'Dana Whitlock',
    modified: '2026-12-01T18:30:00.000Z',
    created: '2026-12-01T18:25:00.000Z',
    replyTo: null,
    editable: true,
    ...overrides,
  };
}

const NOTES: CommentNote[] = [
  note({ id: '9-0', page: 2, text: 'Second page' }),
  note({ id: '4-0', page: 1, at: { x: 72, y: 300 }, text: 'Lower on page one' }),
  note({
    id: '5-0',
    page: 1,
    at: { x: 72, y: 600 },
    text: 'Higher on page one',
    quote: 'ten days',
  }),
  note({ id: '6-0', page: 1, replyTo: '5-0', text: 'Agreed', author: 'Daniel R. Ashford' }),
];

describe('summaryOf', () => {
  it('lists by page, then down the page, each comment followed by its replies', () => {
    const summary = summaryOf(NOTES, 'Ashford Lease.pdf', '', NOW);
    expect(summary.rows.map((row) => [row.page, row.note, row.reply])).toEqual([
      [1, 'Higher on page one', false],
      [1, 'Agreed', true],
      [1, 'Lower on page one', false],
      [2, 'Second page', false],
    ]);
    expect(summary.rows[0]?.quote).toBe('ten days');
    expect(summary.countLine).toBe('4 comments on 2 pages.');
    expect(summary.documentName).toBe('Ashford Lease.pdf');
  });

  it('keeps only what matches the filter and says so in the count line', () => {
    const summary = summaryOf(NOTES, 'x.pdf', 'ashford', NOW);
    expect(summary.rows.map((row) => row.note)).toEqual(['Agreed']);
    expect(summary.countLine).toBe('1 of 4 comments on 2 pages, those matching “ashford”.');
  });

  it('says plainly when there is nothing to list', () => {
    expect(countLine(0, 0, 0, '')).toBe('No comments in this document.');
    expect(summaryOf([], 'x.pdf', '', NOW).rows).toEqual([]);
    expect(countLine(1, 1, 1, '')).toBe('1 comment on 1 page.');
  });

  it('labels replies and empty notes in the note cell', () => {
    const [row] = summaryOf([note({ text: '' })], 'x.pdf', '', NOW).rows;
    expect(row && noteCell(row)).toBe('(no note)');
    expect(noteCell({ page: 1, quote: '', note: 'Yes', author: '', date: '', reply: true })).toBe(
      'Reply: Yes'
    );
  });
});

describe('summaryDocx', () => {
  it('writes one table row per comment plus the header, and the words themselves', async () => {
    const summary = summaryOf(
      [...NOTES, note({ id: '7-0', page: 3, text: 'Ask about 契約 – Zoë’s “closing” note' })],
      'Ashford Lease.pdf',
      '',
      NOW
    );
    const bytes = await summaryDocx(summary);
    const xml = await documentXmlOf(bytes);

    expect(await docxSummaryRows(bytes)).toBe(5);
    expect(xml).toContain('Ask about 契約 – Zoë’s “closing” note');
    expect(xml).toContain('Reply: Agreed');
    expect(xml).toContain('w:orient="landscape"');
    expect(xml).toContain('<w:tblHeader/>');
  });

  it('writes a document with no table when there are no comments', async () => {
    const bytes = await summaryDocx(summaryOf([], 'Empty.pdf', '', NOW));
    const xml = await documentXmlOf(bytes);
    expect(await docxSummaryRows(bytes)).toBe(0);
    expect(xml).toContain('No comments in this document.');
  });
});

describe('summaryPdf', () => {
  it('draws every row, and counts the characters its font cannot print', async () => {
    const summary = summaryOf(
      [note({ text: 'Ask about 契約 here' }), note({ id: '2-0', text: 'Zoë – fine' })],
      'Lease.pdf',
      '',
      NOW
    );
    const result = await summaryPdf(summary);
    expect(result.detail.rows).toBe(2);
    expect(result.detail.unprintable).toBe(2);
    expect(result.bytes.byteLength).toBeGreaterThan(0);
  });

  it('carries on over as many pages as it takes, and splits only a note taller than a page', async () => {
    const many = Array.from({ length: 80 }, (_, index) =>
      note({ id: `${index + 10}-0`, at: { x: 72, y: 700 - index }, text: `Comment ${index + 1}` })
    );
    const long = note({ id: '999-0', page: 9, text: Array(400).fill('very long note').join(' ') });
    const result = await summaryPdf(summaryOf([...many, long], 'Long.pdf', '', NOW));
    const reopened = await PDFDocument.load(result.bytes);

    expect(result.detail.rows).toBe(81);
    expect(reopened.getPageCount()).toBe(result.pagesOut);
    expect(result.pagesOut).toBeGreaterThanOrEqual(4);
  });

  it('is a valid one-page PDF when there are no comments', async () => {
    const result = await summaryPdf(summaryOf([], 'Empty.pdf', '', NOW));
    expect(result.detail.rows).toBe(0);
    expect((await PDFDocument.load(result.bytes)).getPageCount()).toBe(1);
  });
});

describe('buildCommentSummary', () => {
  it('summarizes the comments in the file, Acrobat’s and ours alike', async () => {
    const { bytes } = await acrobatCommentedPdf();
    const withOurs = await addTextComment(bytes, {
      page: 2,
      quads: [{ x: 72, y: 700, width: 100, height: 11 }],
      quote: 'Second page',
      text: 'Our note',
      author: 'Daniel R. Ashford',
    });
    const built = await buildCommentSummary(
      withOurs.bytes,
      { format: 'docx', filter: '', expectedRows: 8 },
      'Acrobat.pdf',
      NOW
    );
    expect(built.rows).toBe(8);
    expect(await docxSummaryRows(built.bytes)).toBe(8);
  });

  it('refuses when the document no longer has what the panel showed', async () => {
    const bytes = await makeTestPdf({ pages: [{ label: 'X', width: 612, height: 792 }] });
    await expect(
      buildCommentSummary(bytes, { format: 'pdf', filter: '', expectedRows: 3 }, 'x.pdf', NOW)
    ).rejects.toThrow(/now has 0 matching comments, not the 3/);
  });
});
