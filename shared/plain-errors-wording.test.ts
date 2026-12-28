/**
 * Drift guard for the plain-error table's wording. Reviewers read sentences
 * that named the file twice and ran past thirty words; every row, for opening
 * and for saving, is held to short sentences that name the file once.
 */

import { describe, expect, it } from 'vitest';
import { isPlainSentence, plainSentence } from './plain-error-text';
import { PLAIN_ERRORS } from './plain-errors';

const SAMPLE = 'C:\\Matters\\Ashford\\Exhibit 4 – Lease.pdf';
const NAME = 'Exhibit 4 – Lease.pdf';
const MOST_WORDS = 25;

const SENTENCES = PLAIN_ERRORS.flatMap((rule) =>
  (['open', 'save', 'export'] as const).map((action) => ({
    label: `${rule.kind} (${action})`,
    text: plainSentence(rule.kind, { filePath: SAMPLE, action }),
  }))
);

/** "ends in .pdf. Open it" is two sentences; ".pdf" alone is not a sentence end. */
function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.?!])\s+(?=[A-Z“])/);
}

function wordCount(sentence: string): number {
  return sentence.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

function count(text: string, piece: string): number {
  return text.split(piece).length - 1;
}

describe('the plain-error table wording', () => {
  it.each(SENTENCES)('$label keeps every sentence to 25 words or fewer', ({ text }) => {
    for (const sentence of sentencesOf(text)) {
      expect(wordCount(sentence), sentence).toBeLessThanOrEqual(MOST_WORDS);
    }
  });

  it.each(SENTENCES)('$label names the file once at most', ({ text }) => {
    expect(count(text, NAME)).toBeLessThanOrEqual(1);
  });

  it.each(SENTENCES)('$label balances its quotes and ends with a period', ({ text }) => {
    expect(count(text, '“')).toBe(count(text, '”'));
    expect(count(text, '"') % 2).toBe(0);
    expect(text).toMatch(/\.$/);
  });

  it.each(SENTENCES)(
    '$label is recognized as a table sentence, so nothing is put before it',
    ({ text }) => {
      expect(isPlainSentence(text)).toBe(true);
    }
  );

  it("does not mistake the app's own sentences for table sentences", () => {
    expect(isPlainSentence('Page 9 is outside this 3-page document.')).toBe(false);
    expect(isPlainSentence('Could not save: The disk said no.')).toBe(false);
  });
});
