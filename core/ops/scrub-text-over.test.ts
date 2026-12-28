import { describe, it } from 'vitest';
import { expectDoubt, expectGone, expectUntouched } from './scrub-text-expect.testkit';
import { rawPage, textAt } from './scrub-text-raw.testkit';

/** A grey marker-pen line, 24 points thick, drawn level through the line `textAt` writes. */
const MARKER_PEN = '0.5 G 24 w 60 604 m 560 604 l S';

describe('text under a thick stroked line', () => {
  it('removes text under an opaque line as thick as the text is tall', async () => {
    const marker = 'ZQXUNDERSTROKEASHFORD';
    await expectGone(await rawPage(`${textAt(marker)}\n${MARKER_PEN}`), marker);
  });

  it('removes it when the thickness comes from the transform', async () => {
    const marker = 'ZQXSCALEDSTROKEASHFORD';
    const line = 'q 2 0 0 2 0 0 cm 0.5 G 12 w 30 302 m 280 302 l S Q';
    await expectGone(await rawPage(`${textAt(marker)}\n${line}`), marker);
  });

  it('leaves text with an underline, beside a thick line, or inside a thick frame alone', async () => {
    const marker = 'ZQXNEARSTROKEASHFORD';
    const underline = '0 G 0.8 w 72 598 m 400 598 l S';
    await expectUntouched(await rawPage(`${textAt(marker)}\n${underline}`), marker);
    const beside = '0.5 G 24 w 60 650 m 560 650 l S';
    await expectUntouched(await rawPage(`${textAt(marker)}\n${beside}`), marker);
    const frame = '0 G 6 w 50 580 520 50 re S';
    await expectUntouched(await rawPage(`${textAt(marker)}\n${frame}`), marker);
  });

  it('leaves text under a see-through thick line alone', async () => {
    const marker = 'ZQXTINTEDSTROKEASHFORD';
    const bytes = await rawPage(`${textAt(marker)}\nq /Tint gs ${MARKER_PEN} Q`, (kit) =>
      kit.resource('ExtGState', 'Tint', kit.context.obj({ Type: 'ExtGState', CA: 0.4 }))
    );
    await expectUntouched(bytes, marker);
  });

  it('reads a pen width set through the graphics settings', async () => {
    const marker = 'ZQXTHINNEDSTROKEASHFORD';
    // `24 w` is overridden by `/Thin gs`: the line that is drawn is a hairline.
    const line = 'q 0.5 G 24 w /Thin gs 60 604 m 560 604 l S Q';
    const bytes = await rawPage(`${textAt(marker)}\n${line}`, (kit) =>
      kit.resource('ExtGState', 'Thin', kit.context.obj({ Type: 'ExtGState', LW: 0.5 }))
    );
    await expectUntouched(bytes, marker);
  });

  it('says so when the thick line is dashed, slanted or curved', async () => {
    const marker = 'ZQXDOUBTFULSTROKEASHFORD';
    const dashed = `q [6 4] 0 d ${MARKER_PEN} Q`;
    await expectDoubt(await rawPage(`${textAt(marker)}\n${dashed}`), marker, /mostly under/);
    const slanted = '0.5 G 24 w 60 600 m 560 608 l S';
    await expectDoubt(await rawPage(`${textAt(marker)}\n${slanted}`), marker, /mostly under/);
    const curved = '0.5 G 24 w 60 604 m 200 600 400 608 560 604 c S';
    await expectDoubt(await rawPage(`${textAt(marker)}\n${curved}`), marker, /mostly under/);
  });
});

describe('text under larger letters drawn over it', () => {
  const BLOCKS = 'BT /F1 30 Tf 60 592 Td (MMMMMMMMMMMMMMMMMMMM) Tj ET';

  it('says so for text wholly under a row of much larger letters', async () => {
    const marker = 'ZQXUNDERBLOCKSASHFORD';
    await expectDoubt(
      await rawPage(`${textAt(marker)}\n0 g ${BLOCKS}`),
      marker,
      /under larger letters or symbols/
    );
  });

  it('says so already when the letters over it are only a third larger', async () => {
    const marker = 'ZQXUNDERSIXTEENPOINT';
    const over = '0 g BT /F1 16 Tf 60 599 Td (MMMMMMMMMMMMMMMMMMMMMMMMMMMMMM) Tj ET';
    await expectDoubt(
      await rawPage(`${textAt(marker)}\n${over}`),
      marker,
      /under larger letters or symbols/
    );
  });

  it('leaves text drawn over the larger letters alone', async () => {
    const marker = 'ZQXOVERBLOCKSASHFORD';
    await expectUntouched(
      await rawPage(`0.8 g ${BLOCKS}\n${textAt(marker, { pre: '0 g' })}`),
      marker
    );
  });

  it('leaves text under see-through larger letters alone: a watermark', async () => {
    const marker = 'ZQXUNDERWATERMARKASHFORD';
    const bytes = await rawPage(`${textAt(marker)}\nq /Faint gs 0 g ${BLOCKS} Q`, (kit) =>
      kit.resource('ExtGState', 'Faint', kit.context.obj({ Type: 'ExtGState', ca: 0.3 }))
    );
    await expectUntouched(bytes, marker);
  });

  it('leaves text struck a second time at the same size alone: a bold made by striking twice', async () => {
    const marker = 'ZQXSTRUCKTWICEASHFORD';
    const again = textAt(marker, { x: 72.3 });
    await expectUntouched(await rawPage(`${textAt(marker)}\n${again}`), marker);
  });
});

describe('letters piled on one spot', () => {
  it('says so when spacing pulls every letter back onto the last', async () => {
    const marker = 'ZQXPILEDLETTERSASHFORD';
    const piled = `BT /F1 12 Tf -7.2 Tc 300 600 Td (${marker}) Tj ET`;
    await expectDoubt(await rawPage(piled), marker, /letters piled on top of one another/);
  });

  it('says so when the pulling back is done between the letters', async () => {
    const marker = 'ZQXKERNEDPILE';
    const pulled = [...marker].map((letter) => `(${letter}) 700`).join(' ');
    const piled = `BT /F1 12 Tf 300 600 Td [${pulled}] TJ ET`;
    await expectDoubt(await rawPage(piled), marker, /letters piled on top of one another/);
  });

  it('leaves tightly tracked text alone', async () => {
    const marker = 'ZQXTIGHTTRACKINGASHFORD';
    const tight = `BT /F1 12 Tf -1.5 Tc 72 600 Td (${marker}) Tj ET`;
    await expectUntouched(await rawPage(tight), marker);
  });

  it('leaves each letter struck twice in place alone', async () => {
    // Z is 611 wide in Helvetica: `611` pulls the pen back to where the first Z began.
    const struck =
      'BT /F1 12 Tf 72 600 Td [(Z) 611 (Z) (Z) 611 (Z) (Z) 611 (Z) (Z) 611 (Z) (Z) 611 (Z)] TJ ET';
    await expectUntouched(await rawPage(struck), '(Z) 611 (Z)');
  });
});

describe('text after a clip to no path', () => {
  it('removes text drawn after `W n` with no path before it', async () => {
    const marker = 'ZQXNOPATHCLIPASHFORD';
    await expectGone(await rawPage(`q W n\n${textAt(marker)}\nQ`), marker);
  });

  it('says so when the clip is to a path whose numbers cannot be read', async () => {
    const marker = 'ZQXBROKENPATHASHFORD';
    await expectDoubt(
      await rawPage(`q m W n\n${textAt(marker)}\nQ`),
      marker,
      /clipping shape may cut away/
    );
  });

  it('leaves text alone once that clip is lifted', async () => {
    const marker = 'ZQXNOPATHLIFTEDASHFORD';
    await expectUntouched(await rawPage(`q W n Q\n${textAt(marker)}`), marker);
  });
});
