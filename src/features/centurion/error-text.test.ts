import { describe, expect, it } from 'vitest';
import { readFailure, sectionFor } from './error-text';
import type { CenturionErrorCode } from '@shared/types';
import { contextChip, contextLabel, selectedPages } from './ask-payload';
import type { ContextSelection } from './ask-payload';

describe('readFailure', () => {
  it('unwraps the Electron IPC prefix and pairs the sentence with the chunk code', () => {
    const wrapped = new Error(
      "Error invoking remote method 'ai:ask': Error: Wait about a minute and ask again."
    );
    expect(readFailure(wrapped, 'RATE_LIMIT')).toEqual({
      code: 'RATE_LIMIT',
      message: 'Wait about a minute and ask again.',
    });
  });

  it('falls back to UNKNOWN when no chunk code arrived', () => {
    expect(readFailure(new Error('The renderer blew up'))).toEqual({
      code: 'UNKNOWN',
      message: 'The renderer blew up',
    });
    expect(readFailure(new Error('The renderer blew up'), null).code).toBe('UNKNOWN');
  });

  it('never leaves the attorney with a blank message', () => {
    expect(readFailure(new Error('')).message).toMatch(/unexpected problem/);
    expect(readFailure(new Error('   '), 'NO_KEY').message).toMatch(/unexpected problem/);
  });

  it('opens the part of the header that fixes the failure, and nothing for the rest', () => {
    const opens = (code: CenturionErrorCode) => sectionFor(readFailure(new Error('x'), code));
    expect(opens('NO_KEY')).toBe('keys');
    expect(opens('BAD_KEY')).toBe('keys');
    expect(opens('MODEL_UNAVAILABLE')).toBe('model');
    expect(opens('CONTEXT_TOO_LONG')).toBe('context');
    // Paid for on the provider's own page, which the sentence names.
    expect(opens('NO_CREDIT')).toBeNull();
    expect(opens('NETWORK')).toBeNull();
  });
});

describe('context selection', () => {
  function selection(overrides: Partial<ContextSelection> = {}): ContextSelection {
    return { mode: 'whole', from: 1, to: 1, currentPage: 1, pageCount: 312, ...overrides };
  }

  it('sends the whole document by default', () => {
    expect(selectedPages(selection())).toBeUndefined();
    expect(contextLabel(selection())).toBe('the whole document, pages 1-312');
  });

  it('expands a page range, normalising one typed backwards', () => {
    expect(selectedPages(selection({ mode: 'range', from: 4, to: 6 }))).toEqual([4, 5, 6]);
    expect(selectedPages(selection({ mode: 'range', from: 6, to: 4 }))).toEqual([4, 5, 6]);
    expect(contextLabel(selection({ mode: 'range', from: 4, to: 6 }))).toBe('pages 4-6 of 312');
  });

  it('clamps a range typed past the end of the document', () => {
    expect(selectedPages(selection({ mode: 'range', from: 311, to: 900 }))).toEqual([311, 312]);
    expect(selectedPages(selection({ mode: 'range', from: 0, to: 2 }))).toEqual([1, 2]);
  });

  it('sends just the page on screen in current-page mode', () => {
    expect(selectedPages(selection({ mode: 'current', currentPage: 47 }))).toEqual([47]);
    expect(contextLabel(selection({ mode: 'current', currentPage: 47 }))).toBe('page 47 of 312');
  });

  it('says the choice in a few words for the header', () => {
    expect(contextChip(selection())).toBe('Whole document');
    expect(contextChip(selection({ mode: 'range', from: 22, to: 3 }))).toBe('Pages 3-22');
    expect(contextChip(selection({ mode: 'range', from: 7, to: 7 }))).toBe('Page 7');
    expect(contextChip(selection({ mode: 'current', currentPage: 7 }))).toBe('Page 7');
  });
});
