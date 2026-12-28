/**
 * Where a drag over empty paper should leave the selection: at the end (or
 * start) of the nearest line, the way a word processor does it.
 *
 * The drag cover (./text-layer-selecting) stops Chromium jumping to the end of
 * the page, but on its own it freezes the selection wherever the pointer last
 * crossed a word – a quick drag down and to the right of a line then stops
 * mid-word, or never reaches the line at all. This picks the line instead:
 * nearest by height first (a point in the gap between lines belongs to the
 * closer one), then the nearest run on that line, which keeps a point in the
 * gutter of a two-column page on the column it is closer to.
 *
 * Pure geometry over boxes in one coordinate space, so it is unit tested.
 */

export interface SpanBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface SnapTarget {
  /** Which box the selection should start or end in. */
  index: number;
  /**
   * Its start (pointer to the left of it), its end (pointer to the right), or –
   * for a start only – 'word': the start of the word the pointer is above or below.
   */
  edge: 'start' | 'end' | 'word';
  /**
   * For a start in the margin left of a line: the last box of that line. A drag
   * UP from there begins at the line's end, so the line pressed beside is taken
   * whichever way the drag goes.
   */
  lineEnd?: number;
}

function gap(value: number, low: number, high: number): number {
  if (value < low) return low - value;
  return value > high ? value - high : 0;
}

/** The index with the least `distance`; ties keep the first. `indexes` is never empty. */
function nearest(indexes: readonly number[], distance: (index: number) => number): number {
  let best = indexes[0] as number;
  for (const index of indexes) if (distance(index) < distance(best)) best = index;
  return best;
}

export function snapTarget(boxes: readonly SpanBox[], x: number, y: number): SnapTarget | null {
  const box = (index: number): SpanBox => boxes[index] as SpanBox;
  const across = (index: number): number => gap(x, box(index).left, box(index).right);
  const all = boxes.map((_, index) => index);
  if (all.length === 0) return null;

  // Height picks the line; across only settles a tie between equally near lines.
  const down = (index: number): number => gap(y, box(index).top, box(index).bottom);
  const lowest = Math.min(...all.map(down));
  const line = box(
    nearest(
      all.filter((index) => down(index) === lowest),
      across
    )
  );

  const sameLine = all.filter((index) => {
    const middle = (box(index).top + box(index).bottom) / 2;
    return middle >= line.top && middle <= line.bottom;
  });
  const index = nearest(sameLine, across);
  return { index, edge: x >= (box(index).left + box(index).right) / 2 ? 'end' : 'start' };
}

function isLevel(box: SpanBox, y: number): boolean {
  return y >= box.top && y <= box.bottom;
}

/** The boxes of the line a press at height `y` belongs to: level with it, else the next line down. */
function lineFor(boxes: readonly SpanBox[], y: number): number[] {
  const all = boxes.map((_, index) => index);
  const level = all.filter((index) => isLevel(boxes[index] as SpanBox, y));
  if (level.length > 0) return level;
  const below = all.filter((index) => (boxes[index] as SpanBox).top > y);
  if (below.length === 0) return [];
  const top = Math.min(...below.map((index) => (boxes[index] as SpanBox).top));
  // Runs of one line share a top to within half their height.
  return below.filter((index) => {
    const box = boxes[index] as SpanBox;
    return box.top - top < (box.bottom - box.top) / 2;
  });
}

/** Past the last line of the page: the end of that line. */
function endOfPage(boxes: readonly SpanBox[]): SnapTarget | null {
  let last = -1;
  boxes.forEach((box, index) => {
    const best = boxes[last];
    const lower = best === undefined || box.bottom > best.bottom + (box.bottom - box.top) / 2;
    const sameLineFurtherRight =
      best !== undefined &&
      Math.abs(box.bottom - best.bottom) <= (box.bottom - box.top) / 2 &&
      box.right > best.right;
    if (lower || sameLineFurtherRight) last = index;
  });
  return last < 0 ? null : { index: last, edge: 'end' };
}

/**
 * The last box of the line that `line` (left to right) begins, stopping at
 * anything that parts it in two: the line-number column of the next mini-page
 * on a condensed sheet, or a caption's ")" column.
 */
export function runEnd(
  boxes: readonly SpanBox[],
  line: readonly number[],
  dividers: readonly SpanBox[]
): number {
  const first = boxes[line[0] as number] as SpanBox;
  const isPast = (divider: SpanBox): boolean =>
    divider.left >= first.right && divider.bottom > first.top && divider.top < first.bottom;
  const stop = Math.min(...dividers.filter(isPast).map((divider) => divider.left));
  return line.findLast((index) => (boxes[index] as SpanBox).left < stop) ?? (line[0] as number);
}

/**
 * Where a drag that starts on empty paper should begin: the start of the line
 * the pointer is level with (the next line down when it is between two), the
 * end of the line when the pointer is past it, the run to the right when it is
 * in a blank between two runs (a caption's gutter), and the start of a word
 * when it is directly above or below one.
 */
export function startTarget(
  boxes: readonly SpanBox[],
  x: number,
  y: number,
  dividers: readonly SpanBox[] = []
): SnapTarget | null {
  const line = lineFor(boxes, y).sort(
    (a, b) => (boxes[a] as SpanBox).left - (boxes[b] as SpanBox).left
  );
  if (line.length === 0) return endOfPage(boxes);
  const over = line.find(
    (index) => x >= (boxes[index] as SpanBox).left && x <= (boxes[index] as SpanBox).right
  );
  if (over !== undefined) return { index: over, edge: 'word' };
  const toTheRight = line.find((index) => (boxes[index] as SpanBox).left > x);
  if (toTheRight !== undefined && toTheRight === line[0]) {
    return { index: toTheRight, edge: 'start', lineEnd: runEnd(boxes, line, dividers) };
  }
  if (toTheRight !== undefined) return { index: toTheRight, edge: 'start' };
  return { index: line.at(-1) as number, edge: 'end' };
}

/**
 * Where a drag over empty paper should END. As `snapTarget`, except in the
 * page's own margins: above the first line nothing of the page is taken (the
 * start of its first line), and below the last line all of it is.
 */
export function endTarget(boxes: readonly SpanBox[], x: number, y: number): SnapTarget | null {
  if (boxes.length === 0) return null;
  const first = Math.min(...boxes.map((box) => box.top));
  if (y < first) return startTarget(boxes, Number.NEGATIVE_INFINITY, first - 1);
  const last = Math.max(...boxes.map((box) => box.bottom));
  return y > last ? endOfPage(boxes) : snapTarget(boxes, x, y);
}
