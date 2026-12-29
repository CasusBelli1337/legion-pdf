/**
 * Live QA 2026-12-27. D12: the menu's hints were cut to "CHECK CI…" and "ONE
 * PAGE AT A T…". D4: changing the cite prefix greyed every row, because the
 * menu re-read the browser's selection after the prefix box had taken it.
 */

import { describe, expect, it } from 'vitest';
import { wholeDocument } from '../../lib/document-range';
import { commentHint, marksRefusal } from './menu-actions';
import {
  NO_TEXT_TO_CITE,
  PDF_PAGE_NOTE,
  UNREADABLE,
  citeHint,
  copyHint,
  menuSource,
  readingLine,
} from './menu-hints';
import type { SelectionPayload } from './selection-payload';

const QUAD = { x: 90, y: 600, width: 300, height: 12 };

function payloadOf(over: Partial<SelectionPayload> = {}): SelectionPayload {
  return {
    docId: 'doc-1',
    readOn: null,
    text: 'The motion should be denied.',
    cite: {
      basis: 'printed',
      startPage: 2,
      startLine: 4,
      endPage: 2,
      endLine: 5,
      formatted: '(Opp. 2:4-5)',
    },
    citeConfidence: 'high',
    pages: [{ page: 2, text: 'The motion should be denied.', quads: [QUAD] }],
    count: { pages: 1, firstPage: 2, lastPage: 2, lines: 2, pagesWithoutText: [] },
    marksWithheld: false,
    unmarkedPages: [],
    uncheckedPages: [],
    ...over,
  };
}

/** Every sentence the menu can show under a row. */
const SENTENCES = [
  NO_TEXT_TO_CITE,
  PDF_PAGE_NOTE,
  UNREADABLE,
  commentHint(payloadOf({ pages: [payloadOf().pages[0], payloadOf().pages[0]] as never })),
  marksRefusal(payloadOf({ marksWithheld: true })),
  marksRefusal(payloadOf({ unmarkedPages: [4, 6] })),
  readingLine({ page: 212, of: 500 }),
];

describe('D12: the menu speaks in whole sentences', () => {
  it.each(SENTENCES)('"%s" is a sentence, not a clipped label', (sentence) => {
    expect(sentence).toMatch(/^[A-Z]/);
    expect(sentence).not.toMatch(/…|\.\.\.|—/);
    expect(sentence).not.toBe(sentence?.toUpperCase());
  });

  it('shows the cite exactly as it will be pasted', () => {
    expect(citeHint(payloadOf())).toEqual({ cite: '(Opp. 2:4-5)', note: null });
  });

  it('says, before copying, that a cite counts PDF pages', () => {
    const cite = { ...payloadOf().cite, basis: 'pdf-page', formatted: '(PDF page 2, lines 4-5)' };
    const hint = citeHint(payloadOf({ cite: cite as SelectionPayload['cite'] }));

    expect(hint).toEqual({ cite: '(PDF page 2, lines 4-5)', note: PDF_PAGE_NOTE });
  });

  it('says there is nothing to cite, and nothing while it is still reading', () => {
    expect(citeHint(null)).toEqual({ cite: null, note: NO_TEXT_TO_CITE });
    expect(citeHint(undefined)).toEqual({ cite: null, note: null });
  });

  it('tells how much a multi-page Copy holds', () => {
    const count = { pages: 8, firstPage: 1, lastPage: 8, lines: 1185, pagesWithoutText: [] };

    expect(copyHint(payloadOf({ count }))).toBe('PDF pages 1 to 8, 1,185 lines.');
    expect(copyHint(payloadOf())).toBeNull();
  });

  it('names the page it is reading in a long selection', () => {
    expect(readingLine({ page: 212, of: 500 })).toBe('Reading page 212 of 500');
    expect(readingLine(null)).toBe('Reading the selection');
  });

  it('says why a selection across many pages cannot be marked, once, in a sentence', () => {
    const count = { pages: 500, firstPage: 1, lastPage: 500, lines: 15000, pagesWithoutText: [] };
    const long = payloadOf({ marksWithheld: true, pages: [], count });

    expect(marksRefusal(long)).toBe(
      'This selection runs over 500 pages. Highlight, Comment and Redact work on 25 pages or ' +
        'fewer at a time.'
    );
    // The one sentence covers Comment too; its own row does not repeat it.
    expect(commentHint(long)).toBeNull();
    expect(marksRefusal(payloadOf())).toBeNull();
  });

  it('says which pages could not be marked rather than marking the rest', () => {
    expect(marksRefusal(payloadOf({ unmarkedPages: [4] }))).toBe(
      'Nothing was marked: the words on page 4 could not be placed. Select the other pages on their own.'
    );
    expect(marksRefusal(payloadOf({ unmarkedPages: [4, 6, 9] }))).toContain('pages 4, 6 and 9');
  });
});

describe('D4: the menu acts on what was selected when it opened', () => {
  it('uses the selection the viewer is holding', () => {
    const held = wholeDocument(3);
    expect(menuSource(undefined, held, null)).toBe(held);
  });

  it('copies the browser’s selection rather than keeping hold of it', () => {
    // The live object: once the prefix box takes the caret it reports nothing.
    const live = { isCollapsed: true, rangeCount: 0 } as unknown as Selection;
    const source = menuSource(undefined, null, live);

    expect(source).not.toBe(live);
    expect(source).toEqual([]);
  });

  it('prefers a selection it was handed', () => {
    const runs = [{ page: 1, itemIndex: 0, from: 0, to: 4 }];
    expect(menuSource(runs, wholeDocument(3), null)).toBe(runs);
  });
});
