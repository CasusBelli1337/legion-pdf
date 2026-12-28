/**
 * Live QA 2026-12-27, D2. Ctrl+C on a selection that ran past the pages on
 * screen put only the on-screen part on the clipboard. The decision that stops
 * the browser's own copy in exactly that case is pinned here.
 */

import { describe, expect, it } from 'vitest';
import { wholeDocument } from '../../lib/document-range';
import type { DocumentRange } from '../../lib/document-range';
import { copyFailure, copyPlan, copyProgress, copyReceipt } from './copy-plan';
import type { CopySituation } from './copy-plan';

const ON_SCREEN: DocumentRange = {
  start: { page: 1, itemIndex: 0, offset: 0 },
  end: { page: 3, itemIndex: 31, offset: 95 },
};

function situation(over: Partial<CopySituation>): CopySituation {
  return {
    held: null,
    onScreen: null,
    inPages: false,
    elsewhere: false,
    fromTextBox: false,
    ...over,
  };
}

describe('what Ctrl+C does', () => {
  it('reads the file when the selection runs past the pages on screen', () => {
    const selectAll = situation({ held: wholeDocument(500), onScreen: ON_SCREEN, inPages: true });
    expect(copyPlan(selectAll)).toBe('read-file');
  });

  it('reads the file when the selected pages have all scrolled away', () => {
    expect(copyPlan(situation({ held: ON_SCREEN }))).toBe('read-file');
  });

  it('lets the browser copy first when every selected word is on screen', () => {
    const short = situation({ held: ON_SCREEN, onScreen: ON_SCREEN, inPages: true });
    expect(copyPlan(short)).toBe('upgrade');
    expect(copyPlan(situation({ onScreen: ON_SCREEN, inPages: true }))).toBe('upgrade');
  });

  it('leaves a copy from a panel or a text box alone, whatever the document has selected', () => {
    expect(copyPlan(situation({ held: wholeDocument(500), elsewhere: true }))).toBe('leave');
    expect(copyPlan(situation({ held: wholeDocument(500), fromTextBox: true }))).toBe('leave');
    expect(copyPlan(situation({}))).toBe('leave');
  });
});

describe('what the footer says about a long copy', () => {
  const copied = { pages: 500, firstPage: 1, lastPage: 500, lines: 15000, pagesWithoutText: [] };

  it('gives the pages and the lines once it has landed', () => {
    expect(copyReceipt(copied)).toBe('Copied pages 1 to 500: 15,000 lines.');
    expect(copyReceipt({ ...copied, pagesWithoutText: [7, 9] })).toBe(
      'Copied pages 1 to 500: 15,000 lines. 2 pages had no text to copy.'
    );
    expect(copyReceipt({ ...copied, pages: 1, lastPage: 1, lines: 1 })).toBe(
      'Copied page 1: 1 line.'
    );
  });

  it('counts the pages while it reads, once the copy is long enough to notice', () => {
    expect(copyProgress(212, 500)).toBe('Copying page 212 of 500');
    expect(copyProgress(2, 3)).toBeNull();
  });

  it('says nothing was copied when the copy is refused', () => {
    expect(copyFailure(new Error('The page could not be read.'))).toBe(
      'Nothing was copied. The page could not be read.'
    );
    const partial = new Error('Only part of the selection could be read, so nothing was copied.');
    expect(copyFailure(partial)).toBe(partial.message);
  });
});
