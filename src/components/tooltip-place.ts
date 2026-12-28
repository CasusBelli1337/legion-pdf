/**
 * Where a tooltip goes: beside the control on its preferred side, flipped to
 * the other side when that side has no room, and slid along so no part of it
 * is ever cut off by the window's edge. It never sits over another control the
 * attorney might be reaching for (a banner's Close button next to a strip icon):
 * it tries the other sides, then slides along a side, until it covers none of
 * them. Pure, so the arithmetic is tested.
 */

export type TipSide = 'bottom' | 'top' | 'left' | 'right';

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

interface Spot {
  left: number;
  top: number;
}

/** Room kept between a tooltip and the window's edge, and between it and its control. */
export const EDGE = 8;
export const GAP = 6;

/** How far a tooltip may slide along a side to clear a neighbour, in steps of SLIDE_STEP. */
const SLIDE_STEP = 8;
const SLIDE_STEPS = 6;

const OPPOSITE: Record<TipSide, TipSide> = {
  bottom: 'top',
  top: 'bottom',
  left: 'right',
  right: 'left',
};

const ACROSS: Record<TipSide, readonly TipSide[]> = {
  bottom: ['right', 'left'],
  top: ['right', 'left'],
  left: ['bottom', 'top'],
  right: ['bottom', 'top'],
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, Math.max(min, max)));
}

function placeOn(side: TipSide, target: Box, tip: Size): Spot {
  const centerX = target.left + target.width / 2 - tip.width / 2;
  const centerY = target.top + target.height / 2 - tip.height / 2;
  if (side === 'bottom') return { left: centerX, top: target.top + target.height + GAP };
  if (side === 'top') return { left: centerX, top: target.top - tip.height - GAP };
  if (side === 'right') return { left: target.left + target.width + GAP, top: centerY };
  return { left: target.left - tip.width - GAP, top: centerY };
}

function fits(spot: Spot, tip: Size, window: Size): boolean {
  return (
    spot.left >= EDGE &&
    spot.top >= EDGE &&
    spot.left + tip.width <= window.width - EDGE &&
    spot.top + tip.height <= window.height - EDGE
  );
}

function inWindow(spot: Spot, tip: Size, window: Size): Spot {
  return {
    left: clamp(spot.left, EDGE, window.width - tip.width - EDGE),
    top: clamp(spot.top, EDGE, window.height - tip.height - EDGE),
  };
}

function overlaps(spot: Spot, tip: Size, box: Box): boolean {
  return (
    spot.left < box.left + box.width &&
    box.left < spot.left + tip.width &&
    spot.top < box.top + box.height &&
    box.top < spot.top + tip.height
  );
}

/** Slid `by` pixels along the side it sits on: down a left/right side, across a top/bottom one. */
function slid(spot: Spot, side: TipSide, by: number): Spot {
  return side === 'left' || side === 'right'
    ? { left: spot.left, top: spot.top + by }
    : { left: spot.left + by, top: spot.top };
}

/** Every other place worth trying, nearest first: each side as it is, then each side slid. */
function alternatives(side: TipSide): { side: TipSide; by: number }[] {
  const sides = [side, OPPOSITE[side], ...ACROSS[side]];
  const shifts = [0];
  for (let step = 1; step <= SLIDE_STEPS; step += 1) {
    shifts.push(step * SLIDE_STEP, -step * SLIDE_STEP);
  }
  return shifts.flatMap((by) => sides.map((candidate) => ({ side: candidate, by })));
}

/** The preferred side, or the other one when the preferred side has no room. */
function plainPlace(target: Box, tip: Size, window: Size, side: TipSide): Spot & { side: TipSide } {
  const spot = placeOn(side, target, tip);
  const flipped = placeOn(OPPOSITE[side], target, tip);
  const chosen = !fits(spot, tip, window) && fits(flipped, tip, window) ? OPPOSITE[side] : side;
  return { ...inWindow(chosen === side ? spot : flipped, tip, window), side: chosen };
}

/**
 * The tooltip's top-left corner, in window coordinates. `avoid` are the
 * controls near this one (and the one with focus): the tooltip covers none of
 * them when any place beside its control allows, else it goes where it would have.
 */
export function placeTooltip(
  target: Box,
  tip: Size,
  window: Size,
  side: TipSide = 'bottom',
  avoid: readonly Box[] = []
): { left: number; top: number; side: TipSide } {
  const plain = plainPlace(target, tip, window, side);
  const clear = (spot: Spot): boolean =>
    !overlaps(spot, tip, target) && avoid.every((box) => !overlaps(spot, tip, box));
  if (clear(plain)) return plain;
  for (const option of alternatives(side)) {
    const raw = placeOn(option.side, target, tip);
    if (!fits(raw, tip, window)) continue;
    const spot = inWindow(slid(raw, option.side, option.by), tip, window);
    if (clear(spot)) return { ...spot, side: option.side };
  }
  return plain;
}
