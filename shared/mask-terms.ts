/**
 * Masking redacted terms out of names — file names above all, the first thing
 * that travels. A file is rarely named with the exact term: "Perrin Vale" turns
 * up as `Statement_of_Perrin_Vale.pdf`, `Perrin-Vale statement.pdf` or just
 * `Vale statement.pdf`. So every WORD of every term is masked on its own,
 * whatever separates it, case ignored. Masking too much is the safe mistake.
 * Pure rules both the main process and the renderer apply.
 */

export const MASK = '[redacted]';

/** The words of the terms worth masking: two or more letters or digits, longest first. */
export function termTokens(terms: readonly string[]): string[] {
  const tokens = terms
    .flatMap((term) => term.split(/[^\p{L}\p{N}]+/u))
    .map((token) => token.toLowerCase())
    .filter((token) => token.length >= 2);
  return [...new Set(tokens)].sort((left, right) => right.length - left.length);
}

function escaped(token: string): string {
  return token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `text` with every word of every term replaced by [redacted]. */
export function maskTermTokens(text: string, terms: readonly string[]): string {
  return termTokens(terms).reduce(
    (masked, token) => masked.replace(new RegExp(escaped(token), 'giu'), MASK),
    text
  );
}

/** True when `text` carries any word of any term. */
export function carriesTermToken(text: string, terms: readonly string[]): boolean {
  return maskTermTokens(text, terms) !== text;
}
