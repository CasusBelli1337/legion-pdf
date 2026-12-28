import { describe, expect, it } from 'vitest';
import { combinedReceipt, renamedFieldsSentence } from './combine-messages';

describe('combinedReceipt', () => {
  it('says each file was bookmarked when it was, and only then', () => {
    expect(combinedReceipt(4, 1207, true)).toBe(
      'Combined 4 files into one 1,207-page document, with a bookmark at the start of each file.'
    );
    expect(combinedReceipt(2, 7, false)).toBe('Combined 2 files into one 7-page document.');
  });

  it('says when a later form’s fields were renamed, and only then', () => {
    expect(combinedReceipt(2, 6, false, 10)).toBe(
      'Combined 2 files into one 6-page document. 10 form fields were renamed so the forms do not share answers.'
    );
    expect(renamedFieldsSentence(1)).toBe(
      '1 form field was renamed so the forms do not share answers.'
    );
    expect(renamedFieldsSentence(0)).toBeNull();
  });

  it('ends with what converting a web page had to say, so Combine does not drop it', () => {
    const notes = ["notice.html: 3 linked items outside the page's folder were not loaded."];
    expect(combinedReceipt(2, 5, false, 0, notes)).toBe(
      "Combined 2 files into one 5-page document. notice.html: 3 linked items outside the page's folder were not loaded."
    );
  });
});
