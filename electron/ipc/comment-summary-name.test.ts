import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { summaryFileName } from './comment-summary-name';

describe('summaryFileName', () => {
  it('offers the PDF’s own folder and name, marked as the comments', () => {
    const session = {
      filePath: join('/cases', 'Ashford Lease.pdf'),
      fileName: 'Ashford Lease.pdf',
    };
    expect(summaryFileName(session, 'docx')).toBe(join('/cases', 'Ashford Lease – Comments.docx'));
    expect(summaryFileName(session, 'pdf')).toBe(join('/cases', 'Ashford Lease – Comments.pdf'));
  });

  it('gives an unsaved document a bare name the dialog places itself', () => {
    expect(summaryFileName({ filePath: null, fileName: 'Combined.PDF' }, 'docx')).toBe(
      'Combined – Comments.docx'
    );
    expect(summaryFileName({ filePath: null, fileName: '.pdf' }, 'pdf')).toBe(
      'Document – Comments.pdf'
    );
  });
});
