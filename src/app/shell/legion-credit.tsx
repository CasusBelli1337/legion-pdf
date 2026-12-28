/**
 * Who made this, on the right of the status footer. Quiet on purpose: the
 * attorney's document is the point, and this is a maker's mark, not an advert.
 * It stays put while the footer carries a message, as long as there is room for
 * both. When there is not, the line about the work wins: the blurb hides WHOLE
 * – the row wraps, and only its first line shows – so it is never cut mid-word,
 * and it fades back a moment after there is room again rather than blinking.
 */

import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useCreditQuiet } from './use-footer-timing';

const BLURB = 'Built by Legion – actually reliable litigation drafting at AI speed';
const SITE = 'legion.law';
const SITE_URL = 'https://www.legion.law';

/** True while the blurb has wrapped out of the row for want of room. */
function useWrappedAway(ref: RefObject<HTMLSpanElement | null>): boolean {
  const [isAway, setAway] = useState(false);
  useLayoutEffect(() => {
    const blurb = ref.current;
    const row = blurb?.parentElement ?? null;
    if (blurb === null || row === null) return;
    const look = (): void => setAway(blurb.offsetTop - row.offsetTop >= row.clientHeight);
    look();
    const observer = new ResizeObserver(look);
    observer.observe(row);
    return () => observer.disconnect();
  }, [ref]);
  return isAway;
}

export function LegionCredit() {
  const blurb = useRef<HTMLSpanElement>(null);
  const isQuiet = useCreditQuiet(useWrappedAway(blurb));
  return (
    // Right to left, the link first: it holds its place, and what does not fit beside it wraps away.
    <span className="ml-auto flex h-7 min-w-24 flex-1 flex-row-reverse flex-wrap gap-x-1.5 overflow-hidden pl-3">
      <button
        type="button"
        onClick={() => void window.librarius.app.openExternal(SITE_URL).catch(() => undefined)}
        title={`Open ${SITE_URL} in your browser`}
        className="readout h-7 shrink-0 text-text-muted underline decoration-dotted underline-offset-2 transition-colors duration-150 hover:text-brand-400"
      >
        {SITE}
      </button>
      <span
        ref={blurb}
        className={`readout h-7 shrink-0 leading-7 whitespace-nowrap text-text-muted ${
          isQuiet ? 'opacity-0' : 'opacity-100 transition-opacity duration-500'
        }`}
      >
        {BLURB} <span aria-hidden>·</span>
      </span>
    </span>
  );
}
