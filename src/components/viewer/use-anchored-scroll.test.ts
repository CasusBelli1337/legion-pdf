import { describe, expect, it } from 'vitest';
import { anchorShift } from './use-anchored-scroll';

describe('keeping the reading position when a strip appears above the page', () => {
  it('scrolls down by the height of a banner that pushed the page down', () => {
    expect(anchorShift(80, 128, 2400)).toBe(48);
  });

  it('scrolls back up by the height of a banner that went away', () => {
    expect(anchorShift(128, 80, 2400)).toBe(-48);
  });

  it('leaves the view alone when the top edge did not move (a window resize)', () => {
    expect(anchorShift(80, 80, 2400)).toBe(0);
  });

  it('does not move a document read from its very top', () => {
    expect(anchorShift(80, 128, 0)).toBe(0);
  });

  it('never scrolls above the start of the document', () => {
    expect(anchorShift(128, 80, 20)).toBe(-20);
  });
});
