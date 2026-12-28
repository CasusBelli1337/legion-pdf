/**
 * Esc steps back ONE layer of the markup tools, innermost first: drop the new
 * note being placed, then close the open note, then put the armed tool away.
 * A text box handles its own Esc (it cancels only the typing) and stops it
 * there, so this only sees the key when nothing is being typed.
 */

import { cancelDraft, openNote, useCommentsStore } from '../comments/comments-store';
import { armedMarkupTool, disarmMarkupTool } from './markup-tool';

/** Resolves true when Esc had something to close. */
export function stepBackOnEscape(): boolean {
  const comments = useCommentsStore.getState();
  if (comments.draft !== null) {
    cancelDraft();
    return true;
  }
  if (comments.openId !== null) {
    openNote(null);
    return true;
  }
  if (armedMarkupTool() !== 'off') {
    disarmMarkupTool();
    return true;
  }
  return false;
}
