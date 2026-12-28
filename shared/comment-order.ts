/**
 * The order comments are read in, the filter that narrows them, and the date
 * they show – shared because the Comments panel and the exported summary must
 * list the same comments in the same order with the same dates, or the
 * attorney's "12 comments" on screen and the client's copy disagree.
 *
 * Order: by page, then down the page, then across it; each comment is
 * followed by its replies (and theirs), oldest first. A reply whose comment is
 * not in the list stands on its own.
 */

import type { CommentNote } from './options-comments';
import { plainDateTime } from './plain-date';

/** "Dec 14, 2026, 3:05 PM", or '' when the file carries no readable date. */
export function formatCommentDate(iso: string | null): string {
  if (iso === null) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return plainDateTime(date);
}

function byPosition(a: CommentNote, b: CommentNote): number {
  return a.page - b.page || b.at.y - a.at.y || a.at.x - b.at.x;
}

function byDate(a: CommentNote, b: CommentNote): number {
  return (a.created ?? a.modified ?? '').localeCompare(b.created ?? b.modified ?? '');
}

export interface ThreadedComment {
  note: CommentNote;
  /** 0 for a comment, 1 for a reply to it, 2 for a reply to that reply… */
  depth: number;
}

export function threadComments(notes: readonly CommentNote[]): ThreadedComment[] {
  const ids = new Set(notes.map((note) => note.id));
  const replies = new Map<string, CommentNote[]>();
  for (const note of notes) {
    if (note.replyTo === null || !ids.has(note.replyTo)) continue;
    replies.set(note.replyTo, [...(replies.get(note.replyTo) ?? []), note]);
  }
  const out: ThreadedComment[] = [];
  const placed = new Set<string>();
  const visit = (note: CommentNote, depth: number): void => {
    if (placed.has(note.id)) return;
    placed.add(note.id);
    out.push({ note, depth });
    for (const reply of [...(replies.get(note.id) ?? [])].sort(byDate)) visit(reply, depth + 1);
  };
  const roots = notes.filter((note) => note.replyTo === null || !ids.has(note.replyTo));
  for (const root of [...roots].sort(byPosition)) visit(root, 0);
  // A reply loop (A answers B, B answers A) has no root; it still gets listed.
  for (const note of [...notes].sort(byPosition)) visit(note, 0);
  return out;
}

/** Case-blind match on the note, the quoted words and the author. Blank matches all. */
export function matchesCommentFilter(note: CommentNote, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return [note.text, note.quote ?? '', note.author].some((field) =>
    field.toLowerCase().includes(needle)
  );
}
