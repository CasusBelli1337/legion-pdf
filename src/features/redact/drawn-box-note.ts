/**
 * A hand-drawn box that takes only part of a word.
 *
 * Redaction rebuilds the page as a picture, so the WORD is gone from the text
 * whatever the box covers – but the picture still shows the letters, or the
 * half of a letter, the box left out. The box is the attorney's to draw (half
 * a table cell, one digit of a number), so it is not stretched for them; they
 * are told, before they apply, and can widen it.
 */

import { useEffect, useState } from 'react';
import type { RedactionBox } from '@shared/types';
import { useViewerController } from '@renderer/components/viewer';

export function drawnBoxNote(count: number): string | null {
  if (count === 0) return null;
  return (
    `${count === 1 ? '1 box covers' : `${count} boxes cover`} only part of a word. ` +
    "The whole word's text is removed, but the part outside the box stays visible in the " +
    'picture. Widen the box if the whole word has to go.'
  );
}

/** The note for the marks as they stand, recounted whenever a box is drawn, moved or resized. */
export function useDrawnBoxNote(marks: readonly RedactionBox[]): string | null {
  const controller = useViewerController();
  const [counted, setCounted] = useState<{ marks: readonly RedactionBox[]; count: number } | null>(
    null
  );

  useEffect(() => {
    let cancelled = false;
    const drawn = marks.filter((mark) => mark.sourceMatch === undefined);
    controller
      .partWordBoxes(drawn)
      .then((count) => {
        if (!cancelled) setCounted({ marks, count });
      })
      .catch(() => {
        // A page that cannot be read has no words to cut through.
        if (!cancelled) setCounted({ marks, count: 0 });
      });
    return () => {
      cancelled = true;
    };
  }, [controller, marks]);

  return counted !== null && counted.marks === marks ? drawnBoxNote(counted.count) : null;
}
