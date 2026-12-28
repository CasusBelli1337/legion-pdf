/**
 * The toolbar row scrolls sideways when the window is narrow, and its right
 * group (find box, side by side, theme) is sticky so it can never scroll away.
 * The price: a button scrolled under that group can take keyboard focus and sit
 * there hidden. The browser only scrolls a focused control into the ROW; this
 * scrolls it clear of the sticky group too.
 */

import type { FocusEvent } from 'react';

/** Marks the sticky group, so the row can measure it. */
export const TRAILING_ATTRIBUTE = 'data-toolbar-trailing';

/** Room left between a revealed control and the group, in pixels. */
const MARGIN = 8;

interface Span {
  left: number;
  right: number;
}

/**
 * How far to scroll the row (positive: content moves left) so the control is
 * wholly in the part of the row the sticky group leaves visible; 0 when it is.
 */
export function revealShift(control: Span, row: Span, trailingLeft: number): number {
  const visibleRight = trailingLeft - MARGIN;
  if (control.right > visibleRight) return control.right - visibleRight;
  const visibleLeft = row.left + MARGIN;
  if (control.left < visibleLeft) return control.left - visibleLeft;
  return 0;
}

/** The row's onFocus: keeps the focused control out from under the sticky group. */
export function revealFocused(event: FocusEvent<HTMLElement>): void {
  const row = event.currentTarget;
  const control = event.target;
  const trailing = row.querySelector(`[${TRAILING_ATTRIBUTE}]`);
  if (trailing === null || trailing.contains(control) || control === row) return;
  const shift = revealShift(
    control.getBoundingClientRect(),
    row.getBoundingClientRect(),
    trailing.getBoundingClientRect().left
  );
  if (shift !== 0) row.scrollLeft += shift;
}
