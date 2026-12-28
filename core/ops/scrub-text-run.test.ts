import { describe, expect, it } from 'vitest';
import { isSpeck } from './scrub-text-run';

describe('text too small to read', () => {
  it.each([0.5, 0.96, 1, 1.0000000002])('is %s pt', (size) => {
    expect(isSpeck(size)).toBe(true);
  });

  it.each([1.01, 1.5, 6])('is not %s pt', (size) => {
    expect(isSpeck(size)).toBe(false);
  });
});
