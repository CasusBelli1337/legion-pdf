/**
 * What a selection menu has to keep clear of: the words selected, and the
 * lines just below them, which are what the attorney reads next. The viewer
 * measures it here; ./selection-place turns it into a spot for the menu.
 */

import { isHeldOut } from './caption-drag';
import { wordSpans } from './word-spans';

/** The bits of a DOMRect this needs. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface AnchorPoint {
  x: number;
  y: number;
}

export interface SelectionArea {
  /** The selected words on screen, a box per run. Empty when none could be measured. */
  selected: readonly Box[];
  /** Left and right edge of all the text on the pages the selection touches. */
  text: { left: number; right: number };
  /** The bottom-right corner of the last selected words: what the menu hangs near. */
  end: AnchorPoint;
  /** What the menu may use: the pages' part of the window, so it never sits on the toolbar or a panel. */
  bounds: Box;
  /** How tall a line of the selected text is. */
  line: number;
}

/** True when a selection has something in it that a menu could act on. */
export function hasSelectedText(selection: Selection | null): selection is Selection {
  return selection !== null && !selection.isCollapsed && selection.toString().trim() !== '';
}

function isOnScreen(box: Box, bounds: Box): boolean {
  if (box.right <= box.left || box.bottom <= box.top) return false;
  const isAcross = box.right > bounds.left && box.left < bounds.right;
  return isAcross && box.bottom > bounds.top && box.top < bounds.bottom;
}

/** The part of a run that is selected, as a box. */
function selectedPart(span: HTMLElement, range: Range): Box {
  const holdsStart = span.contains(range.startContainer);
  const holdsEnd = span.contains(range.endContainer);
  if (!holdsStart && !holdsEnd) return span.getBoundingClientRect();
  const part = span.ownerDocument.createRange();
  part.selectNodeContents(span);
  if (holdsStart) part.setStart(range.startContainer, range.startOffset);
  if (holdsEnd) part.setEnd(range.endContainer, range.endOffset);
  return part.getBoundingClientRect();
}

/** The area around measured boxes; the pointer stands in when nothing could be measured. */
export function areaAround(
  selected: readonly Box[],
  text: readonly Box[],
  pointer: AnchorPoint,
  bounds: Box
): SelectionArea {
  const last = selected.at(-1);
  const heights = selected.map((box) => box.bottom - box.top).sort((a, b) => a - b);
  const around = text.length > 0 ? text : [{ left: pointer.x, right: pointer.x }];
  return {
    selected,
    text: {
      left: Math.min(...around.map((box) => box.left)),
      right: Math.max(...around.map((box) => box.right)),
    },
    end: last === undefined ? pointer : { x: last.right, y: last.bottom },
    bounds,
    line: heights[Math.floor(heights.length / 2)] ?? 0,
  };
}

export function measureSelection(
  selection: Selection,
  pointer: AnchorPoint,
  bounds: Box
): SelectionArea {
  const range = selection.getRangeAt(selection.rangeCount - 1);
  const spans = [...document.querySelectorAll<HTMLElement>('.textLayer')]
    .filter((layer) => range.intersectsNode(layer))
    .flatMap(wordSpans)
    .map((span) => ({ span, box: span.getBoundingClientRect() }))
    .filter(({ box }) => isOnScreen(box, bounds));
  const selected = spans
    .filter(({ span }) => !isHeldOut(span) && range.intersectsNode(span))
    .map(({ span }) => selectedPart(span, range))
    .filter((box) => isOnScreen(box, bounds));
  return areaAround(
    selected,
    spans.map(({ box }) => box),
    pointer,
    bounds
  );
}
