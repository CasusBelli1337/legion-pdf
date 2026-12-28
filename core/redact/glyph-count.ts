/**
 * The second counter, for terms the byte scan cannot see.
 *
 * Word, LibreOffice and most modern producers draw text through subset fonts
 * whose codes are glyph numbers, so "Daniel" is never a string of letters
 * anywhere in the file. The byte scan counts zero before and zero after, and
 * zero-equals-zero proves nothing. This counter reads each page the way a
 * reader does — through the fonts' own maps back to letters — so a term that
 * was on the page can be counted on the page.
 */

import type { PDFDocument } from 'pdf-lib';
import { readPageText } from '@core/edit';
import { decoderFor } from '@core/edit/inspect-text';
import { throwIfTooLarge } from '@core/streams/decode-capped';

/** Letters only, lowercased: spacing between glyphs is not reliably drawn as spaces. */
function squeezed(text: string): string {
  return text.replace(/\s+/g, '').toLowerCase();
}

async function pageLetters(document: PDFDocument, page: number): Promise<string> {
  try {
    const text = await readPageText(document, page);
    const decode = decoderFor(text.codecs);
    return squeezed(text.glyphs.map(decode).join(''));
  } catch (error) {
    throwIfTooLarge(error);
    // A page whose content cannot be parsed shows no countable text.
    return '';
  }
}

function occurrences(haystack: string, needle: string): number {
  if (needle.length === 0) return 0;
  let count = 0;
  for (
    let at = haystack.indexOf(needle);
    at !== -1;
    at = haystack.indexOf(needle, at + needle.length)
  ) {
    count += 1;
  }
  return count;
}

/** How many times each term is drawn on the document's pages, read through the fonts. */
export async function countDrawnTerms(
  document: PDFDocument,
  terms: readonly string[]
): Promise<Map<string, number>> {
  const counts = new Map(terms.map((term) => [term, 0]));
  if (terms.length === 0) return counts;
  for (let page = 1; page <= document.getPageCount(); page += 1) {
    const letters = await pageLetters(document, page);
    for (const term of terms) {
      counts.set(term, (counts.get(term) ?? 0) + occurrences(letters, squeezed(term)));
    }
  }
  return counts;
}
