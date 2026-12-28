import { describe, expect, it } from 'vitest';
import { OutlineCache } from './use-edit-outlines';

describe('OutlineCache', () => {
  it('lets a page be asked about once per copy of the document', () => {
    const cache = new OutlineCache(new Uint8Array([1]));
    expect(cache.claim(3)).toBe(true);
    expect(cache.claim(3)).toBe(false);
    expect(cache.claim(4)).toBe(true);
  });

  it('records a page the engine could not read, so the page can say so', () => {
    const cache = new OutlineCache(new Uint8Array([1]));
    cache.claim(3);
    cache.fail(3);
    expect(cache.pages.get(3)).toEqual({ page: 3, blocks: [], uneditable: 'unreadable' });
    expect(cache.claim(3)).toBe(false);
  });

  it('belongs to the exact bytes it was read from, so an edit starts a fresh one', () => {
    const before = new Uint8Array([1]);
    const cache = new OutlineCache(before);
    cache.pages.set(1, { page: 1, blocks: [], uneditable: 'blank' });
    expect(cache.bytes).toBe(before);
    expect(cache.bytes).not.toBe(new Uint8Array([1]));
  });
});
