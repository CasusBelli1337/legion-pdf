import { describe, expect, it } from 'vitest';
import { scrollDeltaFor } from './reveal-area';

describe('scrollDeltaFor', () => {
  const view = { top: 200, height: 600 };

  it('scrolls down to bring a hit low on the page up to just above the middle', () => {
    // Hit centred at 950, below the viewport (200–800); the target line is 200 + 240 = 440.
    expect(scrollDeltaFor(view, { top: 940, height: 20 })).toBe(510);
  });

  it('scrolls up for a hit above the viewport', () => {
    expect(scrollDeltaFor(view, { top: 100, height: 20 })).toBe(-330);
  });

  it('does not move a hit already on the target line', () => {
    expect(scrollDeltaFor(view, { top: 430, height: 20 })).toBe(0);
  });
});
