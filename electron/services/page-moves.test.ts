import { describe, expect, it } from 'vitest';
import { moveAcross } from './page-moves';

describe('what a change did to the page numbers', () => {
  it('says nothing when nothing moved', () => {
    expect(moveAcross(undefined, 5, 5)).toBeNull();
    expect(moveAcross([1, 2, 3], 3, 3)).toBeNull();
  });

  it('passes a declared move on', () => {
    expect(moveAcross([null, 1, 2], 3, 2)).toEqual({ map: [null, 1, 2] });
    expect(moveAcross([2, 1], 2, 2)).toEqual({ map: [2, 1] });
  });

  // The drift guard: a page operation that forgets to say where pages went
  // must not leave a redaction mark trusted on the wrong page.
  it('treats a page count that changed without a map as unknown', () => {
    expect(moveAcross(undefined, 5, 4)).toEqual({ unknown: true });
    expect(moveAcross(undefined, 5, 6)).toEqual({ unknown: true });
  });

  it('treats a map that does not fit the document as unknown', () => {
    expect(moveAcross([1, 2], 3, 3)).toEqual({ unknown: true });
    expect(moveAcross([1, 1, 2], 3, 2)).toEqual({ unknown: true });
    expect(moveAcross([1, 2, 9], 3, 3)).toEqual({ unknown: true });
  });
});
