/**
 * The name written on new comments (the note's /T, which Acrobat shows as the
 * author). Remembered with the app's other settings, so it is typed once; the
 * comments panel is where it is changed. The main process exposes no OS user
 * name, so the default is the plain "Attorney".
 */

import { create } from 'zustand';
import { persistedSetting } from '@renderer/lib/persisted-settings';

export const DEFAULT_AUTHOR = 'Attorney';
const MAX_AUTHOR = 64;

/** Whatever was stored, as a usable name field: a string of sane length. */
export function parseAuthor(raw: unknown): string {
  return typeof raw === 'string' && raw.length <= MAX_AUTHOR ? raw : DEFAULT_AUTHOR;
}

/** The name a note is signed with: the setting, or the default when it is blank. */
export function effectiveAuthor(setting: string): string {
  const trimmed = setting.trim();
  return trimmed === '' ? DEFAULT_AUTHOR : trimmed;
}

export const authorSetting = persistedSetting('comment-author', 1, parseAuthor);

const useAuthorStore = create<{ author: string }>(() => ({ author: authorSetting.read() }));

/** The field's value as typed (may be blank while the attorney edits it). */
export function useCommentAuthorSetting(): string {
  return useAuthorStore((state) => state.author);
}

export function setCommentAuthor(value: string): void {
  const next = value.slice(0, MAX_AUTHOR);
  useAuthorStore.setState({ author: next });
  authorSetting.write(next);
}

/** For the moment a note is saved: the remembered name, never blank. */
export function currentCommentAuthor(): string {
  return effectiveAuthor(useAuthorStore.getState().author);
}
