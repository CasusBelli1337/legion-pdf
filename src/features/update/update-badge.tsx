/**
 * The owner's brief, in his words: "a little yellow triangle and exclamation
 * mark somewhere around the edges. A polite heads up there is an update should
 * they want to do so. Nothing forced upon opening. Nothing required."
 *
 * So: one small warning triangle in the status footer's right-hand corner,
 * rendered only while a newer release is known. No dialog, no toast, no focus
 * taken. Clicking it opens UpdatePopover above it; Escape or a click elsewhere
 * puts the popover away, and the triangle stays.
 */

import { useEffect, useRef } from 'react';
import { TriangleAlert } from 'lucide-react';
import { badgeLabel } from './update-copy';
import { UpdatePopover } from './update-popover';
import { connectUpdates, hasRelease, useUpdateStore } from './update-store';
import { isPlainKey } from '@renderer/lib/keys';

function useDismiss(isOpen: boolean, setOpen: (isOpen: boolean) => void) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const close = (): void => setOpen(false);
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isPlainKey(event, 'Escape')) close();
    };
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && ref.current?.contains(event.target) !== true) close();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [isOpen, setOpen]);
  return ref;
}

export function UpdateBadge() {
  const update = useUpdateStore((state) => state.update);
  const isOpen = useUpdateStore((state) => state.isOpen);
  const setOpen = useUpdateStore((state) => state.setOpen);
  useEffect(() => connectUpdates(), []);
  const ref = useDismiss(isOpen, setOpen);

  if (!hasRelease(update)) return null;
  const label = badgeLabel(update);
  return (
    // The footer's far-right corner, past the Legion credit: the footer renders
    // it last, so the tab order matches what is seen.
    <span ref={ref} className="relative ml-1 flex shrink-0 items-center">
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={isOpen}
        data-update-badge={update.status}
        onClick={() => setOpen(!isOpen)}
        className="flex h-5 w-5 items-center justify-center rounded text-update-edge transition-colors duration-150 hover:bg-armory-interactive"
      >
        <TriangleAlert size={16} strokeWidth={2} className="fill-update-fill" aria-hidden />
      </button>
      {isOpen && <UpdatePopover state={update} onClose={() => setOpen(false)} />}
    </span>
  );
}
