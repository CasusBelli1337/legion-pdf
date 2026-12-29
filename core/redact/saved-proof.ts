/**
 * Prove the file a reader will open. Project the marks again from the saved
 * page's corners, independently of the burn. A viewer can resample an edge,
 * so also inspect every original sample of the embedded image, including edges.
 */
import { PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFPage } from 'pdf-lib';
import type { VisibleFrame } from '../page-frame';
import { loadPdf } from '../ops/pdf-io';
import { pixelsOf, type PagePicture, type PixelBox } from '../ops/scrub-render-pixels';
import type { RenderPort } from '../ops/scrub-render-port';
import { decodeCapped } from '../streams/decode-capped';
import { agrees, keptFrameOf, samePaper, type SourceFrame } from './reader-frame';
import type { RedactionPlan } from './plan';

function black(picture: PagePicture, box: PixelBox, inset: number): boolean {
  const { samples, channels, widthPx } = picture;
  const colours = channels >= 3 ? 3 : 1;
  for (let y = box.top + inset; y < box.bottom - inset; y++) {
    for (let x = box.left + inset; x < box.right - inset; x++) {
      const i = (y * widthPx + x) * channels;
      for (let c = 0; c < colours; c++) if (samples[i + c] !== 0) return false;
      if (channels > colours && samples[i + colours] !== 255) return false;
    }
  }
  return true;
}

function refusal(page: number): Error {
  return new Error(
    `The redaction was NOT applied: the black boxes on page ${page} could not be verified in the rebuilt document. The original document was not changed.`
  );
}

/** Rebuilt pages contain one opaque, eight-bit RGB photo, even after re-OCR. */
function embedded(page: PDFPage, source: SourceFrame): PagePicture {
  const images = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
  const objects = images?.values().map((value) => page.doc.context.lookup(value)) ?? [];
  const [image] = objects;
  if (objects.length !== 1 || !(image instanceof PDFRawStream)) throw new Error('Missing picture.');
  return rgbPicture(image, source);
}

function rgbPicture(image: PDFRawStream, source: SourceFrame): PagePicture {
  const { dict } = image;
  const number = (key: string) => dict.lookup(PDFName.of(key), PDFNumber).asNumber();
  const { photo } = source;
  if (!photo || number('Width') !== photo.widthPx || number('Height') !== photo.heightPx)
    throw new Error('Wrong image size.');
  if (
    dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Image') ||
    dict.lookup(PDFName.of('ColorSpace')) !== PDFName.of('DeviceRGB') ||
    number('BitsPerComponent') !== 8 ||
    ['Mask', 'SMask', 'Decode'].some((key) => dict.has(PDFName.of(key)))
  )
    throw new Error('Unexpected picture.');
  // The size is known to the byte. The usual ceiling is for streams of unknown size, and a
  // 30 by 42 inch sheet at 300 dpi is over it.
  const samples = decodeCapped(image, photo.widthPx * photo.heightPx * 3);
  return { ...photo, channels: 3, samples };
}

function coversEveryMark(
  frame: VisibleFrame,
  picture: PagePicture,
  plan: RedactionPlan,
  page: number,
  inset: number
): boolean {
  const marks = plan.marksByPage.get(page);
  const { widthPx, heightPx, channels, samples } = picture;
  if (
    !marks?.length ||
    ![1, 2, 3, 4].includes(channels) ||
    samples.length !== widthPx * heightPx * channels
  )
    return false;
  const scale = (plan.dpi / 72) * frame.userUnit;
  return marks.every((mark) => {
    const box = pixelsOf({ ...frame, widthPx, heightPx, scale }, mark);
    return box !== null && black(picture, box, inset);
  });
}

/** Draw every rebuilt page again, including after writing a searchable layer. */
export async function proveSavedBars(
  bytes: Uint8Array,
  plan: RedactionPlan,
  frames: readonly (SourceFrame | null)[],
  render: RenderPort,
  progress?: (current: number, total: number) => void
): Promise<void> {
  const { document, saved } = await checkPaper(bytes, frames, plan);
  let page = plan.pages[0] ?? 1;
  try {
    const drawn = await render.open(bytes);
    try {
      for (const [index, number] of plan.pages.entries()) {
        page = number;
        progress?.(index + 1, plan.pages.length);
        const frame = saved[page - 1];
        const picture = await drawn.picture(page, plan.dpi, 'all');
        if (!frame || !agrees(frame, picture, plan.dpi)) throw refusal(page);
        const source = frames[page - 1];
        if (!source) throw refusal(page);
        const image = embedded(document.getPage(page - 1), source);
        if (
          !coversEveryMark(frame, image, plan, page, 0) ||
          !coversEveryMark(frame, picture, plan, page, 1)
        )
          throw refusal(page);
      }
    } finally {
      await drawn.close();
    }
  } catch {
    throw refusal(page);
  }
}

async function checkPaper(
  bytes: Uint8Array,
  frames: readonly (VisibleFrame | null)[],
  plan: RedactionPlan
) {
  const document = await loadPdf(bytes, 'redacted document');
  if (document.getPageCount() !== frames.length || plan.pages.length === 0)
    throw new Error(
      'The redaction was NOT applied: the page count changed. The original document was not changed.'
    );
  const saved = document.getPages().map(keptFrameOf);
  frames.forEach((before, index) => {
    const after = saved[index];
    if (after === undefined || !samePaper(before, after))
      throw new Error(`Page ${index + 1} changed size or position, so the redaction was stopped.`);
  });
  return { document, saved };
}
