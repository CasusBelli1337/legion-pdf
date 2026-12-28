import { describe, expect, it } from 'vitest';
import { formatCommentDate, matchesCommentFilter, threadComments } from './comment-order';
import type { CommentNote } from './options-comments';

function note(id: string, overrides: Partial<CommentNote> = {}): CommentNote {
  return {
    id,
    page: 1,
    at: { x: 72, y: 700 },
    kind: 'note',
    subtype: 'Text',
    boxes: [],
    text: `note ${id}`,
    quote: null,
    author: 'Dana Whitlock',
    modified: null,
    created: null,
    replyTo: null,
    editable: true,
    ...overrides,
  };
}

describe('threadComments', () => {
  it('orders by page, top to bottom, then left to right', () => {
    const order = threadComments([
      note('a', { page: 2 }),
      note('b', { at: { x: 300, y: 500 } }),
      note('c', { at: { x: 72, y: 500 } }),
      note('d', { at: { x: 72, y: 650 } }),
    ]).map(({ note: entry }) => entry.id);
    expect(order).toEqual(['d', 'c', 'b', 'a']);
  });

  it('puts replies under their comment, oldest first, at their depth', () => {
    const threaded = threadComments([
      note('reply-late', { replyTo: 'root', created: '2026-12-02T00:00:00Z' }),
      note('root'),
      note('reply-early', { replyTo: 'root', created: '2026-12-01T00:00:00Z' }),
      note('reply-to-reply', { replyTo: 'reply-early' }),
    ]);
    expect(threaded.map(({ note: entry, depth }) => `${entry.id}:${depth}`)).toEqual([
      'root:0',
      'reply-early:1',
      'reply-to-reply:2',
      'reply-late:1',
    ]);
  });

  it('lists a reply to a missing comment on its own, and a reply loop once each', () => {
    const orphan = threadComments([note('x', { replyTo: 'gone' })]);
    expect(orphan.map(({ depth }) => depth)).toEqual([0]);
    const loop = threadComments([note('p', { replyTo: 'q' }), note('q', { replyTo: 'p' })]);
    expect(loop.map(({ note: entry }) => entry.id).sort()).toEqual(['p', 'q']);
  });
});

describe('matchesCommentFilter', () => {
  const sample = note('1', { text: 'Check the date', quote: 'wire transfer', author: 'Ana Núñez' });

  it('matches the note, the quoted words or the author, ignoring case', () => {
    expect(matchesCommentFilter(sample, 'DATE')).toBe(true);
    expect(matchesCommentFilter(sample, 'wire')).toBe(true);
    expect(matchesCommentFilter(sample, 'núñez')).toBe(true);
    expect(matchesCommentFilter(sample, 'closing')).toBe(false);
  });

  it('lets everything through when blank', () => {
    expect(matchesCommentFilter(sample, '   ')).toBe(true);
  });
});

describe('formatCommentDate', () => {
  it('reads like a date an attorney writes, or is blank when there is none', () => {
    expect(formatCommentDate('2026-12-14T15:05:00')).toBe('Dec 14, 2026, 3:05 PM');
    expect(formatCommentDate(null)).toBe('');
    expect(formatCommentDate('not a date')).toBe('');
  });
});
