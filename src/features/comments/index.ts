/**
 * Comments (sticky notes) — the public surface. `CommentsPanel` is the side
 * panel; the page icons and cards are mounted by MarkupHost
 * (src/features/markup), which owns the Comment tool that places new notes.
 */

export { CommentsPanel } from './comments-panel';
export { useCommentsStore } from './comments-store';
export type { CommentsState } from './comments-store';
export { DEFAULT_AUTHOR, setCommentAuthor, useCommentAuthorSetting } from './comment-author';
