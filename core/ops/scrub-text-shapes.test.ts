import { describe, expect, it } from 'vitest';
import { coverage } from './scrub-text-cover';
import {
  expectDoubt,
  expectGone,
  expectUntouched,
  removeAll,
  scanOf,
} from './scrub-text-expect.testkit';
import { forensicHits } from './scrub-forensics.testkit';
import { PAPER, matchOf, type Colour } from './scrub-text-ink';
import { rawPage, textAt } from './scrub-text-raw.testkit';

const BOX = { x: 0, y: 0, width: 10, height: 10 };

describe('how much of a glyph lies under boxes', () => {
  it('is all of it under one box that holds it, and none under a box beside it', () => {
    expect(coverage(BOX, [{ x: -1, y: -1, width: 12, height: 12 }])).toEqual({
      full: true,
      share: 1,
    });
    expect(coverage(BOX, [{ x: 20, y: 0, width: 5, height: 5 }])).toEqual({
      full: false,
      share: 0,
    });
  });

  it('adds up boxes side by side, and does not count their overlap twice', () => {
    const halves = [
      { x: 0, y: 0, width: 6, height: 10 },
      { x: 4, y: 0, width: 6, height: 10 },
    ];
    expect(coverage(BOX, halves)).toEqual({ full: true, share: 1 });
  });

  it('is not all of it when a strip is left bare', () => {
    const gapped = [
      { x: 0, y: 0, width: 4, height: 10 },
      { x: 5, y: 0, width: 5, height: 10 },
    ];
    const found = coverage(BOX, gapped);
    expect(found.full).toBe(false);
    expect(found.share).toBeCloseTo(0.9, 9);
  });
});

describe('when two colours are the same', () => {
  const colour = (space: Colour['space'], id: string, ...values: number[]): Colour => ({
    space,
    id,
    values,
  });

  it('matches the same numbers in the same space, and plain gray with plain RGB', () => {
    const yellow = colour('rgb', 'DeviceRGB', 1, 1, 0.6);
    expect(matchOf(yellow, colour('rgb', 'DeviceRGB', 1, 1, 0.6))).toBe('same');
    expect(
      matchOf(colour('gray', 'DeviceGray', 0.5), colour('rgb', 'DeviceRGB', 0.5, 0.5, 0.5))
    ).toBe('same');
    expect(matchOf(colour('cmyk', 'DeviceCMYK', 0, 0, 0, 0), PAPER)).toBe('same');
  });

  it('calls a visible difference different, down to one step of a screen', () => {
    const yellow = colour('rgb', 'DeviceRGB', 1, 1, 0.6);
    expect(matchOf(yellow, colour('rgb', 'DeviceRGB', 1, 1, 0.61))).toBe('different');
    expect(matchOf(yellow, PAPER)).toBe('different');
  });

  it('will not call colours the same across spaces it cannot compare', () => {
    const black = colour('gray', 'DeviceGray', 0);
    expect(matchOf(colour('cmyk', 'DeviceCMYK', 0, 0, 0, 1), black)).toBe('close');
    expect(matchOf(colour('rgb', 'Cs1#7', 0, 0, 0), black)).toBe('close');
    expect(matchOf(colour('unknown', '', 0), black)).toBe('unknown');
  });
});

describe('shapes real writers draw around text', () => {
  it('leaves text between two table rules drawn as one path alone', async () => {
    const marker = 'ZQXBETWEENRULESASHFORD';
    const rules = '0 g 60 590 0.5 30 re 400 590 0.5 30 re 60 590 340 0.5 re f';
    await expectUntouched(await rawPage(`${textAt(marker)}\n${rules}`), marker);
  });

  it('leaves text inside a frame alone: a box with a hole, by either fill rule', async () => {
    const marker = 'ZQXINSIDEFRAMEASHFORD';
    const evenOdd = '0 g 40 570 540 70 re 60 590 500 30 re f*';
    await expectUntouched(await rawPage(`${textAt(marker)}\n${evenOdd}`), marker);
    // The inner box is drawn the other way round, which cuts the hole under the nonzero rule.
    const wound = '0 g 40 570 540 70 re 60 620 500 -30 re f';
    await expectUntouched(await rawPage(`${textAt(marker)}\n${wound}`), marker);
  });

  it('removes text under two boxes drawn the same way round, which fill solid', async () => {
    const marker = 'ZQXSOLIDNESTASHFORD';
    const solid = '0 g 40 570 540 70 re 60 590 500 30 re f';
    await expectGone(await rawPage(`${textAt(marker)}\n${solid}`), marker);
  });

  it('removes text under a box drawn as four lines', async () => {
    const marker = 'ZQXLINEBOXASHFORD';
    const box = '0 g 60 590 m 560 590 l 560 620 l 60 620 l h f';
    await expectGone(await rawPage(`${textAt(marker)}\n${box}`), marker);
  });

  it('works out boxes that overlap by the rule they were filled with', async () => {
    const marker = 'ZQXOVERLAPASHFORD';
    // Both boxes hold the text. Filled even-odd, where they overlap nothing is painted.
    const boxes = '0 g 60 590 300 30 re 65 590 360 30 re';
    await expectUntouched(await rawPage(`${textAt(marker)}\n${boxes} f*`), marker);
    await expectGone(await rawPage(`${textAt(marker)}\n${boxes} f`), marker);
  });

  it('says so for a box drawn under settings it cannot read', async () => {
    const marker = 'ZQXUNREADSETTINGSASHFORD';
    // `/Nope` is not in the page's resources: it might be a transparency or a mask.
    const box = 'q /Nope gs 0 g 60 590 500 30 re f Q';
    await expectDoubt(await rawPage(`${textAt(marker)}\n${box}`), marker, /mostly under/);
  });

  it('follows the clip pdf-lib writes for a form field: a frame left unpainted, then a box', async () => {
    const marker = 'ZQXFIELDCLIPASHFORD';
    const clip =
      'q 60 590 m 60 620 l 560 620 l 560 590 l h h Q 61 591 m 61 619 l 559 619 l 559 591 l h W n';
    await expectUntouched(await rawPage(`q ${clip}\n${textAt(marker)}\nQ`), marker);
  });
});

describe('glyphs with nothing to show, and glyphs with colours of their own', () => {
  it('raises no doubt over a space that pokes out of its clip', async () => {
    const marker = 'ZQXCELLASHFORD';
    // The clip ends in the middle of the trailing space, the way Word clips a table cell.
    const cell = `q 60 590 141 30 re W n BT /F1 12 Tf 72 600 Td (${marker}) Tj 128 0 Td ( ) Tj ET Q`;
    await expectUntouched(await rawPage(cell), marker);
  });

  it('does raise it over a letter cut the same way', async () => {
    const marker = 'ZQXCELLASHFORD';
    const cell = `q 60 590 141 30 re W n BT /F1 12 Tf 72 600 Td (${marker}) Tj 128 0 Td (W) Tj ET Q`;
    await expectDoubt(await rawPage(cell), marker, /clipping shape may cut away/);
  });

  it('never calls white text hidden when its glyphs are drawings that may set a colour', async () => {
    const content = '1 g BT /T3 24 Tf 72 600 Td (aaa) Tj ET';
    const bytes = await rawPage(content, (kit) => {
      const { context } = kit;
      const glyph = kit.stream('500 0 0 0 500 700 d1 0 0 500 700 re f', {});
      const font = context.obj({
        Type: 'Font',
        Subtype: 'Type3',
        FontBBox: [0, 0, 500, 700],
        FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
        CharProcs: { a: glyph },
        Encoding: { Type: 'Encoding', Differences: [97, 'a'] },
        FirstChar: 97,
        LastChar: 97,
        Widths: [500],
      });
      kit.resource('Font', 'T3', context.register(font));
    });
    const scan = await scanOf(bytes);
    expect(scan.hiddenText.count).toBe(0);
    expect(scan.couldNotCheck).toHaveLength(1);
    const { removed, bytes: after } = await removeAll(bytes);
    expect(removed.hiddenText).toBe(0);
    expect(forensicHits(after, '(aaa)')).toBeGreaterThan(0);
  });
});
