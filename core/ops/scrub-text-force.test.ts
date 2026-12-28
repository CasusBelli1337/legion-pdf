/**
 * "Remove this text too": passages the checks could not clear, taken out
 * because the attorney said to – and what the receipt then says, which must be
 * exactly what the drawing showed.
 */

import { describe, expect, it } from 'vitest';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { loadPdf, savePdf } from './pdf-io';
import { scrubMetadata } from './scrub';
import { forensicHits } from './scrub-forensics.testkit';
import { RenderBook } from './scrub-render-book';
import type { RenderPort } from './scrub-render-port';
import { nodeRenderPort } from './scrub-render.testkit';
import { scanHiddenText, type HiddenCheck } from './scrub-text';
import { removeDoubtedText } from './scrub-text-force';
import { forcedLines } from './scrub-text-force-receipt';
import { KEPT, rawPage, textAt, type RawKit } from './scrub-text-raw.testkit';

const PILED = 'ZQXPILEDLETTERSASHFORD';
const piledPage = (): Promise<Uint8Array> =>
  // In its own q … Q: letter spacing outlives a text object, and must not pile the next line too.
  rawPage(`q BT /F1 12 Tf -7.2 Tc 300 600 Td (${PILED}) Tj ET Q`);

const STRIPS = '0.5 g 60 596 500 4.6 re f 60 600.6 500 4.6 re f 60 605.2 500 4.6 re f';

function drawing(): HiddenCheck {
  return { book: new RenderBook(), run: { port: nodeRenderPort } };
}

/** The look, then the removal of every passage it could not check. */
async function lookThenForce(bytes: Uint8Array, check: HiddenCheck = drawing()) {
  const document = await loadPdf(bytes);
  const scan = await scanHiddenText(document, check);
  const places = scan.passages.map(({ page, box }) => ({ page, box }));
  const outcome = await removeDoubtedText(document, places, check);
  return { scan, places, outcome, cleaned: await savePdf(document) };
}

async function readerText(bytes: Uint8Array): Promise<string> {
  return (await extractTextItems(bytes, 1)).map((item) => item.str).join(' ');
}

describe('taking out what could not be checked, at the attorney’s request', () => {
  it('removes piled letters, and says the picture changed: the blot is gone', async () => {
    const bytes = await piledPage();
    const { places, outcome, cleaned } = await lookThenForce(bytes);
    expect(places.length).toBeGreaterThan(0);
    expect(outcome.removed).toEqual(places);
    expect(outcome).toMatchObject({ left: [], identical: [], changed: [1], undrawn: [] });
    expect(forensicHits(cleaned, PILED)).toBe(0);
    expect(await readerText(cleaned)).toContain(KEPT);
  });

  it('removes text of which only slivers showed, leaving the strips over it', async () => {
    const marker = 'ZQXTHREESTRIPSASHFORD';
    const { outcome, cleaned } = await lookThenForce(await rawPage(`${textAt(marker)}\n${STRIPS}`));
    expect(outcome.changed).toEqual([1]);
    expect(forensicHits(cleaned, marker)).toBe(0);
    expect(Buffer.from(cleaned).toString('latin1')).toContain('605.2 500 4.6 re f');
  });

  it('removes text other readers hide and this one draws (an empty clip)', async () => {
    const marker = 'ZQXEMPTYCLIPASHFORD';
    const { scan, outcome, cleaned } = await lookThenForce(
      await rawPage(`q W n\n${textAt(marker)}\nQ`)
    );
    expect(scan.passages[0]?.kind).toBe('shows-when-drawn');
    expect(outcome.removed).toHaveLength(1);
    expect(forensicHits(cleaned, marker)).toBe(0);
  });

  it('removes a picture masked to nothing when its place is chosen', async () => {
    const marker = 'ZQX-MASKED-PICTURE-ASHFORD';
    const gray = {
      Type: 'XObject',
      Subtype: 'Image',
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
    };
    const bytes = await rawPage('q 300 0 0 10 72 500 cm /Pic Do Q', (kit: RawKit) => {
      const size = { Width: marker.length, Height: 1 };
      const mask = kit.stream(new Uint8Array(marker.length), { ...gray, ...size });
      kit.resource('XObject', 'Pic', kit.stream(marker, { ...gray, ...size, SMask: mask }));
    });
    // The reading of the file calls it unseen; whether drawing shows a stray dot of it depends on
    // the renderer, so the place is given directly, as the look would when it does.
    const document = await loadPdf(bytes);
    const place = { page: 1, box: { x: 72, y: 500, width: 300, height: 10 } };
    const outcome = await removeDoubtedText(document, [place], drawing());
    const cleaned = await savePdf(document);
    expect(outcome.removed).toEqual([place]);
    expect(outcome.undrawn).toEqual([]);
    expect(forensicHits(cleaned, marker)).toBe(0);
  });

  it('says "identical" only when the two drawings are', async () => {
    const blank: RenderPort = {
      open: async () => ({
        picture: async () => ({
          widthPx: 2,
          heightPx: 2,
          channels: 4,
          samples: new Uint8Array(16),
        }),
        close: async () => undefined,
      }),
    };
    const document = await loadPdf(await piledPage());
    const scan = await scanHiddenText(document);
    const places = scan.passages.map(({ page, box }) => ({ page, box }));
    const outcome = await removeDoubtedText(document, places, {
      book: new RenderBook(),
      run: { port: blank },
    });
    expect(outcome).toMatchObject({ identical: [1], changed: [], undrawn: [] });
    expect(forcedLines(outcome).reported).toEqual([
      'Where that text was taken out, page 1 was drawn before and after: the picture is identical.',
    ]);
  });

  it('claims nothing about the picture when the page could not be drawn', async () => {
    const document = await loadPdf(await piledPage());
    const scan = await scanHiddenText(document);
    const places = scan.passages.map(({ page, box }) => ({ page, box }));
    const outcome = await removeDoubtedText(document, places);
    expect(outcome).toMatchObject({ identical: [], changed: [], undrawn: [1] });
    expect(forcedLines(outcome).reported).toEqual([
      'Page 1 could not be drawn after that text was taken out, so whether the picture changed ' +
        'is not known – look at that page.',
    ]);
  });

  it('never touches plainly visible text inside the box it was given', async () => {
    const marker = 'ZQXVISIBLEASHFORD';
    const document = await loadPdf(await rawPage(textAt(marker)));
    const whole = { page: 1, box: { x: 0, y: 0, width: 612, height: 792 } };
    const outcome = await removeDoubtedText(document, [whole], drawing());
    expect(outcome).toMatchObject({ removed: [], left: [whole], changed: [], identical: [] });
    expect(forensicHits(await savePdf(document), marker)).toBeGreaterThan(0);
  });

  it('hands back a passage inside a reusable graphic: it cannot be taken out from the page', async () => {
    const marker = 'ZQXINFORMASHFORD';
    const bytes = await rawPage('q 1 0 0 1 72 600 cm /Fm Do Q', (kit: RawKit) => {
      const form = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 20] };
      const resources = kit.context.obj({ Font: kit.resources.get(kit.context.obj('Font')) });
      kit.resource(
        'XObject',
        'Fm',
        kit.stream(`BT 3 Tr /F1 10 Tf 0 5 Td (${marker}) Tj ET`, { ...form, Resources: resources })
      );
    });
    const { scan, outcome, cleaned } = await lookThenForce(bytes);
    expect(scan.passages.map((passage) => passage.kind)).toEqual(['in-form']);
    expect(outcome.removed).toEqual([]);
    expect(outcome.left).toHaveLength(1);
    expect(forensicHits(cleaned, marker)).toBeGreaterThan(0);
    expect(forcedLines(outcome).reported).toEqual([
      "1 passage on page 1 could not be taken out (it is not in the page's own drawing " +
        'instructions) – it is still in the file. Use Redact this spot.',
    ]);
  });
});

describe('through Remove hidden information itself', () => {
  it('removes the chosen passages in the same run and says what the drawing showed', async () => {
    const bytes = await piledPage();
    const check = drawing();
    const looked = await scanHiddenText(await loadPdf(bytes), check);
    const removePassages = looked.passages.map(({ page, box }) => ({ page, box }));
    const options = { clearInfoDict: true, clearXmp: true, removeAttachments: false, remove: [] };
    const { bytes: cleaned, detail } = await scrubMetadata(
      bytes,
      { ...options, removePassages },
      check
    );
    expect(forensicHits(cleaned, PILED)).toBe(0);
    expect(detail.clearedFields).toContain(
      `Text that could not be checked, at your request (${removePassages.length} passage${removePassages.length === 1 ? '' : 's'} on page 1)`
    );
    expect(detail.forced).toMatchObject({ changedPages: [1], identicalPages: [], left: [] });
    expect(detail.reported).toContain(
      'The picture changed on page 1 where that text was taken out – look at that page. Undo puts it back.'
    );
    // Said of the file as it now is: the pile is gone, so nothing is left to check.
    expect(detail.couldNotCheck).toEqual([]);
    expect(detail.passages).toBeUndefined();
  });

  it('leaves them alone when not asked', async () => {
    const bytes = await piledPage();
    const options = { clearInfoDict: true, clearXmp: true, removeAttachments: false, remove: [] };
    const { bytes: cleaned, detail } = await scrubMetadata(bytes, options, drawing());
    expect(forensicHits(cleaned, PILED)).toBeGreaterThan(0);
    expect(detail.forced).toBeUndefined();
    expect(detail.passages?.length).toBeGreaterThan(0);
  });
});
