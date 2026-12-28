import { describe, expect, it } from 'vitest';
import { expectDoubt, expectGone, expectUntouched, removeAll } from './scrub-text-expect.testkit';
import { forensicHits } from './scrub-forensics.testkit';
import { rawPage, textAt, type RawKit } from './scrub-text-raw.testkit';

/** A page-sized yellow fill: the page's "paper" is no longer white. */
const YELLOW_PAGE = '1 1 0.6 rg 0 0 612 792 re f';
const YELLOW = '1 1 0.6 rg';
/** A box that holds the whole line `textAt` writes, with room to spare. */
const BOX = '60 590 500 30 re';

function picture(kit: RawKit, name: string): void {
  const pixels = new Uint8Array(12).fill(90);
  const entries = {
    Type: 'XObject',
    Subtype: 'Image',
    Width: 4,
    Height: 1,
    ColorSpace: 'DeviceRGB',
    BitsPerComponent: 8,
  };
  kit.resource('XObject', name, kit.stream(pixels, entries));
}

describe('text in the colour of what is behind it', () => {
  it('removes yellow text on a page filled yellow', async () => {
    const marker = 'ZQXYELLOWONYELLOWASHFORD';
    await expectGone(await rawPage(`${YELLOW_PAGE}\n${textAt(marker, { pre: YELLOW })}`), marker);
  });

  it('removes text in the colour of the box it stands on, gray against RGB', async () => {
    const marker = 'ZQXGRAYONGRAYASHFORD';
    const content = `0.5 g ${BOX} f\n${textAt(marker, { pre: '0.5 0.5 0.5 rg' })}`;
    await expectGone(await rawPage(content), marker);
  });

  it('leaves black text on the yellow page alone', async () => {
    const marker = 'ZQXBLACKONYELLOWASHFORD';
    await expectUntouched(
      await rawPage(`${YELLOW_PAGE}\n${textAt(marker, { pre: '0 g' })}`),
      marker
    );
  });

  it('leaves yellow text on bare paper alone', async () => {
    const marker = 'ZQXYELLOWONPAPERASHFORD';
    await expectUntouched(await rawPage(textAt(marker, { pre: YELLOW })), marker);
  });

  it('leaves yellow text alone when a dark box lies between it and the yellow page', async () => {
    const marker = 'ZQXYELLOWONDARKASHFORD';
    const content = `${YELLOW_PAGE}\n0 0 0.5 rg ${BOX} f\n${textAt(marker, { pre: YELLOW })}`;
    await expectUntouched(await rawPage(content), marker);
  });

  it('leaves yellow text alone when something dark is drawn beside it on the yellow page', async () => {
    const marker = 'ZQXYELLOWBESIDERULEASHFORD';
    const content = `${YELLOW_PAGE}\n0 g 60 600 500 2 re f\n${textAt(marker, { pre: YELLOW })}`;
    await expectUntouched(await rawPage(content), marker);
  });

  it('leaves white text on a dark box alone', async () => {
    const marker = 'ZQXWHITEONNAVYASHFORD';
    const content = `0 0 0.5 rg ${BOX} f\n${textAt(marker, { pre: '1 1 1 rg' })}`;
    await expectUntouched(await rawPage(content), marker);
  });

  it('leaves light grey text, 6 point text and text outside the trim box alone', async () => {
    const grey = 'ZQXLIGHTGREYASHFORD';
    await expectUntouched(await rawPage(textAt(grey, { pre: '0.6 g' })), grey);
    const small = 'ZQXSIXPOINTASHFORD';
    await expectUntouched(await rawPage(textAt(small, { size: 6 })), small);
    const trimmed = 'ZQXOUTSIDETRIMASHFORD';
    const bytes = await rawPage(textAt(trimmed, { y: 760 }), ({ page }) =>
      page.setTrimBox(50, 50, 512, 692)
    );
    await expectUntouched(bytes, trimmed);
  });

  it('says so when the colours only work out alike across colour spaces', async () => {
    const marker = 'ZQXCMYKONGRAYASHFORD';
    const content = `0 g ${BOX} f\n${textAt(marker, { pre: '0 0 0 1 k' })}`;
    await expectDoubt(await rawPage(content), marker, /color or effect/);
  });

  it('says so when a picture lies beside text in the colour of the page', async () => {
    const marker = 'ZQXYELLOWBESIDEPICTUREASHFORD';
    const content = [
      YELLOW_PAGE,
      'q 20 0 0 20 70 605 cm /Pic Do Q',
      textAt(marker, { pre: YELLOW }),
    ].join('\n');
    const bytes = await rawPage(content, (kit) => picture(kit, 'Pic'));
    await expectDoubt(bytes, marker, /same color as what is behind it/);
  });

  it('says so when yellow text sits in a yellow shape that is not a plain box', async () => {
    const marker = 'ZQXYELLOWINSHAPEASHFORD';
    const shape = '1 1 0.6 rg 0 0 m 612 0 l 612 792 l 300 780 l 0 792 l h f';
    const bytes = await rawPage(`${shape}\n${textAt(marker, { pre: YELLOW })}`);
    await expectDoubt(bytes, marker, /same color as what is behind it/);
  });
});

describe('text clipped away', () => {
  it('removes text drawn under a clip that lies elsewhere', async () => {
    const marker = 'ZQXCLIPPEDAWAYASHFORD';
    await expectGone(await rawPage(`q 0 0 10 10 re W n\n${textAt(marker)}\nQ`), marker);
  });

  it('removes text in a second content stream under a clip of no size', async () => {
    const marker = 'ZQXZEROCLIPASHFORD';
    const first = `q\n${textAt('First stream, balanced', { y: 650 })}\nQ`;
    const bytes = await rawPage([first, `q 0 0 0 0 re W n\n${textAt(marker)}\nQ`]);
    await expectGone(bytes, marker);
  });

  it('removes text shut out by a clip drawn as four lines', async () => {
    const marker = 'ZQXLINECLIPASHFORD';
    const clip = '0 0 m 10 0 l 10 10 l 0 10 l h W n';
    await expectGone(await rawPage(`q ${clip}\n${textAt(marker)}\nQ`), marker);
  });

  it('leaves text inside its clip alone, drawn as a box or as four lines', async () => {
    const marker = 'ZQXINSIDECLIPASHFORD';
    await expectUntouched(await rawPage(`q ${BOX} W n\n${textAt(marker)}\nQ`), marker);
    const lines = '60 590 m 560 590 l 560 620 l 60 620 l h W n';
    await expectUntouched(await rawPage(`q ${lines}\n${textAt(marker)}\nQ`), marker);
  });

  it('leaves text inside a turned four-sided clip alone', async () => {
    const marker = 'ZQXDIAMONDCLIPASHFORD';
    const diamond = '300 300 m 600 600 l 300 900 l 0 600 l h W n';
    await expectUntouched(await rawPage(`q ${diamond}\n${textAt(marker, { x: 220 })}\nQ`), marker);
  });

  it('leaves text alone once the clip is lifted', async () => {
    const marker = 'ZQXCLIPLIFTEDASHFORD';
    await expectUntouched(await rawPage(`q 0 0 10 10 re W n Q\n${textAt(marker)}`), marker);
  });

  it('says so when the clip is a shape it cannot follow', async () => {
    const marker = 'ZQXCURVEDCLIPASHFORD';
    const curved = '60 590 m 560 590 l 560 620 l 300 640 100 640 60 620 c h W n';
    await expectDoubt(
      await rawPage(`q ${curved}\n${textAt(marker)}\nQ`),
      marker,
      /clipping shape may cut away/
    );
  });

  it('says so when the clip cuts the middle of the text away', async () => {
    const marker = 'ZQXHALFCLIPPEDASHFORD';
    // The clip stops just above the baseline: only the tails of the letters could show.
    const content = `q 60 590 500 10 re W n\n${textAt(marker)}\nQ`;
    await expectDoubt(await rawPage(content), marker, /clipping shape may cut away/);
  });

  it('says so for text drawn through the outlines of clipping text', async () => {
    const marker = 'ZQXTHROUGHLETTERSASHFORD';
    const content = `q BT 7 Tr /F1 40 Tf 72 590 Td (MASK) Tj ET\n${textAt(marker, { pre: '0 Tr' })}\nQ`;
    await expectDoubt(await rawPage(content), marker, /clipping shape may cut away/);
  });
});

describe('text under a filled box drawn after it', () => {
  it('removes text under an opaque box', async () => {
    const marker = 'ZQXUNDERBOXASHFORD';
    await expectGone(await rawPage(`${textAt(marker)}\n0.9 0.9 0.9 rg ${BOX} f`), marker);
  });

  it('removes text covered by two boxes side by side', async () => {
    const marker = 'ZQXTWOBOXESASHFORD';
    const boxes = '0 g 60 590 70 30 re f 130 590 430 30 re f';
    await expectGone(await rawPage(`${textAt(marker)}\n${boxes}`), marker);
  });

  it('leaves text drawn over the box alone', async () => {
    const marker = 'ZQXOVERBOXASHFORD';
    await expectUntouched(
      await rawPage(`0.9 0.9 0.9 rg ${BOX} f\n${textAt(marker, { pre: '0 g' })}`),
      marker
    );
  });

  it('leaves text under a see-through highlight alone', async () => {
    const marker = 'ZQXHIGHLIGHTEDASHFORD';
    const bytes = await rawPage(`${textAt(marker)}\nq /Tint gs 1 1 0 rg ${BOX} f Q`, (kit) =>
      kit.resource('ExtGState', 'Tint', kit.context.obj({ Type: 'ExtGState', ca: 0.4 }))
    );
    await expectUntouched(bytes, marker);
  });

  it('leaves text under a blended highlight alone', async () => {
    const marker = 'ZQXMULTIPLIEDASHFORD';
    const bytes = await rawPage(`${textAt(marker)}\nq /Mix gs 1 1 0 rg ${BOX} f Q`, (kit) =>
      kit.resource('ExtGState', 'Mix', kit.context.obj({ Type: 'ExtGState', BM: 'Multiply' }))
    );
    await expectUntouched(bytes, marker);
  });

  it('leaves underlined, struck-through and framed text alone', async () => {
    const marker = 'ZQXUNDERLINEDASHFORD';
    const rules = `0 g 72 598 160 0.8 re f 72 603 160 0.8 re f 1 w ${BOX} S`;
    await expectUntouched(await rawPage(`${textAt(marker)}\n${rules}`), marker);
  });

  it('says so when a box covers most of the text but not all of it', async () => {
    const marker = 'ZQXMOSTLYCOVEREDASHFORD';
    await expectDoubt(
      await rawPage(`${textAt(marker)}\n0 g 60 590 500 15 re f`),
      marker,
      /mostly under a shape or picture/
    );
  });

  it('says so when the box is turned, on a layer, or overprints', async () => {
    const marker = 'ZQXDOUBTFULBOXASHFORD';
    const turned = `q 0.999 0.04 -0.04 0.999 0 0 cm 0 g 60 560 500 60 re f Q`;
    await expectDoubt(await rawPage(`${textAt(marker)}\n${turned}`), marker, /mostly under/);
    const layered = `/OC /Notes BDC 0 g ${BOX} f EMC`;
    await expectDoubt(await rawPage(`${textAt(marker)}\n${layered}`), marker, /mostly under/);
    const overprinted = await rawPage(`${textAt(marker)}\nq /Over gs 0 0 0 0 k ${BOX} f Q`, (kit) =>
      kit.resource('ExtGState', 'Over', kit.context.obj({ Type: 'ExtGState', OP: true }))
    );
    await expectDoubt(overprinted, marker, /mostly under/);
  });

  it('removes only the letters the box holds, and keeps the rest of the line', async () => {
    const hidden = 'ZQXCOVEREDHALF';
    const shown = 'ZQXSHOWNHALFASHFORD';
    // The box ends in the run of spaces between the two words.
    const content = `${textAt(`${hidden}          ${shown}`)}\n0 g 60 590 140 30 re f`;
    const { removed, bytes } = await removeAll(await rawPage(content));
    expect(removed.hiddenText).toBe(1);
    expect(forensicHits(bytes, hidden)).toBe(0);
    expect(forensicHits(bytes, shown)).toBeGreaterThan(0);
  });
});
