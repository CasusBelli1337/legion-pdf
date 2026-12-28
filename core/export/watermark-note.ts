/**
 * A watermark ("CONFIDENTIAL" laid across every page) is not the page's text:
 * typed into the paragraphs it lies over, it would cut each of them in two.
 * It is left out, and the receipt says which words and how to put one back.
 */

import type { PageLayout } from '@shared/types';

/** The words of the document's watermarks, each once, in the order met. */
function wordsOf(pages: readonly PageLayout[]): string[] {
  const seen = new Set<string>();
  for (const page of pages) {
    const text = page.runs
      .filter((run) => run.role === 'watermark')
      .map((run) => run.text.trim())
      .filter((part) => part !== '')
      .join(' ');
    if (text !== '') seen.add(text);
  }
  return [...seen];
}

/** What the receipt says about a watermark left out, or null when the pages carry none. */
export function watermarkNote(pages: readonly PageLayout[]): string | null {
  const words = wordsOf(pages);
  if (words.length === 0) return null;
  const quoted = words
    .slice(0, 3)
    .map((each) => `"${each}"`)
    .join(', ');
  return `The watermark across the pages (${quoted}) was left out of the text. Put one back in Word with Design > Watermark.`;
}
