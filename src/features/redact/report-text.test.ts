/**
 * The redaction report is something an attorney may keep for the file, so
 * every line is pinned to the receipt it came from: "0 copies left" only when
 * the real count is 0, and nothing claimed that the receipt does not say.
 */

import { describe, expect, it } from 'vitest';
import type { RedactVerifyResult } from '@shared/types';
import { locationLine, reportLines } from './report-text';

const NAME = 'Daniel R. Ashford';

const VERIFIED: RedactVerifyResult = {
  verified: true,
  pagesRebuilt: [2, 5],
  instancesDestroyed: 3,
  survivingStrings: [],
  terms: [{ text: NAME, before: 3, remaining: 0, marked: 3 }],
  carryOver: {
    annotationsRemoved: [],
    infoKept: [],
    infoDropped: [],
    notCarried: [],
  },
};

const UNSAVED = { fileName: 'Deposition (redacted).pdf', filePath: null };

function texts(receipt: RedactVerifyResult): string[] {
  return reportLines(receipt, UNSAVED).map((line) => line.text);
}

function toneOf(receipt: RedactVerifyResult, start: string): string | undefined {
  return reportLines(receipt, UNSAVED).find((line) => line.text.startsWith(start))?.tone;
}

describe('the redaction report', () => {
  it('opens with the areas and pages, as counted by the run', () => {
    expect(texts(VERIFIED)[0]).toBe('3 marks on 2 pages (pages 2 and 5) destroyed and rebuilt');
  });

  it('says "0 copies left" for a term only because its remaining count is 0', () => {
    expect(reportLines(VERIFIED, UNSAVED)[1]).toEqual({
      tone: 'ok',
      text: `"${NAME}": 0 copies left that can be read or copied`,
    });
  });

  it('never reports success for a term that still has readable copies', () => {
    const partly = { ...VERIFIED, terms: [{ text: NAME, before: 5, remaining: 2, marked: 3 }] };
    const line = reportLines(partly, UNSAVED)[1];
    expect(line?.tone).toBe('warn');
    expect(line?.text).toBe(
      `"${NAME}": 2 copies left that you did not mark – search for the term again to redact those too`
    );
    expect(texts(partly).join(' ')).not.toContain('0 copies left');
  });

  it('lists every place a term can still be read, as a warning', () => {
    const lines = reportLines(
      {
        ...VERIFIED,
        carriers: [{ kind: 'form-field', term: NAME, page: 4, where: 'form field on page 4' }],
      },
      UNSAVED
    );
    expect(lines).toContainEqual({
      tone: 'warn',
      text: `Still readable: form field on page 4 ("${NAME}")`,
    });
  });

  it('counts the comments and links that were removed, with their pages', () => {
    const removed = {
      ...VERIFIED,
      carryOver: {
        ...VERIFIED.carryOver!,
        annotationsRemoved: [
          { kind: 'comment' as const, page: 9, reason: 'quotes-term' as const },
          { kind: 'comment' as const, page: 2, reason: 'on-redacted-page' as const },
          { kind: 'link' as const, page: 3, reason: 'quotes-term' as const },
        ],
      },
    };
    const all = texts(removed);
    expect(all).toContain(
      'Removed 2 comments (pages 2 and 9) and 1 link (page 3) that quoted a redacted term, sat on a redacted page or could not be searched'
    );
  });

  it('reports hidden information exactly as the run handled it', () => {
    const carried = {
      ...VERIFIED,
      carryOver: {
        ...VERIFIED.carryOver!,
        infoKept: ['Title'],
        infoDropped: ['Author'],
        notCarried: ['XMP metadata', 'Attached files (1)'],
      },
    };
    const all = texts(carried);
    expect(all).toContain(
      'Document properties kept: Title. They can carry a name. Remove them with Remove hidden information.'
    );
    // A choice of the run, not a failure of it: never the orange triangle.
    expect(toneOf(carried, 'Document properties kept')).toBe('info');
    expect(all).toContain('Dropped because they quoted a redacted term: Author');
    expect(all).toContain('Not carried into the redacted copy: XMP metadata, Attached files (1)');
  });

  it('admits it when the run did not report on hidden information', () => {
    const { carryOver: _dropped, ...older } = VERIFIED;
    expect(texts(older)).toContain('Hidden information was not checked in this run.');
  });

  it('says where the redacted copy is, live', () => {
    expect(locationLine(UNSAVED).text).toBe(
      'Open in its own tab as "Deposition (redacted).pdf", not saved yet. The original is untouched.'
    );
    expect(locationLine({ fileName: 'x.pdf', filePath: 'C:\\Matters\\x.pdf' }).text).toBe(
      'Saved as C:\\Matters\\x.pdf. The original is untouched.'
    );
  });

  it('masks a redacted name in the copy’s file name or folder and warns about it', () => {
    const line = locationLine(
      { fileName: 'x.pdf', filePath: 'C:\\Ashford\\Statement_of_Daniel_Ashford (redacted).pdf' },
      ['Daniel R. Ashford']
    );
    expect(line.text).not.toMatch(/Ashford|Daniel/);
    expect(line.tone).toBe('warn');
    expect(line.text).toContain('rename it before it goes out');
  });

  it('never uses an em dash', () => {
    expect(
      texts({ ...VERIFIED, terms: [{ text: NAME, before: 5, remaining: 2, marked: 3 }] }).join('')
    ).not.toContain('—');
  });
});
