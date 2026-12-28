import { describe, expect, it } from 'vitest';
import { plainDate, plainDateTime } from './plain-date';

describe('dates as the attorney reads them', () => {
  const date = new Date(2026, 11, 11, 15, 5);

  it('writes the day as "Dec 11, 2026"', () => {
    expect(plainDate(date)).toBe('Dec 11, 2026');
  });

  it('adds the time when one is wanted', () => {
    expect(plainDateTime(date)).toBe('Dec 11, 2026, 3:05 PM');
  });
});
