/**
 * The size limits as the attorney meets them: whole operations, not the
 * decoders alone. Both limits are lowered for this file only (64 KB a stream,
 * 3 pages a document), so a hostile file stays a few kilobytes here. What must
 * hold: past a limit the operation stops with the plain refusal; it never
 * carries on with the part it could not unpack treated as empty or unreadable.
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SizeLimits from '@shared/size-limits';
import { PDFDocument } from 'pdf-lib';
import { TooManyPagesError, countPages } from './pdf-meta';
import { inspectHiddenInformation, loadPdf, scrubMetadata } from './ops';
import { detectTextLayer } from './ocr/text-detect';
import { removeTextInRect } from './edit';
import { StreamTooLargeError } from './streams/decode-capped';
import { capParserStreams } from './streams/parser-streams';
import { objectStreamUnpackingTo, pageUnpackingTo } from './streams/streams.testkit';

const LIMIT = 64 * 1024;

vi.mock('@shared/size-limits', async (importOriginal) => ({
  ...(await importOriginal<typeof SizeLimits>()),
  MAX_UNPACKED_STREAM_BYTES: 64 * 1024,
  MAX_PAGES: 3,
}));

const SCRUB = { clearInfoDict: true, clearXmp: true, removeAttachments: true };
const REFUSAL =
  'A part of this file unpacks to more than 65,536 bytes – Legion PDF stopped rather than run out of memory.';

async function pages(count: number): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (let page = 0; page < count; page += 1) document.addPage([612, 792]);
  return document.save();
}

let hostile: Uint8Array;
let underLimit: Uint8Array;

beforeAll(async () => {
  capParserStreams();
  hostile = await pageUnpackingTo(LIMIT * 4);
  underLimit = await pageUnpackingTo(LIMIT - 1024);
});

describe('the page limit', () => {
  it('refuses to open a document past it, saying how many pages it has', async () => {
    await expect(countPages(await pages(4))).rejects.toThrow(TooManyPagesError);
    await expect(countPages(await pages(4))).rejects.toThrow(
      'This file has 4 pages; Legion PDF opens at most 3 pages. Split it into smaller files in the program that made it.'
    );
    await expect(countPages(await pages(3))).resolves.toBe(3);
  });

  it('refuses a file combined or inserted from disk past it', async () => {
    await expect(loadPdf(await pages(4))).rejects.toThrow(TooManyPagesError);
    expect((await loadPdf(await pages(3))).getPageCount()).toBe(3);
  });
});

describe('the unpacked-size limit', () => {
  it('refuses at the open a file whose packed objects unpack past it', async () => {
    const packed = objectStreamUnpackingTo(LIMIT * 4);
    await expect(countPages(packed)).rejects.toThrow(StreamTooLargeError);
    await expect(loadPdf(packed)).rejects.toThrow(StreamTooLargeError);
  });

  it('stops Remove hidden information with the plain refusal', async () => {
    await expect(inspectHiddenInformation(hostile)).rejects.toThrow(REFUSAL);
    await expect(scrubMetadata(hostile, SCRUB)).rejects.toThrow(StreamTooLargeError);
  });

  // Not a stop: the page is never unpacked past the limit, and the run that
  // follows leaves it out by name (OcrService) rather than lose every other page.
  it("counts a page OCR's check cannot read as needing recognition, never as having text", async () => {
    const result = await detectTextLayer(hostile);
    expect(result.pagesNeedingOcr).toEqual([1]);
    expect(result.pagesWithText).toEqual([]);
  });

  it('stops a whiteout that would rewrite the page', async () => {
    const document = await PDFDocument.load(hostile);
    await expect(
      removeTextInRect(document, { page: 1, rect: { x: 0, y: 0, width: 100, height: 100 } })
    ).rejects.toThrow(StreamTooLargeError);
  });

  it('lets the same jobs run on a stream just under it', async () => {
    await expect(countPages(underLimit)).resolves.toBe(1);
    await expect(inspectHiddenInformation(underLimit)).resolves.toBeDefined();
    expect((await scrubMetadata(underLimit, SCRUB)).pagesOut).toBe(1);
    expect((await detectTextLayer(underLimit)).pageCount).toBe(1);
  });
});
