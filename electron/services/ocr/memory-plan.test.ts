import { describe, expect, it } from 'vitest';
import { fitsIn, memoryToWrite } from './memory-plan';

const MB = 1024 * 1024;

describe('memoryToWrite', () => {
  it('fits an 8 GB laptop with a 304-page, 286 MB scan and 1.2 GB free, but not with 870 MB', () => {
    const needed = memoryToWrite({ fileBytes: 272 * MB, pages: 304 });
    expect(fitsIn(1200 * MB, needed)).toBe(true);
    expect(fitsIn(870 * MB, needed)).toBe(false);
  });

  it('asks little of an ordinary scan: 32 pages fit in 400 MB', () => {
    expect(fitsIn(400 * MB, memoryToWrite({ fileBytes: 9 * MB, pages: 32 }))).toBe(true);
  });

  it('grows with the file and with the pages', () => {
    const base = memoryToWrite({ fileBytes: 10 * MB, pages: 10 });
    expect(memoryToWrite({ fileBytes: 20 * MB, pages: 10 })).toBeGreaterThan(base);
    expect(memoryToWrite({ fileBytes: 10 * MB, pages: 500 })).toBeGreaterThan(base);
  });

  it('does not refuse on a measurement that failed', () => {
    expect(fitsIn(Number.NaN, 500 * MB)).toBe(true);
  });
});
