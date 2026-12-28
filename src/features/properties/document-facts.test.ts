import { describe, expect, it } from 'vitest';
import type { PdfSignature } from '@shared/signed-pdf';
import {
  describeSigned,
  documentFacts,
  formatBytes,
  readInfo,
  type Fact,
  type FactInputs,
} from './document-facts';
import { describePageSizes, pageSizeLabel } from './page-sizes';

const PACIFIC = 'America/Los_Angeles';
const LETTER = { width: 612, height: 792 };
const LEGAL = { width: 612, height: 1008 };

const INPUTS: FactInputs = {
  filePath: 'C:\\Matters\\Ashford\\Ashford Depo Vol 2.pdf',
  byteLength: 1_468_006,
  dirty: false,
  pageCount: 12,
  info: {
    Title: 'Deposition of Daniel R. Ashford - Volume 2',
    Author: 'Meridian Court Reporting',
    Producer: 'Legion PDF',
    PDFFormatVersion: '1.7',
    CreationDate: "D:20261211091400-08'00'",
  },
  sizes: Array.from({ length: 12 }, () => LETTER),
  textPages: { withText: 12, total: 12 },
  formFields: 0,
  firstPage: null,
  signature: { signatures: [], removed: null },
  timeZone: 'America/Los_Angeles',
};

function fact(inputs: FactInputs, label: string): Fact | undefined {
  return documentFacts(inputs)
    .flatMap((group) => group.facts)
    .find((item) => item.label === label);
}

describe('reading what pdf.js reports', () => {
  it('keeps the non-empty text fields and drops the rest', () => {
    const raw = { Title: ' Opp to MSJ ', Author: '', IsAcroFormPresent: true, Custom: 'x' };
    expect(readInfo(raw)).toEqual({ Title: 'Opp to MSJ' });
    expect(readInfo(null)).toEqual({});
  });
});

describe('the Document Properties panel', () => {
  it('shows the description fields, and says plainly when one is empty', () => {
    expect(fact(INPUTS, 'Title')?.value).toBe('Deposition of Daniel R. Ashford - Volume 2');
    expect(fact(INPUTS, 'Subject')).toEqual({ label: 'Subject', value: 'Not set', quiet: true });
  });

  it('says it is still reading rather than "Not set" before pdf.js answers', () => {
    expect(fact({ ...INPUTS, info: null }, 'Author')?.value).toBe('Reading the file');
  });

  it('describes the file: folder, size, version and dates', () => {
    expect(fact(INPUTS, 'Folder')).toMatchObject({
      value: 'C:\\Matters\\Ashford',
      path: 'C:\\Matters\\Ashford',
      file: INPUTS.filePath,
    });
    expect(fact(INPUTS, 'File size')?.value).toBe('1.4 MB');
    expect(fact({ ...INPUTS, dirty: true }, 'File size')?.value).toBe(
      '1.4 MB, with unsaved changes'
    );
    expect(fact(INPUTS, 'PDF version')?.value).toBe('1.7');
    expect(fact(INPUTS, 'Created')?.value).toBe('Dec 11, 2026, 9:14\u00a0AM\u00a0PST');
    expect(fact({ ...INPUTS, timeZone: 'America/New_York' }, 'Created')?.value).toBe(
      'Dec 11, 2026, 12:14\u00a0PM\u00a0EST'
    );
    expect(fact({ ...INPUTS, filePath: null }, 'Folder')).toEqual({
      label: 'Folder',
      value: 'Not saved yet',
      quiet: true,
    });
  });

  it('says whether the file is encrypted', () => {
    expect(fact(INPUTS, 'Encrypted')?.value).toBe('No');
    const locked = { ...INPUTS, info: { ...INPUTS.info, EncryptFilterName: 'Standard' } };
    expect(fact(locked, 'Encrypted')?.value).toBe('Yes – password security');
  });

  it('says whether the pages carry text, and whether the file is a form', () => {
    expect(fact(INPUTS, 'Searchable text')?.value).toBe('Yes – every page has text you can search');
    expect(fact(INPUTS, 'Fillable form')?.value).toBe('No');
    const form = { ...INPUTS, textPages: { withText: 0, total: 2 }, formFields: 3 };
    expect(fact({ ...form, firstPage: 'no-picture' }, 'Searchable text')?.value).not.toMatch(
      /picture|scan/i
    );
    expect(fact(form, 'Fillable form')?.value).toBe('Yes – 3 fields to fill in');
  });

  it('counts the pages and names their size', () => {
    expect(fact(INPUTS, 'Pages')?.value).toBe('12');
    expect(fact({ ...INPUTS, pageCount: 1204 }, 'Pages')?.value).toBe('1,204');
    expect(fact(INPUTS, 'Page size')?.value).toBe('8.5 × 11 in (Letter)');
  });
});

describe('page sizes', () => {
  it('names the papers an attorney uses, turned or not', () => {
    expect(pageSizeLabel(LEGAL)).toBe('8.5 × 14 in (Legal)');
    expect(pageSizeLabel({ width: 792, height: 612 })).toBe('11 × 8.5 in (Letter, sideways)');
    expect(pageSizeLabel({ width: 595, height: 842 })).toBe('8.26 × 11.69 in (A4)');
    expect(pageSizeLabel({ width: 400, height: 400 })).toBe('5.56 × 5.56 in');
  });

  it('flags a document that mixes sizes, most common first', () => {
    expect(describePageSizes([LETTER, LEGAL, LETTER]).value).toBe(
      'Mixed: 2 pages 8.5 × 11 in (Letter); 1 page 8.5 × 14 in (Legal)'
    );
    expect(describePageSizes([]).quiet).toBe(true);
  });
});

describe('formatting', () => {
  it('writes file sizes the way Windows Explorer does', () => {
    expect(formatBytes(900)).toBe('900 bytes');
    expect(formatBytes(1000)).toBe('1,000 bytes');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(150 * 1024 * 1024)).toBe('150 MB');
  });
});

describe('the Digitally signed line', () => {
  const ASHFORD: PdfSignature = {
    kind: 'signature',
    signer: 'Daniel R. Ashford',
    signedAt: "D:20261201153000-08'00'",
    reason: null,
    fieldName: 'Signature1',
    page: 2,
    locksFields: false,
    intact: true,
  };

  it('says No for a document with no digital signature', () => {
    expect(fact(INPUTS, 'Digitally signed')).toEqual({ label: 'Digitally signed', value: 'No' });
  });

  it('names the signer and the date, and keeps the warning in view', () => {
    expect(describeSigned({ signatures: [ASHFORD], removed: null }, PACIFIC).value).toBe(
      'Yes – by Daniel R. Ashford on Dec 1, 2026, 3:30\u00a0PM\u00a0PST. ' +
        'Changing and saving it will break the signature.'
    );
  });

  it('says so when the file does not name the signer or give a date', () => {
    const unnamed = { ...ASHFORD, signer: null, signedAt: null };
    expect(describeSigned({ signatures: [ASHFORD, unnamed], removed: null }, PACIFIC).value).toBe(
      'Yes – by Daniel R. Ashford on Dec 1, 2026, 3:30\u00a0PM\u00a0PST; ' +
        'someone the file does not name. Changing and saving it will break the signatures.'
    );
  });

  it('says what happened once a change has removed the signature', () => {
    const removed = { signatures: [ASHFORD], picturesRemoved: 1, permissionsRemoved: false };
    expect(describeSigned({ signatures: [], removed }).value).toBe(
      'No. The digital signature by Daniel R. Ashford was removed because the document changed. ' +
        "The signature's picture on page 2 was removed too, so the page does not look signed."
    );
  });

  it('is quiet while it is being read, and honest when it cannot be', () => {
    expect(describeSigned(null)).toEqual({ value: 'Checking', quiet: true });
    expect(describeSigned('unknown')).toEqual({ value: 'Could not check', quiet: true });
  });
});
