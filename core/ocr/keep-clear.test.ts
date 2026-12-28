import { describe, expect, it } from 'vitest';
import { placedBox, wordsClearOf } from './keep-clear';
import type { OcrWord, PixelBox } from './types';

const word = (text: string, x0: number, x1: number, y0 = 100, y1 = 140): OcrWord => ({
  text,
  box: { x0, y0, x1, y1 },
  confidence: 90,
});
const BAR: PixelBox = { x0: 200, y0: 90, x1: 300, y1: 150 };

const isClear = (box: PixelBox): boolean =>
  box.x1 <= BAR.x0 || box.x0 >= BAR.x1 || box.y1 <= BAR.y0 || box.y0 >= BAR.y1;

describe('words kept clear of a redaction bar', () => {
  it('leaves out a word inside the bar, one across it, and one half under it', () => {
    const words = [
      word('inside', 210, 290),
      word('across', 150, 350),
      word('half', 150, 230),
      word('sunk', 210, 290, 70, 110),
    ];
    expect(wordsClearOf(words, [BAR])).toEqual([]);
  });

  it('keeps the words that end where the bar begins, and those on other lines', () => {
    const words = [
      word('before', 150, 200),
      word('after', 300, 360),
      word('below', 210, 290, 150, 180),
    ];
    expect(wordsClearOf(words, [BAR])).toEqual(words);
  });

  it('cuts a word that only grazes the bar back to its edge, on any side', () => {
    const words = [
      word('left', 150, 203),
      word('right', 296, 360),
      word('above', 210, 290, 55, 94),
      word('below', 210, 290, 145, 185),
    ];
    const kept = wordsClearOf(words, [BAR]);
    expect(kept.map(({ text }) => text)).toEqual(['left', 'right', 'above', 'below']);
    expect(kept.map(({ box }) => isClear(box))).toEqual([true, true, true, true]);
  });

  it('keeps the place a word is drawn clear as well, on its baseline where it can', () => {
    const above = { ...word('above', 210, 290, 55, 90), baselinePx: 96, sizePx: 42 };
    const below = { ...word('below', 210, 290, 160, 190), baselinePx: 185, sizePx: 45 };
    const sunk = { ...word('sunk', 210, 290, 55, 90), baselinePx: 130, sizePx: 42 };
    const kept = wordsClearOf([above, below, sunk], [BAR]);
    expect(kept.map((item) => isClear(placedBox(item)))).toEqual([true, true, true]);
    expect(kept[1]?.baselinePx).toBe(185);
  });
});
