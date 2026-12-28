import { describe, expect, it } from 'vitest';
import { dateFormats } from './date-formats';

describe('the date format buttons', () => {
  it.each([
    [new Date(2026, 11, 27), '12/27/2026', 'December 27, 2026'],
    // What core/stamps/date-stamp.ts writes: two digits in numbers, none added in words.
    [new Date(2027, 0, 5), '01/05/2027', 'January 5, 2027'],
  ])('show the date that will be stamped today', (day, numbers, words) => {
    expect(dateFormats(day).map(({ label }) => label)).toEqual([numbers, words]);
  });
});
