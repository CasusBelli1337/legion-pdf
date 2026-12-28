/**
 * What a comments summary says, before it is either a Word file or a PDF: the
 * document's name, when it was prepared, a count line, and one row per comment
 * in reading order (shared/comment-order.ts – the same order the panel shows).
 * Both writers take this and nothing else, so the two files cannot disagree.
 */

import type { CommentNote } from '@shared/types';
import { formatCommentDate, matchesCommentFilter, threadComments } from '@shared/comment-order';

export interface SummaryRow {
  page: number;
  /** The words the comment is about; '' when it was not made on selected text. */
  quote: string;
  note: string;
  author: string;
  date: string;
  /** A reply to the row above it (at any depth). */
  reply: boolean;
}

export interface CommentSummary {
  title: string;
  documentName: string;
  prepared: string;
  countLine: string;
  rows: SummaryRow[];
}

export const SUMMARY_HEADINGS = ['Page', 'Quoted text', 'Comment', 'Author', 'Date'] as const;

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function countLine(shown: number, total: number, pages: number, filter: string): string {
  if (total === 0) return 'No comments in this document.';
  const all = `${plural(total, 'comment', 'comments')} on ${plural(pages, 'page', 'pages')}`;
  if (filter.trim() === '') return `${all}.`;
  return `${shown} of ${all}, those matching “${filter.trim()}”.`;
}

export function summaryOf(
  notes: readonly CommentNote[],
  documentName: string,
  filter: string,
  now: Date = new Date()
): CommentSummary {
  const rows = threadComments(notes)
    .filter(({ note }) => matchesCommentFilter(note, filter))
    .map(({ note, depth }) => ({
      page: note.page,
      quote: note.quote ?? '',
      note: note.text,
      author: note.author,
      date: formatCommentDate(note.modified ?? note.created),
      reply: depth > 0,
    }));
  const pages = new Set(notes.map((note) => note.page)).size;
  return {
    title: 'Comments summary',
    documentName,
    prepared: `Prepared ${formatCommentDate(now.toISOString())}`,
    countLine: countLine(rows.length, notes.length, pages, filter),
    rows,
  };
}

/** The note as it reads in a summary cell: replies say so, empty notes say so. */
export function noteCell(row: SummaryRow): string {
  const text = row.note.trim() === '' ? '(no note)' : row.note;
  return row.reply ? `Reply: ${text}` : text;
}
