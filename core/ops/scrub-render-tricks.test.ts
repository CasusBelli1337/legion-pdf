/**
 * The render test against every way of hiding the red team used (rounds 3 and
 * 4) and the ones invented since: each page is really drawn (pdf.js on a Node
 * canvas), and each case ends one of three ways – hidden, removed, and the
 * picture of the page unchanged; visible and left alone; or named with its
 * place and left.
 */

import { describe, expect, it } from 'vitest';
import { BLANK_CFF, BLANK_TRUETYPE } from './scrub-render-fonts.testkit';
import {
  drawnScrub,
  expectHiddenRemoved,
  expectNamed,
  expectSeenKept,
  pageContent,
} from './scrub-render.expect.testkit';
import { rawPage, textAt, type RawKit, type StreamEntries } from './scrub-text-raw.testkit';

const GRAY = { Type: 'XObject', Subtype: 'Image', ColorSpace: 'DeviceGray', BitsPerComponent: 8 };

/** A gray picture, one row of `samples`, as `/name`. */
function picture(kit: RawKit, name: string, samples: number[], extra: StreamEntries = {}): void {
  const entries = { ...GRAY, Width: samples.length, Height: 1, ...extra };
  kit.resource('XObject', name, kit.stream(Uint8Array.from(samples), entries));
}

/** A picture whose pixel bytes spell `marker`, so the saved file can be searched for it. */
function markerPicture(kit: RawKit, name: string, marker: string): void {
  picture(kit, name, [...Buffer.from(marker, 'latin1')]);
}

function graphicsState(kit: RawKit, name: string, entries: Record<string, string | number>): void {
  kit.resource('ExtGState', name, kit.context.obj({ Type: 'ExtGState', ...entries }));
}

/** A simple font over an embedded program whose glyphs are all blank, as `/Blank`. */
function blankFont(kit: RawKit, kind: 'TrueType' | 'Type1'): void {
  const { context } = kit;
  const file =
    kind === 'TrueType'
      ? { FontFile2: kit.stream(BLANK_TRUETYPE, { Length1: BLANK_TRUETYPE.length }) }
      : { FontFile3: kit.stream(BLANK_CFF, { Subtype: 'Type1C' }) };
  const descriptor = context.obj({
    Type: 'FontDescriptor',
    FontName: 'AAAAAA+Blankface',
    Flags: 32,
    FontBBox: [0, -200, 600, 800],
    ItalicAngle: 0,
    Ascent: 800,
    Descent: -200,
    CapHeight: 700,
    StemV: 80,
    ...file,
  });
  const font = context.obj({
    Type: 'Font',
    Subtype: kind,
    BaseFont: 'AAAAAA+Blankface',
    Encoding: 'WinAnsiEncoding',
    FirstChar: 32,
    LastChar: 126,
    Widths: new Array<number>(95).fill(600),
    FontDescriptor: context.register(descriptor),
  });
  kit.resource('Font', 'Blank', context.register(font));
}

describe('hidden, removed, and the page looks the same', () => {
  it.each(['TrueType', 'Type1'] as const)(
    'text in a one-byte %s font whose glyphs are blank',
    async (kind) => {
      const marker = 'ZQX-BLANK-FACE-ASHFORD';
      const bytes = await rawPage(`BT /Blank 12 Tf 72 600 Td (${marker}) Tj ET`, (kit) =>
        blankFont(kit, kind)
      );
      await expectHiddenRemoved(bytes, marker);
    }
  );

  it('text under a row of solid squares from a symbol font', async () => {
    const marker = 'ZQX-UNDER-SQUARES-ASHFORD';
    const squares = 'BT /Z 30 Tf 60 592 Td (nnnnnnnnnnnnnnnnnnnnnnnn) Tj ET';
    const bytes = await rawPage(`${textAt(marker)}\n${squares}`, (kit) =>
      kit.resource(
        'Font',
        'Z',
        kit.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'ZapfDingbats' })
      )
    );
    await expectHiddenRemoved(bytes, marker);
  });

  it('text one step of 255 off the white behind it', async () => {
    const marker = 'ZQX-ONE-SHADE-OFF-ASHFORD';
    const bytes = await rawPage(textAt(marker, { pre: '0.996 0.996 0.996 rg' }));
    const { outcome } = await expectHiddenRemoved(bytes, marker);
    // Not identical, and not claimed to be: one level, under the stated threshold.
    expect(outcome.proof?.largest).toBe(1);
  });

  it('text under a thick stroked line', async () => {
    const marker = 'ZQX-UNDER-STROKE-ASHFORD';
    await expectHiddenRemoved(
      await rawPage(`${textAt(marker)}\n0.5 G 24 w 60 604 m 560 604 l S`),
      marker
    );
  });

  it('text under a shading', async () => {
    const marker = 'ZQX-UNDER-SHADING-ASHFORD';
    const bytes = await rawPage(`${textAt(marker)}\nq 60 590 500 30 re W n /Sh sh Q`, (kit) => {
      const fn = kit.context.obj({
        FunctionType: 2,
        Domain: [0, 1],
        C0: [0.2, 0.2, 0.6],
        C1: [0.6, 0.2, 0.2],
        N: 1,
      });
      const shade = { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [60, 0, 560, 0] };
      kit.resource(
        'Shading',
        'Sh',
        kit.context.obj({ ...shade, Function: fn, Extend: [true, true] })
      );
    });
    await expectHiddenRemoved(bytes, marker);
  });

  it('text under a tiling pattern that leaves no gap', async () => {
    const marker = 'ZQX-UNDER-PATTERN-ASHFORD';
    const cover = '/Pattern cs /Solid scn 60 590 500 30 re f';
    const bytes = await rawPage(`${textAt(marker)}\n${cover}`, (kit) => {
      const tile = { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1 };
      const grid = { BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, Resources: {} };
      kit.resource(
        'Pattern',
        'Solid',
        kit.stream('0.3 0.3 0.7 rg 0 0 10 10 re f', { ...tile, ...grid })
      );
    });
    await expectHiddenRemoved(bytes, marker);
  });

  it('text under a picture whose soft mask is opaque everywhere', async () => {
    const marker = 'ZQX-UNDER-MASKED-PICTURE-ASHFORD';
    const bytes = await rawPage(`${textAt(marker)}\nq 500 0 0 30 60 590 cm /MC Do Q`, (kit) => {
      const mask = kit.stream(Uint8Array.from([255, 255]), { ...GRAY, Width: 2, Height: 1 });
      picture(kit, 'MC', [48, 192], { SMask: mask });
    });
    await expectHiddenRemoved(bytes, marker);
  });

  it('white text on the white part of a picture', async () => {
    const marker = 'ZQXWHITEONWHITE';
    const photo = 'q 480 0 0 40 60 585 cm /Photo Do Q';
    const bytes = await rawPage(`${photo}\n${textAt(marker, { pre: '1 g', x: 64 })}`, (kit) =>
      picture(kit, 'Photo', [255, 255, 255, 255, 255, 255, 24, 24])
    );
    await expectHiddenRemoved(bytes, marker);
  });

  it('black text made white by a screen blend on a white page', async () => {
    const marker = 'ZQX-SCREEN-BLEND-ASHFORD';
    const bytes = await rawPage(
      `1 g 0 0 612 792 re f\nq /GBM gs 0 g\n${textAt(marker)}\nQ`,
      (kit) => graphicsState(kit, 'GBM', { BM: 'Screen' })
    );
    await expectHiddenRemoved(bytes, marker);
  });

  it('a picture wholly under another picture', async () => {
    const marker = 'ZQX-PICTURE-UNDER-PICTURE-ASHFORD';
    const placed = (name: string): string => `q 300 0 0 40 72 500 cm /${name} Do Q`;
    const bytes = await rawPage(`${placed('Under')}\n${placed('Top')}`, (kit) => {
      markerPicture(kit, 'Under', marker);
      picture(kit, 'Top', [48, 96, 144, 192]);
    });
    await expectHiddenRemoved(bytes, marker);
  });

  it('a picture under a white box – the old signature', async () => {
    const marker = 'ZQX-OLD-SIGNATURE-ASHFORD';
    const bytes = await rawPage('q 200 0 0 40 72 500 cm /Sig Do Q\n1 g 70 498 204 44 re f', (kit) =>
      markerPicture(kit, 'Sig', marker)
    );
    await expectHiddenRemoved(bytes, marker);
  });

  it('a drawing under a white box: its shapes go, the box stays', async () => {
    const drawing = '0 0 1 rg 100 500 50 50 re f\n1 0 0 RG 3 w 100 500 m 150 550 l S';
    const bytes = await rawPage(`${drawing}\n1 g 90 490 80 80 re f`);
    const { cleaned } = await expectHiddenRemoved(bytes, null, 2);
    const content = await pageContent(cleaned);
    expect(content).toContain('100 500 50 50 re n');
    expect(content).toContain('100 500 m 150 550 l n');
    expect(content).toContain('90 490 80 80 re f');
  });

  it('white text on a page that is turned on its side', async () => {
    const marker = 'ZQX-TURNED-PAGE-ASHFORD';
    const bytes = await rawPage(textAt(marker, { pre: '1 g' }), (kit) =>
      kit.page.setRotation({
        type: 'degrees',
        angle: 90,
      } as Parameters<typeof kit.page.setRotation>[0])
    );
    await expectHiddenRemoved(bytes, marker);
  });
});

describe('visible, so left alone', () => {
  const visible: [string, (marker: string) => string, ((kit: RawKit) => void)?][] = [
    ['white text on a dark box', (m) => `0 g 60 590 500 30 re f\n${textAt(m, { pre: '1 g' })}`],
    ['small but readable 6pt text', (m) => textAt(m, { size: 6 })],
    ['light grey text', (m) => textAt(m, { pre: '0.75 g' })],
    ['a light grey DRAFT watermark', (m) => `${textAt(m, { size: 20, pre: '0.85 g' })}\n0 g`],
    ['struck-through text', (m) => `${textAt(m)}\n0 g 60 603 500 0.9 re f`],
    ['text on a coloured table cell', (m) => `0.85 0.92 1 rg 60 590 500 30 re f\n0 g ${textAt(m)}`],
    ['7pt small print in the footer', (m) => textAt(m, { y: 40, size: 7 })],
    ['text in a clipped cell that shows whole', (m) => `q 60 590 500 30 re W n\n${textAt(m)}\nQ`],
    ['text with an underline rule', (m) => `${textAt(m)}\n0 G 0.8 w 72 598 m 400 598 l S`],
    [
      'text under a multiply highlight',
      (m) => `${textAt(m)}\nq /GMul gs 1 0.92 0.23 rg 60 590 500 30 re f Q`,
      (kit) => graphicsState(kit, 'GMul', { BM: 'Multiply', ca: 0.5 }),
    ],
    [
      'text over a picture',
      (m) => `q 480 0 0 40 60 585 cm /Photo Do Q\n0 g ${textAt(m)}`,
      (kit) => picture(kit, 'Photo', [200, 220, 240, 255]),
    ],
    [
      'white text on the dark part of a picture',
      (m) => `q 480 0 0 40 60 585 cm /Photo Do Q\n${textAt(m, { pre: '1 g', x: 64 })}`,
      (kit) => picture(kit, 'Photo', [24, 24, 24, 24, 24, 24, 255, 255]),
    ],
    [
      'text under a half see-through picture',
      (m) => `${textAt(m)}\nq 500 0 0 30 60 590 cm /Veil Do Q`,
      (kit) => {
        const mask = kit.stream(Uint8Array.from([128, 128]), { ...GRAY, Width: 2, Height: 1 });
        picture(kit, 'Veil', [200, 200], { SMask: mask });
      },
    ],
  ];

  it.each(visible)('%s', async (_name, content, setup) => {
    const marker = 'ZQXSEENASHFORD';
    await expectSeenKept(await rawPage(content(marker), setup), marker);
  });

  it('a picture only partly under a box stays, and so does the box', async () => {
    const bytes = await rawPage('q 200 0 0 40 72 500 cm /Sig Do Q\n1 g 70 498 100 44 re f', (kit) =>
      picture(kit, 'Sig', [16, 64, 128, 200])
    );
    const { scan, outcome } = await drawnScrub(bytes);
    expect(scan.hiddenText.count).toBe(0);
    expect(outcome.changed).toEqual([]);
  });
});

describe('named with its place, and left', () => {
  it('letters piled on one spot: a blot on the page, a word in the file', async () => {
    const marker = 'ZQXPILEDLETTERSASHFORD';
    const bytes = await rawPage(`q BT /F1 12 Tf -7.2 Tc 300 600 Td (${marker}) Tj ET Q`);
    await expectNamed(bytes, marker, /piled on top of one another/);
  });

  it('text of which only slivers show between three strips set edge to edge', async () => {
    const marker = 'ZQXTHREESTRIPSASHFORD';
    const strips = '0.5 g 60 596 500 4.6 re f 60 600.6 500 4.6 re f 60 605.2 500 4.6 re f';
    const { scan } = await expectNamed(
      await rawPage(`${textAt(marker)}\n${strips}`),
      marker,
      /only slivers show/
    );
    expect(scan.passages).toHaveLength(1);
    const [passage] = scan.passages;
    expect(passage?.box.x).toBeCloseTo(72, 0);
    expect(passage?.box.width).toBeGreaterThan(100);
  });

  it('text under a row of squares with gaps between them: seen through the gaps, not readable', async () => {
    const marker = 'ZQXUNDERGAPPEDSQUARESASHFORD';
    const squares = 'BT /T3 30 Tf 60 592 Td (nnnnnnnnnnnnnnnnnnnnnnnnnnnn) Tj ET';
    const bytes = await rawPage(`${textAt(marker)}\n${squares}`, (kit) => {
      // A square nine tenths as wide as its advance: a tenth of every step is a gap.
      const square = kit.stream('600 0 0 0 540 700 d1 0 0 540 700 re f', {});
      const font = kit.context.obj({
        Type: 'Font',
        Subtype: 'Type3',
        FontBBox: [0, 0, 600, 700],
        FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
        CharProcs: { square },
        Encoding: { Type: 'Encoding', Differences: [110, 'square'] },
        FirstChar: 110,
        LastChar: 110,
        Widths: [600],
      });
      kit.resource('Font', 'T3', kit.context.register(font));
    });
    // Letters wholly under a square are hidden and go; those at a gap show as slivers and are named.
    const { scan, outcome } = await drawnScrub(bytes);
    expect(scan.couldNotCheck).toEqual([
      { pages: [1], reason: expect.stringMatching(/only slivers show/) },
    ]);
    expect(scan.passages.length).toBeGreaterThan(0);
    expect(outcome.putBack).toEqual([]);
  });

  it('text after an empty clip, which this renderer shows and others hide', async () => {
    const marker = 'ZQXEMPTYCLIPASHFORD';
    const bytes = await rawPage(`q W n\n${textAt(marker)}\nQ`);
    await expectNamed(bytes, marker, /left in place/);
  });
});
