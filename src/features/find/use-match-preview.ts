/**
 * Counts the hits for what is being typed, a moment after the typing stops, so
 * the dropdown can say "4 matches for "redact"" before Enter is pressed. It
 * runs the same search Enter runs (the page text is cached after the first
 * pass, so the Enter that follows is instant) but moves nothing: no highlight,
 * no jump, no hit list – those are still Enter's to do.
 */

import { useEffect, useRef, useState } from 'react';
import type { ViewerApi } from '../../components/viewer';
import { PREVIEW_MIN_LENGTH, type MatchPreview } from './box-options';

/** Long enough that a word typed at speed is counted once, not once per letter. */
const SETTLE_MS = 250;

interface Counted extends MatchPreview {
  docId: string;
}

export function useMatchPreview(
  api: ViewerApi | null,
  query: string,
  enabled: boolean
): MatchPreview | null {
  const [counted, setCounted] = useState<Counted | null>(null);
  // The api object changes on every scroll; the count must not restart with it.
  const apiRef = useRef(api);
  useEffect(() => {
    apiRef.current = api;
  }, [api]);
  const docId = api?.docId ?? null;

  useEffect(() => {
    if (!enabled || docId === null || query.trim().length < PREVIEW_MIN_LENGTH) return;
    let live = true;
    const timer = window.setTimeout(() => {
      const viewer = apiRef.current;
      if (viewer === null || viewer.docId !== docId) return;
      const report = (count: number | null, progress: string | null): void => {
        if (live) setCounted({ docId, query, count, progress });
      };
      report(null, null);
      void viewer
        .findText(query, (page, total) => report(null, `Page ${page} of ${total}`))
        .then((found) => report(found.length, null))
        .catch(() => live && setCounted(null));
    }, SETTLE_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [docId, enabled, query]);

  return counted !== null && counted.docId === docId ? counted : null;
}
