/**
 * Did the pages' words reach the Word file? verify.ts proves the file holds
 * the paragraphs that were BUILT; this asks the question one step earlier —
 * whether everything the pages said was built at all. The letters of the
 * pages' body text are counted against the letters in the file's parts
 * (document, footnotes, headers and footers). Letters, not words: how a PDF
 * cuts its text into pieces does not move the count, and neither does a
 * hyphen healed at a line's end.
 *
 * A shortfall is not refused — the file is still the best rebuilding there
 * is — but it is SAID, in the receipt, with how much. A Word file that opens
 * fine and is missing a paragraph is the failure this codebase fears most.
 */

import JSZip from 'jszip';
import type { PageLayout } from '@shared/types';

export interface LetterCheck {
  /** Letters in the pages' body text. */
  total: number;
  /** How many of them the Word file holds nowhere. */
  missing: number;
}

function addLetters(counts: Map<string, number>, text: string): void {
  for (const letter of text.normalize('NFKD').toLowerCase()) {
    if (letter >= 'a' && letter <= 'z') counts.set(letter, (counts.get(letter) ?? 0) + 1);
  }
}

function unescaped(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** The letters of every text part of the Word file. */
async function lettersInFile(bytes: Uint8Array): Promise<Map<string, number>> {
  const zip = await JSZip.loadAsync(bytes);
  const counts = new Map<string, number>();
  for (const entry of zip.file(/^word\/(document|footnotes|header\d*|footer\d*)\.xml$/)) {
    const xml = await entry.async('string');
    for (const match of xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)) {
      addLetters(counts, unescaped(match[1] ?? ''));
    }
  }
  return counts;
}

/** The pages' body letters against the file's. `pages` are the ones rebuilt as text. */
export async function checkLetters(
  pages: readonly PageLayout[],
  bytes: Uint8Array
): Promise<LetterCheck> {
  const wanted = new Map<string, number>();
  for (const page of pages) {
    for (const run of page.runs) if (run.role === 'body') addLetters(wanted, run.text);
  }
  const held = await lettersInFile(bytes);
  let total = 0;
  let missing = 0;
  for (const [letter, count] of wanted) {
    total += count;
    missing += Math.max(0, count - (held.get(letter) ?? 0));
  }
  return { total, missing };
}

/** A shortfall under this share of the letters (and under this many) is counting noise. */
const QUIET_SHARE = 0.01;
const QUIET_LETTERS = 30;

/** What the receipt says when text did not reach the file, or null when it all did. */
export function missingTextNote(check: LetterCheck): string | null {
  if (check.missing <= Math.max(QUIET_LETTERS, QUIET_SHARE * check.total)) return null;
  const share = Math.max(1, Math.round((100 * check.missing) / Math.max(1, check.total)));
  return `About ${share}% of the pages' text could not be found in the Word file. Check it against the PDF before relying on it.`;
}
