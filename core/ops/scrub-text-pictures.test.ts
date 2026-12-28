import { describe, expect, it } from 'vitest';
import { PDFDict, PDFName, type PDFRef } from 'pdf-lib';
import { loadPdf } from './pdf-io';
import {
  expectDoubt,
  expectGone,
  expectUntouched,
  removeAll,
  scanOf,
} from './scrub-text-expect.testkit';
import { forensicHits } from './scrub-forensics.testkit';
import { removeHiddenText } from './scrub-text';
import { rawPage, textAt, type RawKit, type StreamEntries } from './scrub-text-raw.testkit';

/** A gray picture one pixel high whose pixel bytes spell `data`. */
function grayPicture(kit: RawKit, data: string, extra: StreamEntries = {}, name = 'Pic'): void {
  const entries = {
    Type: 'XObject',
    Subtype: 'Image',
    Width: data.length,
    Height: 1,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
    ...extra,
  };
  kit.resource('XObject', name, kit.stream(data, entries));
}

/** A soft mask as wide as `width`, every sample `sample`. */
function softMask(kit: RawKit, width: number, sample: number, extra: StreamEntries = {}): PDFRef {
  const entries = {
    Type: 'XObject',
    Subtype: 'Image',
    Width: width,
    Height: 1,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
    ...extra,
  };
  return kit.stream(new Uint8Array(width).fill(sample), entries);
}

const PLACED = 'q 300 0 0 10 72 500 cm /Pic Do Q';

function inlinePicture(data: string, matrix: string): string {
  return `q ${matrix} cm\nBI /W ${data.length} /H 1 /CS /G /BPC 8 ID ${data}\nEI\nQ`;
}

describe('pictures nobody can see – masked to nothing', () => {
  it('removes a picture whose soft mask is zero everywhere, bytes and all', async () => {
    const marker = 'ZQXMASKEDAWAYASHFORD';
    const bytes = await rawPage(PLACED, (kit) =>
      grayPicture(kit, marker, { SMask: softMask(kit, marker.length, 0) })
    );
    await expectGone(bytes, marker);
    const cleaned = await loadPdf((await removeAll(bytes)).bytes);
    const xobjects = cleaned.getPage(0).node.Resources()?.lookupMaybe(PDFName.XObject, PDFDict);
    expect(xobjects?.has(PDFName.of('Pic')) ?? false).toBe(false);
  });

  it('leaves a picture alone when its mask lets any of it show', async () => {
    const marker = 'ZQXPARTLYMASKEDASHFORD';
    const bytes = await rawPage(PLACED, (kit) =>
      grayPicture(kit, marker, { SMask: softMask(kit, marker.length, 1) })
    );
    await expectUntouched(bytes, marker);
  });

  it('leaves a picture alone when its mask reads zero as opaque', async () => {
    const marker = 'ZQXINVERTEDMASKASHFORD';
    const bytes = await rawPage(PLACED, (kit) =>
      grayPicture(kit, marker, {
        SMask: softMask(kit, marker.length, 0, { Decode: kit.context.obj([1, 0]) }),
      })
    );
    await expectUntouched(bytes, marker);
  });

  it('leaves a picture alone when its mask is cut short', async () => {
    const marker = 'ZQXSHORTMASKASHFORD';
    const bytes = await rawPage(PLACED, (kit) =>
      grayPicture(kit, marker, { SMask: softMask(kit, 4, 0, { Width: marker.length }) })
    );
    await expectUntouched(bytes, marker);
  });

  it('removes a fully transparent picture, and one clipped away entirely', async () => {
    const clear = 'ZQXCLEARPICTUREASHFORD';
    const transparent = await rawPage(`q /Clear gs 300 0 0 10 72 500 cm /Pic Do Q`, (kit) => {
      grayPicture(kit, clear);
      kit.resource('ExtGState', 'Clear', kit.context.obj({ Type: 'ExtGState', ca: 0 }));
    });
    await expectGone(transparent, clear);
    const clipped = 'ZQXCLIPPEDPICTUREASHFORD';
    const shutOut = await rawPage(`q 0 0 0 0 re W n 300 0 0 10 72 500 cm /Pic Do Q`, (kit) =>
      grayPicture(kit, clipped)
    );
    await expectGone(shutOut, clipped);
  });
});

describe('pictures nobody can see – placed as a speck', () => {
  it('removes an inline picture drawn a hundredth of a point across', async () => {
    const marker = 'ZQX-INLINE-SPECK-ASHFORD';
    await expectGone(await rawPage(inlinePicture(marker, '0.01 0 0 0.01 72 500')), marker);
  });

  it('removes a stored picture drawn a hundredth of a point across', async () => {
    const marker = 'ZQXSTOREDSPECKASHFORD';
    const bytes = await rawPage('q 0.01 0 0 0.01 72 500 cm /Pic Do Q', (kit) =>
      grayPicture(kit, marker)
    );
    await expectGone(bytes, marker);
  });

  it('leaves an inline picture of ordinary size alone', async () => {
    const marker = 'ZQX-INLINE-SHOWN-ASHFORD';
    await expectUntouched(await rawPage(inlinePicture(marker, '300 0 0 10 72 500')), marker);
  });

  it('leaves a picture stretched into a thin rule alone', async () => {
    const marker = 'ZQXTHINRULEASHFORD';
    const bytes = await rawPage('q 300 0 0 0.3 72 500 cm /Pic Do Q', (kit) =>
      grayPicture(kit, marker)
    );
    await expectUntouched(bytes, marker);
  });

  it('counts each picture once, beside hidden text on the same page', async () => {
    const marker = 'ZQXTWOSPECKSASHFORD';
    const content = [
      inlinePicture(marker, '0.01 0 0 0.01 72 500'),
      inlinePicture(marker, '0.01 0 0 0.01 72 400'),
      textAt('ZQXWHITEWORDASHFORD', { pre: '1 g' }),
    ].join('\n');
    const bytes = await rawPage(content);
    expect((await scanOf(bytes)).hiddenText).toEqual({ count: 3, pages: [1] });
    const { removed, bytes: cleaned } = await removeAll(bytes);
    expect(removed.hiddenText).toBe(3);
    expect(forensicHits(cleaned, marker)).toBe(0);
  });

  it('keeps unseen pictures when only other kinds are chosen', async () => {
    const marker = 'ZQX-NOT-CHOSEN-ASHFORD';
    const bytes = await rawPage(inlinePicture(marker, '0.01 0 0 0.01 72 500'));
    const document = await loadPdf(bytes);
    const removed = await removeHiddenText(document, {
      hiddenText: false,
      outsidePage: true,
      ocrText: true,
    });
    expect(removed).toEqual({ hiddenText: 0, outsidePage: 0, ocrText: 0 });
  });
});

describe('pictures nobody can see – buried under something drawn later', () => {
  const TOP = 'ZQXTOPPICTUREPERRINVALE';
  const twoPictures = (kit: RawKit, under: string): void => {
    grayPicture(kit, under);
    grayPicture(kit, TOP, {}, 'Top');
  };

  it('removes a picture wholly under another picture, and keeps the one on top', async () => {
    const marker = 'ZQXBURIEDPICTUREASHFORD';
    const bytes = await rawPage(`${PLACED}\nq 300 0 0 10 72 500 cm /Top Do Q`, (kit) =>
      twoPictures(kit, marker)
    );
    await expectGone(bytes, marker);
    expect(forensicHits((await removeAll(bytes)).bytes, TOP)).toBeGreaterThan(0);
  });

  it('removes a picture wholly under a white box drawn later', async () => {
    const marker = 'ZQXOLDSIGNATUREASHFORD';
    const bytes = await rawPage(`${PLACED}\n1 g 70 498 304 14 re f`, (kit) =>
      grayPicture(kit, marker)
    );
    await expectGone(bytes, marker);
  });

  it('leaves a picture alone when part of it shows past what is over it', async () => {
    const marker = 'ZQXHALFBURIEDASHFORD';
    const bytes = await rawPage(`${PLACED}\n1 g 70 498 200 14 re f`, (kit) =>
      grayPicture(kit, marker)
    );
    await expectUntouched(bytes, marker);
  });

  it('leaves a picture alone under a see-through box or a see-through picture', async () => {
    const marker = 'ZQXUNDERTINTASHFORD';
    const tinted = await rawPage(`${PLACED}\nq /Tint gs 1 g 70 498 304 14 re f Q`, (kit) => {
      grayPicture(kit, marker);
      kit.resource('ExtGState', 'Tint', kit.context.obj({ Type: 'ExtGState', ca: 0.5 }));
    });
    await expectUntouched(tinted, marker);
    const masked = await rawPage(`${PLACED}\nq 300 0 0 10 72 500 cm /Top Do Q`, (kit) => {
      grayPicture(kit, marker);
      grayPicture(kit, TOP, { SMask: softMask(kit, TOP.length, 128) }, 'Top');
    });
    await expectUntouched(masked, marker);
  });

  it('calls text-recognition text over a buried picture hidden, before the removal and after', async () => {
    const marker = 'ZQXBURIEDPAGEASHFORD';
    const content = [
      'q 612 0 0 792 0 0 cm /Pic Do Q',
      textAt('ZQXOLDWORDSASHFORD', { pre: '3 Tr' }),
      '0 Tr 1 g 0 0 612 792 re f',
    ].join('\n');
    const bytes = await rawPage(content, (kit) => grayPicture(kit, marker));
    expect((await scanOf(bytes)).hiddenText).toEqual({ count: 2, pages: [1] });
    const { removed, bytes: cleaned } = await removeAll(bytes);
    expect(removed).toEqual({ hiddenText: 2, outsidePage: 0, ocrText: 0 });
    expect(forensicHits(cleaned, marker)).toBe(0);
  });
});

describe('pictures nobody can see – said, not guessed', () => {
  it('names a masked-away picture inside a reusable graphic, and leaves it', async () => {
    const marker = 'ZQXMASKEDINFORMASHFORD';
    const bytes = await rawPage('q 1 0 0 1 72 500 cm /Fx Do Q', (kit) => {
      grayPicture(kit, marker, { SMask: softMask(kit, marker.length, 0) });
      const inner = kit.resources.lookup(PDFName.XObject, PDFDict);
      const form = kit.stream('q 300 0 0 10 0 0 cm /Pic Do Q', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: kit.context.obj([0, 0, 300, 10]),
        Resources: kit.context.obj({ XObject: { Pic: inner.get(PDFName.of('Pic')) ?? null } }),
      });
      inner.delete(PDFName.of('Pic'));
      kit.resource('XObject', 'Fx', form);
    });
    await expectDoubt(bytes, marker, /reusable graphic/);
  });
});
