import { describe, expect, it } from 'vitest';
import type { RedactionBox } from '@shared/types';
import { changedNote, followMarks, removedWithPagesNote, unfollowedNote } from './page-follow';

const RECT = { x: 72, y: 600, width: 200, height: 14 };
const mark = (id: string, page: number): RedactionBox => ({ id, page, rect: RECT });
const found = (id: string, page: number): RedactionBox => ({
  id,
  page,
  rect: RECT,
  sourceMatch: { page, text: 'HIDEME-SEVEN', index: 0, quads: [RECT] },
});

describe('redaction marks follow their pages', () => {
  // The live-QA blocker: a box on page 2, then page 1 deleted. The box must be
  // on what is now page 1, never left on "page 2".
  it('moves a mark up when a page before it is deleted', () => {
    const { marks, note } = followMarks([mark('a', 2)], { map: [null, 1, 2] });
    expect(marks).toEqual([mark('a', 1)]);
    expect(note).toBeNull();
  });

  it('moves a mark down when a page is inserted before it', () => {
    const { marks } = followMarks([mark('a', 2)], { map: [1, 3] });
    expect(marks.map((each) => each.page)).toEqual([2 + 1]);
  });

  it('follows a reorder, and keeps the search hit pointing at the same page', () => {
    const { marks } = followMarks([found('a', 1), mark('b', 3)], { map: [3, 1, 2] });
    expect(marks.map((each) => each.page)).toEqual([3, 2]);
    expect(marks[0]?.sourceMatch?.page).toBe(3);
  });

  it('lets a mark go with the page it was on, and says so', () => {
    const { marks, note } = followMarks([mark('a', 1), mark('b', 2)], { map: [null, 1] });
    expect(marks).toEqual([mark('b', 1)]);
    expect(note).toBe(removedWithPagesNote(1));
    expect(note).toContain('1 redaction mark was on a page');
  });

  it('counts an instance that wraps over two lines as the one mark it is', () => {
    const wrapped = [found('a1', 1), { ...found('a2', 1), rect: { ...RECT, y: 586 } }];
    const deleted = followMarks([...wrapped, mark('b', 2)], { map: [null, 1] });
    expect(deleted.note).toBe(removedWithPagesNote(1));
    expect(followMarks(wrapped, { unknown: true }).note).toBe(unfollowedNote(1));
  });

  it('drops every mark when the change could not be followed, and says nothing was redacted', () => {
    const { marks, note } = followMarks([mark('a', 1), mark('b', 2)], { unknown: true });
    expect(marks).toEqual([]);
    expect(note).toBe(unfollowedNote(2));
    expect(note).toContain('Nothing has been redacted');
  });

  it('drops the marks on a page that was rewritten, and keeps the others', () => {
    const { marks, note } = followMarks([mark('a', 1), mark('b', 2)], { changed: [2] });
    expect(marks).toEqual([mark('a', 1)]);
    expect(note).toBe(changedNote(1));
    expect(followMarks([mark('a', 1)], { changed: 'all' }).marks).toEqual([]);
  });

  it('never guesses at a page the map does not cover', () => {
    const { marks } = followMarks([mark('a', 5)], { map: [1, 2] });
    expect(marks).toEqual([]);
  });

  it('leaves untouched marks as the very same objects', () => {
    const original = mark('a', 1);
    const { marks } = followMarks([original], { map: [1, null, 2] });
    expect(marks[0]).toBe(original);
  });
});
