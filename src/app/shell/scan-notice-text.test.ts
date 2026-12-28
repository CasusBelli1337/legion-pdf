import { describe, expect, it } from 'vitest';
import { pagesWithoutText } from '@renderer/lib/use-text-coverage';
import { scanNoticeText } from './scan-notice-text';

describe('what a word tool says about a scan', () => {
  it('names a whole scan, the effect on this tool and the fix', () => {
    expect(scanNoticeText(60, 60, 'searching finds nothing on them', 'Recognize text (OCR)')).toBe(
      'There is no text behind its pages, so searching finds nothing on them. ' +
        'Recognize text (OCR) reads the words first, on this computer.'
    );
  });

  it('counts the pages when only some are scans', () => {
    expect(scanNoticeText(1, 12, 'Edit text cannot change them', 'Recognize text (OCR)')).toMatch(
      /^1 page of 12 has no text behind it, so Edit text cannot change them\./
    );
  });

  it('says nothing until the check has an answer, and nothing for a document with text', () => {
    expect(pagesWithoutText('checking')).toBe(0);
    expect(pagesWithoutText('unknown')).toBe(0);
    expect(pagesWithoutText({ withText: 3, total: 3 })).toBe(0);
    expect(pagesWithoutText({ withText: 0, total: 60 })).toBe(60);
  });
});
