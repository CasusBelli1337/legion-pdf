import { describe, expect, it } from 'vitest';
import { focusAfterClose, type Focusable } from './use-focus-return';

const opener: Focusable = { isConnected: true, focus: () => undefined };

describe('focus after a panel closes', () => {
  it('goes back to the opener when the keyboard was inside the panel', () => {
    expect(focusAfterClose(opener, true, false)).toBe(opener);
  });

  it('stays put when the panel was shut from outside (its icon pressed again)', () => {
    expect(focusAfterClose(opener, false, false)).toBeNull();
  });

  it('never takes focus back from something that has claimed it since', () => {
    expect(focusAfterClose(opener, true, true)).toBeNull();
  });

  it('gives up when the opener is gone or there was none', () => {
    expect(focusAfterClose({ ...opener, isConnected: false }, true, false)).toBeNull();
    expect(focusAfterClose(null, true, false)).toBeNull();
  });
});
