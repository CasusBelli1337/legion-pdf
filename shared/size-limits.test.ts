import { describe, expect, it } from 'vitest';
import {
  LONG_JOB_PAGES,
  MAX_PAGES,
  MAX_UNPACKED_STREAM_BYTES,
  cannotRedactMessage,
  longJobWarning,
  pagesLeftOutMessage,
  pageTooLargeMessage,
  streamTooLargeMessage,
  tooManyPagesMessage,
} from './size-limits';

describe('the size limits', () => {
  it('are the numbers the refusals quote', () => {
    expect(MAX_UNPACKED_STREAM_BYTES).toBe(256 * 1024 * 1024);
    expect(MAX_PAGES).toBe(50_000);
    expect(LONG_JOB_PAGES).toBe(2_000);
  });

  it('refuses an oversized stream in one plain sentence', () => {
    expect(streamTooLargeMessage()).toBe(
      'A part of this file unpacks to more than 256 MB – Legion PDF stopped rather than run out of memory.'
    );
    expect(streamTooLargeMessage(1)).toContain('more than 1 byte –');
  });

  it('says in place of a page why it was not drawn, with the same number', () => {
    expect(pageTooLargeMessage()).toBe(
      'This page was not drawn: a part of it unpacks to more than 256 MB.'
    );
    expect(pageTooLargeMessage(1_204)).toBe(
      'Page 1,204 was not drawn: a part of it unpacks to more than 256 MB.'
    );
    expect(pageTooLargeMessage(null, 64 * 1024)).toContain('more than 65,536 bytes.');
  });

  it('opens up to the page limit and refuses one page past it, with the count', () => {
    expect(tooManyPagesMessage(MAX_PAGES)).toBeNull();
    expect(tooManyPagesMessage(MAX_PAGES + 1)).toBe(
      'This file has 50,001 pages; Legion PDF opens at most 50,000 pages. Split it into smaller files in the program that made it.'
    );
    expect(tooManyPagesMessage(100_000)).toContain('100,000 pages');
  });

  it('warns from the long-job threshold on, and not a page before', () => {
    expect(longJobWarning(LONG_JOB_PAGES - 1, 'The export')).toBeNull();
    expect(longJobWarning(LONG_JOB_PAGES, 'The export')).toBe(
      'The export will go through 2,000 pages, so it may take a while.'
    );
    expect(longJobWarning(12_345, 'Remove hidden information')).toBe(
      'Remove hidden information will go through 12,345 pages, so it may take a while.'
    );
  });

  it('says once which pages a whole-document job left out, and why', () => {
    expect(pagesLeftOutMessage([])).toBeNull();
    expect(pagesLeftOutMessage([7])).toBe(
      'Page 7 was left out: a part of it unpacks to more than 256 MB.'
    );
    expect(pagesLeftOutMessage([7, 9])).toBe(
      'Pages 7 and 9 were left out: a part of each unpacks to more than 256 MB.'
    );
    expect(pagesLeftOutMessage([2, 7, 1_204])).toBe(
      'Pages 2, 7 and 1,204 were left out: a part of each unpacks to more than 256 MB.'
    );
    const many = Array.from({ length: 1_000 }, (_unused, index) => index + 1);
    expect(pagesLeftOutMessage(many)).toBe(
      'Pages 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 and 990 others were left out: a part of each unpacks to more than 256 MB.'
    );
  });

  it('refuses a redaction whose marks sit on a page too large to draw', () => {
    expect(cannotRedactMessage([7])).toBe(
      'Nothing was redacted: marked page 7 cannot be drawn, so the marks there cannot be destroyed. A part of it unpacks to more than 256 MB.'
    );
    expect(cannotRedactMessage([2, 7])).toContain('marked pages 2 and 7 cannot be drawn');
  });

  it('takes a lower limit or threshold where a caller gives one', () => {
    expect(tooManyPagesMessage(4, 3)).toContain('opens at most 3 pages');
    expect(longJobWarning(10, 'The export', 10)).not.toBeNull();
  });
});
