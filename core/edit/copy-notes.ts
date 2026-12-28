/**
 * What the receipt says about the old words outside the page: which bookmark
 * followed the heading, and which copies still hold the words. Plain English,
 * each copy quoted as it reads, so the attorney can find it.
 */

import type { WordCopies, WordCopy, WordCopyKind } from '@shared/types';

/** Past this a quoted title is cut; the Bookmarks panel shows it whole. */
const LONGEST_QUOTE = 80;
/** Copies named one by one; the rest are counted. */
const MOST_NAMED = 3;

export function quote(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const cut = flat.length > LONGEST_QUOTE ? `${flat.slice(0, LONGEST_QUOTE - 1).trimEnd()}…` : flat;
  return `“${cut}”`;
}

/** A sentence ending on a quoted sentence ("…a Response.") takes no second full stop; "I." still does. */
export function closing(text: string): string {
  return /\p{L}{2,}[.!?]$/u.test(text.trim()) ? '' : '.';
}

const STILL_SAYS: Record<WordCopyKind, string> = {
  bookmark: 'A bookmark still says',
  destination: 'A named destination is still called',
  link: "A link's tooltip still says",
  field: "A form field's tooltip still says",
};

const STILL_HOLDS: Record<WordCopyKind, string> = {
  bookmark: 'The covered words are still in the bookmark',
  destination: 'The covered words are still in the name of a destination,',
  link: "The covered words are still in a link's tooltip,",
  field: "The covered words are still in a form field's tooltip,",
};

function named(copies: readonly WordCopy[], say: Record<WordCopyKind, string>) {
  const lines = copies
    .slice(0, MOST_NAMED)
    .map((copy) => `${say[copy.kind]} ${quote(copy.text)}${closing(copy.text)}`);
  const more = copies.length - MOST_NAMED;
  if (more > 0) lines.push(`${more} more ${more === 1 ? 'place holds' : 'places hold'} them too.`);
  return lines;
}

/** The receipt's sentences after Edit text (`edit`) or Cover and retype (`cover`). */
export function copyNotes(copies: WordCopies, after: 'edit' | 'cover'): string[] {
  const updated = copies.updated.map(
    (copy) => `The bookmark ${quote(copy.text)} was updated to match.`
  );
  return [...updated, ...named(copies.left, after === 'edit' ? STILL_SAYS : STILL_HOLDS)];
}
