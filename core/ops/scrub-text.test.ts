import { describe, expect, it } from 'vitest';
import {
  PDFHexString,
  PDFString,
  beginText,
  endText,
  fill,
  moveText,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingGrayscaleColor,
  setFontAndSize,
  setTextRenderingMode,
  showText,
} from 'pdf-lib';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { makeFormTextPdf } from '../edit/edit-testkit';
import { loadPdf, savePdf } from './pdf-io';
import { forensicHits } from './scrub-forensics.testkit';
import {
  type HiddenTextChoice,
  type HiddenTextCounts,
  type HiddenTextScan,
  removeHiddenText,
  scanHiddenText,
} from './scrub-text';
import { TextRenderingMode, VISIBLE, VISIBLE_AT, plantedPage } from './scrub-text-plant.testkit';

const NOT_OCR: HiddenTextChoice = { hiddenText: true, outsidePage: true, ocrText: false };
const EVERYTHING: HiddenTextChoice = { hiddenText: true, outsidePage: true, ocrText: true };
const COVERING = { x: 40, y: 90, width: 300, height: 30 };

async function scanOf(bytes: Uint8Array): Promise<HiddenTextScan> {
  return scanHiddenText(await loadPdf(bytes));
}

async function removeFrom(
  bytes: Uint8Array,
  which: HiddenTextChoice
): Promise<{ removed: HiddenTextCounts; bytes: Uint8Array }> {
  const document = await loadPdf(bytes);
  const removed = await removeHiddenText(document, which);
  return { removed, bytes: await savePdf(document) };
}

/** What a real reader gets out of page 1 — pdf.js, not our own walker. */
async function readerText(bytes: Uint8Array): Promise<string> {
  return (await extractTextItems(bytes, 1)).map((item) => item.str).join(' ');
}

type Kind = keyof HiddenTextChoice;

/**
 * The marker is in the file and found as `kind`; removing that kind leaves no
 * readable copy of it anywhere in the saved bytes, while the visible marker on
 * the same page is still there and still read by pdf.js.
 */
async function expectRemoved(bytes: Uint8Array, marker: string, kind: Kind): Promise<void> {
  expect(forensicHits(bytes, marker)).toBeGreaterThan(0);
  const scan = await scanOf(bytes);
  expect(scan[kind]).toEqual({ count: 1, pages: [1] });
  expect(scan.couldNotCheck).toEqual([]);

  const { removed, bytes: cleaned } = await removeFrom(bytes, EVERYTHING);
  expect(removed[kind]).toBe(1);
  expect(forensicHits(cleaned, marker)).toBe(0);
  expect(forensicHits(cleaned, VISIBLE)).toBeGreaterThan(0);
  expect(await readerText(cleaned)).toContain(VISIBLE);
  expect((await scanOf(cleaned))[kind].count).toBe(0);
}

/** The page is listed with a reason containing `reason`, nothing is counted, nothing goes. */
async function expectDoubt(bytes: Uint8Array, marker: string, reason: RegExp): Promise<void> {
  const scan = await scanOf(bytes);
  expect(scan.couldNotCheck).toEqual([{ pages: [1], reason: expect.stringMatching(reason) }]);
  expect(scan.hiddenText.count).toBe(0);
  const { bytes: after } = await removeFrom(bytes, EVERYTHING);
  expect(forensicHits(after, marker)).toBeGreaterThan(0);
  expect(forensicHits(after, VISIBLE)).toBeGreaterThan(0);
}

describe('text nobody can see – found and removed', () => {
  it('removes invisible text that has no picture under it', async () => {
    const marker = 'ZQXINVISIBLEASHFORD';
    const bytes = await plantedPage((kit) =>
      kit.modeText(marker, { x: 50, y: 100 }, TextRenderingMode.Invisible)
    );
    await expectRemoved(bytes, marker, 'hiddenText');
  });

  it('removes white text on white paper', async () => {
    const marker = 'ZQXWHITEASHFORD';
    const bytes = await plantedPage(({ page, font }) =>
      page.drawText(marker, { x: 50, y: 100, size: 12, font, color: rgb(1, 1, 1) })
    );
    await expectRemoved(bytes, marker, 'hiddenText');
  });

  it('removes text drawn at half a point', async () => {
    const marker = 'ZQXTINYASHFORD';
    const bytes = await plantedPage(({ page, font }) =>
      page.drawText(marker, { x: 50, y: 100, size: 0.5, font })
    );
    await expectRemoved(bytes, marker, 'hiddenText');
  });

  // The 0.10.0 smoke test: Word's 1 pt text (0.96) went, text set at exactly 1 pt stayed.
  it('removes text drawn at exactly one point', async () => {
    const marker = 'ZQXONEPOINTASHFORD';
    const bytes = await plantedPage(({ page, font }) =>
      page.drawText(marker, { x: 50, y: 100, size: 1, font })
    );
    await expectRemoved(bytes, marker, 'hiddenText');
  });

  it('removes text under an opaque picture drawn after it', async () => {
    const marker = 'ZQXUNDERPICTUREASHFORD';
    const bytes = await plantedPage((kit) => {
      kit.page.drawText(marker, { x: 50, y: 100, size: 12, font: kit.font });
      kit.picture(COVERING);
    });
    await expectRemoved(bytes, marker, 'hiddenText');
  });

  it('removes text placed outside the crop box', async () => {
    const marker = 'ZQXCROPPEDASHFORD';
    const bytes = await plantedPage(({ page, font }) => {
      page.setCropBox(0, 200, 400, 200);
      page.drawText(marker, { x: 50, y: 100, size: 12, font });
    });
    await expectRemoved(bytes, marker, 'outsidePage');
  });

  it('removes text placed off the media box', async () => {
    const marker = 'ZQXOFFMEDIAASHFORD';
    const bytes = await plantedPage(({ page, font }) =>
      page.drawText(marker, { x: 450, y: 100, size: 12, font })
    );
    await expectRemoved(bytes, marker, 'outsidePage');
  });

  it('removes a picture placed wholly outside the crop box, bytes and all', async () => {
    const marker = 'ZQXPICTUREOFFPAGEASHFORD';
    const bytes = await plantedPage((kit) =>
      kit.picture({ x: 420, y: 100, width: 60, height: 60 }, { data: marker })
    );
    await expectRemoved(bytes, marker, 'outsidePage');
  });
});

describe('text nobody can see – the text-recognition layer', () => {
  const marker = 'ZQXOCRLAYERASHFORD';
  const scanned = (): Promise<Uint8Array> =>
    plantedPage((kit) => {
      kit.picture({ x: 0, y: 0, width: 400, height: 400 });
      kit.modeText(marker, { x: 50, y: 100 }, TextRenderingMode.Invisible);
    });

  it('finds it as OCR text, not hidden text', async () => {
    const scan = await scanOf(await scanned());
    expect(scan.ocrText).toEqual({ count: 1, pages: [1] });
    expect(scan.hiddenText.count).toBe(0);
    expect(scan.couldNotCheck).toEqual([]);
  });

  it('keeps it unless OCR text is chosen', async () => {
    const { removed, bytes } = await removeFrom(await scanned(), NOT_OCR);
    expect(removed).toEqual({ hiddenText: 0, outsidePage: 0, ocrText: 0 });
    expect(forensicHits(bytes, marker)).toBeGreaterThan(0);
  });

  it('removes it when OCR text is chosen, and keeps the visible text', async () => {
    const { removed, bytes } = await removeFrom(await scanned(), EVERYTHING);
    expect(removed.ocrText).toBe(1);
    expect(forensicHits(bytes, marker)).toBe(0);
    expect(await readerText(bytes)).toContain(VISIBLE);
  });
});

describe('text nobody can see – said, not guessed', () => {
  it('lists white text over a picture as could not check, and leaves it', async () => {
    const marker = 'ZQXWHITEOVERPICTUREASHFORD';
    const bytes = await plantedPage((kit) => {
      kit.picture(COVERING);
      kit.page.drawText(marker, { x: 50, y: 100, size: 12, font: kit.font, color: rgb(1, 1, 1) });
    });
    await expectDoubt(bytes, marker, /white text over a picture/);
  });

  it('lists text under a see-through picture as could not check, and leaves it', async () => {
    const marker = 'ZQXSEETHROUGHASHFORD';
    const bytes = await plantedPage((kit) => {
      kit.page.drawText(marker, { x: 50, y: 100, size: 12, font: kit.font });
      kit.picture(COVERING, { alpha: 0.5 });
    });
    await expectDoubt(bytes, marker, /see-through picture/);
  });

  it('lists invisible text inside a reusable graphic, and leaves it', async () => {
    const marker = 'ZQXINFORMASHFORD';
    const bytes = await makeFormTextPdf(
      { text: marker, x: 0, y: 0, renderMode: TextRenderingMode.Invisible },
      { x: 50, y: 100 }
    );
    const scan = await scanOf(bytes);
    expect(scan.couldNotCheck).toEqual([
      { pages: [1], reason: expect.stringMatching(/reusable graphic/) },
    ]);
    const { bytes: after } = await removeFrom(bytes, EVERYTHING);
    expect(forensicHits(after, marker)).toBeGreaterThan(0);
  });

  it('names the right page in a longer document', async () => {
    const marker = 'ZQXSECONDPAGEASHFORD';
    const bytes = await plantedPage((kit) => {
      kit.document.insertPage(0, [400, 400]);
      kit.page.drawText(marker, { x: 50, y: 100, size: 12, font: kit.font, color: rgb(1, 1, 1) });
    });
    expect((await scanOf(bytes)).hiddenText).toEqual({ count: 1, pages: [2] });
  });
});

describe('text nobody can see – visible text is never touched', () => {
  it('leaves white text on a dark box alone', async () => {
    const marker = 'ZQXWHITEONDARKASHFORD';
    const bytes = await plantedPage((kit) => {
      kit.raw([
        pushGraphicsState(),
        setFillingGrayscaleColor(0.1),
        rectangle(COVERING.x, COVERING.y, COVERING.width, COVERING.height),
        fill(),
        popGraphicsState(),
      ]);
      kit.page.drawText(marker, { x: 50, y: 100, size: 12, font: kit.font, color: rgb(1, 1, 1) });
    });
    const scan = await scanOf(bytes);
    expect([scan.hiddenText.count, scan.outsidePage.count, scan.ocrText.count]).toEqual([0, 0, 0]);
    expect(scan.couldNotCheck).toEqual([]);
  });

  it('keeps clipping text that a later picture shows through', async () => {
    const marker = 'ZQXCLIPPINGASHFORD';
    const bytes = await plantedPage((kit) => {
      // Not wrapped in its own q/Q: the clip must still be in force when the picture is drawn.
      kit.raw([
        pushGraphicsState(),
        beginText(),
        setFontAndSize(kit.fontKey, 24),
        setTextRenderingMode(TextRenderingMode.Clip),
        moveText(50, 100),
        showText(kit.font.encodeText(marker)),
        endText(),
      ]);
      kit.picture(COVERING);
      kit.raw([popGraphicsState()]);
    });
    const scan = await scanOf(bytes);
    expect([scan.hiddenText.count, scan.outsidePage.count, scan.ocrText.count]).toEqual([0, 0, 0]);
    expect(scan.couldNotCheck).toEqual([]);
    const { bytes: after } = await removeFrom(bytes, EVERYTHING);
    expect(forensicHits(after, marker)).toBeGreaterThan(0);
  });

  it('removes clipping text that nothing is painted through', async () => {
    const marker = 'ZQXEMPTYCLIPASHFORD';
    const bytes = await plantedPage((kit) =>
      kit.modeText(marker, { x: 50, y: 100 }, TextRenderingMode.Clip)
    );
    await expectRemoved(bytes, marker, 'hiddenText');
  });

  it('removes only the glyphs past the edge and leaves the rest where it was', async () => {
    const kept = 'ZQXSTAYSASHFORD';
    const gone = 'ZQXGOESOFFASHFORD';
    const bytes = await plantedPage(({ page, font }) =>
      page.drawText(`${kept}${' '.repeat(24)}${gone}`, { x: 230, y: 100, size: 12, font })
    );
    const before = (await extractTextItems(bytes, 1)).find((item) => item.str.includes(kept));
    const { removed, bytes: cleaned } = await removeFrom(bytes, EVERYTHING);
    expect(removed.outsidePage).toBe(1);
    expect(forensicHits(cleaned, gone)).toBe(0);
    expect(forensicHits(cleaned, kept)).toBeGreaterThan(0);
    const after = (await extractTextItems(cleaned, 1)).find((item) => item.str.includes(kept));
    expect(after?.x).toBeCloseTo(before?.x ?? Number.NaN, 6);
    expect(after?.y).toBeCloseTo(before?.y ?? Number.NaN, 6);
    const visible = (await extractTextItems(cleaned, 1)).find((item) => item.str === VISIBLE);
    expect(visible?.x).toBeCloseTo(VISIBLE_AT.x, 6);
  });

  it('changes nothing when nothing is chosen', async () => {
    const marker = 'ZQXNOTCHOSENASHFORD';
    const bytes = await plantedPage((kit) =>
      kit.modeText(marker, { x: 50, y: 100 }, TextRenderingMode.Invisible)
    );
    const none = { hiddenText: false, outsidePage: false, ocrText: false };
    const { removed, bytes: after } = await removeFrom(bytes, none);
    expect(removed).toEqual({ hiddenText: 0, outsidePage: 0, ocrText: 0 });
    expect(forensicHits(after, marker)).toBeGreaterThan(0);
  });
});

describe('text nobody can see – pages real writers produce', () => {
  it('proves a removal where a two-byte face shows an odd-length string', async () => {
    const marker = 'ZQXODDBYTEASHFORD';
    const bytes = await plantedPage((kit) => {
      // The trailing byte is half a character code: no reader draws it, and the rewrite drops it.
      const codes = `${Buffer.from(marker, 'utf16le').swap16().toString('hex')}00`;
      kit.modeText(PDFHexString.of(codes), { x: 50, y: 100 }, TextRenderingMode.Invisible, {
        fontKey: kit.twoByteFont(),
      });
    });
    await expectRemoved(bytes, marker, 'hiddenText');
  });

  it('proves a removal on a page written with short octal escapes', async () => {
    const marker = 'ZQXOCTALASHFORD';
    const bytes = await plantedPage((kit) =>
      kit.modeText(PDFString.of(`\\0${marker}\\0`), { x: 50, y: 100 }, TextRenderingMode.Invisible)
    );
    await expectRemoved(bytes, marker, 'hiddenText');
  });
});
