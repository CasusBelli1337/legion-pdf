import { describe, expect, it } from 'vitest';
import { COMMENTS_RAIL_SIZE, RAIL_SIZE, readWidth } from '../../app/shell/panels';

/** In-memory storage, enough of the Web Storage API for readWidth. */
function storage(entries: Record<string, string>): Storage {
  return { getItem: (key: string) => entries[key] ?? null } as unknown as Storage;
}

describe('the Comments panel width', () => {
  it('opens wider than Pages, wide enough to read a note as a sentence', () => {
    expect(COMMENTS_RAIL_SIZE.preferred).toBeGreaterThan(RAIL_SIZE.preferred);
    expect(COMMENTS_RAIL_SIZE.preferred).toBeGreaterThanOrEqual(320);
  });

  it('remembers its own width, apart from the one Pages and Bookmarks share', () => {
    expect(COMMENTS_RAIL_SIZE.storageKey).not.toBe(RAIL_SIZE.storageKey);
    const saved = storage({
      [RAIL_SIZE.storageKey]: '150',
      [COMMENTS_RAIL_SIZE.storageKey]: '420',
    });
    expect(readWidth(RAIL_SIZE, saved)).toBe(150);
    expect(readWidth(COMMENTS_RAIL_SIZE, saved)).toBe(420);
    expect(readWidth(COMMENTS_RAIL_SIZE, storage({}))).toBe(COMMENTS_RAIL_SIZE.preferred);
  });
});
