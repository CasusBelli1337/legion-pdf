import { describe, expect, it } from 'vitest';
import type { CommentNote } from '@shared/types';
import { wordsCommentAt } from './note-hit';

function comment(id: string, overrides: Partial<CommentNote>): CommentNote {
  return {
    id,
    page: 1,
    at: { x: 0, y: 0 },
    kind: 'text-markup',
    subtype: 'Highlight',
    boxes: [],
    text: '',
    quote: null,
    author: '',
    modified: null,
    created: null,
    replyTo: null,
    editable: true,
    ...overrides,
  };
}

const TWO_LINES = comment('a', {
  boxes: [
    { x: 300, y: 600, width: 180, height: 11 },
    { x: 72, y: 586, width: 120, height: 11 },
  ],
});

describe('wordsCommentAt', () => {
  it('finds the comment on any of its marked lines', () => {
    expect(wordsCommentAt([TWO_LINES], 1, { x: 400, y: 605 })?.id).toBe('a');
    expect(wordsCommentAt([TWO_LINES], 1, { x: 100, y: 590 })?.id).toBe('a');
  });

  it('misses beside the words, on another page, and for sticky notes', () => {
    expect(wordsCommentAt([TWO_LINES], 1, { x: 250, y: 605 })).toBeNull();
    expect(wordsCommentAt([TWO_LINES], 2, { x: 400, y: 605 })).toBeNull();
    const note = comment('n', { kind: 'note', boxes: [{ x: 0, y: 0, width: 999, height: 999 }] });
    expect(wordsCommentAt([note], 1, { x: 10, y: 10 })).toBeNull();
  });

  it('gives the click to the one drawn last where two overlap', () => {
    const over = comment('b', { boxes: [{ x: 390, y: 598, width: 40, height: 15 }] });
    expect(wordsCommentAt([TWO_LINES, over], 1, { x: 400, y: 605 })?.id).toBe('b');
  });
});
