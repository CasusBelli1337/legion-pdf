/**
 * One spelling for the many ways a page writes the same character.
 *
 * An attorney types `O'Brien` and `545-45-6789`. The page was typeset: a curly
 * apostrophe, non-breaking hyphens, a non-breaking space, an "fi" ligature, a
 * soft hyphen in the middle of a name. Search that compares the raw characters
 * misses every one of those and says nothing (red team R2-H1). Both the page
 * and the typed term are folded with this before they are compared.
 */

const SINGLE_QUOTES = /[\u2018\u2019\u201a\u201b\u2032\u2035\u02bc\u02b9`\u00b4]/g;
const DOUBLE_QUOTES = /[\u201c\u201d\u201e\u201f\u2033\u2036\u00ab\u00bb]/g;
const DASHES = /[\u2010-\u2015\u2212\u2043\ufe58\ufe63\uff0d]/g;
/** Characters that take no room and mean nothing to a reader: soft hyphen, zero-width marks. */
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;

/** Accents and other marks that sit on a letter: "Jose Munoz" has to find "José Muñoz", and the reverse. */
const COMBINING_MARKS = /\p{M}+/gu;

/**
 * The folded form of a piece of text: compatibility forms split apart (a
 * ligature becomes its letters, a full-width letter the plain one, a
 * non-breaking space a space), accents dropped, quotes and
 * dashes made plain, every kind of blank made a space, all of it lowercase.
 * Folding one character can yield none (a soft hyphen) or several (a ligature).
 */
export function fold(text: string): string {
  return text
    .replace(INVISIBLE, '')
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(DASHES, '-')
    .replace(/\s/g, ' ')
    .toLowerCase();
}

/** A typed term, folded, with runs of blanks made one and the ends trimmed. */
export function foldQuery(query: string): string {
  return fold(query).replace(/ +/g, ' ').trim();
}

/** True for a folded character that is a letter or a digit. */
export function isWordChar(char: string): boolean {
  return /[\p{L}\p{N}]/u.test(char);
}
