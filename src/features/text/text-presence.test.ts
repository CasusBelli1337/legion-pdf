import { describe, expect, it } from 'vitest';
import { anyPageHasText, textPresenceOf, useTextPresenceStore } from './text-presence';

function source(withText: readonly number[], pageCount: number) {
  const read: number[] = [];
  return {
    read,
    pageCount,
    hasText: async (page: number) => {
      read.push(page);
      return withText.includes(page);
    },
  };
}

describe('anyPageHasText', () => {
  it('stops at the first page with words, so a typed document is read no further', async () => {
    const typed = source([1, 2, 3], 600);
    expect(await anyPageHasText(typed)).toBe(true);
    expect(typed.read).toEqual([1]);
  });

  it('reads a scan to the end before saying it has no words', async () => {
    const scan = source([], 60);
    expect(await anyPageHasText(scan)).toBe(false);
    expect(scan.read).toHaveLength(60);
  });

  it('finds the one typed page in a scanned exhibit set', async () => {
    expect(await anyPageHasText(source([41], 60))).toBe(true);
  });
});

describe('textPresenceOf', () => {
  it('answers only about the bytes the answer was read from', () => {
    const bytes = new Uint8Array([1]);
    useTextPresenceStore.setState({ bytes, presence: 'none' });
    expect(textPresenceOf(bytes)).toBe('none');
    expect(textPresenceOf(new Uint8Array([1]))).toBe('checking');
  });
});
