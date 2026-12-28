/** Each carrier kind in the attorney's words: one source for every sentence that names one. */

import type { TextCarrierHit, TextCarrierKind } from '@shared/types';

const LABEL: Record<TextCarrierKind, [string, string]> = {
  comment: ['comment', 'comments'],
  link: ['link', 'links'],
  'form-field': ['form field', 'form fields'],
  bookmark: ['bookmark', 'bookmarks'],
  'document-info': ['document property', 'document properties'],
  'xmp-metadata': ['XMP metadata packet', 'XMP metadata packets'],
  attachment: ['attached file', 'attached files'],
  'named-destination': ['named destination', 'named destinations'],
  'page-label': ['page label', 'page labels'],
  tags: ['accessibility tag', 'accessibility tags'],
  layer: ['layer name', 'layer names'],
  javascript: ['script', 'scripts'],
  other: ['hidden part of the file', 'hidden parts of the file'],
};

export function labelOf(kind: TextCarrierKind, count = 1): string {
  return LABEL[kind][count === 1 ? 0 : 1];
}

/** "2 comments still contain "Daniel R. Ashford" (comment on page 2; comment on page 9)". */
export function carrierClauses(carriers: readonly TextCarrierHit[]): string[] {
  const groups = new Map<string, { kind: TextCarrierKind; term: string; wheres: string[] }>();
  for (const hit of carriers) {
    const key = `${hit.kind}|${hit.term}`;
    const group = groups.get(key) ?? { kind: hit.kind, term: hit.term, wheres: [] };
    group.wheres.push(hit.where);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ kind, term, wheres }) => {
    const count = wheres.length;
    const verb = count === 1 ? 'still contains' : 'still contain';
    return `${count} ${labelOf(kind, count)} ${verb} "${term}" (${wheres.join('; ')})`;
  });
}

/** What the attorney can do about what is left, said once after the clauses. */
export function carrierAdvice(carriers: readonly TextCarrierHit[]): string {
  const kinds = new Set(carriers.map((hit) => hit.kind));
  const advice: string[] = [];
  if (kinds.has('form-field')) {
    advice.push('Draw a box over each form field that shows the term, then apply again.');
  }
  if (kinds.has('other') || kinds.has('xmp-metadata') || kinds.has('document-info')) {
    advice.push('Run Remove hidden information on this document first, then redact again.');
  }
  return advice.join(' ');
}
