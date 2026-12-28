import { describe, expect, it } from 'vitest';
import type { CommentSummaryResult } from '@shared/types';
import { exportCommentSummary, summaryReceipt } from './summary-export';
import type { SummaryDeps, SummaryRequest } from './summary-export';

const REQUEST: SummaryRequest = { docId: 'doc-1', format: 'docx', filter: '', rows: 12 };

function recorder(answer: () => Promise<CommentSummaryResult>) {
  const log: string[] = [];
  const deps: SummaryDeps = {
    exportSummary: (docId, request) => {
      log.push(`export ${docId} ${request.format} ${request.rows}`);
      return answer();
    },
    setBusy: (message) => log.push(`busy ${message ?? 'off'}`),
    setNotice: (message) => log.push(`notice ${message}`),
    setError: (message) => log.push(`error ${message}`),
  };
  return { deps, log };
}

describe('summaryReceipt', () => {
  it('says what was saved, how many, and where', () => {
    const receipt = summaryReceipt({
      path: 'C:\\Cases\\Ashford – Comments.docx',
      format: 'docx',
      rows: 12,
      bytes: 9000,
      unprintable: 0,
    });
    expect(receipt).toBe(
      'Saved the Word summary of 12 comments to C:\\Cases\\Ashford – Comments.docx.'
    );
  });

  it('owns up to characters the PDF could not print, and where to get them', () => {
    const receipt = summaryReceipt({
      path: '/c/s.pdf',
      format: 'pdf',
      rows: 1,
      bytes: 900,
      unprintable: 3,
    });
    expect(receipt).toContain('PDF summary of 1 comment');
    expect(receipt).toContain('3 characters');
    expect(receipt).toContain('the Word summary keeps them');
  });
});

describe('exportCommentSummary', () => {
  it('shows it is working, then leaves the receipt in the footer', async () => {
    const { deps, log } = recorder(() =>
      Promise.resolve({ path: '/c/s.docx', format: 'docx', rows: 12, bytes: 1, unprintable: 0 })
    );
    const outcome = await exportCommentSummary(REQUEST, deps);

    expect(outcome).toMatchObject({ kind: 'saved', path: '/c/s.docx' });
    expect(log).toEqual([
      'busy Making the Word summary',
      'export doc-1 docx 12',
      'notice Saved the Word summary of 12 comments to /c/s.docx.',
      'busy off',
    ]);
  });

  it('says nothing when the attorney cancels the save dialog', async () => {
    const { deps, log } = recorder(() =>
      Promise.resolve({ path: null, format: 'pdf', rows: 12, bytes: 0, unprintable: 0 })
    );
    expect(await exportCommentSummary({ ...REQUEST, format: 'pdf' }, deps)).toEqual({
      kind: 'cancelled',
    });
    expect(log.filter((line) => line.startsWith('notice') || line.startsWith('error'))).toEqual([]);
  });

  it('puts the reason in plain words when the file could not be made', async () => {
    const { deps, log } = recorder(() =>
      Promise.reject(
        new Error(
          "Error invoking remote method 'comments:exportSummary': Error: The document now has 11 matching comments"
        )
      )
    );
    const outcome = await exportCommentSummary(REQUEST, deps);

    expect(outcome).toEqual({
      kind: 'failed',
      message: 'The document now has 11 matching comments',
    });
    expect(log.at(-1)).toBe('busy off');
  });
});
