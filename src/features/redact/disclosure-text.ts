/**
 * "Also in this file": where a term the attorney is about to redact lives
 * besides the page text, said before anything is destroyed. A redacted name
 * that survives in a comment on page 9 is the leak this list exists to
 * prevent, so it is grouped the way an attorney thinks (comments, bookmarks,
 * the document's title) rather than listed object by object.
 */

import type { TextCarrierHit, TextCarrierKind } from '@shared/types';

/** Singular and plural, for "1 comment" / "2 comments". */
const KIND_WORDS: Record<TextCarrierKind, [string, string]> = {
  comment: ['comment', 'comments'],
  link: ['link', 'links'],
  'form-field': ['form field', 'form fields'],
  bookmark: ['bookmark', 'bookmarks'],
  'document-info': ['document property', 'document properties'],
  'xmp-metadata': ['metadata entry', 'metadata entries'],
  attachment: ['attached file', 'attached files'],
  'named-destination': ['named destination', 'named destinations'],
  'page-label': ['page label', 'page labels'],
  tags: ['accessibility tag', 'accessibility tags'],
  layer: ['layer name', 'layer names'],
  javascript: ['script', 'scripts'],
  other: ['other place in the file', 'other places in the file'],
};

/** The kinds the "remove the comments, links and attachments" choice takes out. */
export const REMOVABLE_KINDS: ReadonlySet<TextCarrierKind> = new Set([
  'comment',
  'link',
  'attachment',
]);

/** "2", "2 and 9", "2, 5 and 9". */
export function listPages(pages: readonly number[]): string {
  const sorted = [...new Set(pages)].sort((left, right) => left - right).map(String);
  if (sorted.length <= 1) return sorted.join('');
  return `${sorted.slice(0, -1).join(', ')} and ${sorted[sorted.length - 1] ?? ''}`;
}

function quoted(terms: readonly string[]): string {
  return [...new Set(terms)].map((term) => `"${term}"`).join(', ');
}

/**
 * How many separate things the hits are about. There is one hit per place AND
 * term, so counting hits called one comment that quotes three terms three.
 */
function countOfThings(hits: readonly TextCarrierHit[]): number {
  const things = hits.flatMap((hit) => hit.items ?? []);
  // A form's XFA copy of its answers has no mark of its own: it is not one more field.
  return new Set(things.length > 0 ? things : hits.map((hit) => hit.where)).size;
}

/** Kept by the file as one block, so there is no honest number to give. */
const UNCOUNTED: ReadonlySet<TextCarrierKind> = new Set(['tags', 'layer']);

function subjectOf(kind: TextCarrierKind, hits: readonly TextCarrierHit[]): [string, string] {
  const [one, many] = KIND_WORDS[kind];
  if (UNCOUNTED.has(kind)) return [`${many.charAt(0).toUpperCase()}${many.slice(1)}`, 'quote'];
  const count = countOfThings(hits);
  return count === 1 ? [`1 ${one}`, 'quotes'] : [`${count} ${many}`, 'quote'];
}

function lineFor(kind: TextCarrierKind, hits: readonly TextCarrierHit[]): string {
  const pages = new Set(hits.map((hit) => hit.page).filter((page) => page !== undefined));
  const where =
    pages.size === 0 ? '' : ` (${pages.size === 1 ? 'page' : 'pages'} ${listPages([...pages])})`;
  const [subject, verb] = subjectOf(kind, hits);
  return `${subject}${where} ${verb} ${quoted(hits.map((hit) => hit.term))}`;
}

/** "1 attached file could not be searched – it is removed unless you uncheck the box." */
function unsearchedLine(hits: readonly TextCarrierHit[]): string[] {
  if (hits.length === 0) return [];
  const files = hits.length === 1 ? '1 attached file' : `${hits.length} attached files`;
  return [
    `${files} could not be searched (${hits.map((hit) => hit.where.replace(/^attached file /, '')).join(', ')}) – ` +
      `${hits.length === 1 ? 'it is' : 'they are'} removed unless you uncheck the box below`,
  ];
}

/** One plain line per kind of place, in the order the kinds are declared above. */
export function disclosureLines(carriers: readonly TextCarrierHit[]): string[] {
  const searched = carriers.filter((hit) => hit.unsearchable !== true);
  const order = Object.keys(KIND_WORDS) as TextCarrierKind[];
  const lines = order
    .map((kind) => searched.filter((hit) => hit.kind === kind))
    .filter((hits) => hits.length > 0)
    .map((hits) => lineFor(hits[0]?.kind ?? 'other', hits));
  return [...lines, ...unsearchedLine(carriers.filter((hit) => hit.unsearchable === true))];
}

/** True when the removal choice would change anything. */
export function hasRemovableCarriers(carriers: readonly TextCarrierHit[]): boolean {
  return carriers.some((hit) => REMOVABLE_KINDS.has(hit.kind));
}

export const DISCLOSURE_HEADING = 'Also in this file:';
export const DISCLOSURE_CHECKING = 'Checking where else these terms appear in the file…';
export const DISCLOSURE_FAILED =
  'The check for comments, bookmarks and other places that quote these terms could not run. ' +
  'The redaction still proves the marked text is gone.';
export const REMOVE_QUOTING_LABEL =
  'Remove the comments, links and attachments that quote these terms';
export const DISCLOSURE_RULES =
  'Bookmarks and document properties that quote a term are always cleaned in the redacted copy. ' +
  'A form field that shows a term must be marked too: draw a box over it, or the redaction stops and says which field.';
