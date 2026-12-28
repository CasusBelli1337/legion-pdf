/**
 * The footer's timers (rules in `footer-timing.ts`): the receipt that retires
 * itself, and the credit that waits a moment before it comes back.
 */

import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store';
import {
  CREDIT_RETURN_MS,
  isHeld,
  receiptDueIn,
  tickReceipt,
  type ReceiptClock,
  type ReceiptHolds,
} from './footer-timing';

/** Takes the receipt down – unless a newer one has replaced it meanwhile. */
function retireReceipt(seq: number): void {
  const store = useAppStore.getState();
  if (store.noticeSeq === seq && store.notice !== null) store.setNotice(null);
}

export function useReceiptLifetime(holds: ReceiptHolds, undoLive: boolean): void {
  const notice = useAppStore((state) => state.notice);
  const seq = useAppStore((state) => state.noticeSeq);
  const clock = useRef<ReceiptClock | null>(null);
  const held = isHeld(holds);
  useEffect(() => {
    if (notice === null) {
      clock.current = null;
      return;
    }
    const now = Date.now();
    clock.current = tickReceipt(clock.current, seq, held, now);
    const due = receiptDueIn(clock.current, now, undoLive);
    if (due === null) return;
    const timer = window.setTimeout(() => retireReceipt(seq), due);
    return () => window.clearTimeout(timer);
  }, [notice, seq, held, undoLive]);
}

/**
 * True while a message shows and for a moment after the last one goes, so a
 * receipt replacing a receipt never flashes the credit in between.
 */
export function useCreditQuiet(messageShowing: boolean): boolean {
  const [lingering, setLingering] = useState(false);
  const [wasShowing, setWasShowing] = useState(messageShowing);
  // A message just went: linger, in the same render, so the credit never paints in between.
  if (wasShowing !== messageShowing) {
    setWasShowing(messageShowing);
    setLingering(!messageShowing);
  }
  useEffect(() => {
    if (!lingering) return;
    const timer = window.setTimeout(() => setLingering(false), CREDIT_RETURN_MS);
    return () => window.clearTimeout(timer);
  }, [lingering]);
  return messageShowing || lingering;
}
