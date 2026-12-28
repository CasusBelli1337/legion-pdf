import { describe, expect, it } from 'vitest';
import type { FontLike } from './glyph-state';
import { walkGlyphs } from './glyph-walk';
import type { OperatorList, PageGlyph } from './glyph-walk';

const NAMES = [
  'save',
  'restore',
  'transform',
  'beginText',
  'setCharSpacing',
  'setWordSpacing',
  'setHScale',
  'setLeading',
  'setTextRise',
  'setTextRenderingMode',
  'setFont',
  'moveText',
  'setTextMatrix',
  'nextLine',
  'showText',
  'paintFormXObjectBegin',
  'paintFormXObjectEnd',
] as const;
const OPS = Object.fromEntries(NAMES.map((name, index) => [name, index + 1]));

type Op = [(typeof NAMES)[number], ...unknown[]];

function list(ops: readonly Op[]): OperatorList {
  return {
    fnArray: ops.map(([name]) => OPS[name] ?? 0),
    argsArray: ops.map(([, ...args]) => args),
  };
}

const PLAIN: FontLike = { ascent: 0.9, descent: -0.2, fontMatrix: [0.001, 0, 0, 0.001, 0, 0] };
const FONTS: Record<string, FontLike> = {
  plain: PLAIN,
  vertical: { ...PLAIN, vertical: true },
  type3: { isType3Font: true, fontMatrix: [0.01, 0, 0, 0.01, 0, 0], bbox: [0, -20, 60, 80] },
};

const glyph = (unicode: string, width: number, isSpace = false) => ({ unicode, width, isSpace });

function walk(ops: readonly Op[]): PageGlyph[] {
  return walkGlyphs(list(ops), OPS, (name) => FONTS[name] ?? null);
}

const start = (font = 'plain', size = 10): Op[] => [
  ['beginText'],
  ['setFont', font, size],
  ['setTextMatrix', [1, 0, 0, 1, 100, 500]],
];

describe('walkGlyphs', () => {
  it('places each glyph by its own width, not by a share of the run', () => {
    const [wide, narrow, after] = walk([
      ...start(),
      ['showText', [glyph('M', 900), glyph('i', 200), glyph('x', 500)]],
    ]);
    expect(wide?.box.x).toBeCloseTo(100);
    expect(wide?.box.width).toBeCloseTo(9);
    expect(narrow?.box.x).toBeCloseTo(109);
    expect(narrow?.box.width).toBeCloseTo(2);
    expect(after?.box.x).toBeCloseTo(111);
  });

  it('boxes a glyph from its descender to its ascender', () => {
    const [only] = walk([...start(), ['showText', [glyph('g', 500)]]]);
    expect(only?.box.y).toBeCloseTo(498);
    expect(only?.box.height).toBeCloseTo(11);
    expect(only?.origin).toEqual({ x: 100, y: 500 });
  });

  it('adds character spacing after every glyph and word spacing after a blank', () => {
    const glyphs = walk([
      ...start(),
      ['setCharSpacing', 2],
      ['setWordSpacing', 5],
      ['showText', [glyph('a', 500), glyph(' ', 250, true), glyph('b', 500)]],
    ]);
    expect(glyphs.map((each) => each.box.x)).toEqual([100, 107, 116.5]);
  });

  it('applies horizontal scaling to widths and spacing alike', () => {
    const glyphs = walk([
      ...start(),
      ['setHScale', 50],
      ['setCharSpacing', 2],
      ['showText', [glyph('a', 500), glyph('b', 500)]],
    ]);
    expect(glyphs[0]?.box.width).toBeCloseTo(2.5);
    expect(glyphs[1]?.box.x).toBeCloseTo(103.5);
  });

  it('moves the pen back by a kerning number between glyphs', () => {
    const glyphs = walk([...start(), ['showText', [glyph('A', 600), 100, glyph('V', 600)]]]);
    expect(glyphs[1]?.box.x).toBeCloseTo(105);
  });

  it('carries the pen from one show to the next, and lifts by the rise', () => {
    const glyphs = walk([
      ...start(),
      ['showText', [glyph('a', 500)]],
      ['setTextRise', 4],
      ['showText', [glyph('b', 500)]],
    ]);
    expect(glyphs[1]?.box.x).toBeCloseTo(105);
    expect(glyphs[1]?.origin.y).toBeCloseTo(504);
  });

  it('follows line moves and the leading', () => {
    const glyphs = walk([
      ...start(),
      ['setLeading', 12],
      ['showText', [glyph('a', 500)]],
      ['nextLine'],
      ['showText', [glyph('b', 500)]],
      ['moveText', 30, -5],
      ['showText', [glyph('c', 500)]],
    ]);
    expect(glyphs[1]?.origin).toEqual({ x: 100, y: 488 });
    expect(glyphs[2]?.origin).toEqual({ x: 130, y: 483 });
  });

  it('boxes text turned a quarter by the text matrix, upright in page space', () => {
    const [only] = walk([
      ['beginText'],
      ['setFont', 'plain', 10],
      ['setTextMatrix', [0, 1, -1, 0, 300, 100]],
      ['showText', [glyph('a', 500)]],
    ]);
    expect(only?.angle).toBeCloseTo(Math.PI / 2);
    expect(only?.box.x).toBeCloseTo(291);
    expect(only?.box.width).toBeCloseTo(11);
    expect(only?.box.y).toBeCloseTo(100);
    expect(only?.box.height).toBeCloseTo(5);
  });

  it('draws text inside a form XObject under the form matrix, and forgets it after', () => {
    const glyphs = walk([
      ['paintFormXObjectBegin', [2, 0, 0, 2, 50, 50]],
      ...start(),
      ['showText', [glyph('a', 500)]],
      ['paintFormXObjectEnd'],
      ...start(),
      ['showText', [glyph('b', 500)]],
    ]);
    expect(glyphs[0]?.box.x).toBeCloseTo(250);
    expect(glyphs[0]?.box.width).toBeCloseTo(10);
    expect(glyphs[0]?.size).toBeCloseTo(20);
    expect(glyphs[1]?.box.x).toBeCloseTo(100);
  });

  it('restores the transform and spacing a save put away', () => {
    const glyphs = walk([
      ['save'],
      ['transform', 1, 0, 0, 1, 40, 0],
      ['setCharSpacing', 3],
      ['restore'],
      ...start(),
      ['showText', [glyph('a', 500), glyph('b', 500)]],
    ]);
    expect(glyphs[1]?.box.x).toBeCloseTo(105);
  });

  it('keeps a ligature as one glyph standing for several letters', () => {
    const [ligature] = walk([...start(), ['showText', [glyph('fi', 556)]]]);
    expect(ligature?.unicode).toBe('fi');
    expect(ligature?.box.width).toBeCloseTo(5.56);
  });

  it('marks vertical writing as not to be trusted', () => {
    const [only] = walk([...start('vertical'), ['showText', [glyph('縦', 1000)]]]);
    expect(only?.uncertain).toBe(true);
  });

  it('sizes a Type 3 glyph by the font matrix and the font box', () => {
    const [only] = walk([...start('type3', 10), ['showText', [glyph('A', 60)]]]);
    expect(only?.box.width).toBeCloseTo(6);
    expect(only?.box.y).toBeCloseTo(498);
    expect(only?.box.height).toBeCloseTo(10);
  });

  it('flags invisible text and uses safe heights when a face gives none', () => {
    const [only] = walk([
      ['beginText'],
      ['setFont', 'missing-metrics', 10],
      ['setTextRenderingMode', 3],
      ['setTextMatrix', [1, 0, 0, 1, 0, 0]],
      ['showText', [glyph('a', 500)]],
    ]);
    expect(only).toBeUndefined();
    FONTS['bare'] = {};
    const [bare] = walk([
      ['beginText'],
      ['setTextRenderingMode', 3],
      ['setFont', 'bare', 10],
      ['showText', [glyph('a', 500)]],
    ]);
    expect(bare?.hidden).toBe(true);
    expect(bare?.box.y).toBeCloseTo(-2.5);
    expect(bare?.box.height).toBeCloseTo(11.5);
  });

  it('draws a negative size backwards, as the canvas does', () => {
    const glyphs = walk([...start('plain', -10), ['showText', [glyph('a', 500), glyph('b', 500)]]]);
    expect(glyphs[0]?.box.x).toBeCloseTo(95);
    expect(glyphs[1]?.box.x).toBeCloseTo(90);
  });
});
