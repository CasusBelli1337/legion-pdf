import { describe, expect, it } from 'vitest';
import type { TextMatch } from '@shared/types';
import { statusOf } from './find-status';

const hit = (page: number): TextMatch => ({ page, index: page, text: 'redact', quads: [] });

describe('the hit strip status line', () => {
  it('shows the search moving while a long document is searched', () => {
    const status = statusOf({
      progress: 'Searching page 37 of 214',
      matches: [],
      active: -1,
      hasSearched: false,
      searchedFor: 'redact',
    });
    expect(status).toBe('Searching page 37 of 214');
  });

  it('says where the attorney is in the hits, and what they are for', () => {
    const status = statusOf({
      progress: null,
      matches: [hit(1), hit(4), hit(9), hit(12)],
      active: 1,
      hasSearched: true,
      searchedFor: 'redact ',
    });
    expect(status).toBe('2 of 4 for "redact"');
  });

  it('says so plainly when nothing matched', () => {
    const status = statusOf({
      progress: null,
      matches: [],
      active: -1,
      hasSearched: true,
      searchedFor: 'zzz',
    });
    expect(status).toBe('No matches for "zzz"');
  });

  it('points at the box before anything has been searched', () => {
    const status = statusOf({
      progress: null,
      matches: [],
      active: -1,
      hasSearched: false,
      searchedFor: '',
    });
    expect(status).toBe('Type in the find box and press Enter');
  });
});
