/**
 * The ceiling on what pdf-lib unpacks while it loads a file. The limit is
 * lowered to 64 KB for this file only, so the hostile object stream stays tiny.
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SizeLimits from '@shared/size-limits';
import { PDFDict, PDFDocument, PDFName, PDFObjectStreamParser, PDFRef } from 'pdf-lib';
import { assertUnpackedWhole, capParserStreams } from './parser-streams';
import { StreamTooLargeError } from './decode-capped';
import { objectStreamUnpackingTo } from './streams.testkit';

const LIMIT = 64 * 1024;

vi.mock('@shared/size-limits', async (importOriginal) => ({
  ...(await importOriginal<typeof SizeLimits>()),
  MAX_UNPACKED_STREAM_BYTES: 64 * 1024,
}));

const LOAD = { ignoreEncryption: true, updateMetadata: false } as const;

/** A document pdf-lib saves the modern way: object streams and a cross-reference stream. */
async function packedDocument(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.setTitle('Ashford v. Perrin Vale – Exhibit 4');
  document.addPage([612, 792]).drawText('Exhibit 4');
  document.addPage([612, 792]);
  return document.save({ useObjectStreams: true });
}

function shape(document: PDFDocument): { pages: number; objects: number; title?: string } {
  return {
    pages: document.getPageCount(),
    objects: document.context.enumerateIndirectObjects().length,
    title: document.getTitle(),
  };
}

let unguarded: { pages: number; objects: number; title?: string };

beforeAll(async () => {
  // pdf-lib on its own unpacks the hostile object stream whole: the hole this closes.
  await expect(PDFDocument.load(objectStreamUnpackingTo(LIMIT * 4), LOAD)).resolves.toBeDefined();
  unguarded = shape(await PDFDocument.load(await packedDocument(), LOAD));
  capParserStreams();
});

describe('capParserStreams', () => {
  it('refuses an object stream that unpacks past the limit, loudly once loaded', async () => {
    const document = await PDFDocument.load(objectStreamUnpackingTo(LIMIT * 4), LOAD);
    expect(() => assertUnpackedWhole(document)).toThrow(StreamTooLargeError);
  });

  it('loads an object stream just under the limit, with the object it holds', async () => {
    const document = await PDFDocument.load(objectStreamUnpackingTo(LIMIT - 1024), LOAD);
    expect(() => assertUnpackedWhole(document)).not.toThrow();
    const font = document.context.lookup(PDFRef.of(3));
    expect(font).toBeInstanceOf(PDFDict);
    expect((font as PDFDict).get(PDFName.of('BaseFont'))).toBe(PDFName.of('Helvetica'));
  });

  it('reads a normal packed document exactly as pdf-lib did without it', async () => {
    const document = await PDFDocument.load(await packedDocument(), LOAD);
    expect(shape(document)).toEqual(unguarded);
    expect(() => assertUnpackedWhole(document)).not.toThrow();
  });

  it('installs once, however often it is called', () => {
    const installed = PDFObjectStreamParser.forStream;
    capParserStreams();
    expect(PDFObjectStreamParser.forStream).toBe(installed);
  });
});
