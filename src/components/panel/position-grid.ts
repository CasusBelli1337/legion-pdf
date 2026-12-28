/**
 * The nine places on a page a mark can sit, laid out as the page is: three rows
 * of three. A position picker draws the page and puts each choice it offers in
 * its true spot, so "Bottom right" is chosen by clicking the bottom right of a
 * little page rather than by reading a list. Pure, so the keyboard is tested.
 */

export type Spot =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

/** Reading order: the order the cells are drawn in and Home/End go by. */
export const SPOTS: readonly Spot[] = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

interface Cell {
  row: number;
  col: number;
}

function cellOf(spot: Spot): Cell {
  const index = SPOTS.indexOf(spot);
  return { row: Math.floor(index / 3), col: index % 3 };
}

/** Where on its cell a spot's mark sits, as flex alignment classes. */
export function spotAlignment(spot: Spot): string {
  const { row, col } = cellOf(spot);
  const vertical = ['items-start', 'items-center', 'items-end'][row] ?? 'items-center';
  const horizontal = ['justify-start', 'justify-center', 'justify-end'][col] ?? 'justify-center';
  return `${vertical} ${horizontal}`;
}

const DIRECTION: Readonly<Record<string, Cell>> = {
  ArrowUp: { row: -1, col: 0 },
  ArrowDown: { row: 1, col: 0 },
  ArrowLeft: { row: 0, col: -1 },
  ArrowRight: { row: 0, col: 1 },
};

/** How far `to` lies along `step` from `from` (positive = that way), and how far off the line. */
function along(from: Cell, to: Cell, step: Cell): { ahead: number; aside: number } {
  const dRow = to.row - from.row;
  const dCol = to.col - from.col;
  return step.row !== 0
    ? { ahead: dRow * step.row, aside: Math.abs(dCol) }
    : { ahead: dCol * step.col, aside: Math.abs(dRow) };
}

/** The nearest spot on offer from `from` in the direction `step`, preferring one on the same line. */
function nearestThatWay(from: Spot, step: Cell, ordered: readonly Spot[]): Spot | null {
  const start = cellOf(from);
  let best: { spot: Spot; score: number } | null = null;
  for (const spot of ordered) {
    const { ahead, aside } = along(start, cellOf(spot), step);
    const score = aside * 10 + ahead;
    if (ahead > 0 && (best === null || score < best.score)) best = { spot, score };
  }
  return best?.spot ?? null;
}

/**
 * The spot an arrow key moves to from `from`, among the spots on offer: the
 * nearest one that way, preferring one on the same line. Home and End go to
 * the first and last in reading order. Null for any other key, or when
 * nothing lies that way (the arrows stop at the page's edge, as on a page).
 */
export function spotKeyTarget(key: string, from: Spot, offered: readonly Spot[]): Spot | null {
  const ordered = SPOTS.filter((spot) => offered.includes(spot));
  if (key === 'Home') return ordered[0] ?? null;
  if (key === 'End') return ordered.at(-1) ?? null;
  const step = DIRECTION[key];
  return step === undefined ? null : nearestThatWay(from, step, ordered);
}
