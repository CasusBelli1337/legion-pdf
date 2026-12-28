import { describe, expect, it } from 'vitest';
import { RECEIPT_MS, isHeld, receiptDueIn, tickReceipt } from './footer-timing';

const FREE = { pointer: false, focus: false, open: false };

describe('how long a receipt stays in the footer', () => {
  it('goes by itself after about ten seconds', () => {
    const clock = tickReceipt(null, 1, false, 0);
    expect(RECEIPT_MS).toBe(10_000);
    expect(receiptDueIn(clock, 0, false)).toBe(10_000);
    expect(receiptDueIn(clock, 9_000, false)).toBe(1_000);
    expect(receiptDueIn(clock, 12_000, false)).toBe(0);
  });

  it('stands still while the pointer or the keyboard is on it, or it is open in full', () => {
    expect(isHeld(FREE)).toBe(false);
    expect(isHeld({ ...FREE, pointer: true })).toBe(true);
    expect(isHeld({ ...FREE, focus: true })).toBe(true);
    expect(isHeld({ ...FREE, open: true })).toBe(true);

    let clock = tickReceipt(null, 1, false, 0);
    clock = tickReceipt(clock, 1, true, 4_000);
    expect(receiptDueIn(clock, 60_000, false)).toBeNull();
    clock = tickReceipt(clock, 1, false, 60_000);
    expect(receiptDueIn(clock, 60_000, false)).toBe(6_000);
  });

  it('waits for its Undo link to go first', () => {
    const clock = tickReceipt(null, 1, false, 0);
    expect(receiptDueIn(clock, 11_000, true)).toBeNull();
    expect(receiptDueIn(clock, 11_000, false)).toBe(0);
  });

  it('starts afresh for a new receipt, even with the same words', () => {
    const first = tickReceipt(null, 1, false, 0);
    const second = tickReceipt(first, 2, false, 9_000);
    expect(receiptDueIn(second, 9_000, false)).toBe(10_000);
    expect(tickReceipt(second, 2, false, 9_500).countdown).toBe(second.countdown);
  });
});
