/**
 * "Undo", right in the footer line that reports a change ("Deleted 3 pages.
 * 9 left. Undo"). People trust a tool more when the way back is in front of
 * them. It stays for a few seconds – longer while the pointer or the keyboard
 * is on it – takes back exactly the change on that line, and is gone the
 * moment anything else changes the document (undo-offer.ts holds those rules).
 * Ctrl+Z and the toolbar's Undo are untouched by it.
 */

import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '@renderer/app/store';
import { undoChange } from '@renderer/app/undo-actions';
import {
  pauseCountdown,
  resumeCountdown,
  startCountdown,
  timeLeft,
  type Countdown,
} from './countdown';
import { dismissOffer, isOfferLive, useUndoOffer, type UndoOffer } from './undo-offer';

/** Takes the link away when its time is up; the clock stands still while `isHeld`. */
function useExpiry(isHeld: boolean): void {
  const clock = useRef<Countdown | null>(null);
  useEffect(() => {
    const now = Date.now();
    const current = clock.current;
    if (current === null) clock.current = startCountdown(now);
    else clock.current = isHeld ? pauseCountdown(current, now) : resumeCountdown(current, now);
    if (isHeld) return;
    const timer = window.setTimeout(dismissOffer, timeLeft(clock.current, now));
    return () => window.clearTimeout(timer);
  }, [isHeld]);
}

function LiveLink({ offer }: { offer: UndoOffer }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useExpiry(hovered || focused);
  return (
    <button
      type="button"
      className="shrink-0 rounded-sm text-xs font-medium text-brand-400 underline underline-offset-2 transition-colors duration-150 hover:text-brand-300"
      title="Take back this change"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onClick={() => {
        dismissOffer();
        void undoChange(offer.docId, offer.mark, offer.priorMark);
      }}
    >
      Undo
    </button>
  );
}

export function UndoLink() {
  const offer = useUndoOffer((state) => state.offer);
  const live = useAppStore((state) => isOfferLive(offer, state));
  if (!live || offer === null) return null;
  // Keyed by the change, so a new change starts a fresh clock.
  return <LiveLink key={`${offer.docId}:${offer.mark}`} offer={offer} />;
}
