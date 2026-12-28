/** A press that lands on highlighted text: let the old selection go, so the press starts a new one. */

/** True when the point lies on one of the rectangles a selection paints. */
export function isOnSelection(
  rects: Iterable<{ left: number; top: number; right: number; bottom: number }>,
  x: number,
  y: number
): boolean {
  for (const rect of rects) {
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return true;
  }
  return false;
}

/** The text position under a point, the way the browser itself finds it. */
function caretUnder(event: MouseEvent): { node: Node; offset: number } | null {
  const page = (event.target as Node | null)?.ownerDocument;
  const position = page?.caretPositionFromPoint?.(event.clientX, event.clientY);
  if (position != null) return { node: position.offsetNode, offset: position.offset };
  const range = page?.caretRangeFromPoint?.(event.clientX, event.clientY);
  return range == null ? null : { node: range.startContainer, offset: range.startOffset };
}

/**
 * Whether a press lands on the selection. Asked the way Chromium asks – is
 * the text position under the pointer inside the selected range – because its
 * answer is what decides whether the press drags the text; the painted
 * rectangles are the second opinion for a press between two words.
 */
function pressIsOnSelection(event: MouseEvent, selection: Selection): boolean {
  const range = selection.getRangeAt(0);
  const caret = caretUnder(event);
  if (caret !== null && range.isPointInRange(caret.node, caret.offset)) return true;
  return isOnSelection(range.getClientRects(), event.clientX, event.clientY);
}

/**
 * A press that lands ON the selection starts a new one. Chromium instead waits
 * to see whether the selected text is being dragged somewhere, so a drag begun
 * inside highlighted text selected nothing and Ctrl+C gave the old passage.
 * Nothing in a page can be dropped onto, so the old selection is let go and
 * the press selects, as it does everywhere else on the page.
 */
export function releaseSelectionUnder(event: MouseEvent, selection: Selection | null): boolean {
  if (event.button !== 0 || event.shiftKey || event.detail > 1) return false;
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return false;
  if (!pressIsOnSelection(event, selection)) return false;
  selection.removeAllRanges();
  return true;
}
