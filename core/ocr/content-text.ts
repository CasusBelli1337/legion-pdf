/**
 * How many characters does a page's content stream actually SHOW?
 *
 * That single number is the text-layer detector: a scanned page draws one image
 * and shows nothing, while a born-digital page (or a page we have already
 * OCR'd) shows hundreds of characters. Counting characters rather than
 * operators keeps a lone stamped page number from passing as a text layer.
 *
 * It is also the count a whiteout and a redaction prove their edits against,
 * so it reads strings with the editor's own lexer: one reading of escapes,
 * octal codes and odd-length hex strings, never a second dialect that drifts.
 */

import { tokenize } from '../edit/content-lexer';

/** Operators that show the strings before them; `TJ` shows an array of them. */
const SHOW_OPERATORS = new Set(['Tj', 'TJ', "'", '"']);

/**
 * Characters (string bytes) shown by a decoded content stream. Zero means the
 * page draws no text at all — the signature of a scan that needs OCR.
 */
export function countShownCharacters(content: Uint8Array): number {
  let pending = 0;
  let shown = 0;
  for (const token of tokenize(content)) {
    if (token.kind === 'string') pending += token.bytes.length;
    if (token.kind !== 'operator') continue;
    if (SHOW_OPERATORS.has(token.text)) shown += pending;
    pending = 0;
  }
  return shown;
}
