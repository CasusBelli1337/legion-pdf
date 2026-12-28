/**
 * Cutting text into the pieces a line may break between: words, and the parts
 * of a hyphenated word. The page's own text and the text an attorney types are
 * cut by the same rule, which is what lets the two be matched word for word.
 */

const BREAK_AFTER = /([\p{L}\p{N}][-‐–—])(?=[\p{L}\p{N}])/u;
export const ENDS_BREAKABLE = /[\p{L}\p{N}][-‐–—]$/u;
export const STARTS_WORD = /^[\p{L}\p{N}]/u;

/** "attorney-client" → ["attorney-", "client"]; a word with no inner dash is one part. */
export function partsOf(word: string): string[] {
  const parts: string[] = [];
  let rest = word;
  for (;;) {
    const found = BREAK_AFTER.exec(rest);
    if (found === null) break;
    const end = found.index + found[1]!.length;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  if (rest !== '') parts.push(rest);
  return parts;
}

export interface TypedToken {
  text: string;
  glued: boolean;
  breaks: number;
}

/** The typed text cut the way the page's own text is cut. */
export function tokensOfText(text: string): TypedToken[] {
  const tokens: TypedToken[] = [];
  let breaks = 0;
  for (const piece of text.replace(/\r\n?/g, '\n').split('\n')) {
    for (const word of piece.split(/[ \t]+/).filter((part) => part !== '')) {
      partsOf(word).forEach((part, partIndex) => {
        tokens.push({ text: part, glued: partIndex > 0, breaks: tokens.length === 0 ? 0 : breaks });
        breaks = 0;
      });
    }
    breaks += 1;
  }
  return tokens;
}
