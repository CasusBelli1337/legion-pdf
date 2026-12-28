/**
 * Which pages of the document in front carry real text – the check Recognize
 * text (OCR) makes before it runs. Document properties shows it, and every tool
 * that works on words (Redact's search, Edit text, Centurion) uses it to say
 * plainly when a scan leaves it nothing to work on. Tied to the bytes it was
 * read from, so an edit (OCR itself) re-reads it.
 */

import { useEffect, useState } from 'react';
import type { DocumentSession } from '@shared/types';

export interface TextCoverage {
  withText: number;
  total: number;
}

export type TextCoverageState = TextCoverage | 'checking' | 'unknown';

interface ReadFrom {
  source: Uint8Array;
  value: TextCoverage | 'unknown';
}

export function useTextCoverage(session: DocumentSession): TextCoverageState {
  const [found, setFound] = useState<ReadFrom | null>(null);
  const { id, bytes } = session;
  useEffect(() => {
    let live = true;
    window.librarius.ocr
      .detect(id)
      .then((result) => {
        const value = { withText: result.pagesWithText.length, total: result.pageCount };
        if (live) setFound({ source: bytes, value });
      })
      // "Checking" forever would be wrong; a check that failed says so.
      .catch(() => live && setFound({ source: bytes, value: 'unknown' }));
    return () => {
      live = false;
    };
  }, [bytes, id]);
  return found !== null && found.source === bytes ? found.value : 'checking';
}

/** Pages with no text behind them, once the check has an answer; 0 while it has none. */
export function pagesWithoutText(coverage: TextCoverageState): number {
  if (coverage === 'checking' || coverage === 'unknown') return 0;
  return Math.max(0, coverage.total - coverage.withText);
}

/** True once the check has found no text on ANY page: the whole document is a scan. */
export function isWholeScan(coverage: TextCoverageState): boolean {
  if (coverage === 'checking' || coverage === 'unknown') return false;
  return coverage.total > 0 && coverage.withText === 0;
}
