/**
 * Where the selection menu goes: as near the end of the selection as it can be
 * without covering the words selected or the lines just below them, and never
 * off the window. Beside the text, below it, above it or on its left, whichever
 * is nearest and fits. Pure, so the corners of the window are tested.
 */

import type { AnchorPoint, Box, SelectionArea } from './selection-anchor';

export interface MenuSize {
  width: number;
  height: number;
}

/** Between the menu and what it keeps clear of, and between it and the window's edge. */
const GAP = 8;
/** "The lines just below": this many line heights. One double-spaced line, or two single-spaced. */
const LINES_BELOW = 2.2;

function overlap(a: Box, b: Box): number {
  const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return across > 0 && down > 0 ? across * down : 0;
}

function distance(box: Box, point: AnchorPoint): number {
  const across = Math.max(box.left - point.x, 0, point.x - box.right);
  const down = Math.max(box.top - point.y, 0, point.y - box.bottom);
  return Math.hypot(across, down);
}

function clamp(value: number, size: number, low: number, high: number): number {
  return Math.max(low + GAP, Math.min(value, high - size - GAP));
}

/** Extra distance a spot is worth avoiding by: a menu is looked for below or beside, as everywhere. */
const LAST_RESORT = 120;

interface Spot extends AnchorPoint {
  bias: number;
}

/** The nearest spots on each side of the selection, before asking whether they fit. */
function spots(area: SelectionArea, below: Box, menu: MenuSize): Spot[] {
  const { end, text, selected } = area;
  const top = Math.min(end.y, ...selected.map((box) => box.top));
  const level = end.y - area.line;
  return [
    { x: text.right + GAP, y: level, bias: 0 },
    { x: end.x, y: below.bottom + (selected.length > 0 ? GAP : 0), bias: 0 },
    { x: end.x, y: top - GAP - menu.height, bias: LAST_RESORT },
    { x: text.left - GAP - menu.width, y: level, bias: LAST_RESORT },
  ];
}

export function placeMenu(area: SelectionArea, menu: MenuSize): { left: number; top: number } {
  const { end, text, bounds } = area;
  const below: Box = { ...text, top: end.y, bottom: end.y + area.line * LINES_BELOW };
  const candidates = spots(area, below, menu).map(({ x, y, bias }) => {
    const left = clamp(x, menu.width, bounds.left, bounds.right);
    const top = clamp(y, menu.height, bounds.top, bounds.bottom);
    const box = { left, top, right: left + menu.width, bottom: top + menu.height };
    const onSelection = area.selected.reduce((sum, each) => sum + overlap(box, each), 0);
    // Covering the selection is worse than covering what comes after it.
    const covered = onSelection * 4 + overlap(box, below);
    return { left, top, covered, away: distance(box, end) + bias };
  });
  // Nothing covered wins; when no spot is clear, the least covered; then the nearest.
  candidates.sort((a, b) => a.covered - b.covered || a.away - b.away);
  const { left, top } = candidates[0] as { left: number; top: number };
  return { left, top };
}
