/**
 * The core/comments surface the IPC layer calls: sticky notes (/Text), notes
 * on selected words (/Highlight), and every comment another reader made, plus
 * the comments summary as a Word file or a PDF. Every change is pure over
 * bytes, Node-safe, and proven against the saved output before it returns.
 */

export { addComment, NOTE_FLAGS } from './add-comment';
export { addTextComment, HIGHLIGHT_COLOR, HIGHLIGHT_FLAGS } from './text-comment';
export { removeComment, updateComment } from './edit-comments';
export { listComments } from './note-checks';
export { CommentNotFoundError, countComments, noteIdOf } from './note-entries';
export type { CommentCount } from './note-entries';
export { QUOTE_KEY } from './note-fields';
export { NOTE_COLOR, NOTE_ICON_NAME, NOTE_ICON_SIZE } from './note-appearance';
export { buildCommentSummary } from './summary';
export type { BuiltSummary } from './summary';
