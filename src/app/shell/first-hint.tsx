/**
 * The one-time hint, in the chrome just above the status footer – never over
 * the page the attorney is about to click. A strip at the bottom also leaves
 * the document where it was: shortening the view from below does not move a
 * line of text under the pointer.
 *
 * A hint counts as seen the moment it appears, so it never comes back after a
 * restart, even if "Got it" was never pressed. It stays up while its tool is on.
 */

import { useEffect, useRef, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import { activeToolIds, hintToShow, useHintsSeen, type FirstHint } from './first-hints';
import { useQuickState } from './use-quick-state';

function useFirstHint(): [FirstHint | null, () => void] {
  const key = activeToolIds(useQuickState()).join(' ');
  const [showing, setShowing] = useState<FirstHint | null>(null);
  const before = useRef<readonly string[]>([]);

  useEffect(() => {
    const now = key === '' ? [] : key.split(' ');
    const seen = useHintsSeen.getState();
    const next = hintToShow(before.current, now, new Set(seen.seen));
    before.current = now;
    if (next !== null) {
      seen.markSeen(next.id);
      setShowing(next);
      return;
    }
    setShowing((current) => (current !== null && now.includes(current.id) ? current : null));
  }, [key]);

  return [showing, () => setShowing(null)];
}

export function FirstUseHint() {
  const [hint, dismiss] = useFirstHint();
  if (hint === null) return null;

  return (
    <div
      role="status"
      aria-label="Tip"
      className="flex shrink-0 items-center gap-3 border-t border-armory-border bg-armory-elevated px-3 py-2"
    >
      <Lightbulb size={16} className="shrink-0 text-brand-400" aria-hidden />
      <p className="min-w-0 flex-1 text-sm leading-snug">
        <span className="font-semibold text-text-primary">{hint.title}</span>{' '}
        <span className="text-text-secondary">{hint.detail}</span>
      </p>
      <button
        type="button"
        onClick={dismiss}
        className="shrink-0 rounded-md bg-brand-700 px-3 py-1.5 text-xs font-medium text-text-on-brand transition-colors duration-150 hover:bg-brand-600"
      >
        Got it
      </button>
    </div>
  );
}
