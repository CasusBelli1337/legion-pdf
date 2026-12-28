/**
 * Between the browser's selection and positions in the document: reading what
 * the screen shows of a selection, and drawing a held selection back onto the
 * pages that are in the DOM.
 */

import type { DocumentPosition, DocumentRange } from '../../lib/document-range';
import { comparePositions } from '../../lib/document-range';
import { isHeldOut } from './caption-drag';
import { ITEM_INDEX_ATTRIBUTE, PAGE_ATTRIBUTE } from './text-layer-roles';

const SPAN_SELECTOR = `span[${PAGE_ATTRIBUTE}][${ITEM_INDEX_ATTRIBUTE}]`;
const TEXT_NODE = 3;

function numberOf(span: Element, name: string): number {
  return Number.parseInt(span.getAttribute(name) ?? '', 10);
}

function spanOf(node: Node | null): Element | null {
  const element = node?.nodeType === TEXT_NODE ? node.parentElement : (node as Element | null);
  return element?.closest?.(SPAN_SELECTOR) ?? null;
}

/** The document position of a caret inside a text-layer span, or null anywhere else. */
export function positionOf(node: Node | null, offset: number): DocumentPosition | null {
  const span = spanOf(node);
  if (span === null || node?.nodeType !== TEXT_NODE) return null;
  const page = numberOf(span, PAGE_ATTRIBUTE);
  const itemIndex = numberOf(span, ITEM_INDEX_ATTRIBUTE);
  return Number.isFinite(page) && Number.isFinite(itemIndex) ? { page, itemIndex, offset } : null;
}

/** The document position of the text under a point on screen, or null over anything but a run of a page. */
export function positionAt(x: number, y: number): DocumentPosition | null {
  const caret = globalThis.document.caretPositionFromPoint?.(x, y);
  return caret == null ? null : positionOf(caret.offsetNode, caret.offset);
}

interface Stretch {
  start: DocumentPosition;
  end: DocumentPosition;
}

/** The part of one span a DOM range covers, or null when it covers none of it. */
function stretchIn(span: Element, range: Range): Stretch | null {
  // A caption block the drag was kept out of lies inside the range but was not selected.
  if (isHeldOut(span)) return null;
  const length = span.textContent?.length ?? 0;
  const startsHere = span.contains(range.startContainer) && range.startContainer !== span;
  const endsHere = span.contains(range.endContainer) && range.endContainer !== span;
  const from = startsHere ? range.startOffset : 0;
  const to = endsHere ? range.endOffset : length;
  if (to <= from) return null;
  const page = numberOf(span, PAGE_ATTRIBUTE);
  const itemIndex = numberOf(span, ITEM_INDEX_ATTRIBUTE);
  return { start: { page, itemIndex, offset: from }, end: { page, itemIndex, offset: to } };
}

/** What the screen shows of the selection, as document positions. Null when it holds no page text. */
export function domRangeOf(
  selection: Selection | null,
  container: HTMLElement
): DocumentRange | null {
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  let first: Stretch | null = null;
  let last: Stretch | null = null;
  for (const span of container.querySelectorAll(SPAN_SELECTOR)) {
    if (!range.intersectsNode(span)) continue;
    const stretch = stretchIn(span, range);
    if (stretch === null) continue;
    first ??= stretch;
    last = stretch;
  }
  return first === null || last === null ? null : { start: first.start, end: last.end };
}

interface Caret {
  node: Node;
  offset: number;
}

function spanPosition(span: Element): DocumentPosition {
  return {
    page: numberOf(span, PAGE_ATTRIBUTE),
    itemIndex: numberOf(span, ITEM_INDEX_ATTRIBUTE),
    offset: 0,
  };
}

/** The stretch of one span the range covers, as carets, or null when it covers none of it. */
function caretsIn(span: Element, range: DocumentRange): [Caret, Caret] | null {
  const node = span.firstChild;
  const length = node?.textContent?.length ?? 0;
  if (node === null || node.nodeType !== TEXT_NODE || length === 0) return null;
  const at = spanPosition(span);
  const startsLater = comparePositions({ ...at, offset: length }, range.start) <= 0;
  if (startsLater || comparePositions(at, range.end) >= 0) return null;
  const within = (end: DocumentPosition, otherwise: number): number =>
    end.page === at.page && end.itemIndex === at.itemIndex
      ? Math.min(end.offset, length)
      : otherwise;
  return [
    { node, offset: within(range.start, 0) },
    { node, offset: within(range.end, length) },
  ];
}

/** The first and last carets of the range among the spans that are in the DOM right now. */
function caretsOnScreen(container: HTMLElement, range: DocumentRange): [Caret, Caret] | null {
  let first: Caret | null = null;
  let last: Caret | null = null;
  for (const span of container.querySelectorAll(SPAN_SELECTOR)) {
    const carets = caretsIn(span, range);
    if (carets === null) continue;
    first ??= carets[0];
    last = carets[1];
  }
  return first === null || last === null ? null : [first, last];
}

/** True when some of the range's text is in the DOM, so a selection could be shown on it. */
export function isRangeOnScreen(container: HTMLElement, range: DocumentRange): boolean {
  return caretsOnScreen(container, range) !== null;
}

/**
 * Draws the range on the pages that are in the DOM. Nothing is drawn while a
 * text box has the keyboard: taking the browser's selection away from it would
 * take the caret out from under what is being typed.
 */
export function showRange(container: HTMLElement, range: DocumentRange): boolean {
  const selection = container.ownerDocument.getSelection();
  const carets = caretsOnScreen(container, range);
  if (selection === null || carets === null || isEditable(container.ownerDocument.activeElement)) {
    return false;
  }
  const [first, last] = carets;
  selection.setBaseAndExtent(first.node, first.offset, last.node, last.offset);
  return true;
}

/** A box the attorney types in: its own selection and caret are not the document's. */
export function isEditable(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const element = target as { tagName?: string; isContentEditable?: boolean };
  const tag = element.tagName ?? '';
  return (
    tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable === true
  );
}
