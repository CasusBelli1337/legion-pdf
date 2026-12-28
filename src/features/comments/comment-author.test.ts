import { describe, expect, it } from 'vitest';
import { persistedSetting } from '@renderer/lib/persisted-settings';
import type { StorageLike } from '@renderer/lib/persisted-settings';
import {
  DEFAULT_AUTHOR,
  authorSetting,
  currentCommentAuthor,
  effectiveAuthor,
  parseAuthor,
  setCommentAuthor,
} from './comment-author';

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('the comment author setting', () => {
  it('defaults to "Attorney" and survives garbage in storage', () => {
    expect(DEFAULT_AUTHOR).toBe('Attorney');
    expect(parseAuthor(undefined)).toBe('Attorney');
    expect(parseAuthor(42)).toBe('Attorney');
    expect(parseAuthor('x'.repeat(65))).toBe('Attorney');
    expect(parseAuthor('Daniel R. Ashford')).toBe('Daniel R. Ashford');
  });

  it('is remembered under the app’s settings namespace', () => {
    expect(authorSetting.key).toBe('legion-pdf:comment-author:v1');
    const storage = memoryStorage();
    const setting = persistedSetting('comment-author', 1, parseAuthor, storage);
    setting.write('Daniel R. Ashford');
    expect(setting.read()).toBe('Daniel R. Ashford');
  });

  it('signs a note with the default while the field is blank', () => {
    expect(effectiveAuthor('   ')).toBe('Attorney');
    expect(effectiveAuthor('  Daniel R. Ashford ')).toBe('Daniel R. Ashford');
  });

  it('uses whatever was last typed for the next note', () => {
    setCommentAuthor('Daniel R. Ashford');
    expect(currentCommentAuthor()).toBe('Daniel R. Ashford');
    setCommentAuthor('');
    expect(currentCommentAuthor()).toBe('Attorney');
    setCommentAuthor('y'.repeat(80));
    expect(currentCommentAuthor()).toHaveLength(64);
  });
});
