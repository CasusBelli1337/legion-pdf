/**
 * The runs of a text layer a selection may start or end in: real words. Not
 * margin numbers or running heads, not the blanks pdf.js writes between runs,
 * and not a caption's ")" column.
 */

import { ITEM_INDEX_ATTRIBUTE, ROLE_ATTRIBUTE, SIDE_ATTRIBUTE } from './text-layer-roles';

export const TEXT_NODE = 3;

export function isWordSpan(element: unknown): element is HTMLElement {
  const span = element as Partial<HTMLElement> | null;
  if (span == null || typeof span.getAttribute !== 'function') return false;
  if (span.getAttribute(ITEM_INDEX_ATTRIBUTE) === null) return false;
  const role = span.getAttribute(ROLE_ATTRIBUTE);
  if (role !== null && role !== 'body') return false;
  return span.getAttribute(SIDE_ATTRIBUTE) !== 'mark' && (span.textContent ?? '').trim() !== '';
}

/**
 * What parts one line of the page into several: a line-number column (between
 * the mini-pages of a condensed transcript) and a caption's ")" column.
 */
export function dividerBoxes(layer: HTMLElement): DOMRect[] {
  return [...layer.querySelectorAll<HTMLElement>(`span[${ITEM_INDEX_ATTRIBUTE}]`)]
    .filter(
      (span) =>
        span.getAttribute(ROLE_ATTRIBUTE) === 'line-number' ||
        span.getAttribute(SIDE_ATTRIBUTE) === 'mark'
    )
    .map((span) => span.getBoundingClientRect());
}

export function wordSpans(layer: HTMLElement): HTMLElement[] {
  return [...layer.querySelectorAll<HTMLElement>(`span[${ITEM_INDEX_ATTRIBUTE}]`)].filter(
    isWordSpan
  );
}
