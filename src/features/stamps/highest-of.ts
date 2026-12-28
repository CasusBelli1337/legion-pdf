/** Where one label for several boxes goes: on the highest of them. */
export function highestOf<T extends { top: number }>(boxes: readonly T[]): T | null {
  return boxes.reduce<T | null>(
    (best, box) => (best === null || box.top < best.top ? box : best),
    null
  );
}
