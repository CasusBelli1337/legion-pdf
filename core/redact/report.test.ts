import { describe, expect, it } from 'vitest';
import type { RedactVerifyResult } from '@shared/types';
import { forensicHits } from '@core/ops/scrub-forensics.testkit';
import { reportSections } from './report-lines';
import type { ReportInput } from './report-lines';
import { buildRedactionReport } from './report-pdf';

const NAME = 'Daniel R. Ashford';

const RECEIPT: RedactVerifyResult = {
  verified: true,
  pagesRebuilt: [2, 5],
  instancesDestroyed: 3,
  survivingStrings: [],
  pagesStillCarryingText: [],
  terms: [
    { text: NAME, before: 4, remaining: 0, marked: 3 },
    { text: '545-45-6789', before: 2, remaining: 1, marked: 1 },
  ],
  carriers: [{ kind: 'form-field', term: '545-45-6789', where: 'form field on page 7', page: 7 }],
  carryOver: {
    annotationsRemoved: [{ kind: 'comment', page: 9, reason: 'quotes-term' }],
    infoKept: ['Title'],
    infoDropped: ['Author'],
    notCarried: ['XMP metadata'],
  },
};

function input(includeTerms: boolean): ReportInput {
  return {
    sourceFileName: `${NAME} deposition.pdf`,
    redactedFile: `C:\\Matters\\${NAME} deposition (redacted).pdf`,
    redactedSaved: true,
    receipt: RECEIPT,
    includeTerms,
    createdAt: new Date('2026-12-14T10:00:00Z'),
  };
}

describe('the redaction report', () => {
  it('reads every line from the receipt, never a stock success line', () => {
    const text = reportSections(input(true))
      .flatMap((section) => section.lines)
      .join('\n');
    expect(text).toContain(`"${NAME}": 0 copies left that can be read or copied.`);
    expect(text).toContain('"545-45-6789": 1 copy left on pages that were not marked.');
    expect(text).toContain('3 marks on 2 pages (2, 5) destroyed');
    expect(text).toContain('1 comment or link quoting a redacted term removed (page 9).');
    expect(text).toContain(
      'Document properties dropped because they quoted a redacted term: Author.'
    );
    expect(text).toContain('is still readable in the form field on page 7.');
  });

  it('names no term by default, not even inside a file name', async () => {
    const lines = reportSections(input(false))
      .flatMap((section) => section.lines)
      .join('\n');
    expect(lines).not.toContain(NAME);
    expect(lines).toContain('Term 1: 0 copies left');
    expect(lines).not.toContain('deposition');
    expect(lines).not.toContain('Matters');
    expect(lines).toContain('File names are left out of this report');

    const bytes = await buildRedactionReport(input(false));
    expect(forensicHits(bytes, NAME)).toBe(0);
    expect(forensicHits(bytes, '545-45-6789')).toBe(0);
  });

  it('names the terms only when the attorney asks for that version', async () => {
    const bytes = await buildRedactionReport(input(true));
    expect(forensicHits(bytes, NAME)).toBeGreaterThan(0);
  });
});
