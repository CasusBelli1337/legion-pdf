import { describe, expect, it } from 'vitest';
import { areaAround } from './selection-anchor';
import type { Box, SelectionArea } from './selection-anchor';
import { placeMenu } from './selection-place';

/** The pages' part of the window: under the toolbar, above the footer. */
const PAGES = { left: 80, top: 110, right: 1870, bottom: 1050 };
const MENU = { width: 288, height: 248 };
const box = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
});

/** Lines of double-spaced text from x 400 to 1500, 24 px tall, 48 px apart. */
const lines = (from: number, count: number, end = 1500): Box[] =>
  Array.from({ length: count }, (_value, index) => {
    const top = from + index * 48;
    return box(400, top, index === count - 1 ? end : 1500, top + 24);
  });

const PAGE = [box(400, 0, 1500, 24)];
const area = (selected: Box[], bounds: Box): SelectionArea =>
  areaAround(selected, PAGE, { x: 0, y: 0 }, bounds);

function placed(selected: Box[], bounds: Box = PAGES, menu = MENU): Box {
  const { left, top } = placeMenu(area(selected, bounds), menu);
  return box(left, top, left + menu.width, top + menu.height);
}

const meets = (a: Box, b: Box): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

describe('where the selection menu opens', () => {
  it.each([
    ['in the middle of the window', lines(400, 3)],
    ['low in the window', lines(880, 3)],
    ['on the last line of the window', lines(1015, 1, 700)],
    ['at the top of the window', lines(120, 2, 600)],
    ['ending a few words into a line', lines(500, 4, 520)],
    ['of one word at the right edge of the text', [box(1430, 700, 1500, 724)]],
  ])('covers neither the selection nor the line below it: %s', (_where, selected) => {
    const menu = placed(selected);
    const last = selected.at(-1) as Box;
    const nextLine = box(400, last.top + 48, 1500, last.bottom + 48);
    for (const each of [...selected, nextLine]) expect(meets(menu, each)).toBe(false);
    expect(menu.left).toBeGreaterThanOrEqual(PAGES.left + 8);
    expect(menu.top).toBeGreaterThanOrEqual(PAGES.top + 8);
    expect(menu.right).toBeLessThanOrEqual(PAGES.right - 8);
    expect(menu.bottom).toBeLessThanOrEqual(PAGES.bottom - 8);
  });

  it('goes beside the text when the selection ends near its right edge', () => {
    expect(placed(lines(400, 3)).left).toBe(1508);
  });

  it('goes above when there is no room below or beside', () => {
    const narrow = { left: 380, top: 0, right: 1520, bottom: 800 };
    const selected = lines(650, 2, 700);
    expect(placed(selected, narrow).bottom).toBe(650 - 8);
  });

  it('stays in the window and off the end of a selection that fills it', () => {
    const narrow = { left: 380, top: 0, right: 1520, bottom: 600 };
    const menu = placed(lines(10, 12, 600), narrow);
    expect(menu.right).toBeLessThanOrEqual(1512);
    expect(menu.bottom).toBeLessThanOrEqual(592);
  });

  it('opens at the pointer when the selection could not be measured', () => {
    const bare = areaAround([], [], { x: 300, y: 200 }, PAGES);
    expect(placeMenu(bare, MENU)).toEqual({ left: 300, top: 200 });
  });
});
