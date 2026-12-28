/**
 * How long the footer's messages stay, as plain arithmetic so it is tested.
 *
 * A receipt ("Stamped 12 pages.") used to stay until the next one, so a line
 * about this morning's work could still be sitting there after lunch. Now it
 * goes after a while – but never from under the attorney: the clock stands
 * still while the pointer or the keyboard is on the line or the line is open
 * in full, and a receipt that still carries its Undo link waits for the link
 * to go first. Errors are not on a clock at all; they stay until dismissed.
 */

import {
  pauseCountdown,
  resumeCountdown,
  startCountdown,
  timeLeft,
  type Countdown,
} from '../../features/undo/countdown';

/** Long enough to read a receipt twice; the next one replaces it sooner anyway. */
export const RECEIPT_MS = 10_000;

/**
 * How long the maker's credit waits after the last message before it comes
 * back. A job that clears the old receipt and posts a new one a moment later
 * would otherwise flash the credit in between.
 */
export const CREDIT_RETURN_MS = 1_500;

export interface ReceiptClock {
  /** The store's `noticeSeq` of the receipt this clock is for. */
  seq: number;
  countdown: Countdown;
}

/** What keeps a receipt where it is. */
export interface ReceiptHolds {
  /** The pointer is over the line or its Undo link. */
  pointer: boolean;
  /** The keyboard is on the line or its Undo link. */
  focus: boolean;
  /** The line is open in full in the strip above the footer. */
  open: boolean;
}

export function isHeld(holds: ReceiptHolds): boolean {
  return holds.pointer || holds.focus || holds.open;
}

/** The clock for the receipt on screen: a new receipt starts afresh; a hold stops the clock. */
export function tickReceipt(
  clock: ReceiptClock | null,
  seq: number,
  held: boolean,
  now: number
): ReceiptClock {
  const current =
    clock !== null && clock.seq === seq ? clock.countdown : startCountdown(now, RECEIPT_MS);
  return { seq, countdown: held ? pauseCountdown(current, now) : resumeCountdown(current, now) };
}

/** Milliseconds until the receipt goes; null while it is held or its Undo link is still up. */
export function receiptDueIn(clock: ReceiptClock, now: number, undoLive: boolean): number | null {
  if (undoLive || clock.countdown.runningSince === null) return null;
  return timeLeft(clock.countdown, now);
}
