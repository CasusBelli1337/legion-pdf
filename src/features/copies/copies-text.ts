/**
 * The words of the strip about old words left in bookmarks and tooltips: one
 * line per copy, and what its button does. Pure, so the sentences are tested
 * rather than trusted.
 */

import type { WordCopy, WordCopyKind } from '@shared/types';
import type { CopiesRecord } from './copies-store';

const LONGEST_QUOTE = 80;

export function quoted(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return `“${flat.length > LONGEST_QUOTE ? `${flat.slice(0, LONGEST_QUOTE - 1).trimEnd()}…` : flat}”`;
}

const STILL_SAYS: Record<WordCopyKind, string> = {
  bookmark: 'A bookmark still says',
  destination: 'A named destination is still called',
  link: "A link's tooltip still says",
  field: "A form field's tooltip still says",
};

const STILL_HOLDS: Record<WordCopyKind, string> = {
  bookmark: 'The covered words are still in the bookmark',
  destination: 'The covered words are still in the destination',
  link: "The covered words are still in a link's tooltip,",
  field: "The covered words are still in a form field's tooltip,",
};

const REMOVE: Record<WordCopyKind, string> = {
  bookmark: 'Remove from the bookmark',
  destination: 'Remove from the name',
  link: 'Remove from the tooltip',
  field: 'Remove from the tooltip',
};

/** The line about one copy. */
export function copyLine(after: CopiesRecord['after'], copy: WordCopy): string {
  const lead = after === 'edit' ? STILL_SAYS[copy.kind] : STILL_HOLDS[copy.kind];
  return `${lead} ${quoted(copy.text)}${closing(copy.text)}`;
}

/** A sentence ending on a quoted sentence ("…a Response.") takes no second full stop; "I." still does. */
function closing(text: string): string {
  return /\p{L}{2,}[.!?]$/u.test(text.trim()) ? '' : '.';
}

/** What the main button is called. */
export function takeLabel(after: CopiesRecord['after'], copy: WordCopy): string {
  return after === 'edit' ? 'Update it' : REMOVE[copy.kind];
}

/** What it will make of the copy, for the button's tooltip. */
export function takeHint(copy: WordCopy): string {
  return copy.proposed === ''
    ? 'Remove the tooltip'
    : `It will say ${quoted(copy.proposed)}. Undo takes it back.`;
}

const KIND_NAME: Record<WordCopyKind, string> = {
  bookmark: 'bookmark',
  destination: 'destination',
  link: "link's tooltip",
  field: "form field's tooltip",
};

/** The footer receipt once the copy is changed. */
export function takenReceipt(copy: WordCopy, joined: boolean): string {
  const changed =
    copy.proposed === ''
      ? `Removed the ${KIND_NAME[copy.kind]} ${quoted(copy.text)}${closing(copy.text)}`
      : `The ${KIND_NAME[copy.kind]} ${quoted(copy.text)} now says ${quoted(copy.proposed)}${closing(copy.proposed)}`;
  const together = joined ? ' One Undo takes back this and the change before it.' : '';
  return `${changed}${together} Save the document to keep it.`;
}

/** The strip's heading. */
export function stripTitle(record: CopiesRecord): string {
  const places =
    record.items.length === 1 ? 'one more place' : `${record.items.length} more places`;
  return record.after === 'edit'
    ? `The old words are still in ${places}`
    : `The covered words are still in ${places}`;
}
